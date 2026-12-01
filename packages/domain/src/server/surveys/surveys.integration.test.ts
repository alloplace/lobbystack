import { randomUUID } from "node:crypto";

import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  auditLogs,
  billingAccounts,
  businessContextSnapshots,
  businessMemberships,
  businesses,
  calls,
  contacts,
  conversations,
  createDatabaseClient,
  outboxMessages,
  receptionistProfiles,
  rlsContextStatement,
  surveyPlacements,
  surveyResponses,
  surveyVersions,
  surveys,
  users,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { emptySurveyDefinition, MAX_SURVEYS_PER_BUSINESS, SURVEY_DEFINITION_FORMAT, validateSurveyDefinition, type BusinessContextSnapshot, type SurveyDefinition } from "@lobbystack/shared";

import { snapshotForReceptionist } from "../../snapshot";
import { deleteBusiness } from "../businessDeletion";
import { loadLatestBusinessSnapshot, refreshBusinessSnapshot } from "../knowledge";
import { archiveReceptionistInTransaction, createReceptionistInTransaction, makeDefaultReceptionistInTransaction, restoreReceptionistInTransaction, setReceptionistStatusInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { startSurveyResponse } from "./surveyResponses";
import { loadSnapshotSurveys } from "./surveySnapshot";
import {
  archiveSurveyInTransaction,
  createSurveyInTransaction,
  deleteSurveyInTransaction,
  getSurveyInTransaction,
  listSurveysInTransaction,
  publishSurveyInTransaction,
  restoreSurveyInTransaction,
  setSurveyStatusInTransaction,
  updateSurveyInTransaction,
} from "./surveys";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Survey integration tests require a dedicated local test database.");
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

/** Acts as a user in the dashboard: the app role under the business's row level security. */
async function asOwner(tx: DatabaseTransaction, input: { userId: string; businessId: string }) {
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId: input.userId, businessId: input.businessId, actorType: "operator" }));
}

/** Runs a step that should fail in a savepoint, so the transaction goes on after it. */
async function failure(tx: DatabaseTransaction, run: (inner: DatabaseTransaction) => Promise<unknown>): Promise<unknown> {
  return await tx.transaction(async (inner) => { await run(inner); }).then(() => null, (error: unknown) => error);
}

/**
 * A Pro café: the front desk, its default receptionist, and two more, one
 * for its visit survey and one for its events.
 */
async function seedCafe(tx: DatabaseTransaction, name = "Kitsilano Coffee") {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const context = { db: tx as unknown as Database };
  const { businessId } = await createBusiness(context, { userId, name, timezone: "America/Vancouver", businessType: "restaurant", deploymentMode: "cloud" });
  await as(tx, null);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  const [main] = await tx.select({ id: receptionistProfiles.id }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true)));
  await asOwner(tx, { userId, businessId });
  const visits = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Visit survey", description: "Asks how a visit went", handle: "visits" } });
  const events = await createReceptionistInTransaction(tx, { businessId, actorUserId: userId, receptionist: { name: "Events", description: "Asks about our events", handle: "events" } });
  await as(tx, null);
  return { context, name, userId, businessId, mainId: main!.id, visitsId: visits.id, eventsId: events.id };
}

type Cafe = Awaited<ReturnType<typeof seedCafe>>;

/** Runs a dashboard step as the café's owner, then hands the connection back to the migrator. */
async function owner<T>(tx: DatabaseTransaction, cafe: Cafe, run: (actor: { businessId: string; actorUserId: string }) => Promise<T>): Promise<T> {
  await asOwner(tx, { userId: cafe.userId, businessId: cafe.businessId });
  try {
    return await run({ businessId: cafe.businessId, actorUserId: cafe.userId });
  } finally {
    await as(tx, null);
  }
}

/** A dashboard step the owner is refused: the error it ends in, with the rest of the transaction intact. */
async function refused(tx: DatabaseTransaction, cafe: Cafe, run: (inner: DatabaseTransaction, actor: { businessId: string; actorUserId: string }) => Promise<unknown>): Promise<unknown> {
  return await owner(tx, cafe, (actor) => failure(tx, (inner) => run(inner, actor)));
}

/** A visit survey that lacks nothing: a score every caller is asked for, and why. */
function visitDraft(): SurveyDefinition {
  return {
    format: SURVEY_DEFINITION_FORMAT,
    purpose: "How your visit went, so we can do better",
    opening: "Thanks for taking our short visit survey.",
    audience: "the café's manager",
    closing: "That's everything. Thank you for your time.",
    closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "I'm sorry we fell short. The manager reads every answer." }],
    maxMinutes: 2,
    questions: [
      { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, keypad: true },
      { key: "why", label: "Why", ask: "What is the main reason for your score?", type: "text", required: false },
    ],
  };
}

/** The same survey with one more question, as an edit after it was published. */
function longerDraft(): SurveyDefinition {
  const draft = visitDraft();
  return { ...draft, questions: [...draft.questions, { key: "first_visit", label: "First visit", ask: "Was this your first visit?", type: "yes_no", required: false }] };
}

/** A survey added and published by the owner, running as version 1. */
async function publishedSurvey(tx: DatabaseTransaction, cafe: Cafe, name = "Visit feedback") {
  return await owner(tx, cafe, async (actor) => {
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name, draft: visitDraft() } });
    return await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
  });
}

/** The reasons of the snapshot refreshes queued for a survey, in alphabetical order: one transaction stamps them all with the same time. */
async function refreshes(tx: DatabaseTransaction, cafe: Cafe, surveyId: string): Promise<string[]> {
  const rows = await tx.select({ payload: outboxMessages.payload }).from(outboxMessages)
    .where(and(eq(outboxMessages.businessId, cafe.businessId), eq(outboxMessages.topic, "snapshot.refresh"), eq(outboxMessages.aggregateType, "survey"), eq(outboxMessages.aggregateId, surveyId)));
  return rows.map((row) => String((row.payload as { reason?: unknown }).reason)).sort();
}

async function audits(tx: DatabaseTransaction, cafe: Cafe, eventType: string) {
  return await tx.select({ actorUserId: auditLogs.actorUserId, entityType: auditLogs.entityType, entityId: auditLogs.entityId, payload: auditLogs.payload }).from(auditLogs)
    .where(and(eq(auditLogs.businessId, cafe.businessId), eq(auditLogs.eventType, eventType)));
}

