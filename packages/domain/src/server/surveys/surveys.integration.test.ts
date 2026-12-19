import { randomUUID } from "node:crypto";

import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  auditLogs,
  billingAccounts,
  businessContextSnapshots,
  businessPublicProfiles,
  businessMemberships,
  businesses,
  calls,
  contacts,
  conversations,
  createDatabaseClient,
  entryLinks,
  messages,
  outboxMessages,
  receptionistProfiles,
  rlsContextStatement,
  surveyAnswers,
  surveyPlacements,
  surveyResponses,
  surveyVersions,
  surveys,
  transcripts,
  users,
  widgetVisitors,
  type Database,
  type DatabaseTransaction,
} from "@lobbystack/db";
import { emptySurveyDefinition, MAX_SURVEYS_PER_BUSINESS, SURVEY_DEFINITION_FORMAT, SURVEY_QUOTE_MAX_LENGTH, surveyFill, validateSurveyDefinition, type BusinessContextSnapshot, type SurveyDefinition, type SurveyFillEntry } from "@lobbystack/shared";

import { snapshotForReceptionist } from "../../snapshot";
import { deleteBusiness } from "../businessDeletion";
import { deleteCall } from "../callDeletion";
import { registerWidgetVisitor, WIDGET_CHAT_IDLE_CLOSE_MS } from "../conversations";
import { followEntryLink } from "../entryLinks";
import { loadLatestBusinessSnapshot, refreshBusinessSnapshot } from "../knowledge";
import { saveLiveCallTurn } from "../liveCalls";
import { archiveReceptionistInTransaction, createReceptionistInTransaction, makeDefaultReceptionistInTransaction, restoreReceptionistInTransaction, setReceptionistStatusInTransaction } from "../receptionists";
import { createBusiness } from "../tenancy";
import { completeCall } from "../voice";
import { chatSurveySettleAt, finishChatSurveyResponse, openChatSurveyResponse, saveChatSurveyAnswers, SURVEY_CHAT_SETTLE_MARGIN_MS, writeSurveyAnswersInTransaction, type ChatSurveyAnswer } from "./surveyAnswers";
import { loadSurveyFillInput, saveCallSurveyFill, settleChatSurveyResponse } from "./surveyFill";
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

  it("goes with its business when the owner deletes it: surveys, versions, placements, responses and answers", async () => {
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
      const responseId = await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, receptionistId: cafe.visitsId, channel: "voice", callId: call.callId });
      expect(responseId).toEqual(expect.any(String));
      await writeSurveyAnswersInTransaction(tx, { businessId: cafe.businessId, responseId: responseId!, entries: [{ key: "recommend", status: "answered", value: 9, source: "voice" }] });
      await tx.update(calls).set({ status: "completed", endedAt: new Date() }).where(eq(calls.id, call.callId));
      // And a website chat's response, which names the QR sign its visitor scanned.
      const [sign] = await tx.insert(entryLinks).values({ businessId: cafe.businessId, receptionistId: cafe.visitsId, code: "tst6c7", label: "Door" }).returning({ id: entryLinks.id });
      const chat = await websiteChat(tx, cafe);
      const chatResponse = await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey: { id: survey.id, versionId: survey.currentVersion!.id, definition: visitDraft() }, entryLinkId: sign!.id }));
      expect(await tx.select({ entryLinkId: surveyResponses.entryLinkId }).from(surveyResponses).where(eq(surveyResponses.id, chatResponse!.responseId))).toEqual([{ entryLinkId: sign!.id }]);

      // The survey names its current version and the version names its survey; neither holds the other back, nor does a response its version or its sign.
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
      expect(await tx.select({ id: surveyAnswers.id }).from(surveyAnswers).where(eq(surveyAnswers.businessId, cafe.businessId))).toEqual([]);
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

  it("names the sign that brought the caller to the page they call from, when it is one of the business's own", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Granville Bakery");
      const survey = await publishedSurvey(tx, cafe);
      const [sign] = await tx.insert(entryLinks).values({ businessId: cafe.businessId, receptionistId: cafe.visitsId, code: "tst2a3", label: "Front window" }).returning({ id: entryLinks.id });
      const [theirSign] = await tx.insert(entryLinks).values({ businessId: bakery.businessId, receptionistId: bakery.visitsId, code: "tst4b5", label: "Counter" }).returning({ id: entryLinks.id });
      const start = async (phone: string, entryLinkId: string | undefined) => {
        const call = await surveyCall(tx, cafe, phone);
        const id = await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, receptionistId: cafe.visitsId, channel: "web_voice", callId: call.callId, entryLinkId });
        const [row] = await tx.select({ entryLinkId: surveyResponses.entryLinkId, channel: surveyResponses.channel }).from(surveyResponses).where(eq(surveyResponses.id, id!));
        return row;
      };
      expect(await start("+16045550101", sign!.id)).toEqual({ entryLinkId: sign!.id, channel: "web_voice" });
      // Another business's sign, or something that isn't an id, is left out, and the call still gets its response.
      expect(await start("+16045550102", theirSign!.id)).toEqual({ entryLinkId: null, channel: "web_voice" });
      expect(await start("+16045550103", "front-window")).toEqual({ entryLinkId: null, channel: "web_voice" });
      expect(await start("+16045550104", undefined)).toEqual({ entryLinkId: null, channel: "web_voice" });
      expect(await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(eq(surveyResponses.businessId, cafe.businessId))).toHaveLength(4);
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

  it("stays in the results when its call is deleted from the call's page, and goes with a website caller, whose contact goes with the call", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      const start = { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, receptionistId: cafe.visitsId };
      /** Deletes an ended call for good, as the café's owner does from its page. */
      const deleteFromPage = async (callId: string) => {
        await as(tx, "lobbystack_app");
        try {
          return await deleteCall(cafe.context, { userId: cafe.userId, businessId: cafe.businessId, callId });
        } finally {
          await as(tx, null);
        }
      };
      const left = (id: string) => tx.select({ status: surveyResponses.status, callId: surveyResponses.callId, conversationId: surveyResponses.conversationId, contactId: surveyResponses.contactId }).from(surveyResponses).where(eq(surveyResponses.id, id));
      const words = (id: string) => tx.select({ key: surveyAnswers.questionKey, value: surveyAnswers.value, quote: surveyAnswers.quote }).from(surveyAnswers).where(eq(surveyAnswers.responseId, id));

      // A caller with a number, whose answers were read. The contact stays, and so does the response, with the caller's words and without its call.
      const phone = await surveyCall(tx, cafe);
      const read = (await startResponse(tx, cafe, { ...start, channel: "voice", callId: phone.callId }))!;
      expect(await endCall(tx, cafe, phone.callId, new Date())).toBe(true);
      expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, { businessId: cafe.businessId, responseId: read, entries: [{ key: "recommend", status: "answered", value: 9, quote: "Nine, easily.", source: "voice" }], status: "partial" }))).toBe(true);
      expect(await deleteFromPage(phone.callId)).toEqual({ callId: phone.callId, contactId: phone.contactId, contactDeleted: false });
      expect(await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, phone.conversationId))).toEqual([]);
      expect(await left(read)).toEqual([{ status: "partial", callId: null, conversationId: null, contactId: phone.contactId }]);
      expect(await words(read)).toEqual([{ key: "recommend", value: 9, quote: "Nine, easily." }]);

      // A call deleted before its answers were read leaves a response with nothing to read, which stays as it started.
      const hasty = await surveyCall(tx, cafe, "+16045550143");
      const unread = (await startResponse(tx, cafe, { ...start, channel: "voice", callId: hasty.callId }))!;
      expect(await endCall(tx, cafe, hasty.callId, new Date())).toBe(true);
      expect(await deleteFromPage(hasty.callId)).toMatchObject({ contactDeleted: false });
      expect(await left(unread)).toEqual([{ status: "started", callId: null, conversationId: null, contactId: hasty.contactId }]);
      expect(await asWorker(tx, () => loadSurveyFillInput(cafe.context, { businessId: cafe.businessId, responseId: unread }))).toBeUndefined();

      // A website caller has no number and no email, so the contact holds nothing but the call and goes with it, and the response with the contact.
      const [visitor] = await tx.insert(contacts).values({ businessId: cafe.businessId }).returning({ id: contacts.id });
      const [conversation] = await tx.insert(conversations).values({ businessId: cafe.businessId, contactId: visitor!.id, channel: "voice", receptionistId: cafe.visitsId }).returning({ id: conversations.id });
      const [browser] = await tx.insert(calls).values({ businessId: cafe.businessId, conversationId: conversation!.id, contactId: visitor!.id, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport: "web_voice", startedAt: new Date(), receptionistId: cafe.visitsId }).returning({ id: calls.id });
      const gone = (await startResponse(tx, cafe, { ...start, channel: "web_voice", callId: browser!.id }))!;
      expect(await endCall(tx, cafe, browser!.id, new Date())).toBe(true);
      expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, { businessId: cafe.businessId, responseId: gone, entries: [{ key: "recommend", status: "answered", value: 3, quote: "A three.", source: "voice" }], status: "partial" }))).toBe(true);
      expect(await left(gone)).toEqual([{ status: "partial", callId: browser!.id, conversationId: conversation!.id, contactId: visitor!.id }]);
      expect(await deleteFromPage(browser!.id)).toEqual({ callId: browser!.id, contactId: visitor!.id, contactDeleted: true });
      expect(await left(gone)).toEqual([]);
      expect(await words(gone)).toEqual([]);
      // The first caller's response is still there.
      expect(await left(read)).toHaveLength(1);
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

