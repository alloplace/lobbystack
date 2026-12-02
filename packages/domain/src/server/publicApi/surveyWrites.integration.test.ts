import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  auditLogs,
  billingAccounts,
  createDatabaseClient,
  outboxMessages,
  receptionistProfiles,
  rlsContextStatement,
  surveyPlacements,
  surveyVersions,
  surveys,
  users,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { apiSurveyDetailSchema, emptySurveyDefinition, MAX_SURVEYS_PER_BUSINESS, SURVEY_DEFINITION_MAX_CHARS, type ApiSurveyDefinitionInput } from "@lobbystack/shared";

import { createReceptionistInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { PublicApiError, type PublicApiErrorDetail } from "./errors";
import type { ApiKeyCaller } from "./operations";
import { changeSurveyForApi, createSurveyForApi, deleteSurveyForApi, getSurveyForApi, listSurveysForApi, publishSurveyForApi, updateSurveyForApi } from "./surveys";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("The v1 survey integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client!.db.transaction(async (tx) => {
    await run(tx);
    throw rollback;
  })).rejects.toBe(rollback);
}

async function as(tx: DatabaseTransaction, role: "lobbystack_app" | "lobbystack_worker" | null) {
  await tx.execute(sql`reset role`);
  if (role) await tx.execute(sql.raw(`set local role ${role}`));
}

type Business = { userId: string; businessId: string; receptionistId: string; defaultReceptionistId: string; caller: ApiKeyCaller };

/** A Pro business with its owner, the receptionist it starts with, one more for a survey, and an API key's caller. */
async function seedBusiness(tx: DatabaseTransaction, name: string): Promise<Business> {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const { businessId } = await createBusiness({ db: tx as unknown as Database }, { userId, name, timezone: "America/Regina", businessType: "restaurant", deploymentMode: "cloud" });
  await as(tx, null);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId, businessId, actorType: "operator" }));
  const receptionist = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Visit survey", description: "Asks how a visit went", handle: `visits-${userId.slice(0, 8)}` } });
  await as(tx, null);
  const [main] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
  return { userId, businessId, receptionistId: receptionist.id, defaultReceptionistId: main!.id, caller: { businessId, apiKeyId: randomUUID() } };
}

/**
 * Runs an API call the way a request does: as the worker, which is what the
 * v1 API writes as, with nothing but the caller to say whose business it is.
 */
async function api<T>(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_worker");
  try {
    return await run({ db: tx as unknown as Database });
  } finally {
    await as(tx, null);
  }
}

/** The v1 error an API call ends in, with whatever the call wrote before it undone and the rest of the transaction intact. */
async function refused(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<unknown>): Promise<{ status: number; code: string; message: string; details: PublicApiErrorDetail[] | undefined }> {
  const error = await api(tx, (context) => tx.transaction(async (inner) => { await run({ ...context, db: inner as unknown as Database }); }).then(() => null, (thrown: unknown) => thrown));
  if (!(error instanceof PublicApiError)) throw new Error(`Expected a v1 error, got ${String(error)}`);
  return { status: error.status, code: error.code, message: error.message, details: error.details };
}

/** The names of the audit records about a survey, in alphabetical order: one transaction stamps them all with the same time. */
async function recorded(tx: DatabaseTransaction, business: Business, surveyId: string): Promise<string[]> {
  const rows = await tx.select({ eventType: auditLogs.eventType }).from(auditLogs).where(and(eq(auditLogs.businessId, business.businessId), eq(auditLogs.entityType, "survey"), eq(auditLogs.entityId, surveyId)));
  return rows.map((row) => row.eventType).sort();
}

/** The audit records of one name about a survey, each as who made the change and what the record says. */
async function records(tx: DatabaseTransaction, business: Business, surveyId: string, eventType: string) {
  return await tx.select({ actorUserId: auditLogs.actorUserId, payload: auditLogs.payload }).from(auditLogs)
    .where(and(eq(auditLogs.businessId, business.businessId), eq(auditLogs.entityType, "survey"), eq(auditLogs.entityId, surveyId), eq(auditLogs.eventType, eventType)));
}