describe.skipIf(!testUrl)("surveys, against PostgreSQL under RLS", () => {
  it("adds a survey as an empty draft, records who did, and lists it", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit feedback" } }));
      expect(survey).toMatchObject({ name: "Visit feedback", kind: "survey", status: "draft", questionCount: 0, currentVersion: null, unpublishedChanges: false, receptionistIds: [], repeatDays: 30, archivedAt: null, draft: emptySurveyDefinition(), draftRevision: 1, published: null });
      expect(survey.draftIssues).toEqual(expect.arrayContaining([{ path: "opening", code: "required" }, { path: "questions", code: "too_few", limit: 1 }]));
      expect(await audits(tx, cafe, "survey.created")).toEqual([{ actorUserId: cafe.userId, entityType: "survey", entityId: survey.id, payload: { name: "Visit feedback" } }]);
      expect(await owner(tx, cafe, ({ businessId }) => getSurveyInTransaction(tx, { businessId, surveyId: survey.id }))).toEqual(survey);
      const { draft: _draft, draftRevision: _revision, draftIssues: _issues, published: _published, ...summary } = survey;
      expect(await owner(tx, cafe, ({ businessId }) => listSurveysInTransaction(tx, { businessId }))).toEqual([summary]);
      expect(await owner(tx, cafe, ({ businessId }) => listSurveysInTransaction(tx, { businessId, view: "archived" }))).toEqual([]);
      // Nothing runs yet, so no conversation needs to hear of it.
      expect(await refreshes(tx, cafe, survey.id)).toEqual([]);
    });
  });

  it("starts from a first draft when given one, and says what it still lacks", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const draft = { ...visitDraft(), closing: "" };
      const survey = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit feedback", draft } }));
      expect(survey).toMatchObject({ status: "draft", questionCount: 2, draft, draftRevision: 1, draftIssues: [{ path: "closing", code: "required" }] });
    });
  });

  it("saves the draft at the revision the editor read, and refuses an edit made on an older one", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const created = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit feedback" } }));
      const saved = await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: created.id, patch: { draft: { definition: visitDraft(), revision: 1 } } }));
      expect(saved).toMatchObject({ draft: visitDraft(), draftRevision: 2, draftIssues: [], questionCount: 2, status: "draft", unpublishedChanges: false });

      // A second editor still on revision 1 would overwrite that edit unseen.
      const stale = await refused(tx, cafe, (inner, actor) => updateSurveyInTransaction(inner, { ...actor, surveyId: created.id, patch: { draft: { definition: emptySurveyDefinition(), revision: 1 } } }));
      expect(stale).toMatchObject({ status: 409, code: "survey_draft_conflict" });

      // Saving what is already saved is not an edit.
      const again = await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: created.id, patch: { draft: { definition: visitDraft(), revision: 2 } } }));
      expect(again).toMatchObject({ draftRevision: 2 });
      expect(again.updatedAt).toEqual(saved.updatedAt);

      // A draft is nobody's news: no audit row per save, and no conversation runs it.
      expect(await audits(tx, cafe, "survey.updated")).toEqual([]);
      expect(await refreshes(tx, cafe, created.id)).toEqual([]);
    });
  });

  it("renames a survey and changes its repeat window, recording what changed", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const created = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit feedback" } }));
      const changed = await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: created.id, patch: { name: "Winter visits", repeatDays: 0 } }));
      expect(changed).toMatchObject({ name: "Winter visits", repeatDays: 0, draftRevision: 1 });
      expect(await audits(tx, cafe, "survey.updated")).toEqual([{ actorUserId: cafe.userId, entityType: "survey", entityId: created.id, payload: { name: { from: "Visit feedback", to: "Winter visits" }, repeatDays: { from: 30, to: 0 } } }]);
      // The same values again change nothing and record nothing.
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: created.id, patch: { name: "Winter visits", repeatDays: 0 } }));
      expect(await audits(tx, cafe, "survey.updated")).toHaveLength(1);
    });
  });

  it("refuses to publish a draft that lacks something, or one its owner wasn't looking at", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const created = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit feedback" } }));
      expect(await refused(tx, cafe, (inner, actor) => publishSurveyInTransaction(inner, { ...actor, surveyId: created.id, draftRevision: 1 }))).toMatchObject({ status: 422, code: "survey_incomplete" });
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: created.id, patch: { draft: { definition: visitDraft(), revision: 1 } } }));
      expect(await refused(tx, cafe, (inner, actor) => publishSurveyInTransaction(inner, { ...actor, surveyId: created.id, draftRevision: 1 }))).toMatchObject({ status: 409, code: "survey_draft_conflict" });
      expect(await tx.select({ id: surveyVersions.id }).from(surveyVersions).where(eq(surveyVersions.surveyId, created.id))).toEqual([]);
      expect(await owner(tx, cafe, ({ businessId }) => getSurveyInTransaction(tx, { businessId, surveyId: created.id }))).toMatchObject({ status: "draft", currentVersion: null });
    });
  });

  // A call's voice model gets the whole script in its instructions, which hold 16,384 tokens (surveyCallLength.ts).
  it("refuses to publish a survey whose script is too long for a call, and keeps its draft", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      // Twenty questions of 300 kana with five choices of 30: inside every field's limit, and a token a character.
      const kana = ["あ", "い", "う", "え", "お"];
      const long: SurveyDefinition = {
        ...visitDraft(),
        closings: [],
        questions: Array.from({ length: 20 }, (_, index) => ({
          key: `q${index}`, label: `Q${index}`, ask: "あ".repeat(300), type: "single_choice" as const, required: false,
          choices: kana.map((letter, choice) => ({ key: `c${choice}`, label: letter.repeat(30), synonyms: [] })),
        })),
      };
      expect(validateSurveyDefinition(long)).toEqual([]);
      const created = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Long survey", draft: long } }));
      expect(created.draftIssues).toEqual([]);
      expect(await refused(tx, cafe, (inner, actor) => publishSurveyInTransaction(inner, { ...actor, surveyId: created.id, draftRevision: created.draftRevision }))).toMatchObject({ status: 422, code: "survey_too_long_for_calls" });
      expect(await tx.select({ id: surveyVersions.id }).from(surveyVersions).where(eq(surveyVersions.surveyId, created.id))).toEqual([]);
      expect(await owner(tx, cafe, ({ businessId }) => getSurveyInTransaction(tx, { businessId, surveyId: created.id }))).toMatchObject({ status: "draft", currentVersion: null, draft: long });
      // Shortened, the same survey is published.
      const shorter = { ...long, questions: long.questions.slice(0, 10) };
      const saved = await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: created.id, patch: { draft: { definition: shorter, revision: created.draftRevision } } }));
      expect(await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: saved.draftRevision }))).toMatchObject({ status: "active", currentVersion: { version: 1 } });
    });
  });

  it("publishes the draft as version 1 and starts the survey, and tells conversations", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      expect(survey).toMatchObject({ status: "active", unpublishedChanges: false, draftRevision: 1, draft: visitDraft(), published: visitDraft(), currentVersion: { version: 1 } });
      const versions = await tx.select().from(surveyVersions).where(eq(surveyVersions.surveyId, survey.id));
      expect(versions).toHaveLength(1);
      expect(versions[0]).toMatchObject({ id: survey.currentVersion!.id, businessId: cafe.businessId, version: 1, definition: visitDraft(), publishedByUserId: cafe.userId });
      expect(survey.currentVersion!.publishedAt).toEqual(versions[0]!.createdAt);
      expect(await audits(tx, cafe, "survey.published")).toEqual([{ actorUserId: cafe.userId, entityType: "survey", entityId: survey.id, payload: { version: 1, versionId: survey.currentVersion!.id, questions: 2 } }]);
      expect(await refreshes(tx, cafe, survey.id)).toEqual(["survey_published"]);
    });
  });

  it("keeps running the published version while the draft is edited, until it is published again", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const first = await publishedSurvey(tx, cafe);

      // Publishing what already runs makes no new version.
      const same = await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: first.id, draftRevision: 1 }));
      expect(same.currentVersion).toEqual(first.currentVersion);
      expect(await refreshes(tx, cafe, first.id)).toEqual(["survey_published"]);

      const edited = await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: first.id, patch: { draft: { definition: longerDraft(), revision: 1 } } }));
      // The editor still reads what conversations run, beside the draft.
      expect(edited).toMatchObject({ status: "active", unpublishedChanges: true, draftRevision: 2, questionCount: 3, currentVersion: first.currentVersion, draft: longerDraft(), published: visitDraft() });
      expect(await owner(tx, cafe, ({ businessId }) => listSurveysInTransaction(tx, { businessId }))).toMatchObject([{ id: first.id, unpublishedChanges: true, questionCount: 3 }]);
      // The edit reached no conversation.
      expect(await refreshes(tx, cafe, first.id)).toEqual(["survey_published"]);

      const second = await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: first.id, draftRevision: 2 }));
      expect(second).toMatchObject({ status: "active", unpublishedChanges: false, draftRevision: 2, currentVersion: { version: 2 }, published: longerDraft() });
      expect(second.currentVersion!.id).not.toBe(first.currentVersion!.id);
      const versions = await tx.select({ id: surveyVersions.id, version: surveyVersions.version, definition: surveyVersions.definition }).from(surveyVersions).where(eq(surveyVersions.surveyId, first.id)).orderBy(asc(surveyVersions.version));
      // Version 1 is as it was published: the responses that answered it keep their questions.
      expect(versions).toEqual([{ id: first.currentVersion!.id, version: 1, definition: visitDraft() }, { id: second.currentVersion!.id, version: 2, definition: longerDraft() }]);
      expect(await refreshes(tx, cafe, first.id)).toEqual(["survey_published", "survey_published"]);

      // Going back to the first wording is a third version, not the first one again.
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: first.id, patch: { draft: { definition: visitDraft(), revision: 2 } } }));
      const third = await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: first.id, draftRevision: 3 }));
      expect(third.currentVersion).toMatchObject({ version: 3 });
    });
  });

  it("pauses and resumes a published survey, and refuses to run one that was never published", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const draft = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Events" } }));
      expect(await refused(tx, cafe, (inner, actor) => setSurveyStatusInTransaction(inner, { ...actor, surveyId: draft.id, status: "active" }))).toMatchObject({ status: 409, code: "survey_not_published" });
      // The database refuses it too, whoever asks.
      expect(await failure(tx, (inner) => inner.update(surveys).set({ status: "active" }).where(eq(surveys.id, draft.id)))).toMatchObject({ cause: { constraint: "surveys_running_has_version" } });

      const survey = await publishedSurvey(tx, cafe);
      const paused = await owner(tx, cafe, (actor) => setSurveyStatusInTransaction(tx, { ...actor, surveyId: survey.id, status: "paused" }));
      expect(paused).toMatchObject({ status: "paused", currentVersion: survey.currentVersion });
      // Pausing a paused survey is not news.
      await owner(tx, cafe, (actor) => setSurveyStatusInTransaction(tx, { ...actor, surveyId: survey.id, status: "paused" }));
      expect(await audits(tx, cafe, "survey.paused")).toHaveLength(1);

      // A paused survey can be edited and published, and stays paused.
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { draft: { definition: longerDraft(), revision: 1 } } }));
      expect(await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: survey.id, draftRevision: 2 }))).toMatchObject({ status: "paused", currentVersion: { version: 2 } });

      const resumed = await owner(tx, cafe, (actor) => setSurveyStatusInTransaction(tx, { ...actor, surveyId: survey.id, status: "active" }));
      expect(resumed).toMatchObject({ status: "active", currentVersion: { version: 2 } });
      expect(await audits(tx, cafe, "survey.resumed")).toHaveLength(1);
      // Told when it started, stopped and started again; the publication while paused waited for the resume.
      expect(await refreshes(tx, cafe, survey.id)).toEqual(["survey_active", "survey_paused", "survey_published"]);
    });
  });

  it("gives a survey its receptionists: the business's own, one survey each, never the default one", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const visits = await publishedSurvey(tx, cafe);
      const placed = await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: visits.id, patch: { receptionistIds: [cafe.visitsId] } }));
      expect(placed.receptionistIds).toEqual([cafe.visitsId]);
      expect(await tx.select({ receptionistId: surveyPlacements.receptionistId, mode: surveyPlacements.mode, createdByUserId: surveyPlacements.createdByUserId }).from(surveyPlacements).where(eq(surveyPlacements.surveyId, visits.id)))
        .toEqual([{ receptionistId: cafe.visitsId, mode: "conversation", createdByUserId: cafe.userId }]);
      expect(await audits(tx, cafe, "survey.receptionists_changed")).toEqual([{ actorUserId: cafe.userId, entityType: "survey", entityId: visits.id, payload: { added: [cafe.visitsId], removed: [] } }]);
      // The survey runs, so its receptionist's next conversation must be it.
      expect(await refreshes(tx, cafe, visits.id)).toEqual(["survey_published", "survey_receptionists_changed"]);

      // The front desk answers the business's own calls.
      expect(await refused(tx, cafe, (inner, actor) => updateSurveyInTransaction(inner, { ...actor, surveyId: visits.id, patch: { receptionistIds: [cafe.visitsId, cafe.mainId] } }))).toMatchObject({ status: 409, code: "default_receptionist" });
      expect(await refused(tx, cafe, (inner, actor) => updateSurveyInTransaction(inner, { ...actor, surveyId: visits.id, patch: { receptionistIds: [randomUUID()] } }))).toMatchObject({ status: 404, code: "receptionist_not_found" });

      // A second survey can't take a receptionist that runs the first.
      const events = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Events" } }));
      expect(await refused(tx, cafe, (inner, actor) => updateSurveyInTransaction(inner, { ...actor, surveyId: events.id, patch: { receptionistIds: [cafe.eventsId, cafe.visitsId] } }))).toMatchObject({ status: 409, code: "receptionist_has_survey" });
      expect(await failure(tx, (inner) => inner.insert(surveyPlacements).values({ businessId: cafe.businessId, surveyId: events.id, receptionistId: cafe.visitsId }))).toMatchObject({ cause: { constraint: "survey_placements_receptionist_unique" } });
      expect(await owner(tx, cafe, ({ businessId }) => getSurveyInTransaction(tx, { businessId, surveyId: events.id }))).toMatchObject({ receptionistIds: [] });

      // Swapping one for the other names both in one record, and a draft's receptionists are nobody's news.
      const swapped = await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: visits.id, patch: { receptionistIds: [cafe.eventsId] } }));
      expect(swapped.receptionistIds).toEqual([cafe.eventsId]);
      expect((await audits(tx, cafe, "survey.receptionists_changed")).map((row) => row.payload)).toContainEqual({ added: [cafe.eventsId], removed: [cafe.visitsId] });
      const taken = await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: events.id, patch: { receptionistIds: [cafe.visitsId] } }));
      expect(taken.receptionistIds).toEqual([cafe.visitsId]);
      expect(await refreshes(tx, cafe, events.id)).toEqual([]);

      // The same list again changes nothing.
      const before = (await audits(tx, cafe, "survey.receptionists_changed")).length;
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: visits.id, patch: { receptionistIds: [cafe.eventsId] } }));
      expect(await audits(tx, cafe, "survey.receptionists_changed")).toHaveLength(before);
    });
  });

  it("leaves an archived receptionist off a survey's list and refuses to add one, and has it back when it is restored", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [cafe.visitsId, cafe.eventsId] } }));
      await owner(tx, cafe, (actor) => archiveReceptionistInTransaction(tx, { ...actor, receptionistId: cafe.eventsId }));
      expect(await owner(tx, cafe, ({ businessId }) => getSurveyInTransaction(tx, { businessId, surveyId: survey.id }))).toMatchObject({ receptionistIds: [cafe.visitsId] });

      const other = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Events" } }));
      expect(await refused(tx, cafe, (inner, actor) => updateSurveyInTransaction(inner, { ...actor, surveyId: other.id, patch: { receptionistIds: [cafe.eventsId] } }))).toMatchObject({ status: 404, code: "receptionist_not_found" });

      await owner(tx, cafe, (actor) => restoreReceptionistInTransaction(tx, { ...actor, receptionistId: cafe.eventsId }));
      expect((await owner(tx, cafe, ({ businessId }) => getSurveyInTransaction(tx, { businessId, surveyId: survey.id })))!.receptionistIds.sort()).toEqual([cafe.visitsId, cafe.eventsId].sort());
    });
  });

  it("leaves a receptionist off a survey's list while it is the default one, which runs no survey", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [cafe.visitsId] } }));
      await owner(tx, cafe, (actor) => makeDefaultReceptionistInTransaction(tx, { ...actor, receptionistId: cafe.visitsId }));
      expect(await owner(tx, cafe, ({ businessId }) => getSurveyInTransaction(tx, { businessId, surveyId: survey.id }))).toMatchObject({ receptionistIds: [] });
      // Saving the list as the editor shows it clears what was left behind.
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [] } }));
      expect(await tx.select({ id: surveyPlacements.id }).from(surveyPlacements).where(eq(surveyPlacements.surveyId, survey.id))).toEqual([]);
      // The front desk it replaced is an ordinary receptionist now, and can run the survey.
      expect((await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [cafe.mainId] } }))).receptionistIds).toEqual([cafe.mainId]);
    });
  });

  it("archives a survey: it stops running, frees its receptionists and keeps its versions; restoring brings it back paused", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [cafe.visitsId] } }));

      const gone = await owner(tx, cafe, (actor) => archiveSurveyInTransaction(tx, { ...actor, surveyId: survey.id }));
      expect(gone).toMatchObject({ status: "archived", receptionistIds: [], currentVersion: survey.currentVersion });
      expect(gone.archivedAt).toBeInstanceOf(Date);
      expect(await tx.select({ id: surveyPlacements.id }).from(surveyPlacements).where(eq(surveyPlacements.surveyId, survey.id))).toEqual([]);
      expect(await tx.select({ id: surveyVersions.id }).from(surveyVersions).where(eq(surveyVersions.surveyId, survey.id))).toHaveLength(1);
      expect(await audits(tx, cafe, "survey.archived")).toEqual([{ actorUserId: cafe.userId, entityType: "survey", entityId: survey.id, payload: { name: "Visit feedback", from: "active" } }]);
      expect(await refreshes(tx, cafe, survey.id)).toEqual(["survey_archived", "survey_published", "survey_receptionists_changed"]);
      expect(await owner(tx, cafe, ({ businessId }) => listSurveysInTransaction(tx, { businessId }))).toEqual([]);
      expect(await owner(tx, cafe, ({ businessId }) => listSurveysInTransaction(tx, { businessId, view: "archived" }))).toMatchObject([{ id: survey.id, status: "archived" }]);

      // Archived twice is archived once; an archived survey isn't edited, published or run.
      await owner(tx, cafe, (actor) => archiveSurveyInTransaction(tx, { ...actor, surveyId: survey.id }));
      expect(await audits(tx, cafe, "survey.archived")).toHaveLength(1);
      expect(await refused(tx, cafe, (inner, actor) => updateSurveyInTransaction(inner, { ...actor, surveyId: survey.id, patch: { name: "Old visits" } }))).toMatchObject({ status: 409, code: "survey_archived" });
      expect(await refused(tx, cafe, (inner, actor) => publishSurveyInTransaction(inner, { ...actor, surveyId: survey.id, draftRevision: 1 }))).toMatchObject({ status: 409, code: "survey_archived" });
      expect(await refused(tx, cafe, (inner, actor) => setSurveyStatusInTransaction(inner, { ...actor, surveyId: survey.id, status: "active" }))).toMatchObject({ status: 409, code: "survey_archived" });

      // Its receptionist is free for another survey meanwhile.
      const next = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Spring visits" } }));
      expect((await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: next.id, patch: { receptionistIds: [cafe.visitsId] } }))).receptionistIds).toEqual([cafe.visitsId]);

      const back = await owner(tx, cafe, (actor) => restoreSurveyInTransaction(tx, { ...actor, surveyId: survey.id }));
      expect(back).toMatchObject({ status: "paused", archivedAt: null, receptionistIds: [], currentVersion: survey.currentVersion });
      expect(await audits(tx, cafe, "survey.restored")).toEqual([{ actorUserId: cafe.userId, entityType: "survey", entityId: survey.id, payload: { status: "paused" } }]);
      // Restored paused, so still nothing for conversations to hear.
      expect(await refreshes(tx, cafe, survey.id)).toHaveLength(3);
    });
  });

  it("restores a survey that was never published as a draft", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const draft = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Events" } }));
      expect(await owner(tx, cafe, (actor) => archiveSurveyInTransaction(tx, { ...actor, surveyId: draft.id }))).toMatchObject({ status: "archived" });
      expect(await owner(tx, cafe, (actor) => restoreSurveyInTransaction(tx, { ...actor, surveyId: draft.id }))).toMatchObject({ status: "draft", archivedAt: null, currentVersion: null });
      // Restoring one that isn't archived changes nothing.
      await owner(tx, cafe, (actor) => restoreSurveyInTransaction(tx, { ...actor, surveyId: draft.id }));
      expect(await audits(tx, cafe, "survey.restored")).toHaveLength(1);
      expect(await refreshes(tx, cafe, draft.id)).toEqual([]);
    });
  });

  it("deletes a survey that was never published, with its receptionists, and only archives a published one", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const draft = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Events" } }));
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: draft.id, patch: { receptionistIds: [cafe.eventsId] } }));
      await owner(tx, cafe, (actor) => deleteSurveyInTransaction(tx, { ...actor, surveyId: draft.id }));
      expect(await tx.select({ id: surveys.id }).from(surveys).where(eq(surveys.id, draft.id))).toEqual([]);
      expect(await tx.select({ id: surveyPlacements.id }).from(surveyPlacements).where(eq(surveyPlacements.surveyId, draft.id))).toEqual([]);
      expect(await audits(tx, cafe, "survey.deleted")).toEqual([{ actorUserId: cafe.userId, entityType: "survey", entityId: draft.id, payload: { name: "Events" } }]);
      expect(await refused(tx, cafe, (inner, actor) => deleteSurveyInTransaction(inner, { ...actor, surveyId: draft.id }))).toMatchObject({ status: 404, code: "survey_not_found" });

      const survey = await publishedSurvey(tx, cafe);
      expect(await refused(tx, cafe, (inner, actor) => deleteSurveyInTransaction(inner, { ...actor, surveyId: survey.id }))).toMatchObject({ status: 409, code: "survey_published" });
      await owner(tx, cafe, (actor) => archiveSurveyInTransaction(tx, { ...actor, surveyId: survey.id }));
      expect(await refused(tx, cafe, (inner, actor) => deleteSurveyInTransaction(inner, { ...actor, surveyId: survey.id }))).toMatchObject({ status: 409, code: "survey_published" });
    });
  });

  it("keeps a business to its limit of surveys, archived ones aside", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      await tx.insert(surveys).values(Array.from({ length: MAX_SURVEYS_PER_BUSINESS - 1 }, (_, index) => ({ businessId: cafe.businessId, name: `Survey ${index + 1}` })));
      const last = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "The last one" } }));
      expect(await refused(tx, cafe, (inner, actor) => createSurveyInTransaction(inner, { ...actor, survey: { name: "One too many" } }))).toMatchObject({ status: 409, code: "survey_limit", message: "A business can keep up to 50 surveys. Archive one to add another." });
      expect(await owner(tx, cafe, ({ businessId }) => listSurveysInTransaction(tx, { businessId }))).toHaveLength(MAX_SURVEYS_PER_BUSINESS);

      await owner(tx, cafe, (actor) => archiveSurveyInTransaction(tx, { ...actor, surveyId: last.id }));
      await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "In its place" } }));
      // The archived one has no place to come back to until another leaves.
      expect(await refused(tx, cafe, (inner, actor) => restoreSurveyInTransaction(inner, { ...actor, surveyId: last.id }))).toMatchObject({ status: 409, code: "survey_limit" });
    });
  });

  it("answers not found for a survey that isn't one, and null when reading it", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      for (const surveyId of [randomUUID(), "visit-feedback"]) {
        expect(await owner(tx, cafe, ({ businessId }) => getSurveyInTransaction(tx, { businessId, surveyId }))).toBeNull();
        expect(await refused(tx, cafe, (inner, actor) => updateSurveyInTransaction(inner, { ...actor, surveyId, patch: { name: "Visits" } }))).toMatchObject({ status: 404, code: "survey_not_found" });
        expect(await refused(tx, cafe, (inner, actor) => publishSurveyInTransaction(inner, { ...actor, surveyId, draftRevision: 1 }))).toMatchObject({ status: 404, code: "survey_not_found" });
        expect(await refused(tx, cafe, (inner, actor) => archiveSurveyInTransaction(inner, { ...actor, surveyId }))).toMatchObject({ status: 404, code: "survey_not_found" });
      }
    });
  });

  it("keeps one business's surveys from another's team, in the functions and in the database", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Mount Pleasant Bakery");
      const survey = await publishedSurvey(tx, cafe);
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [cafe.visitsId] } }));

      // The bakery's owner, in the bakery.
      expect(await owner(tx, bakery, ({ businessId }) => listSurveysInTransaction(tx, { businessId }))).toEqual([]);
      expect(await owner(tx, bakery, ({ businessId }) => getSurveyInTransaction(tx, { businessId, surveyId: survey.id }))).toBeNull();
      expect(await refused(tx, bakery, (inner, actor) => updateSurveyInTransaction(inner, { ...actor, surveyId: survey.id, patch: { name: "Ours now" } }))).toMatchObject({ status: 404, code: "survey_not_found" });
      // A bakery survey can't be given the café's receptionist.
      const own = await owner(tx, bakery, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Bread feedback" } }));
      expect(await refused(tx, bakery, (inner, actor) => updateSurveyInTransaction(inner, { ...actor, surveyId: own.id, patch: { receptionistIds: [cafe.visitsId] } }))).toMatchObject({ status: 404, code: "receptionist_not_found" });

      // Row level security hides the rows even from a query that names no business, and refuses a row written for another.
      await asOwner(tx, { userId: bakery.userId, businessId: bakery.businessId });
      expect(await tx.select({ id: surveys.id }).from(surveys).where(eq(surveys.id, survey.id))).toEqual([]);
      expect(await tx.select({ id: surveyVersions.id }).from(surveyVersions).where(eq(surveyVersions.surveyId, survey.id))).toEqual([]);
      expect(await tx.select({ id: surveyPlacements.id }).from(surveyPlacements).where(eq(surveyPlacements.surveyId, survey.id))).toEqual([]);
      expect(await failure(tx, (inner) => inner.insert(surveys).values({ businessId: cafe.businessId, name: "Planted" }))).toMatchObject({ cause: { code: "42501" } });
      // The bakery's owner asking for the café's rows gets none either: they aren't on its team.
      await asOwner(tx, { userId: bakery.userId, businessId: cafe.businessId });
      expect(await tx.select({ id: surveys.id }).from(surveys)).toEqual([]);
      await as(tx, null);

      // A version or a placement can't name another business's survey or receptionist, whoever writes it.
      expect(await failure(tx, (inner) => inner.insert(surveyVersions).values({ businessId: bakery.businessId, surveyId: survey.id, version: 9, definition: {} }))).toMatchObject({ cause: { constraint: "survey_versions_survey_fk" } });
      expect(await failure(tx, (inner) => inner.insert(surveyPlacements).values({ businessId: bakery.businessId, surveyId: own.id, receptionistId: cafe.eventsId }))).toMatchObject({ cause: { constraint: "survey_placements_receptionist_fk" } });
      // And a survey's current version is one of its own.
      const [foreign] = await tx.insert(surveyVersions).values({ businessId: bakery.businessId, surveyId: own.id, version: 1, definition: {} }).returning({ id: surveyVersions.id });
      expect(await failure(tx, (inner) => inner.update(surveys).set({ currentVersionId: foreign!.id }).where(eq(surveys.id, survey.id)))).toMatchObject({ cause: { constraint: "surveys_current_version_fk" } });
    });
  });

  it("lets the worker read a business's surveys, versions and placements for its conversations", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [cafe.visitsId] } }));
      await as(tx, "lobbystack_worker");
      await tx.execute(rlsContextStatement({ businessId: cafe.businessId, actorType: "worker" }));
      const running = await tx.select({ receptionistId: surveyPlacements.receptionistId, versionId: surveys.currentVersionId, definition: surveyVersions.definition })
        .from(surveyPlacements)
        .innerJoin(surveys, and(eq(surveys.businessId, surveyPlacements.businessId), eq(surveys.id, surveyPlacements.surveyId), eq(surveys.status, "active")))
        .innerJoin(surveyVersions, and(eq(surveyVersions.businessId, surveys.businessId), eq(surveyVersions.id, surveys.currentVersionId)))
        .where(eq(surveyPlacements.businessId, cafe.businessId));
      await as(tx, null);
      expect(running).toEqual([{ receptionistId: cafe.visitsId, versionId: survey.currentVersion!.id, definition: visitDraft() }]);
    });
  });

  it("goes with its business when the owner deletes it: surveys, versions, placements and responses", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      // An older business makes the café one its owner may delete: an account's first business stays.
      const rootId = randomUUID();
      const monthAgo = new Date(Date.now() - 30 * 86_400_000);
      await tx.insert(businesses).values({ id: rootId, slug: rootId, name: "Main", timezone: "UTC", businessType: "test", telemetryEnabled: false, createdAt: monthAgo });
      await tx.insert(businessMemberships).values({ businessId: rootId, userId: cafe.userId, role: "business_owner", createdAt: monthAgo });

      const survey = await publishedSurvey(tx, cafe);
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [cafe.visitsId], draft: { definition: longerDraft(), revision: 1 } } }));
      await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: survey.id, draftRevision: 2 }));
      await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "A draft" } }));
      expect(await tx.select({ id: surveyVersions.id }).from(surveyVersions).where(eq(surveyVersions.businessId, cafe.businessId))).toHaveLength(2);
      // A response to the first version, which the survey no longer runs, from a call that has ended: a business with a call under way isn't deleted.
      const call = await surveyCall(tx, cafe);
      expect(await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, receptionistId: cafe.visitsId, channel: "voice", callId: call.callId })).toEqual(expect.any(String));
      await tx.update(calls).set({ status: "completed", endedAt: new Date() }).where(eq(calls.id, call.callId));

      // The survey names its current version and the version names its survey; neither holds the other back, nor does a response its version.
      await as(tx, "lobbystack_app");
      try {
        await deleteBusiness(cafe.context, { userId: cafe.userId, businessId: cafe.businessId, confirmName: cafe.name });
      } finally {
        await as(tx, null);
      }
      expect(await tx.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, cafe.businessId))).toEqual([]);
      expect(await tx.select({ id: surveys.id }).from(surveys).where(eq(surveys.businessId, cafe.businessId))).toEqual([]);
      expect(await tx.select({ id: surveyVersions.id }).from(surveyVersions).where(eq(surveyVersions.businessId, cafe.businessId))).toEqual([]);
      expect(await tx.select({ id: surveyPlacements.id }).from(surveyPlacements).where(eq(surveyPlacements.businessId, cafe.businessId))).toEqual([]);
      expect(await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(eq(surveyResponses.businessId, cafe.businessId))).toEqual([]);
    });
  });
});