/** A visit survey with a question only a low score brings, an open one and the consent to follow up. */
function chatDraft(): SurveyDefinition {
  return {
    ...visitDraft(),
    questions: [
      { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true },
      { key: "waited", label: "Waited long", ask: "Did you have to wait long?", type: "yes_no", required: false, onlyIf: { question: "recommend", operator: "at_most", value: 6 } },
      { key: "improve", label: "Do better", ask: "What is one thing we could do better?", type: "text", required: false },
      { key: "follow_up", label: "Follow up", ask: "May we contact you about your answers?", type: "yes_no", required: false, role: "follow_up_consent" },
    ],
  };
}

/** A survey with chatDraft's questions, published and running as version 1, as a chat's receptionist view names it. */
async function chatSurvey(tx: DatabaseTransaction, cafe: Cafe, name = "Visit feedback") {
  const published = await owner(tx, cafe, async (actor) => {
    const created = await createSurveyInTransaction(tx, { ...actor, survey: { name, draft: chatDraft() } });
    return await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
  });
  return { id: published.id, versionId: published.currentVersion!.id, definition: chatDraft() };
}

/** A visitor's website chat with the visit survey's receptionist, as their first message starts it. */
async function websiteChat(tx: DatabaseTransaction, cafe: Cafe, input: { contactId?: string } = {}) {
  const visitorId = randomUUID();
  await tx.insert(widgetVisitors).values({ id: visitorId, businessId: cafe.businessId, ...(input.contactId ? { contactId: input.contactId } : {}) });
  const [chat] = await tx.insert(conversations).values({ businessId: cafe.businessId, widgetVisitorId: visitorId, channel: "web_chat", status: "open", automationState: "ai_active", receptionistId: cafe.visitsId, ...(input.contactId ? { contactId: input.contactId } : {}) }).returning({ id: conversations.id });
  return chat!.id;
}

/** A message in a website chat: the visitor's, or a reply to them. */
async function say(tx: DatabaseTransaction, cafe: Cafe, conversationId: string, direction: "inbound" | "outbound", body: string) {
  await tx.insert(messages).values({ businessId: cafe.businessId, conversationId, direction, channel: "web_chat", body });
}

/** Runs a chat's step as the worker, which is what a website chat runs as. */
async function asWorker<T>(tx: DatabaseTransaction, run: () => Promise<T>): Promise<T> {
  await as(tx, "lobbystack_worker");
  try {
    return await run();
  } finally {
    await as(tx, null);
  }
}