/** A draft that can be published, as a request sends one: what a question has no use for is left out. */
function visitDraft(): ApiSurveyDefinitionInput {
  return {
    purpose: "How your visit went, so we can do better",
    opening: "Thanks for taking our short visit survey.",
    audience: "the manager",
    closing: "That's everything. Thank you for your time.",
    closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "We're sorry it fell short. Thank you for telling us." }],
    questions: [
      { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, keypad: true },
      { key: "liked", label: "Liked", ask: "Which of these did you like: the coffee, the food, or the staff?", type: "multiple_choice", choices: [{ key: "coffee", label: "Coffee" }, { key: "food", label: "Food", synonyms: ["pastries"] }, { key: "staff", label: "Staff" }] },
      { key: "follow_up", label: "Follow-up", ask: "May the manager contact you about your answers?", type: "yes_no", role: "follow_up_consent" },
    ],
    max_minutes: 2,
  };
}

/** A survey added through the API from the draft above and published, so it runs. */
async function published(tx: DatabaseTransaction, business: Business, name = "Visit feedback") {
  return await api(tx, async (context) => {
    const created = await createSurveyForApi(context, business.caller, { name, draft: visitDraft() });
    return await publishSurveyForApi(context, business.caller, created.id, { draft_revision: created.draft_revision });
  });
}