/** A phone call the visit survey's receptionist answered, with its conversation and the caller's contact, as the call's start records them. */
async function surveyCall(tx: DatabaseTransaction, cafe: Cafe, phone = "+16045550142") {
  const [contact] = await tx.insert(contacts).values({ businessId: cafe.businessId, phone }).returning({ id: contacts.id });
  const [conversation] = await tx.insert(conversations).values({ businessId: cafe.businessId, contactId: contact!.id, channel: "voice", receptionistId: cafe.visitsId }).returning({ id: conversations.id });
  const [call] = await tx.insert(calls).values({ businessId: cafe.businessId, conversationId: conversation!.id, contactId: contact!.id, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport: "voice", startedAt: new Date(), receptionistId: cafe.visitsId }).returning({ id: calls.id });
  return { callId: call!.id, conversationId: conversation!.id, contactId: contact!.id };
}

/** Starts a call's response as the worker, which is what a call's start runs as. */
async function startResponse(tx: DatabaseTransaction, cafe: Cafe, input: Omit<Parameters<typeof startSurveyResponse>[1], "businessId">): Promise<string | null> {
  await as(tx, "lobbystack_worker");
  try {
    return await startSurveyResponse(cafe.context, { businessId: cafe.businessId, ...input });
  } finally {
    await as(tx, null);
  }
}