describe.skipIf(!testUrl)("a website chat's response to its survey and its answers, against PostgreSQL under RLS", () => {
  const today = { today: "2026-12-01" };

  it("starts with the chat: the version it was given, its receptionist, the chat's contact and the sign that brought the visitor", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Granville Bakery");
      const survey = await chatSurvey(tx, cafe);
      const [contact] = await tx.insert(contacts).values({ businessId: cafe.businessId, email: "visitor@example.invalid" }).returning({ id: contacts.id });
      const [sign] = await tx.insert(entryLinks).values({ businessId: cafe.businessId, receptionistId: cafe.visitsId, code: "tst2a3", label: "Front window" }).returning({ id: entryLinks.id });
      const [theirSign] = await tx.insert(entryLinks).values({ businessId: bakery.businessId, receptionistId: bakery.visitsId, code: "tst4b5", label: "Counter" }).returning({ id: entryLinks.id });
      const chat = await websiteChat(tx, cafe, { contactId: contact!.id });
      const opened = await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey, receptionistId: cafe.visitsId, entryLinkId: sign!.id }));
      expect(opened).toEqual({ responseId: expect.any(String), status: "started", surveyVersionId: survey.versionId, startedAt: expect.any(Date), definition: survey.definition, answers: {} });
      expect(await tx.select().from(surveyResponses).where(eq(surveyResponses.businessId, cafe.businessId))).toEqual([expect.objectContaining({
        id: opened!.responseId,
        surveyId: survey.id,
        surveyVersionId: survey.versionId,
        receptionistId: cafe.visitsId,
        channel: "web_chat",
        callId: null,
        conversationId: chat,
        contactId: contact!.id,
        entryLinkId: sign!.id,
        isTest: false,
        status: "started",
        endedAt: null,
      })]);
      // The visitor's next message, after the receptionist's reply, finds the same response, whatever sign it names.
      await say(tx, cafe, chat, "outbound", "From 0 to 10, how likely are you to recommend us?");
      expect(await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey })))
        .toMatchObject({ responseId: opened!.responseId, answers: {} });
      // Another business's sign is left out, and the chat still gets its survey.
      const other = await websiteChat(tx, cafe);
      const unsigned = await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: other, survey, entryLinkId: theirSign!.id }));
      expect(await tx.select({ entryLinkId: surveyResponses.entryLinkId, contactId: surveyResponses.contactId }).from(surveyResponses).where(eq(surveyResponses.id, unsigned!.responseId))).toEqual([{ entryLinkId: null, contactId: null }]);
      expect(await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(eq(surveyResponses.businessId, cafe.businessId))).toHaveLength(2);
    });
  });

  it("starts with the chat only: one the receptionist or the team had replied in stays the chat it was", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await chatSurvey(tx, cafe);
      const open = (conversationId: string) => asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId, survey }));
      // A chat under way when its receptionist was given the survey: its visitor was never shown the survey.
      const underWay = await websiteChat(tx, cafe);
      await say(tx, cafe, underWay, "inbound", "Do you have oat milk?");
      await say(tx, cafe, underWay, "outbound", "Yes, we do.");
      await say(tx, cafe, underWay, "inbound", "Great, thanks");
      expect(await open(underWay)).toBeNull();
      expect(await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(eq(surveyResponses.businessId, cafe.businessId))).toEqual([]);
      // One nobody has replied in yet becomes the survey, as when the visitor's first message got no answer.
      const unanswered = await websiteChat(tx, cafe);
      await say(tx, cafe, unanswered, "inbound", "Hello?");
      await say(tx, cafe, unanswered, "inbound", "Yes, let's start");
      expect(await open(unanswered)).toMatchObject({ status: "started", answers: {} });
    });
  });

  it("starts nothing for a conversation that isn't a website chat of the business", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Granville Bakery");
      const survey = await chatSurvey(tx, cafe);
      const call = await surveyCall(tx, cafe);
      const theirs = await websiteChat(tx, bakery);
      expect(await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: call.conversationId, survey }))).toBeNull();
      expect(await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: theirs, survey }))).toBeNull();
      expect(await tx.select({ id: surveyResponses.id }).from(surveyResponses)).toEqual([]);
    });
  });

  it("keeps the version a chat started with when the survey is published again, and starts a response to another survey only while nobody has replied", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await chatSurvey(tx, cafe);
      const chat = await websiteChat(tx, cafe);
      const first = await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey }));
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId: first!.responseId, definition: first!.definition, answers: [{ key: "recommend", status: "answered", value: 9 }], context: today }));
      // The survey is published again with one question fewer while the chat is open.
      const shorter = { ...chatDraft(), questions: chatDraft().questions.slice(0, 3) };
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { draft: { definition: shorter, revision: 1 } } }));
      const republished = await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: survey.id, draftRevision: 2 }));
      const again = await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey: { id: survey.id, versionId: republished.currentVersion!.id, definition: shorter } }));
      // The chat goes on with the questions it was asked, read from the version it started with, the answers it has, and the start its days are counted from.
      expect(again).toEqual({ responseId: first!.responseId, status: "started", surveyVersionId: survey.versionId, startedAt: first!.startedAt, definition: survey.definition, answers: { recommend: { status: "answered", value: 9 } } });
      // A chat that starts now gets the new version.
      const newChat = await websiteChat(tx, cafe);
      const later = await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: newChat, survey: { id: survey.id, versionId: republished.currentVersion!.id, definition: shorter } }));
      expect(later).toMatchObject({ surveyVersionId: republished.currentVersion!.id, definition: shorter, answers: {} });
      // The chat's receptionist is given another survey before anyone has replied in the chat: its answers go to a response of their own.
      const events = await chatSurvey(tx, cafe, "Events feedback");
      const second = await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey: events }));
      expect(second!.responseId).not.toBe(first!.responseId);
      expect(second).toMatchObject({ surveyVersionId: events.versionId, answers: {} });
      // Once the receptionist has replied, the chat stays what its visitor was shown: a survey its receptionist is given now starts nothing in it.
      await say(tx, cafe, chat, "outbound", "Thanks. What is one thing we could do better?");
      const menu = await chatSurvey(tx, cafe, "Menu feedback");
      expect(await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey: menu }))).toBeNull();
      expect(await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(eq(surveyResponses.conversationId, chat))).toHaveLength(2);
      // The responses it has are still found, each by its own survey.
      expect(await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey: events }))).toMatchObject({ responseId: second!.responseId });
    });
  });

  it("takes the contact a visitor gives in the middle of the chat: with their next answer, when they stop, or once the chat is over", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await chatSurvey(tx, cafe);
      const contactOf = async (responseId: string) => (await tx.select({ contactId: surveyResponses.contactId }).from(surveyResponses).where(eq(surveyResponses.id, responseId)))[0]?.contactId;
      /** A visitor nobody knows starts the survey: their response names no contact. */
      const start = async () => {
        const chat = await websiteChat(tx, cafe);
        const opened = (await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey })))!;
        expect(await contactOf(opened.responseId)).toBeNull();
        return { chat, of: { businessId: cafe.businessId, responseId: opened.responseId, definition: opened.definition, context: today } };
      };
      /** The visitor fills in the chat's form, as the widget hands it over: the chat is their contact's from then on. */
      const identify = async (chat: string, email: string) => {
        const [visitor] = await tx.select({ id: conversations.widgetVisitorId }).from(conversations).where(eq(conversations.id, chat));
        const { contactId } = await asWorker(tx, () => registerWidgetVisitor(cafe.context, { businessId: cafe.businessId, visitorId: visitor!.id!, email }));
        expect((await tx.select({ contactId: conversations.contactId }).from(conversations).where(eq(conversations.id, chat)))[0]?.contactId).toBe(contactId);
        return contactId!;
      };

      // One answers, says who they are, and answers again: the response is theirs with that answer.
      const first = await start();
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...first.of, answers: [{ key: "recommend", status: "answered", value: 9 }] }));
      const sam = await identify(first.chat, "sam@example.invalid");
      expect(await contactOf(first.of.responseId)).toBeNull();
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...first.of, answers: [{ key: "improve", status: "declined" }] }));
      expect(await contactOf(first.of.responseId)).toBe(sam);

      // Another says who they are and then stops the survey.
      const second = await start();
      const lee = await identify(second.chat, "lee@example.invalid");
      expect(await asWorker(tx, () => finishChatSurveyResponse(cafe.context, second.of))).toMatchObject({ status: "declined" });
      expect(await contactOf(second.of.responseId)).toBe(lee);

      // A third finishes the survey first, with a yes to being contacted, and gives their email afterwards: the look that finds the chat over gives the response its contact.
      const third = await start();
      expect(await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...third.of, answers: [{ key: "recommend", status: "answered", value: 8 }, { key: "improve", status: "declined" }, { key: "follow_up", status: "answered", value: true }] }))).toMatchObject({ status: "completed" });
      const kim = await identify(third.chat, "kim@example.invalid");
      expect(await contactOf(third.of.responseId)).toBeNull();
      const dayLater = new Date(Date.now() + WIDGET_CHAT_IDLE_CLOSE_MS + SURVEY_CHAT_SETTLE_MARGIN_MS);
      expect(await asWorker(tx, () => settleChatSurveyResponse(cafe.context, { businessId: cafe.businessId, responseId: third.of.responseId, now: dayLater }))).toEqual({ outcome: "settled", status: "completed", changed: false });
      expect(await contactOf(third.of.responseId)).toBe(kim);

      // A response that names a contact keeps it, whatever its chat is given later.
      const [other] = await tx.insert(contacts).values({ businessId: cafe.businessId, email: "other@example.invalid" }).returning({ id: contacts.id });
      await tx.update(conversations).set({ contactId: other!.id }).where(eq(conversations.id, first.chat));
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...first.of, answers: [{ key: "follow_up", status: "answered", value: true }] }));
      expect(await contactOf(first.of.responseId)).toBe(sam);
    });
  });

  it("saves checked answers in the survey's order, refuses what doesn't fit or doesn't apply, and completes the response", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await chatSurvey(tx, cafe);
      const chat = await websiteChat(tx, cafe);
      const { responseId, definition } = (await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey })))!;
      const save = (answers: ChatSurveyAnswer[], now?: Date) => asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId, definition, answers, context: today, now }));
      const response = async () => (await tx.select({ status: surveyResponses.status, endedAt: surveyResponses.endedAt }).from(surveyResponses).where(eq(surveyResponses.id, responseId)))[0];
      const rows = () => tx.select({ key: surveyAnswers.questionKey, status: surveyAnswers.status, value: surveyAnswers.value, quote: surveyAnswers.quote, source: surveyAnswers.source }).from(surveyAnswers).where(eq(surveyAnswers.responseId, responseId)).orderBy(asc(surveyAnswers.questionKey));

      // A score that isn't one and a question the survey doesn't have: nothing is saved, and nothing is rounded or guessed.
      expect(await save([{ key: "recommend", status: "answered", value: "eleven" }, { key: "recommend_us", status: "answered", value: 9 }, { key: "waited", status: "answered", value: true }]))
        .toEqual({ saved: [], refused: [{ key: "recommend_us", reason: "unknown_question" }, { key: "recommend", reason: "does_not_fit" }, { key: "waited", reason: "does_not_apply" }], answers: {}, status: "started" });
      expect(await rows()).toEqual([]);

      // The wait is answered in the same message as the low score that brings it, whatever order they are given in.
      const saved = await save([{ key: "waited", status: "answered", value: "yes", quote: "  yes,\n about forty minutes " }, { key: "recommend", status: "answered", value: "3" }]);
      expect(saved).toEqual({ saved: ["recommend", "waited"], refused: [], answers: { recommend: { status: "answered", value: 3 }, waited: { status: "answered", value: true } }, status: "started" });
      expect(await rows()).toEqual([
        { key: "recommend", status: "answered", value: 3, quote: null, source: "chat" },
        { key: "waited", status: "answered", value: true, quote: "yes, about forty minutes", source: "chat" },
      ]);
      expect(await response()).toEqual({ status: "started", endedAt: null });

      // A skipped question and one the visitor's words don't answer both count as having come up, each with no value.
      const ended = new Date(Date.now() + 60_000);
      expect(await save([{ key: "improve", status: "declined" }, { key: "follow_up", status: "unclear", value: "maybe", quote: "maybe, depends who calls" }], ended))
        .toMatchObject({ saved: ["improve", "follow_up"], status: "completed", answers: { improve: { status: "declined" }, follow_up: { status: "unclear" } } });
      expect(await rows()).toEqual(expect.arrayContaining([
        { key: "follow_up", status: "unclear", value: null, quote: "maybe, depends who calls", source: "chat" },
        { key: "improve", status: "declined", value: null, quote: null, source: "chat" },
      ]));
      expect(await response()).toEqual({ status: "completed", endedAt: ended });

      // The visitor corrects the score: the question a low score brought no longer applies, so its answer goes, and so does a new one for it.
      expect(await save([{ key: "recommend", status: "answered", value: 9 }, { key: "waited", status: "answered", value: false }]))
        .toEqual({ saved: ["recommend"], refused: [{ key: "waited", reason: "does_not_apply" }], answers: { recommend: { status: "answered", value: 9 }, improve: { status: "declined" }, follow_up: { status: "unclear" } }, status: "completed" });
      expect((await rows()).map((row) => row.key)).toEqual(["follow_up", "improve", "recommend"]);

      // A lower score again brings the question back, so the response isn't complete until it is answered.
      expect(await save([{ key: "recommend", status: "answered", value: 5 }])).toMatchObject({ status: "started" });
      expect(await response()).toEqual({ status: "started", endedAt: null });
      expect(await save([{ key: "waited", status: "answered", value: false }, { key: "improve", status: "answered", value: `${"x".repeat(1_999)}\u{1F600} and\u0000 more`, quote: "faster\u0000 service \u{1F600}" }])).toMatchObject({ status: "completed" });
      // An open answer is kept up to its limit, without the half of an emoji the cut went through or a character PostgreSQL refuses.
      expect((await rows()).find((row) => row.key === "improve")).toMatchObject({ value: "x".repeat(1_999), quote: "faster service \u{1F600}" });
      expect(await save([{ key: "improve", status: "answered", value: "x".repeat(2_100) }])).toMatchObject({ saved: ["improve"], status: "completed" });
      expect(((await rows()).find((row) => row.key === "improve")!.value as string).length).toBe(2_000);
    });
  });

  it("ends a survey the visitor stops: declined with no answer, partial with some, and started again when they go on", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await chatSurvey(tx, cafe);
      const chat = await websiteChat(tx, cafe);
      const { responseId, definition } = (await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey })))!;
      const change = { businessId: cafe.businessId, responseId, definition, context: today };
      const response = async () => (await tx.select({ status: surveyResponses.status, ended: sql<boolean>`${surveyResponses.endedAt} is not null` }).from(surveyResponses).where(eq(surveyResponses.id, responseId)))[0];

      // "No thanks": nothing was answered.
      expect(await asWorker(tx, () => finishChatSurveyResponse(cafe.context, change))).toEqual({ status: "declined", answers: {} });
      expect(await response()).toEqual({ status: "declined", ended: true });
      // A refused answer doesn't start it again.
      expect(await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...change, answers: [{ key: "recommend", status: "answered", value: 12 }] }))).toMatchObject({ saved: [], status: "declined" });
      // They change their mind and answer: the survey goes on.
      expect(await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...change, answers: [{ key: "recommend", status: "answered", value: 8 }] }))).toMatchObject({ saved: ["recommend"], status: "started" });
      expect(await response()).toEqual({ status: "started", ended: false });
      // Then they have to go: what they answered stays.
      expect(await asWorker(tx, () => finishChatSurveyResponse(cafe.context, change))).toEqual({ status: "partial", answers: { recommend: { status: "answered", value: 8 } } });
      expect(await response()).toEqual({ status: "partial", ended: true });
      // A survey with nothing left to ask is completed, whatever the visitor says after it.
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...change, answers: [{ key: "improve", status: "declined" }, { key: "follow_up", status: "answered", value: false }] }));
      expect(await asWorker(tx, () => finishChatSurveyResponse(cafe.context, change))).toMatchObject({ status: "completed" });
      expect(await response()).toEqual({ status: "completed", ended: true });
    });
  });

  it("takes no answer for a call's response or another business's, and removes a response's answers with it", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Granville Bakery");
      const survey = await chatSurvey(tx, cafe);
      const [contact] = await tx.insert(contacts).values({ businessId: cafe.businessId, email: "visitor@example.invalid" }).returning({ id: contacts.id });
      const chat = await websiteChat(tx, cafe, { contactId: contact!.id });
      const { responseId, definition } = (await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey })))!;
      const answers: ChatSurveyAnswer[] = [{ key: "recommend", status: "answered", value: 10 }];
      // A call's answers are read from its transcript, never saved by a chat's tools.
      const call = await surveyCall(tx, cafe);
      const callResponse = await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.versionId, channel: "voice", callId: call.callId });
      expect(await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId: callResponse!, definition, answers }))).toBeNull();
      expect(await asWorker(tx, () => finishChatSurveyResponse(cafe.context, { businessId: cafe.businessId, responseId: callResponse!, definition }))).toBeNull();
      // Nor can the bakery's chat reach the café's response, or anything that isn't one.
      expect(await asWorker(tx, () => saveChatSurveyAnswers(bakery.context, { businessId: bakery.businessId, responseId, definition, answers }))).toBeNull();
      expect(await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId: "not-a-response", definition, answers }))).toBeNull();
      expect(await tx.select({ id: surveyAnswers.id }).from(surveyAnswers)).toEqual([]);

      expect(await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId, definition, answers }))).toMatchObject({ saved: ["recommend"] });
      // The response outlives its chat with its answers, and both go with the visitor's contact.
      await tx.delete(conversations).where(eq(conversations.id, chat));
      expect(await tx.select({ conversationId: surveyResponses.conversationId }).from(surveyResponses).where(eq(surveyResponses.id, responseId))).toEqual([{ conversationId: null }]);
      expect(await tx.select({ key: surveyAnswers.questionKey }).from(surveyAnswers).where(eq(surveyAnswers.responseId, responseId))).toEqual([{ key: "recommend" }]);
      await tx.delete(contacts).where(eq(contacts.id, contact!.id));
      expect(await tx.select({ id: surveyResponses.id }).from(surveyResponses).where(eq(surveyResponses.id, responseId))).toEqual([]);
      expect(await tx.select({ id: surveyAnswers.id }).from(surveyAnswers).where(eq(surveyAnswers.responseId, responseId))).toEqual([]);
    });
  });

  it("keeps one business's answers from another's team, and refuses a row the rules don't allow", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Granville Bakery");
      const survey = await chatSurvey(tx, cafe);
      const chat = await websiteChat(tx, cafe);
      const { responseId, definition } = (await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey })))!;
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId, definition, answers: [{ key: "recommend", status: "answered", value: 7 }] }));
      const seenBy = async (viewer: Cafe) => {
        await asOwner(tx, { userId: viewer.userId, businessId: viewer.businessId });
        try {
          return await tx.select({ key: surveyAnswers.questionKey }).from(surveyAnswers);
        } finally {
          await as(tx, null);
        }
      };
      expect(await seenBy(cafe)).toEqual([{ key: "recommend" }]);
      expect(await seenBy(bakery)).toEqual([]);
      // Another business's team can't write an answer into the café's response.
      await asOwner(tx, { userId: bakery.userId, businessId: bakery.businessId });
      const written = await failure(tx, (inner) => inner.insert(surveyAnswers).values({ businessId: cafe.businessId, responseId, questionKey: "why", status: "declined", source: "edit" }));
      await as(tx, null);
      expect(written).toMatchObject({ cause: { code: "42501" } });

      const refusedRow = (values: typeof surveyAnswers.$inferInsert) => failure(tx, (inner) => inner.insert(surveyAnswers).values(values));
      const row = { businessId: cafe.businessId, responseId, questionKey: "improve", source: "chat" as const };
      // An answer names a response of its own business.
      expect(await refusedRow({ ...row, businessId: bakery.businessId, status: "declined" })).toMatchObject({ cause: { code: "23503", constraint: "survey_answers_response_fk" } });
      // Only an answered question has a value, and it is text, a number, yes or no, or a list.
      expect(await refusedRow({ ...row, status: "answered" })).toMatchObject({ cause: { code: "23514", constraint: "survey_answers_value_when_answered" } });
      expect(await refusedRow({ ...row, status: "declined", value: "Shorter waits" })).toMatchObject({ cause: { code: "23514", constraint: "survey_answers_value_when_answered" } });
      expect(await refusedRow({ ...row, status: "answered", value: { text: "Shorter waits" } as never })).toMatchObject({ cause: { code: "23514", constraint: "survey_answers_value_type" } });
      expect(await refusedRow({ ...row, status: "answered", value: "Shorter waits", source: "guess" as never })).toMatchObject({ cause: { code: "23514" } });
      expect(await refusedRow({ ...row, questionKey: "Do better?", status: "declined" })).toMatchObject({ cause: { code: "23514" } });
      // A question has one answer in a response.
      expect(await refusedRow({ ...row, questionKey: "recommend", status: "declined" })).toMatchObject({ cause: { code: "23505", constraint: "survey_answers_response_question_unique" } });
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