describe.skipIf(!client)("changing a survey through the v1 API", () => {
  it("adds a survey with no questions as a draft, and records it under the key", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const created = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Visit feedback" }));
      // Parsing drops what a schema doesn't name, so an equal result means the resource is exactly the published one.
      expect(apiSurveyDetailSchema.parse(created)).toEqual(created);
      expect(created).toMatchObject({ name: "Visit feedback", kind: "survey", status: "draft", question_count: 0, current_version: null, unpublished_changes: false, receptionist_ids: [], repeat_days: 30, archived_at: null, draft_revision: 1, published: null });
      expect(created.draft).toEqual({ purpose: "", opening: "", audience: "", closing: "", closings: [], questions: [], max_minutes: 3 });
      // An empty draft lacks what a publication needs, and says so.
      expect(created.draft_issues).toEqual(expect.arrayContaining([{ path: "purpose", code: "required", limit: null }, { path: "questions", code: "too_few", limit: 1 }]));

      expect(await api(tx, (context) => getSurveyForApi(context, cafe.caller, created.id))).toEqual(created);
      expect(await recorded(tx, cafe, created.id)).toEqual(["api.survey.created", "survey.created"]);
      // The dashboard's own record has no person to name; the API's names the key.
      expect(await records(tx, cafe, created.id, "survey.created")).toEqual([{ actorUserId: null, payload: { name: "Visit feedback" } }]);
      expect(await records(tx, cafe, created.id, "api.survey.created")).toEqual([{ actorUserId: null, payload: { actor: "api_key", apiKeyId: cafe.caller.apiKeyId } }]);
      expect(await tx.select({ createdByUserId: surveys.createdByUserId, draft: surveys.draft }).from(surveys).where(eq(surveys.id, created.id))).toEqual([{ createdByUserId: null, draft: emptySurveyDefinition() }]);
    });
  });

  it("adds a survey from a whole draft, saved as the editor would save it", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const created = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Visit feedback", draft: visitDraft() }));
      expect(apiSurveyDetailSchema.parse(created)).toEqual(created);
      expect(created).toMatchObject({ status: "draft", question_count: 3, current_version: null, draft_revision: 1, draft_issues: [], published: null });
      expect(created.draft).toMatchObject({ purpose: "How your visit went, so we can do better", audience: "the manager", max_minutes: 2, closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "We're sorry it fell short. Thank you for telling us." }] });
      // What the request left out reads back as the API gives it: null or false, and no synonyms.
      expect(created.draft.questions).toEqual([
        { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, choices: null, rotate_choices: false, min: null, max: null, low_label: null, high_label: null, keypad: true, sensitive: false, only_if: null, role: null },
        { key: "liked", label: "Liked", ask: "Which of these did you like: the coffee, the food, or the staff?", type: "multiple_choice", required: false, choices: [{ key: "coffee", label: "Coffee", synonyms: [] }, { key: "food", label: "Food", synonyms: ["pastries"] }, { key: "staff", label: "Staff", synonyms: [] }], rotate_choices: false, min: null, max: null, low_label: null, high_label: null, keypad: false, sensitive: false, only_if: null, role: null },
        { key: "follow_up", label: "Follow-up", ask: "May the manager contact you about your answers?", type: "yes_no", required: false, choices: null, rotate_choices: false, min: null, max: null, low_label: null, high_label: null, keypad: false, sensitive: false, only_if: null, role: "follow_up_consent" },
      ]);
      // A draft that was read can be sent back as it was given.
      const again = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Visit feedback, copied", draft: created.draft }));
      expect(again.draft).toEqual(created.draft);
      // An unfinished draft is saved too, and its issues say what it lacks, in the API's names.
      const unfinished = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Unfinished", draft: { ...visitDraft(), questions: [{ key: "score", label: "Score", ask: "How was it?", type: "rating", low_label: "l".repeat(61) }] } }));
      expect(unfinished.draft_issues).toEqual([{ path: "questions.0.low_label", code: "too_long", limit: 60 }, { path: "closings.0.when.question", code: "unknown_question", limit: null }]);
    });
  });

  it("refuses a draft too long to save, and a survey past the most a business keeps", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const tooLong = { ...visitDraft(), purpose: "x".repeat(SURVEY_DEFINITION_MAX_CHARS) };
      expect(await refused(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Long", draft: tooLong }))).toMatchObject({ status: 400, code: "invalid_request", message: "The survey is too long to save. Remove some questions or choices." });
      const kept = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Visit feedback" }));
      expect(await refused(tx, (context) => updateSurveyForApi(context, cafe.caller, kept.id, { draft: tooLong, draft_revision: 1 }))).toMatchObject({ status: 400, code: "invalid_request", message: "The survey is too long to save. Remove some questions or choices." });

      const put = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Put away" }));
      await api(tx, (context) => changeSurveyForApi(context, cafe.caller, put.id, "archive"));
      await tx.insert(surveys).values(Array.from({ length: MAX_SURVEYS_PER_BUSINESS - 1 }, (_, index) => ({ businessId: cafe.businessId, name: `Survey ${index + 2}`, draft: emptySurveyDefinition() })));
      const full = { status: 409, code: "conflict", message: `A business can keep up to ${MAX_SURVEYS_PER_BUSINESS} surveys. Archive one to add another.` };
      expect(await refused(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "One too many" }))).toMatchObject(full);
      // Bringing an archived survey back takes a place too.
      expect(await refused(tx, (context) => changeSurveyForApi(context, cafe.caller, put.id, "restore"))).toMatchObject(full);
      expect((await api(tx, (context) => listSurveysForApi(context, cafe.caller))).length).toBe(MAX_SURVEYS_PER_BUSINESS);
    });
  });

  it("changes the fields sent, and records the ones that differ", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const created = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Visit feedback" }));
      const update = (input: Parameters<typeof updateSurveyForApi>[3]) => api(tx, (context) => updateSurveyForApi(context, cafe.caller, created.id, input));

      const renamed = await update({ name: "Visits", repeat_days: 7 });
      expect(apiSurveyDetailSchema.parse(renamed)).toEqual(renamed);
      expect(renamed).toMatchObject({ id: created.id, name: "Visits", repeat_days: 7, draft_revision: 1, status: "draft" });
      expect(await recorded(tx, cafe, created.id)).toEqual(["api.survey.created", "api.survey.updated", "survey.created", "survey.updated"]);
      expect(await records(tx, cafe, created.id, "survey.updated")).toEqual([{ actorUserId: null, payload: { name: { from: "Visit feedback", to: "Visits" }, repeatDays: { from: 30, to: 7 } } }]);
      expect(await records(tx, cafe, created.id, "api.survey.updated")).toEqual([{ actorUserId: null, payload: { actor: "api_key", apiKeyId: cafe.caller.apiKeyId, fields: ["name", "repeat_days"] } }]);

      // The values it already has change nothing and record nothing.
      const same = await update({ name: "Visits", repeat_days: 7, draft: renamed.draft, draft_revision: 1, receptionist_ids: [] });
      expect(same).toEqual(renamed);
      expect((await recorded(tx, cafe, created.id)).length).toBe(4);

      // A draft is saved whole at the revision it was read at, and saving it publishes nothing.
      const drafted = await update({ draft: visitDraft(), draft_revision: 1 });
      expect(drafted).toMatchObject({ draft_revision: 2, question_count: 3, draft_issues: [], status: "draft", current_version: null, published: null });
      expect(drafted.draft.questions.map((question) => question.key)).toEqual(["recommend", "liked", "follow_up"]);
      expect(await records(tx, cafe, created.id, "api.survey.updated")).toHaveLength(2);
      expect(await records(tx, cafe, created.id, "api.survey.updated")).toContainEqual({ actorUserId: null, payload: { actor: "api_key", apiKeyId: cafe.caller.apiKeyId, fields: ["draft"] } });

      // The revision read before that save is stale: nothing is overwritten unseen.
      expect(await refused(tx, (context) => updateSurveyForApi(context, cafe.caller, created.id, { name: "Lost", draft: { ...visitDraft(), purpose: "Another purpose" }, draft_revision: 1 }))).toEqual({
        status: 409, code: "conflict", message: "The draft was saved again after the draft_revision sent. Get the survey, and send its draft_revision with the change.", details: undefined,
      });
      expect(await api(tx, (context) => getSurveyForApi(context, cafe.caller, created.id))).toEqual(drafted);

      // Everything at once is one change, recorded once.
      const all = await update({ name: "Visit feedback", repeat_days: 0, draft: { ...visitDraft(), purpose: "Another purpose" }, draft_revision: 2, receptionist_ids: [cafe.receptionistId] });
      expect(all).toMatchObject({ name: "Visit feedback", repeat_days: 0, draft_revision: 3, receptionist_ids: [cafe.receptionistId], draft: { purpose: "Another purpose" } });
      expect(await records(tx, cafe, created.id, "api.survey.updated")).toContainEqual({ actorUserId: null, payload: { actor: "api_key", apiKeyId: cafe.caller.apiKeyId, fields: ["name", "repeat_days", "draft", "receptionist_ids"] } });

      expect(await refused(tx, (context) => updateSurveyForApi(context, cafe.caller, created.id, {}))).toMatchObject({ status: 400, code: "invalid_request", message: "Send at least one field to update." });
    });
  });

  it("gives a survey its receptionists by the dashboard's rules", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const bakery = await seedBusiness(tx, "Main Street Bakery");
      const visits = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Visit feedback" }));
      const events = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Event feedback" }));
      const place = (surveyId: string, receptionistIds: string[]) => (context: { db: Database }) => updateSurveyForApi(context, cafe.caller, surveyId, { receptionist_ids: receptionistIds });

      // An id in capitals is the same receptionist.
      expect(await api(tx, place(visits.id, [cafe.receptionistId.toUpperCase()]))).toMatchObject({ receptionist_ids: [cafe.receptionistId] });
      expect(await recorded(tx, cafe, visits.id)).toEqual(["api.survey.created", "api.survey.updated", "survey.created", "survey.receptionists_changed"]);
      expect(await records(tx, cafe, visits.id, "api.survey.updated")).toEqual([{ actorUserId: null, payload: { actor: "api_key", apiKeyId: cafe.caller.apiKeyId, fields: ["receptionist_ids"] } }]);

      expect(await refused(tx, place(events.id, [cafe.receptionistId]))).toMatchObject({ status: 409, code: "conflict", message: "A receptionist runs one survey at a time. Take it off its other survey first." });
      expect(await refused(tx, place(events.id, [cafe.defaultReceptionistId]))).toMatchObject({ status: 409, code: "conflict", message: "The default receptionist answers the business's own calls, so it can't run a survey. Add a receptionist for the survey." });
      expect(await refused(tx, place(events.id, [randomUUID()]))).toMatchObject({ status: 404, code: "not_found", message: "A receptionist was not found, or is archived." });
      // Another business's receptionist is not one of this business's.
      expect(await refused(tx, place(events.id, [bakery.receptionistId]))).toMatchObject({ status: 404, code: "not_found" });
      expect(await tx.select({ id: surveyPlacements.id }).from(surveyPlacements).where(eq(surveyPlacements.surveyId, events.id))).toEqual([]);

      // An empty list takes the survey off every receptionist, which frees them for another survey.
      expect(await api(tx, place(visits.id, []))).toMatchObject({ receptionist_ids: [] });
      expect(await api(tx, place(events.id, [cafe.receptionistId]))).toMatchObject({ receptionist_ids: [cafe.receptionistId] });
    });
  });

  it("publishes the draft at the revision sent, and says what an unfinished draft lacks", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const created = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Visit feedback", draft: { ...visitDraft(), purpose: "", questions: [{ key: "score", label: "Score", ask: "How was it?", type: "rating", low_label: "l".repeat(61) }] } }));
      const publish = (draftRevision: number) => (context: { db: Database }) => publishSurveyForApi(context, cafe.caller, created.id, { draft_revision: draftRevision });

      // Each thing the draft lacks is a detail, where the survey's draft_issues put it and in their order.
      expect(await refused(tx, publish(1))).toEqual({
        status: 409,
        code: "conflict",
        message: "The draft can't be published yet. The details name each thing it lacks, as the survey's draft_issues do.",
        details: [
          { path: "purpose", code: "required", message: "Required." },
          { path: "questions.0.low_label", code: "too_long", message: "Too long: up to 60 characters." },
          { path: "closings.0.when.question", code: "unknown_question", message: "Names a question the survey doesn't have." },
        ],
      });
      expect(await tx.select({ id: surveyVersions.id }).from(surveyVersions).where(eq(surveyVersions.surveyId, created.id))).toEqual([]);

      const drafted = await api(tx, (context) => updateSurveyForApi(context, cafe.caller, created.id, { draft: visitDraft(), draft_revision: 1 }));
      expect(drafted).toMatchObject({ draft_revision: 2, draft_issues: [] });
      // The revision read before the draft was saved again is not the draft to publish.
      expect(await refused(tx, publish(1))).toMatchObject({ status: 409, code: "conflict", message: "The draft was saved again after the draft_revision sent. Get the survey, and send its draft_revision with the change." });

      const first = await api(tx, publish(2));
      expect(apiSurveyDetailSchema.parse(first)).toEqual(first);
      expect(first).toMatchObject({ status: "active", unpublished_changes: false, current_version: { version: 1 }, draft_revision: 2 });
      expect(first.published).toEqual(first.draft);
      const [version] = await tx.select({ id: surveyVersions.id, version: surveyVersions.version, publishedByUserId: surveyVersions.publishedByUserId }).from(surveyVersions).where(eq(surveyVersions.surveyId, created.id));
      expect(version).toEqual({ id: first.current_version!.id, version: 1, publishedByUserId: null });
      expect(await records(tx, cafe, created.id, "survey.published")).toEqual([{ actorUserId: null, payload: { version: 1, versionId: version!.id, questions: 3 } }]);
      expect(await records(tx, cafe, created.id, "api.survey.published")).toEqual([{ actorUserId: null, payload: { actor: "api_key", apiKeyId: cafe.caller.apiKeyId, version: 1, versionId: version!.id } }]);
      // Conversations learn of the new version the way they do from the dashboard.
      const refreshes = await tx.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, cafe.businessId), eq(outboxMessages.topic, "snapshot.refresh"), eq(outboxMessages.aggregateType, "survey"), eq(outboxMessages.aggregateId, created.id)));
      expect(refreshes).toEqual([{ payload: { businessId: cafe.businessId, reason: "survey_published" } }]);

      // Publishing what already runs changes nothing and records nothing.
      expect(await api(tx, publish(2))).toEqual(first);
      expect(await records(tx, cafe, created.id, "api.survey.published")).toHaveLength(1);

      // An edit is a draft until it is published, and then the next version.
      const edited = await api(tx, (context) => updateSurveyForApi(context, cafe.caller, created.id, { draft: { ...visitDraft(), closing: "Thank you. Goodbye." }, draft_revision: 2 }));
      expect(edited).toMatchObject({ draft_revision: 3, unpublished_changes: true, current_version: { version: 1 }, published: { closing: "That's everything. Thank you for your time." } });
      const second = await api(tx, publish(3));
      expect(second).toMatchObject({ status: "active", unpublished_changes: false, current_version: { version: 2 }, published: { closing: "Thank you. Goodbye." } });
      expect(await records(tx, cafe, created.id, "api.survey.published")).toHaveLength(2);
    });
  });

  // A call's voice model gets the whole script in its instructions, which hold only so much (surveys/surveyCallLength.ts).
  it("refuses to publish a survey whose script is too long for a call, in the dashboard's words", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      // Twenty questions of 300 kana with five choices of 30: inside every field's limit, and a token a character.
      const long: ApiSurveyDefinitionInput = {
        ...visitDraft(),
        closings: [],
        questions: Array.from({ length: 20 }, (_, index) => ({
          key: `q${index}`, label: `Q${index}`, ask: "あ".repeat(300), type: "single_choice" as const,
          choices: ["あ", "い", "う", "え", "お"].map((letter, choice) => ({ key: `c${choice}`, label: letter.repeat(30) })),
        })),
      };
      const created = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Long survey", draft: long }));
      expect(created.draft_issues).toEqual([]);
      expect(await refused(tx, (context) => publishSurveyForApi(context, cafe.caller, created.id, { draft_revision: 1 }))).toEqual({
        status: 409, code: "conflict", message: "The survey is too long for a call. Shorten its questions and choices, or remove some.", details: undefined,
      });
      expect(await api(tx, (context) => getSurveyForApi(context, cafe.caller, created.id))).toMatchObject({ status: "draft", current_version: null });
    });
  });

  it("pauses, resumes, archives and restores a survey, and a repeat changes and records nothing", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const draft = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Still a draft" }));
      const not = { status: 409, code: "conflict", message: "Publish the survey before it can run." };
      expect(await refused(tx, (context) => changeSurveyForApi(context, cafe.caller, draft.id, "pause"))).toMatchObject(not);
      expect(await refused(tx, (context) => changeSurveyForApi(context, cafe.caller, draft.id, "resume"))).toMatchObject(not);

      const survey = await published(tx, cafe);
      await api(tx, (context) => updateSurveyForApi(context, cafe.caller, survey.id, { receptionist_ids: [cafe.receptionistId] }));
      const change = (action: Parameters<typeof changeSurveyForApi>[3]) => api(tx, (context) => changeSurveyForApi(context, cafe.caller, survey.id, action));
      const actions = async () => (await recorded(tx, cafe, survey.id)).filter((eventType) => /paused|resumed|archived|restored/.test(eventType));

      // Resuming a survey that runs is already done.
      expect(await change("resume")).toMatchObject({ status: "active" });
      expect(await actions()).toEqual([]);

      const paused = await change("pause");
      expect(apiSurveyDetailSchema.parse(paused)).toEqual(paused);
      expect(paused).toMatchObject({ status: "paused", receptionist_ids: [cafe.receptionistId], current_version: { version: 1 } });
      expect(await change("pause")).toEqual(paused);
      expect(await actions()).toEqual(["api.survey.paused", "survey.paused"]);
      expect(await records(tx, cafe, survey.id, "api.survey.paused")).toEqual([{ actorUserId: null, payload: { actor: "api_key", apiKeyId: cafe.caller.apiKeyId } }]);

      expect(await change("resume")).toMatchObject({ status: "active" });
      expect(await actions()).toEqual(["api.survey.paused", "api.survey.resumed", "survey.paused", "survey.resumed"]);

      // Archived, it leaves the list and frees its receptionists, and keeps its version.
      const archived = await change("archive");
      expect(archived).toMatchObject({ status: "archived", receptionist_ids: [], current_version: { version: 1 } });
      expect(archived.archived_at).not.toBeNull();
      expect(await change("archive")).toEqual(archived);
      expect((await api(tx, (context) => listSurveysForApi(context, cafe.caller))).map((row) => row.id)).toEqual([draft.id]);
      expect((await api(tx, (context) => listSurveysForApi(context, cafe.caller, { archived: true }))).map((row) => row.id)).toEqual([survey.id]);
      expect(await actions()).toEqual(["api.survey.archived", "api.survey.paused", "api.survey.resumed", "survey.archived", "survey.paused", "survey.resumed"]);

      // Nothing but a restore changes an archived survey.
      const put = { status: 409, code: "conflict", message: "This survey is archived. Restore it to change it." };
      expect(await refused(tx, (context) => updateSurveyForApi(context, cafe.caller, survey.id, { name: "Renamed" }))).toMatchObject(put);
      expect(await refused(tx, (context) => publishSurveyForApi(context, cafe.caller, survey.id, { draft_revision: survey.draft_revision }))).toMatchObject(put);
      expect(await refused(tx, (context) => changeSurveyForApi(context, cafe.caller, survey.id, "pause"))).toMatchObject(put);
      expect(await refused(tx, (context) => changeSurveyForApi(context, cafe.caller, survey.id, "resume"))).toMatchObject(put);

      // It comes back paused and with no receptionists, for its owner to place and resume.
      const restored = await change("restore");
      expect(restored).toMatchObject({ status: "paused", archived_at: null, receptionist_ids: [], current_version: { version: 1 } });
      expect(await change("restore")).toEqual(restored);
      expect(await actions()).toEqual(["api.survey.archived", "api.survey.paused", "api.survey.restored", "api.survey.resumed", "survey.archived", "survey.paused", "survey.restored", "survey.resumed"]);

      // A survey that was never published comes back as the draft it was.
      await api(tx, (context) => changeSurveyForApi(context, cafe.caller, draft.id, "archive"));
      expect(await api(tx, (context) => changeSurveyForApi(context, cafe.caller, draft.id, "restore"))).toMatchObject({ status: "draft", archived_at: null });
    });
  });

  it("deletes a survey that was never published, and only such a one", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const draft = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Never asked" }));
      const survey = await published(tx, cafe);

      await api(tx, (context) => deleteSurveyForApi(context, cafe.caller, draft.id));
      expect(await tx.select({ id: surveys.id }).from(surveys).where(eq(surveys.id, draft.id))).toEqual([]);
      expect(await refused(tx, (context) => getSurveyForApi(context, cafe.caller, draft.id))).toMatchObject({ status: 404, code: "not_found" });
      expect(await recorded(tx, cafe, draft.id)).toEqual(["api.survey.created", "api.survey.deleted", "survey.created", "survey.deleted"]);
      expect(await records(tx, cafe, draft.id, "api.survey.deleted")).toEqual([{ actorUserId: null, payload: { actor: "api_key", apiKeyId: cafe.caller.apiKeyId, name: "Never asked" } }]);
      // Deleting it again finds nothing, as any request for it does.
      expect(await refused(tx, (context) => deleteSurveyForApi(context, cafe.caller, draft.id))).toMatchObject({ status: 404, code: "not_found", message: "Survey not found." });

      // A published survey is archived instead, so its responses are kept: also once it is archived.
      const kept = { status: 409, code: "conflict", message: "A published survey is archived, not deleted, so its responses are kept." };
      expect(await refused(tx, (context) => deleteSurveyForApi(context, cafe.caller, survey.id))).toMatchObject(kept);
      await api(tx, (context) => changeSurveyForApi(context, cafe.caller, survey.id, "archive"));
      expect(await refused(tx, (context) => deleteSurveyForApi(context, cafe.caller, survey.id))).toMatchObject(kept);
      expect(await recorded(tx, cafe, survey.id)).not.toContain("api.survey.deleted");
      // An archived draft can still be deleted.
      const put = await api(tx, (context) => createSurveyForApi(context, cafe.caller, { name: "Put away" }));
      await api(tx, (context) => changeSurveyForApi(context, cafe.caller, put.id, "archive"));
      await api(tx, (context) => deleteSurveyForApi(context, cafe.caller, put.id));
      expect(await tx.select({ id: surveys.id }).from(surveys).where(eq(surveys.id, put.id))).toEqual([]);
    });
  });

  it("keeps a key to its own business's surveys", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedBusiness(tx, "Kitsilano Coffee");
      const bakery = await seedBusiness(tx, "Main Street Bakery");
      const theirs = await published(tx, bakery, "Bakery feedback");
      const missing = { status: 404, code: "not_found", message: "Survey not found." };

      expect(await refused(tx, (context) => updateSurveyForApi(context, cafe.caller, theirs.id, { name: "Taken" }))).toMatchObject(missing);
      expect(await refused(tx, (context) => publishSurveyForApi(context, cafe.caller, theirs.id, { draft_revision: theirs.draft_revision }))).toMatchObject(missing);
      for (const action of ["pause", "resume", "archive", "restore"] as const) expect(await refused(tx, (context) => changeSurveyForApi(context, cafe.caller, theirs.id, action)), action).toMatchObject(missing);
      expect(await refused(tx, (context) => deleteSurveyForApi(context, cafe.caller, theirs.id))).toMatchObject(missing);
      // The same for a survey nobody has.
      expect(await refused(tx, (context) => updateSurveyForApi(context, cafe.caller, randomUUID(), { name: "Nobody's" }))).toMatchObject(missing);
      expect(await refused(tx, (context) => changeSurveyForApi(context, cafe.caller, randomUUID(), "archive"))).toMatchObject(missing);

      expect(await api(tx, (context) => getSurveyForApi(context, bakery.caller, theirs.id))).toEqual(theirs);
      expect(await recorded(tx, bakery, theirs.id)).toEqual(["api.survey.created", "api.survey.published", "survey.created", "survey.published"]);
      // Nothing about a survey was recorded for the business that asked.
      expect(await tx.select({ id: auditLogs.id }).from(auditLogs).where(and(eq(auditLogs.businessId, cafe.businessId), eq(auditLogs.entityType, "survey")))).toEqual([]);
    });
  });
});