describe.skipIf(!testUrl)("a call's response to its survey, against PostgreSQL under RLS", () => {
  it("starts with the call: the version it was given, its receptionist, and the call's own conversation and contact", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      const call = await surveyCall(tx, cafe);
      const id = await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, receptionistId: cafe.visitsId, channel: "voice", callId: call.callId });
      const rows = await tx.select().from(surveyResponses).where(eq(surveyResponses.businessId, cafe.businessId));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id,
        surveyId: survey.id,
        surveyVersionId: survey.currentVersion!.id,
        receptionistId: cafe.visitsId,
        channel: "voice",
        callId: call.callId,
        conversationId: call.conversationId,
        contactId: call.contactId,
        isTest: false,
        // Nothing has read the conversation yet.
        status: "started",
        language: null,
        endedAt: null,
      });
    });
  });

  it("is one response for a call: a second start returns the first, and it keeps the version the call was given", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      const call = await surveyCall(tx, cafe);
      const first = await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, channel: "voice", callId: call.callId });
      // The survey is published again while the call is under way, and the call's webhook is delivered a second time.
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { draft: { definition: longerDraft(), revision: 1 } } }));
      const republished = await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: survey.id, draftRevision: 2 }));
      expect(republished.currentVersion!.id).not.toBe(survey.currentVersion!.id);
      expect(await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: republished.currentVersion!.id, channel: "voice", callId: call.callId })).toBe(first);
      expect(await tx.select({ id: surveyResponses.id, surveyVersionId: surveyResponses.surveyVersionId, receptionistId: surveyResponses.receptionistId }).from(surveyResponses).where(eq(surveyResponses.businessId, cafe.businessId)))
        .toEqual([{ id: first, surveyVersionId: survey.currentVersion!.id, receptionistId: null }]);
      // Another call gets a response of its own, to the version it was given.
      const next = await surveyCall(tx, cafe, "+16045550143");
      const second = await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: republished.currentVersion!.id, channel: "web_voice", callId: next.callId, test: true });
      expect(second).not.toBe(first);
      expect(await tx.select({ surveyVersionId: surveyResponses.surveyVersionId, channel: surveyResponses.channel, isTest: surveyResponses.isTest }).from(surveyResponses).where(eq(surveyResponses.id, second!)))
        .toEqual([{ surveyVersionId: republished.currentVersion!.id, channel: "web_voice", isTest: true }]);
    });
  });

  it("starts nothing for another business's call, and refuses a version that isn't the business's or the survey's, and another business's receptionist", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Granville Bakery");
      const survey = await publishedSurvey(tx, cafe);
      const events = await publishedSurvey(tx, cafe, "Events feedback");
      const own = await surveyCall(tx, cafe);
      const theirs = await surveyCall(tx, bakery);
      // The café can't take the bakery's call for its survey.
      expect(await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, channel: "voice", callId: theirs.callId })).toBeNull();
      const refusedStart = async (businessId: string, input: Omit<Parameters<typeof startSurveyResponse>[1], "businessId">) => {
        await as(tx, "lobbystack_worker");
        try {
          return await failure(tx, (inner) => startSurveyResponse({ db: inner as unknown as Database }, { businessId, ...input }));
        } finally {
          await as(tx, null);
        }
      };
      // Nor can the bakery's call answer the café's survey: the version must be the business's own.
      expect(await refusedStart(bakery.businessId, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, channel: "voice", callId: theirs.callId })).toMatchObject({ cause: { code: "23503", constraint: "survey_responses_version_fk" } });
      // And a version of another of the café's surveys isn't this survey's.
      expect(await refusedStart(cafe.businessId, { surveyId: survey.id, surveyVersionId: events.currentVersion!.id, channel: "voice", callId: own.callId })).toMatchObject({ cause: { code: "23503", constraint: "survey_responses_version_fk" } });
      // Nor does the bakery's receptionist run the café's survey.
      expect(await refusedStart(cafe.businessId, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, receptionistId: bakery.visitsId, channel: "voice", callId: own.callId })).toMatchObject({ cause: { code: "23503", constraint: "survey_responses_receptionist_fk" } });
      expect(await tx.select({ id: surveyResponses.id }).from(surveyResponses)).toEqual([]);
    });
  });

  it("outlives its call and conversation, and goes with its contact", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      const call = await surveyCall(tx, cafe);
      const id = await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, channel: "voice", callId: call.callId });
      const links = () => tx.select({ callId: surveyResponses.callId, conversationId: surveyResponses.conversationId, contactId: surveyResponses.contactId }).from(surveyResponses).where(eq(surveyResponses.id, id!));
      await tx.delete(calls).where(eq(calls.id, call.callId));
      expect(await links()).toEqual([{ callId: null, conversationId: call.conversationId, contactId: call.contactId }]);
      await tx.delete(conversations).where(eq(conversations.id, call.conversationId));
      expect(await links()).toEqual([{ callId: null, conversationId: null, contactId: call.contactId }]);
      await tx.delete(contacts).where(eq(contacts.id, call.contactId));
      expect(await links()).toEqual([]);
    });
  });

  it("keeps one business's responses from another's team, and shows a team its own", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Granville Bakery");
      const survey = await publishedSurvey(tx, cafe);
      const call = await surveyCall(tx, cafe);
      const id = await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, channel: "voice", callId: call.callId });
      const seenBy = async (viewer: Cafe) => {
        await asOwner(tx, { userId: viewer.userId, businessId: viewer.businessId });
        try {
          return await tx.select({ id: surveyResponses.id }).from(surveyResponses);
        } finally {
          await as(tx, null);
        }
      };
      expect(await seenBy(cafe)).toEqual([{ id }]);
      expect(await seenBy(bakery)).toEqual([]);
      // Another business's team can't write a response into the café's survey either.
      await asOwner(tx, { userId: bakery.userId, businessId: bakery.businessId });
      const written = await failure(tx, (inner) => inner.insert(surveyResponses).values({ businessId: cafe.businessId, surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, channel: "voice" }));
      await as(tx, null);
      expect(written).toMatchObject({ cause: { code: "42501" } });
    });
  });
});