describe.skipIf(!testUrl)("a QR sign of a receptionist that runs a survey, against PostgreSQL under RLS", () => {
  it("says on a scan whether the receptionist it opens runs a survey now", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      await tx.insert(businessPublicProfiles).values({ businessId: cafe.businessId, published: true, publishedAt: new Date() });
      const [sign] = await tx.insert(entryLinks).values({ businessId: cafe.businessId, receptionistId: cafe.visitsId, code: "tst2a3", label: "Front window" }).returning({ id: entryLinks.id });
      await tx.insert(entryLinks).values([
        { businessId: cafe.businessId, receptionistId: cafe.eventsId, code: "tst4b5", label: "Events board" },
        { businessId: cafe.businessId, receptionistId: cafe.mainId, code: "tst6c7", label: "Counter" },
      ]);
      // As the public /q/<code> route follows it: the worker's role, with no business context.
      const scan = async (code: string) => await asWorker(tx, () => followEntryLink(cafe.context, { code, count: false }));
      const runsSurvey = async (code: string) => {
        const destination = await scan(code);
        return destination?.kind === "page" ? destination.survey : undefined;
      };

      // No survey yet, then one that is published with nobody to ask it.
      expect(await scan("tst2a3")).toMatchObject({ businessId: cafe.businessId, entryLinkId: sign!.id, code: "tst2a3", receptionistId: cafe.visitsId, survey: false });
      const survey = await publishedSurvey(tx, cafe);
      expect(await runsSurvey("tst2a3")).toBe(false);

      // Its receptionist's sign says so, however the code is typed; the other receptionists' signs don't.
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { receptionistIds: [cafe.visitsId] } }));
      expect(await scan(" TST2A3 ")).toMatchObject({ code: "tst2a3", receptionistId: cafe.visitsId, survey: true });
      expect(await runsSurvey("tst4b5")).toBe(false);
      expect(await runsSurvey("tst6c7")).toBe(false);

      // A paused survey runs for no one, and a resumed one runs again.
      await owner(tx, cafe, (actor) => setSurveyStatusInTransaction(tx, { ...actor, surveyId: survey.id, status: "paused" }));
      expect(await runsSurvey("tst2a3")).toBe(false);
      await owner(tx, cafe, (actor) => setSurveyStatusInTransaction(tx, { ...actor, surveyId: survey.id, status: "active" }));
      expect(await runsSurvey("tst2a3")).toBe(true);

      // A paused receptionist's sign opens the business page, which the default receptionist answers without a survey.
      await owner(tx, cafe, (actor) => setReceptionistStatusInTransaction(tx, { ...actor, receptionistId: cafe.visitsId, status: "paused" }));
      expect(await scan("tst2a3")).toMatchObject({ receptionistId: cafe.mainId, survey: false });
      await owner(tx, cafe, (actor) => setReceptionistStatusInTransaction(tx, { ...actor, receptionistId: cafe.visitsId, status: "active" }));
      expect(await runsSurvey("tst2a3")).toBe(true);

      // Made the default one, it answers the business's own conversations, and its survey stops for it.
      await owner(tx, cafe, (actor) => makeDefaultReceptionistInTransaction(tx, { ...actor, receptionistId: cafe.visitsId }));
      expect(await scan("tst2a3")).toMatchObject({ receptionistId: cafe.visitsId, survey: false });

      // An archived survey runs for no one.
      await owner(tx, cafe, (actor) => makeDefaultReceptionistInTransaction(tx, { ...actor, receptionistId: cafe.mainId }));
      expect(await runsSurvey("tst2a3")).toBe(true);
      await owner(tx, cafe, (actor) => archiveSurveyInTransaction(tx, { ...actor, surveyId: survey.id }));
      expect(await runsSurvey("tst2a3")).toBe(false);
    });
  });
});

/** The survey.fill jobs queued for a response, oldest look first. */
async function fillJobs(tx: DatabaseTransaction, cafe: Cafe, responseId: string) {
  return await tx.select({ dedupeKey: outboxMessages.dedupeKey, payload: outboxMessages.payload, aggregateType: outboxMessages.aggregateType, availableAt: outboxMessages.availableAt }).from(outboxMessages)
    .where(and(eq(outboxMessages.businessId, cafe.businessId), eq(outboxMessages.topic, "survey.fill"), eq(outboxMessages.aggregateId, responseId)))
    .orderBy(asc(outboxMessages.availableAt));
}

/** Ends a call as the worker does when the caller hangs up. The call isn't billed, so the test needs none of the billing around it. */
async function endCall(tx: DatabaseTransaction, cafe: Cafe, callId: string, endedAt: Date) {
  await tx.update(calls).set({ billingExcluded: true }).where(eq(calls.id, callId));
  return await asWorker(tx, () => completeCall(cafe.context, { businessId: cafe.businessId, callId, status: "completed", endedAt: endedAt.toISOString(), disposition: "caller_finished", providerDurationSeconds: 60 }));
}

describe.skipIf(!testUrl)("the reading of a finished call's answers, against PostgreSQL under RLS", () => {
  it("is queued once when a survey call ends, and never for a call without a survey", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      const call = await surveyCall(tx, cafe);
      const responseId = await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, receptionistId: cafe.visitsId, channel: "voice", callId: call.callId });
      // A response that starts while its call runs queues nothing: the call's end will.
      expect(await fillJobs(tx, cafe, responseId!)).toEqual([]);
      const endedAt = new Date();
      expect(await endCall(tx, cafe, call.callId, endedAt)).toBe(true);
      const queued = await fillJobs(tx, cafe, responseId!);
      // The job names the call, so its logs and errors do too.
      expect(queued).toEqual([{ dedupeKey: `survey-response:${responseId}:fill`, payload: { responseId, callId: call.callId }, aggregateType: "survey_response", availableAt: expect.any(Date) }]);
      // It runs at once, beside the call's summary.
      const [summary] = await tx.select({ availableAt: outboxMessages.availableAt }).from(outboxMessages).where(eq(outboxMessages.dedupeKey, `call:${call.callId}:finalize`));
      expect(queued[0]!.availableAt.getTime()).toBe(summary!.availableAt.getTime());
      // A call ends once, so it is read once.
      expect(await endCall(tx, cafe, call.callId, endedAt)).toBe(false);
      expect(await fillJobs(tx, cafe, responseId!)).toHaveLength(1);
      // A call that ran no survey queues nothing.
      const plain = await surveyCall(tx, cafe, "+16045550143");
      expect(await endCall(tx, cafe, plain.callId, endedAt)).toBe(true);
      expect(await tx.select({ id: outboxMessages.id }).from(outboxMessages).where(and(eq(outboxMessages.businessId, cafe.businessId), eq(outboxMessages.topic, "survey.fill")))).toHaveLength(1);
    });
  });

  it("is queued by a response that starts after its call has ended", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      // The caller hung up as the call was answered: its end found no response to queue a reading for.
      const call = await surveyCall(tx, cafe);
      expect(await endCall(tx, cafe, call.callId, new Date())).toBe(true);
      expect(await tx.select({ id: outboxMessages.id }).from(outboxMessages).where(and(eq(outboxMessages.businessId, cafe.businessId), eq(outboxMessages.topic, "survey.fill")))).toEqual([]);
      const start = { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, receptionistId: cafe.visitsId, channel: "voice" as const, callId: call.callId };
      const responseId = await startResponse(tx, cafe, start);
      expect(await fillJobs(tx, cafe, responseId!)).toEqual([expect.objectContaining({ dedupeKey: `survey-response:${responseId}:fill`, payload: { responseId, callId: call.callId } })]);
      // A start delivered twice queues it no second time.
      expect(await startResponse(tx, cafe, start)).toBe(responseId);
      expect(await fillJobs(tx, cafe, responseId!)).toHaveLength(1);
    });
  });

  it("is given the call's turns that are kept, in order, the questions the caller heard and the day at the business", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Granville Bakery");
      const survey = await publishedSurvey(tx, cafe);
      const call = await surveyCall(tx, cafe);
      // Seven in the evening in Vancouver, which is the next day in UTC.
      await tx.update(calls).set({ startedAt: new Date("2026-12-02T03:00:00.000Z") }).where(eq(calls.id, call.callId));
      const responseId = (await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, receptionistId: cafe.visitsId, channel: "voice", callId: call.callId }))!;
      // The survey is published again with another question while the call is under way.
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { draft: { definition: longerDraft(), revision: 1 } } }));
      await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: survey.id, draftRevision: 2 }));
      const turn = { businessId: cafe.businessId, callId: call.callId, final: true };
      await tx.insert(transcripts).values([
        { ...turn, sequence: 3, speaker: "assistant", text: "Nine, thank you. What is the main reason for your score?" },
        { ...turn, sequence: 1, speaker: "assistant", text: "From 0 to 10, how likely are you to recommend us to a friend?" },
        { ...turn, sequence: 2, speaker: "caller", text: " [pressed 9]" },
        { ...turn, sequence: 4, speaker: "user", text: "The staff were lovely." },
        // A turn still being said when the call was cut, and one retention has let go of.
        { ...turn, sequence: 5, speaker: "caller", text: "And the", final: false },
        { ...turn, sequence: 6, speaker: "caller", text: "Gone.", expiresAt: new Date(Date.now() - 60_000) },
      ]);
      expect(await asWorker(tx, () => loadSurveyFillInput(cafe.context, { businessId: cafe.businessId, responseId }))).toEqual({
        kind: "call",
        responseId,
        callId: call.callId,
        conversationId: call.conversationId,
        definition: visitDraft(),
        turns: [
          { respondent: false, text: "From 0 to 10, how likely are you to recommend us to a friend?" },
          { respondent: true, text: " [pressed 9]" },
          { respondent: false, text: "Nine, thank you. What is the main reason for your score?" },
          { respondent: true, text: "The staff were lovely." },
        ],
        callDay: "2026-12-01",
      });
      // Nothing for another business, for an id that is none, or for a response that isn't there.
      expect(await asWorker(tx, () => loadSurveyFillInput(bakery.context, { businessId: bakery.businessId, responseId }))).toBeUndefined();
      expect(await asWorker(tx, () => loadSurveyFillInput(cafe.context, { businessId: cafe.businessId, responseId: "not-a-response" }))).toBeUndefined();
      expect(await asWorker(tx, () => loadSurveyFillInput(cafe.context, { businessId: cafe.businessId, responseId: randomUUID() }))).toBeUndefined();
      // Once it has been read, there is nothing left to read.
      expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, { businessId: cafe.businessId, responseId, entries: [], status: "declined" }))).toBe(true);
      expect(await asWorker(tx, () => loadSurveyFillInput(cafe.context, { businessId: cafe.businessId, responseId }))).toBeUndefined();
      // A response whose call was deleted before it was read has nothing to read either.
      const gone = await surveyCall(tx, cafe, "+16045550143");
      const orphan = (await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, channel: "voice", callId: gone.callId }))!;
      await tx.delete(calls).where(eq(calls.id, gone.callId));
      expect(await asWorker(tx, () => loadSurveyFillInput(cafe.context, { businessId: cafe.businessId, responseId: orphan }))).toBeUndefined();
    });
  });

  it("is saved once: the answers with the caller's words, how far the response got, the caller's language, the call's end and the contact the call has by then", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Granville Bakery");
      const survey = await publishedSurvey(tx, cafe);
      // A call from a browser starts with a contact that names nobody, as every such call does, and its response starts with that one.
      const [nobody] = await tx.insert(contacts).values({ businessId: cafe.businessId }).returning({ id: contacts.id });
      const [conversation] = await tx.insert(conversations).values({ businessId: cafe.businessId, contactId: nobody!.id, channel: "web_voice", receptionistId: cafe.visitsId }).returning({ id: conversations.id });
      const [call] = await tx.insert(calls).values({ businessId: cafe.businessId, conversationId: conversation!.id, contactId: nobody!.id, provider: "openai_live", providerCallId: `sess_${randomUUID()}`, transport: "web_voice", startedAt: new Date(), receptionistId: cafe.visitsId }).returning({ id: calls.id });
      const responseId = (await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, receptionistId: cafe.visitsId, channel: "web_voice", callId: call!.id }))!;
      const [started] = await tx.select({ startedAt: surveyResponses.startedAt, contactId: surveyResponses.contactId }).from(surveyResponses).where(eq(surveyResponses.id, responseId));
      expect(started!.contactId).toBe(nobody!.id);
      // The caller gave their name and number on the call, which is theirs from then on, and it ended four minutes after it started.
      const [contact] = await tx.insert(contacts).values({ businessId: cafe.businessId, name: "Sam Rivera", phone: "+16045550177" }).returning({ id: contacts.id });
      const endedAt = new Date(started!.startedAt.getTime() + 4 * 60_000);
      await tx.update(calls).set({ contactId: contact!.id }).where(eq(calls.id, call!.id));
      expect(await endCall(tx, cafe, call!.id, endedAt)).toBe(true);
      const long = `The wait. ${"It went on and on. ".repeat(40)}`.trim();
      const entries: SurveyFillEntry[] = [
        { key: "recommend", status: "answered", value: 4, quote: "[pressed 4]", source: "keypad" },
        { key: "why", status: "answered", value: long, quote: long, source: "voice" },
      ];
      const fill = { businessId: cafe.businessId, responseId, entries, status: "completed" as const, language: " FR-ca " };
      // Not through another business, and not into a response that isn't one.
      expect(await asWorker(tx, () => saveCallSurveyFill(bakery.context, { ...fill, businessId: bakery.businessId }))).toBe(false);
      expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, { ...fill, responseId: "not-a-response" }))).toBe(false);
      expect(await tx.select({ id: surveyAnswers.id }).from(surveyAnswers)).toEqual([]);

      expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, fill))).toBe(true);
      const saved = async () => await tx.select({ key: surveyAnswers.questionKey, status: surveyAnswers.status, value: surveyAnswers.value, quote: surveyAnswers.quote, source: surveyAnswers.source }).from(surveyAnswers).where(eq(surveyAnswers.responseId, responseId)).orderBy(asc(surveyAnswers.questionKey));
      expect(await saved()).toEqual([
        { key: "recommend", status: "answered", value: 4, quote: "[pressed 4]", source: "keypad" },
        // An open answer is kept whole, and the words beside it up to the longest quote.
        { key: "why", status: "answered", value: long, quote: long.slice(0, SURVEY_QUOTE_MAX_LENGTH).trim(), source: "voice" },
      ]);
      const response = async () => (await tx.select({ status: surveyResponses.status, language: surveyResponses.language, endedAt: surveyResponses.endedAt, contactId: surveyResponses.contactId }).from(surveyResponses).where(eq(surveyResponses.id, responseId)))[0];
      expect(await response()).toEqual({ status: "completed", language: "fr", endedAt, contactId: contact!.id });
      // The same job delivered twice, or a later reading, changes nothing.
      expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, { ...fill, entries: [{ key: "recommend", status: "unclear", quote: "Dunno", source: "voice" }], status: "partial", language: "en" }))).toBe(false);
      expect(await saved()).toHaveLength(2);
      expect((await saved())[0]).toMatchObject({ status: "answered", value: 4 });
      expect(await response()).toMatchObject({ status: "completed", language: "fr" });
    });
  });

  it("goes from the turns a call saved to its typed answers, as the worker's job does with a model's reading", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      await owner(tx, cafe, (actor) => updateSurveyInTransaction(tx, { ...actor, surveyId: survey.id, patch: { draft: { definition: longerDraft(), revision: 1 } } }));
      const published = await owner(tx, cafe, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: survey.id, draftRevision: 2 }));
      const call = await surveyCall(tx, cafe);
      const responseId = (await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: published.currentVersion!.id, receptionistId: cafe.visitsId, channel: "voice", callId: call.callId }))!;
      // The call's turns, saved as the worker saves them while it runs.
      const spoken: Array<["caller" | "assistant", string]> = [
        ["assistant", "Thanks for taking our short visit survey. Shall we start?"],
        ["caller", "Yeah, go ahead."],
        ["assistant", "From 0 to 10, how likely are you to recommend us to a friend?"],
        ["caller", "Hmm. [pressed 1] [pressed 0]"],
        ["assistant", "Ten, thank you. What is the main reason for your score?"],
        ["caller", "The baristas remembered my order, which was nice."],
        ["assistant", "Was this your first visit?"],
        ["caller", "No, I come every week."],
      ];
      for (const [index, [speaker, text]] of spoken.entries()) await asWorker(tx, () => saveLiveCallTurn(cafe.context, { businessId: cafe.businessId, callId: call.callId, sequence: index + 1, speaker, text }));
      expect(await endCall(tx, cafe, call.callId, new Date())).toBe(true);
      expect(await fillJobs(tx, cafe, responseId)).toHaveLength(1);

      const input = await asWorker(tx, () => loadSurveyFillInput(cafe.context, { businessId: cafe.businessId, responseId }));
      if (input?.kind !== "call") throw new Error("Expected a call's response to read.");
      expect(input.turns).toEqual(spoken.map(([speaker, text]) => ({ respondent: speaker === "caller", text })));
      // What a model proposed: a misread press, a reworded reason, and an answer in the caller's words.
      const fill = surveyFill(input.definition, {
        said: input.turns.filter((turn) => turn.respondent).map((turn) => turn.text),
        proposals: [
          { key: "recommend", status: "answered", value: "1", quote: "[pressed 1] [pressed 0]" },
          { key: "why", status: "answered", quote: "The staff remembered my order" },
          { key: "first_visit", status: "answered", value: "no", quote: "No, I come every week." },
        ],
        context: { today: input.callDay },
      });
      expect(fill.counts).toMatchObject({ answered: 2, unverified: 1 });
      expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, { businessId: cafe.businessId, responseId, entries: fill.entries, status: fill.status, language: "en" }))).toBe(true);

      expect(await tx.select({ key: surveyAnswers.questionKey, status: surveyAnswers.status, value: surveyAnswers.value, quote: surveyAnswers.quote, source: surveyAnswers.source }).from(surveyAnswers).where(eq(surveyAnswers.responseId, responseId)).orderBy(asc(surveyAnswers.questionKey))).toEqual([
        { key: "first_visit", status: "answered", value: false, quote: "No, I come every week", source: "voice" },
        // The keys the caller pressed are the answer, whatever the model made of them.
        { key: "recommend", status: "answered", value: 10, quote: "[pressed 1] [pressed 0]", source: "keypad" },
      ]);
      // The reason the model reworded was never said, so it isn't kept, and the response isn't complete.
      expect(await tx.select({ status: surveyResponses.status, language: surveyResponses.language, contactId: surveyResponses.contactId }).from(surveyResponses).where(eq(surveyResponses.id, responseId))).toEqual([{ status: "partial", language: "en", contactId: call.contactId }]);
    });
  });

  it("closes a response nobody answered, keeps unclear and skipped questions without a value, and never ends a response before it started", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await publishedSurvey(tx, cafe);
      const read = async (phone: string, fill: { entries: SurveyFillEntry[]; status: "completed" | "partial" | "declined"; language?: string | null }, endedBefore = 0) => {
        const call = await surveyCall(tx, cafe, phone);
        const responseId = (await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.currentVersion!.id, channel: "voice", callId: call.callId }))!;
        // The database starts a response between two milliseconds, and a time read from it has lost what comes after the millisecond.
        await tx.update(surveyResponses).set({ startedAt: sql`date_trunc('milliseconds', ${surveyResponses.startedAt}) + interval '456 microseconds'` }).where(eq(surveyResponses.id, responseId));
        const [started] = await tx.select({ startedAt: surveyResponses.startedAt }).from(surveyResponses).where(eq(surveyResponses.id, responseId));
        // The worker's clock can be behind the database's.
        await endCall(tx, cafe, call.callId, new Date(started!.startedAt.getTime() - endedBefore));
        expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, { businessId: cafe.businessId, responseId, ...fill }))).toBe(true);
        const [response] = await tx.select({ status: surveyResponses.status, language: surveyResponses.language, endedAt: surveyResponses.endedAt, contactId: surveyResponses.contactId }).from(surveyResponses).where(eq(surveyResponses.id, responseId));
        // Each of these calls ended, as its end is read, before its response started: the response ends with its start, to the microsecond.
        expect(await tx.select({ endedAtItsStart: sql<boolean>`${surveyResponses.endedAt} = ${surveyResponses.startedAt}` }).from(surveyResponses).where(eq(surveyResponses.id, responseId))).toEqual([{ endedAtItsStart: true }]);
        const answers = await tx.select({ key: surveyAnswers.questionKey, status: surveyAnswers.status, value: surveyAnswers.value, quote: surveyAnswers.quote, source: surveyAnswers.source }).from(surveyAnswers).where(eq(surveyAnswers.responseId, responseId)).orderBy(asc(surveyAnswers.questionKey));
        return { response: response!, answers, startedAt: started!.startedAt, contactId: call.contactId };
      };
      // The caller hung up during the opening: no answer, no language, and still a response that is over.
      const silent = await read("+16045550101", { entries: [], status: "declined" });
      expect(silent.answers).toEqual([]);
      expect(silent.response).toEqual({ status: "declined", language: null, endedAt: silent.startedAt, contactId: silent.contactId });
      // An unclear reply and a skipped question keep the caller's words and no value, even when one is handed in.
      const vague = await read("+16045550102", { entries: [{ key: "recommend", status: "unclear", value: 7, quote: "Pretty good", source: "voice" }, { key: "why", status: "declined", quote: "Skip that", source: "voice" }], status: "completed", language: "und" });
      expect(vague.answers).toEqual([
        { key: "recommend", status: "unclear", value: null, quote: "Pretty good", source: "voice" },
        { key: "why", status: "declined", value: null, quote: "Skip that", source: "voice" },
      ]);
      expect(vague.response).toMatchObject({ status: "completed", language: null });
      // A call that ended, by the worker's clock, before the database started its response.
      const skewed = await read("+16045550103", { entries: [], status: "declined" }, 5_000);
      expect(skewed.response.endedAt).toEqual(skewed.startedAt);
    });
  });
});