/** The business's snapshot built afresh by the worker, as a snapshot.refresh job builds it. */
async function refreshedSnapshot(tx: DatabaseTransaction, cafe: Cafe): Promise<BusinessContextSnapshot> {
  // Refreshes in one test transaction share a generated_at, so the older snapshot goes first.
  await as(tx, null);
  await tx.delete(businessContextSnapshots).where(eq(businessContextSnapshots.businessId, cafe.businessId));
  await as(tx, "lobbystack_worker");
  try {
    await refreshBusinessSnapshot(cafe.context, { businessId: cafe.businessId });
    return (await loadLatestBusinessSnapshot(cafe.context, { businessId: cafe.businessId }))!;
  } finally {
    await as(tx, null);
  }
}

/** Which survey each receptionist in a snapshot runs, by receptionist id; null for one that runs none. */
function surveyByReceptionist(snapshot: BusinessContextSnapshot): Record<string, string | null> {
  return Object.fromEntries((snapshot.receptionists ?? []).map((entry) => [entry.id, entry.surveyId ?? null]));
}

describe.skipIf(!testUrl)("a running survey in the business's snapshot, against PostgreSQL under RLS", () => {
  it("gives the survey's receptionist the published version, never the draft, and says the notice on its conversations", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      // The business turned the notice off for its own calls.
      await tx.update(businesses).set({ recordingNotice: false }).where(eq(businesses.id, cafe.businessId));
      const survey = await publishedSurvey(tx, cafe);
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [cafe.visitsId], draft: { definition: longerDraft(), revision: 1 } } }));

      const snapshot = await refreshedSnapshot(tx, cafe);
      const running = { id: survey.id, versionId: survey.currentVersion!.id, version: 1, definition: visitDraft() };
      expect(snapshot.surveys).toEqual([running]);
      expect(surveyByReceptionist(snapshot)).toEqual({ [cafe.mainId]: null, [cafe.visitsId]: survey.id, [cafe.eventsId]: null });

      const view = snapshotForReceptionist(snapshot, cafe.visitsId);
      expect(view.survey).toEqual(running);
      expect(view.recordingNotice).toBe(true);
      // The business's own calls and its other receptionists are what they were.
      for (const id of [null, cafe.mainId, cafe.eventsId]) {
        const other = snapshotForReceptionist(snapshot, id);
        expect(other).not.toHaveProperty("survey");
        expect(other.recordingNotice).toBe(false);
        expect(JSON.stringify(other)).not.toContain(survey.id);
      }

      // Publishing the edit is what changes the questions people are asked.
      const again = await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: survey.id, draftRevision: 2 }));
      const later = await refreshedSnapshot(tx, cafe);
      expect(later.surveys).toEqual([{ id: survey.id, versionId: again.currentVersion!.id, version: 2, definition: longerDraft() }]);
      expect(again.currentVersion!.id).not.toBe(survey.currentVersion!.id);
    });
  });

  it("stores a survey once for the receptionists that share it, and each survey for its own, oldest first", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const visits = await publishedSurvey(tx, cafe);
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: visits.id, patch: { receptionistIds: [cafe.visitsId, cafe.eventsId] } }));
      const shared = await refreshedSnapshot(tx, cafe);
      expect(shared.surveys?.map((entry) => entry.id)).toEqual([visits.id]);
      expect(surveyByReceptionist(shared)).toEqual({ [cafe.mainId]: null, [cafe.visitsId]: visits.id, [cafe.eventsId]: visits.id });

      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: visits.id, patch: { receptionistIds: [cafe.visitsId] } }));
      const events = await publishedSurvey(tx, cafe, "Events");
      // One transaction stamps both surveys with the same time, so the order is told apart here.
      await tx.update(surveys).set({ createdAt: new Date(Date.now() + 60_000) }).where(eq(surveys.id, events.id));
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: events.id, patch: { receptionistIds: [cafe.eventsId] } }));
      const both = await refreshedSnapshot(tx, cafe);
      expect(both.surveys?.map((entry) => [entry.id, entry.versionId])).toEqual([[visits.id, visits.currentVersion!.id], [events.id, events.currentVersion!.id]]);
      expect(surveyByReceptionist(both)).toEqual({ [cafe.mainId]: null, [cafe.visitsId]: visits.id, [cafe.eventsId]: events.id });
      expect(snapshotForReceptionist(both, cafe.eventsId).survey?.id).toBe(events.id);
    });
  });

  it("runs for no one while it is a draft, paused or archived, or has no receptionist", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const none = { [cafe.mainId]: null, [cafe.visitsId]: null, [cafe.eventsId]: null };
      const expectNone = async () => {
        const snapshot = await refreshedSnapshot(tx, cafe);
        expect(snapshot).not.toHaveProperty("surveys");
        expect(surveyByReceptionist(snapshot)).toEqual(none);
        expect(snapshotForReceptionist(snapshot, cafe.visitsId)).not.toHaveProperty("survey");
      };
      // A draft with a receptionist chosen, before it is ever published.
      const draft = await owner(tx, cafe, (actor) => createSurveyInTransaction(tx, { ...actor, survey: { name: "Visit feedback", draft: visitDraft() } }));
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: draft.id, patch: { receptionistIds: [cafe.visitsId] } }));
      await expectNone();

      await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: draft.id, draftRevision: draft.draftRevision }));
      expect(surveyByReceptionist(await refreshedSnapshot(tx, cafe))).toEqual({ ...none, [cafe.visitsId]: draft.id });

      await owner(tx, cafe, (actor) => setSurveyStatusInTransaction(tx, { ...actor, surveyId: draft.id, status: "paused" }));
      await expectNone();
      await owner(tx, cafe, (actor) => setSurveyStatusInTransaction(tx, { ...actor, surveyId: draft.id, status: "active" }));
      expect(surveyByReceptionist(await refreshedSnapshot(tx, cafe))).toEqual({ ...none, [cafe.visitsId]: draft.id });

      // Running, with every receptionist taken off it.
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: draft.id, patch: { receptionistIds: [] } }));
      await expectNone();
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: draft.id, patch: { receptionistIds: [cafe.visitsId] } }));

      await owner(tx, cafe, (actor) => archiveSurveyInTransaction(tx, { ...actor, surveyId: draft.id }));
      await expectNone();
    });
  });

  it("follows the receptionist: none while it is archived or the default one, and a paused one's conversations go to the default", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [cafe.visitsId] } }));

      // Paused: the snapshot still knows its survey, and its conversations are answered as the default, without one.
      await owner(tx, cafe, (actor) => setReceptionistStatusInTransaction(tx, { ...actor, receptionistId: cafe.visitsId, status: "paused" }));
      const paused = await refreshedSnapshot(tx, cafe);
      expect(surveyByReceptionist(paused)[cafe.visitsId]).toBe(survey.id);
      expect(snapshotForReceptionist(paused, cafe.visitsId)).toMatchObject({ receptionist: { id: cafe.mainId } });
      expect(snapshotForReceptionist(paused, cafe.visitsId)).not.toHaveProperty("survey");
      await owner(tx, cafe, (actor) => setReceptionistStatusInTransaction(tx, { ...actor, receptionistId: cafe.visitsId, status: "active" }));
      expect(snapshotForReceptionist(await refreshedSnapshot(tx, cafe), cafe.visitsId).survey?.id).toBe(survey.id);

      // Archived: it leaves the snapshot, and its survey with it.
      await owner(tx, cafe, (actor) => archiveReceptionistInTransaction(tx, { ...actor, receptionistId: cafe.visitsId }));
      const archived = await refreshedSnapshot(tx, cafe);
      expect(archived).not.toHaveProperty("surveys");
      expect(surveyByReceptionist(archived)).toEqual({ [cafe.mainId]: null, [cafe.eventsId]: null });
      await owner(tx, cafe, (actor) => restoreReceptionistInTransaction(tx, { ...actor, receptionistId: cafe.visitsId }));
      expect(surveyByReceptionist(await refreshedSnapshot(tx, cafe))[cafe.visitsId]).toBe(survey.id);

      // Made the default one: it answers the business's own calls, so its survey stops for it.
      await owner(tx, cafe, (actor) => makeDefaultReceptionistInTransaction(tx, { ...actor, receptionistId: cafe.visitsId }));
      const promoted = await refreshedSnapshot(tx, cafe);
      expect(promoted).not.toHaveProperty("surveys");
      expect(surveyByReceptionist(promoted)).toEqual({ [cafe.mainId]: null, [cafe.visitsId]: null, [cafe.eventsId]: null });
      expect(snapshotForReceptionist(promoted, cafe.visitsId)).not.toHaveProperty("survey");
    });
  });

  it("reads only the receptionists it is asked about, and only its own business's surveys", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Granville Bakery");
      const survey = await publishedSurvey(tx, cafe);
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [cafe.visitsId, cafe.eventsId] } }));
      const other = await publishedSurvey(tx, bakery);
      await owner(tx, bakery, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: other.id, patch: { receptionistIds: [bakery.visitsId] } }));

      const load = async (businessId: string, receptionistIds: string[]) => {
        await as(tx, "lobbystack_worker");
        await tx.execute(rlsContextStatement({ businessId, actorType: "worker" }));
        try {
          return await loadSnapshotSurveys(tx, { businessId, receptionistIds });
        } finally {
          await as(tx, null);
        }
      };
      const running = { id: survey.id, versionId: survey.currentVersion!.id, version: 1, definition: visitDraft() };
      expect(await load(cafe.businessId, [cafe.visitsId, cafe.eventsId])).toEqual({ surveys: [running], byReceptionist: new Map([[cafe.visitsId, survey.id], [cafe.eventsId, survey.id]]) });
      expect(await load(cafe.businessId, [cafe.eventsId])).toEqual({ surveys: [running], byReceptionist: new Map([[cafe.eventsId, survey.id]]) });
      expect(await load(cafe.businessId, [cafe.mainId])).toEqual({ surveys: [], byReceptionist: new Map() });
      expect(await load(cafe.businessId, [])).toEqual({ surveys: [], byReceptionist: new Map() });
      // Another business's receptionist, even named, brings nothing of that business.
      expect(await load(cafe.businessId, [bakery.visitsId])).toEqual({ surveys: [], byReceptionist: new Map() });
      expect((await load(bakery.businessId, [bakery.visitsId])).surveys.map((entry) => entry.id)).toEqual([other.id]);
    });
  });
});