describe.skipIf(!testUrl)("the settling of a chat's response once its visitor has left, against PostgreSQL under RLS", () => {
  const today = { today: "2026-12-01" };
  const HOUR = 60 * 60_000;

  /** A chat's response, started with the visitor's first message at `at`. */
  async function startedChat(tx: DatabaseTransaction, cafe: Cafe, at: Date) {
    const survey = await chatSurvey(tx, cafe);
    const chat = await websiteChat(tx, cafe);
    const opened = (await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey })))!;
    await tx.update(surveyResponses).set({ startedAt: at }).where(eq(surveyResponses.id, opened.responseId));
    await sayAt(tx, cafe, chat, "inbound", "Yes, go ahead.", at);
    return { survey, chat, responseId: opened.responseId, definition: opened.definition };
  }

  async function sayAt(tx: DatabaseTransaction, cafe: Cafe, conversationId: string, direction: "inbound" | "outbound", body: string, at: Date) {
    await tx.insert(messages).values({ businessId: cafe.businessId, conversationId, direction, channel: "web_chat", body, createdAt: at });
  }

  const settle = (tx: DatabaseTransaction, cafe: Cafe, responseId: string, now: Date) => asWorker(tx, () => settleChatSurveyResponse(cafe.context, { businessId: cafe.businessId, responseId, now }));
  const response = async (tx: DatabaseTransaction, responseId: string) => (await tx.select({ status: surveyResponses.status, endedAt: surveyResponses.endedAt }).from(surveyResponses).where(eq(surveyResponses.id, responseId)))[0];

  it("is looked at for the first time when a chat that lasted up to an hour would be over", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const survey = await chatSurvey(tx, cafe);
      const chat = await websiteChat(tx, cafe);
      const opened = (await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey })))!;
      const [started] = await tx.select({ startedAt: surveyResponses.startedAt }).from(surveyResponses).where(eq(surveyResponses.id, opened.responseId));
      const lookAt = new Date(started!.startedAt.getTime() + WIDGET_CHAT_IDLE_CLOSE_MS + SURVEY_CHAT_SETTLE_MARGIN_MS);
      expect(chatSurveySettleAt(started!.startedAt)).toEqual(lookAt);
      expect(SURVEY_CHAT_SETTLE_MARGIN_MS).toBe(HOUR);
      expect(await fillJobs(tx, cafe, opened.responseId)).toEqual([{ dedupeKey: `survey-response:${opened.responseId}:fill:${lookAt.getTime()}`, payload: { responseId: opened.responseId }, aggregateType: "survey_response", availableAt: lookAt }]);
      // The chat's later messages find the response and queue no second look.
      await say(tx, cafe, chat, "outbound", "From 0 to 10, how likely are you to recommend us?");
      expect(await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey }))).toMatchObject({ responseId: opened.responseId });
      expect(await fillJobs(tx, cafe, opened.responseId)).toHaveLength(1);
    });
  });

  it("leaves a chat that can still go on, and looks again once it would be over", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const start = new Date("2026-12-01T18:00:00.000Z");
      const { chat, responseId, definition } = await startedChat(tx, cafe, start);
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId, definition, answers: [{ key: "recommend", status: "answered", value: 9 }], context: today }));
      // The visitor came back twenty hours later and wrote again.
      const back = new Date(start.getTime() + 20 * HOUR);
      await sayAt(tx, cafe, chat, "inbound", "Sorry, I'm back.", back);
      const first = new Date(start.getTime() + 25 * HOUR);
      const lookAt = new Date(back.getTime() + 25 * HOUR);
      expect(await settle(tx, cafe, responseId, first)).toEqual({ outcome: "waiting", lookAt });
      expect(await response(tx, responseId)).toEqual({ status: "started", endedAt: null });
      expect((await fillJobs(tx, cafe, responseId)).map((job) => job.availableAt)).toContainEqual(lookAt);
      // The same look made twice, as by a job delivered twice, queues one look.
      expect(await settle(tx, cafe, responseId, first)).toEqual({ outcome: "waiting", lookAt });
      expect((await fillJobs(tx, cafe, responseId)).filter((job) => job.availableAt.getTime() === lookAt.getTime())).toHaveLength(1);
      // A second short of a day without a message, the chat can still go on.
      expect(await settle(tx, cafe, responseId, new Date(back.getTime() + WIDGET_CHAT_IDLE_CLOSE_MS - 1_000))).toMatchObject({ outcome: "waiting" });
    });
  });

  it("settles a response its visitor left: partial with what they answered, ended with the chat's last message", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const start = new Date("2026-12-01T18:00:00.000Z");
      const { chat, responseId, definition } = await startedChat(tx, cafe, start);
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId, definition, answers: [{ key: "recommend", status: "answered", value: 4 }, { key: "waited", status: "declined" }], context: today }));
      const last = new Date(start.getTime() + 6 * 60_000);
      await sayAt(tx, cafe, chat, "outbound", "What is one thing we could do better?", last);
      const look = new Date(last.getTime() + WIDGET_CHAT_IDLE_CLOSE_MS);
      expect(await settle(tx, cafe, responseId, look)).toEqual({ outcome: "settled", status: "partial", changed: true });
      expect(await response(tx, responseId)).toEqual({ status: "partial", endedAt: last });
      // The answers stay as they were saved.
      expect(await tx.select({ key: surveyAnswers.questionKey, status: surveyAnswers.status }).from(surveyAnswers).where(eq(surveyAnswers.responseId, responseId)).orderBy(asc(surveyAnswers.questionKey))).toEqual([{ key: "recommend", status: "answered" }, { key: "waited", status: "declined" }]);
      // A later look finds it settled, changes nothing and queues nothing more.
      const jobs = await fillJobs(tx, cafe, responseId);
      expect(await settle(tx, cafe, responseId, new Date(look.getTime() + HOUR))).toEqual({ outcome: "settled", status: "partial", changed: false });
      expect(await response(tx, responseId)).toEqual({ status: "partial", endedAt: last });
      expect(await fillJobs(tx, cafe, responseId)).toEqual(jobs);
    });
  });

  it("looks again at a response its visitor goes on with after it was settled", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const start = new Date("2026-12-01T18:00:00.000Z");
      const { chat, responseId, definition } = await startedChat(tx, cafe, start);
      const of = { businessId: cafe.businessId, responseId, definition, context: today };
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...of, answers: [{ key: "recommend", status: "answered", value: 4 }], now: new Date(start.getTime() + 60_000) }));
      // The visitor left, and the look that found the chat over settled the response. It was the last look queued.
      expect(await settle(tx, cafe, responseId, new Date(start.getTime() + 25 * HOUR))).toEqual({ outcome: "settled", status: "partial", changed: true });
      const before = await fillJobs(tx, cafe, responseId);
      // A team member writes to them the day after, the visitor answers within the day, and the receptionist takes one more answer.
      await sayAt(tx, cafe, chat, "outbound", "Sorry about your visit. Can you tell us more?", new Date(start.getTime() + 30 * HOUR));
      const back = new Date(start.getTime() + 31 * HOUR);
      await sayAt(tx, cafe, chat, "inbound", "Yes, we waited a long time.", back);
      expect(await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...of, answers: [{ key: "waited", status: "answered", value: true }], now: back }))).toMatchObject({ status: "started" });
      expect(await response(tx, responseId)).toEqual({ status: "started", endedAt: null });
      // The response is under way again, so it gets a look of its own for when this chat would be over.
      const lookAt = chatSurveySettleAt(back);
      const queued = await fillJobs(tx, cafe, responseId);
      // Found by what is new rather than by its place: the first look was queued a day after the test ran, which can come after this one.
      expect(queued.filter((job) => !before.some((old) => old.dedupeKey === job.dedupeKey))).toEqual([expect.objectContaining({ dedupeKey: `survey-response:${responseId}:fill:${lookAt.getTime()}`, availableAt: lookAt })]);
      // An answer saved while it is under way queues nothing more, and that look settles it.
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...of, answers: [{ key: "improve", status: "declined" }], now: back }));
      expect(await fillJobs(tx, cafe, responseId)).toHaveLength(queued.length);
      expect(await settle(tx, cafe, responseId, lookAt)).toEqual({ outcome: "settled", status: "partial", changed: true });
      expect(await response(tx, responseId)).toEqual({ status: "partial", endedAt: back });
    });
  });

  it("counts the days of a condition from the day the response started, however long the chat went on", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      // A question that is asked only of a visitor who comes back within two days of the day they answer.
      const draft: SurveyDefinition = {
        ...visitDraft(),
        closings: [],
        questions: [
          { key: "back", label: "Back", ask: "When will you visit us next?", type: "date", required: true },
          { key: "table", label: "Table", ask: "Shall we keep a table for you?", type: "yes_no", required: false, onlyIf: { question: "back", operator: "within_days", value: 2 } },
        ],
      };
      const published = await owner(tx, cafe, async (actor) => {
        const created = await createSurveyInTransaction(tx, { ...actor, survey: { name: "Next visit", draft } });
        return await publishSurveyInTransaction(tx, { ...actor, surveyId: created.id, draftRevision: created.draftRevision });
      });
      const chat = await websiteChat(tx, cafe);
      const opened = (await asWorker(tx, () => openChatSurveyResponse(cafe.context, { businessId: cafe.businessId, conversationId: chat, survey: { id: published.id, versionId: published.currentVersion!.id, definition: draft } })))!;
      // The chat starts at ten in the morning of December 1 at the café, and the visitor says they are back that same day.
      const start = new Date("2026-12-01T18:00:00.000Z");
      await tx.update(surveyResponses).set({ startedAt: start }).where(eq(surveyResponses.id, opened.responseId));
      await sayAt(tx, cafe, chat, "inbound", "Yes, go ahead.", start);
      const of = { businessId: cafe.businessId, responseId: opened.responseId, definition: draft };
      expect(await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { ...of, answers: [{ key: "back", status: "answered", value: "2026-12-01" }], context: { today: "2026-12-01" }, now: start }))).toMatchObject({ status: "started" });
      // They chat about other things until the early hours of December 3 and leave without answering the second question.
      await sayAt(tx, cafe, chat, "inbound", "Do you have oat milk?", new Date(start.getTime() + 20 * HOUR));
      const last = new Date(start.getTime() + 40 * HOUR);
      await sayAt(tx, cafe, chat, "inbound", "Thanks!", last);
      // Counted from the chat's last day, December 1 would be in the past and the second question would no longer apply: the response would be complete.
      expect(await settle(tx, cafe, opened.responseId, new Date(last.getTime() + 25 * HOUR))).toEqual({ outcome: "settled", status: "partial", changed: true });
    });
  });

  it("settles a response nobody answered as declined, and one whose chat was closed or is gone at once", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const start = new Date("2026-12-01T18:00:00.000Z");
      // The visitor read the opening, wrote once and left.
      const silent = await startedChat(tx, cafe, start);
      expect(await settle(tx, cafe, silent.responseId, new Date(start.getTime() + 25 * HOUR))).toEqual({ outcome: "settled", status: "declined", changed: true });
      expect(await response(tx, silent.responseId)).toEqual({ status: "declined", endedAt: start });
      // A chat that was closed is over, however little time has passed.
      const closed = await startedChat(tx, cafe, start);
      await tx.update(conversations).set({ status: "closed" }).where(eq(conversations.id, closed.chat));
      expect(await settle(tx, cafe, closed.responseId, new Date(start.getTime() + HOUR))).toEqual({ outcome: "settled", status: "declined", changed: true });
      // So is one that was deleted, whose response and answers stay.
      const deleted = await startedChat(tx, cafe, start);
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId: deleted.responseId, definition: deleted.definition, answers: [{ key: "recommend", status: "answered", value: 10 }], context: today }));
      await tx.delete(conversations).where(eq(conversations.id, deleted.chat));
      expect(await settle(tx, cafe, deleted.responseId, new Date(start.getTime() + HOUR))).toEqual({ outcome: "settled", status: "partial", changed: true });
      expect(await response(tx, deleted.responseId)).toEqual({ status: "partial", endedAt: start });
    });
  });

  it("never ends a response before the microsecond it started in", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const start = new Date("2026-12-01T18:00:00.000Z");
      // The database starts a response between two milliseconds, and a time read from it has lost what comes after the millisecond.
      const between = async () => {
        const chat = await startedChat(tx, cafe, start);
        await tx.update(surveyResponses).set({ startedAt: sql`${surveyResponses.startedAt} + interval '456 microseconds'` }).where(eq(surveyResponses.id, chat.responseId));
        return chat;
      };
      const endedAtItsStart = async (responseId: string) => (await tx.select({ same: sql<boolean>`${surveyResponses.endedAt} = ${surveyResponses.startedAt}` }).from(surveyResponses).where(eq(surveyResponses.id, responseId)))[0]?.same;
      // Nothing came after the start, so the chat's last moment, as it is read, falls before it.
      const left = await between();
      expect(await settle(tx, cafe, left.responseId, new Date(start.getTime() + 25 * HOUR))).toEqual({ outcome: "settled", status: "declined", changed: true });
      expect(await endedAtItsStart(left.responseId)).toBe(true);
      // A visitor stops the survey on a server whose clock is behind the database's.
      const stopped = await between();
      expect(await asWorker(tx, () => finishChatSurveyResponse(cafe.context, { businessId: cafe.businessId, responseId: stopped.responseId, definition: stopped.definition, context: today, now: new Date(start.getTime() - 5_000) }))).toMatchObject({ status: "declined" });
      expect(await endedAtItsStart(stopped.responseId)).toBe(true);
    });
  });

  it("counts a team member's take-over as the chat going on", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const start = new Date("2026-12-01T18:00:00.000Z");
      const { chat, responseId } = await startedChat(tx, cafe, start);
      const joined = new Date(start.getTime() + 23 * HOUR);
      await tx.update(conversations).set({ automationState: "human_handoff", automationPausedAt: joined }).where(eq(conversations.id, chat));
      expect(await settle(tx, cafe, responseId, new Date(start.getTime() + 25 * HOUR))).toEqual({ outcome: "waiting", lookAt: new Date(joined.getTime() + 25 * HOUR) });
      // Handed back to the receptionist, the chat is as quiet as its last message says.
      await tx.update(conversations).set({ automationState: "ai_active" }).where(eq(conversations.id, chat));
      expect(await settle(tx, cafe, responseId, new Date(start.getTime() + 25 * HOUR))).toEqual({ outcome: "settled", status: "declined", changed: true });
    });
  });

  it("keeps looking at a response the visitor stopped or finished while the chat goes on, and leaves it as it is once the chat is over", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const start = new Date("2026-12-01T18:00:00.000Z");
      // One visitor said no thanks, and kept chatting.
      const stopped = await startedChat(tx, cafe, start);
      const stoppedAt = new Date(start.getTime() + 60_000);
      expect(await asWorker(tx, () => finishChatSurveyResponse(cafe.context, { businessId: cafe.businessId, responseId: stopped.responseId, definition: stopped.definition, context: today, now: stoppedAt }))).toMatchObject({ status: "declined" });
      await sayAt(tx, cafe, stopped.chat, "inbound", "Are you open on Sunday?", new Date(start.getTime() + 10 * HOUR));
      // They could still take the survey after all, so the response gets another look.
      expect(await settle(tx, cafe, stopped.responseId, new Date(start.getTime() + 25 * HOUR))).toEqual({ outcome: "waiting", lookAt: new Date(start.getTime() + 35 * HOUR) });
      expect(await response(tx, stopped.responseId)).toEqual({ status: "declined", endedAt: stoppedAt });
      // They did, answered one question and left: that is what the next look settles.
      await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId: stopped.responseId, definition: stopped.definition, answers: [{ key: "recommend", status: "answered", value: 8 }], context: today }));
      expect(await response(tx, stopped.responseId)).toEqual({ status: "started", endedAt: null });
      expect(await settle(tx, cafe, stopped.responseId, new Date(start.getTime() + 35 * HOUR))).toEqual({ outcome: "settled", status: "partial", changed: true });
      expect(await response(tx, stopped.responseId)).toEqual({ status: "partial", endedAt: new Date(start.getTime() + 10 * HOUR) });

      // Another finished the survey: once the chat is over, the response is left as they left it.
      const finished = await startedChat(tx, cafe, start);
      const done = await asWorker(tx, () => saveChatSurveyAnswers(cafe.context, { businessId: cafe.businessId, responseId: finished.responseId, definition: finished.definition, answers: [{ key: "recommend", status: "answered", value: 9 }, { key: "improve", status: "declined" }, { key: "follow_up", status: "answered", value: false }], context: today, now: new Date(start.getTime() + 5 * 60_000) }));
      expect(done).toMatchObject({ status: "completed" });
      const before = await response(tx, finished.responseId);
      expect(await settle(tx, cafe, finished.responseId, new Date(start.getTime() + 25 * HOUR))).toEqual({ outcome: "settled", status: "completed", changed: false });
      expect(await response(tx, finished.responseId)).toEqual(before);
    });
  });

  it("settles only a website chat's response of the business", async () => {
    await rollbackTest(async (tx) => {
      const cafe = await seedCafe(tx);
      const bakery = await seedCafe(tx, "Granville Bakery");
      const start = new Date("2026-12-01T18:00:00.000Z");
      const { survey, responseId } = await startedChat(tx, cafe, start);
      const later = new Date(start.getTime() + 25 * HOUR);
      expect(await asWorker(tx, () => settleChatSurveyResponse(bakery.context, { businessId: bakery.businessId, responseId, now: later }))).toBeUndefined();
      expect(await settle(tx, cafe, "not-a-response", later)).toBeUndefined();
      expect(await settle(tx, cafe, randomUUID(), later)).toBeUndefined();
      // A call's response is read from its transcript, never settled as a chat's.
      const call = await surveyCall(tx, cafe);
      const callResponse = (await startResponse(tx, cafe, { surveyId: survey.id, surveyVersionId: survey.versionId, channel: "voice", callId: call.callId }))!;
      expect(await settle(tx, cafe, callResponse, later)).toBeUndefined();
      expect(await response(tx, callResponse)).toEqual({ status: "started", endedAt: null });
      expect(await response(tx, responseId)).toEqual({ status: "started", endedAt: null });
      // And a chat's response is never saved as a call's reading.
      expect(await asWorker(tx, () => saveCallSurveyFill(cafe.context, { businessId: cafe.businessId, responseId, entries: [], status: "declined" }))).toBe(false);
      expect(await asWorker(tx, () => loadSurveyFillInput(cafe.context, { businessId: cafe.businessId, responseId }))).toEqual({ kind: "chat", responseId });
    });
  });
});
