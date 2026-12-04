import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";

import { auditLogs, enqueueOutbox, receptionistProfiles, surveyPlacements, surveyVersions, surveys, type DatabaseTransaction } from "@lobbystack/db";
import {
  emptySurveyDefinition,
  isUuid,
  readSurveyDefinition,
  sameSurveyDefinition,
  validateSurveyDefinition,
  MAX_SURVEYS_PER_BUSINESS,
  type SurveyDefinition,
  type SurveyIssue,
  type SurveyKind,
  type SurveyStatus,
} from "@lobbystack/shared";

import { failure } from "../requestHelpers";
import { surveyFitsCalls } from "./surveyCallLength";
import type { SurveyCreateInput, SurveyPatch } from "./surveyInput";

// Surveys a receptionist runs on a call or in a chat (migration 0161,
// docs/features/surveys.md). A survey keeps the draft its owner edits and,
// once published, numbered versions that never change. Conversations run the
// current version, so editing a running survey changes nothing until it is
// published again, and every response knows the exact questions it answered.
// A survey runs for its receptionists while it is active. A published survey
// is archived, never deleted, so its responses are kept. Callers authorize:
// reading is for anyone on the team, every change for owners and admins.

/** The version of a survey that conversations run. */
export type SurveyVersionRef = { id: string; version: number; publishedAt: Date };

/** A survey as the dashboard lists it. */
export type SurveySummary = {
  id: string;
  name: string;
  kind: SurveyKind;
  status: SurveyStatus;
  /** Questions in the draft. */
  questionCount: number;
  /** The version conversations run; null until the survey is first published. */
  currentVersion: SurveyVersionRef | null;
  /** Whether the draft differs from that version, so publishing would change what runs. */
  unpublishedChanges: boolean;
  /** The receptionists whose conversations are this survey. One that was archived, or made the default one, since it was chosen is left out: neither runs a survey. */
  receptionistIds: string[];
  /** Days before the same phone or browser counts as a new respondent again. */
  repeatDays: number;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
};

/** A survey with its draft, as the editor opens it. */
export type Survey = SurveySummary & {
  draft: SurveyDefinition;
  /** Goes up with every saved edit of the draft; an edit and a publication name the one they read. */
  draftRevision: number;
  /** What keeps the draft from being published, in the editor's order; empty when nothing does. */
  draftIssues: SurveyIssue[];
  /** The questions conversations run now, whose keys an editor keeps; null until the survey is first published. */
  published: SurveyDefinition | null;
};

/** Which surveys a list shows: the ones in use, or the archived ones. */
export type SurveyListView = "current" | "archived";

// More than a business may keep in use, so the first list is never cut short; the archive shows its newest.
const LIST_LIMIT = 200;

const notFound = () => failure("Survey not found.", 404, "survey_not_found");
const archived = () => failure("This survey is archived. Restore it to change it.", 409, "survey_archived");
const draftConflict = () => failure("Someone else changed this survey's draft. Reload it to see their changes.", 409, "survey_draft_conflict");

/** Holds the business's surveys until the transaction ends, so two adds can't both take the last place, nor two installs the same name. */
export async function lockSurveys(tx: DatabaseTransaction, businessId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`surveys:${businessId}`}, 0))`);
}

/** A 409 error once the business keeps the most surveys it may, archived ones aside. Call it holding lockSurveys. */
async function requireRoom(tx: DatabaseTransaction, businessId: string): Promise<void> {
  const [counted] = await tx.select({ total: sql<number>`count(*)::int` }).from(surveys).where(and(eq(surveys.businessId, businessId), ne(surveys.status, "archived")));
  if ((counted?.total ?? 0) >= MAX_SURVEYS_PER_BUSINESS) throw failure(`A business can keep up to ${MAX_SURVEYS_PER_BUSINESS} surveys. Archive one to add another.`, 409, "survey_limit");
}

/** What every list and view reads of a survey, beside its current version when it has one. */
const summaryColumns = {
  id: surveys.id,
  name: surveys.name,
  kind: surveys.kind,
  status: surveys.status,
  repeatDays: surveys.repeatDays,
  createdAt: surveys.createdAt,
  updatedAt: surveys.updatedAt,
  archivedAt: surveys.archivedAt,
  questionCount: sql<number>`case when jsonb_typeof(${surveys.draft} -> 'questions') = 'array' then jsonb_array_length(${surveys.draft} -> 'questions') else 0 end`,
  versionId: surveyVersions.id,
  version: surveyVersions.version,
  publishedAt: surveyVersions.createdAt,
  // Both are saved in the shape readSurveyDefinition gives, so a difference is a real one.
  unpublishedChanges: sql<boolean>`coalesce(${surveys.draft} <> ${surveyVersions.definition}, false)`,
  receptionistIds: sql<string[]>`coalesce((
    select array_agg(placement.receptionist_id::text order by placement.created_at, placement.id)
    from public.survey_placements placement
    join public.receptionist_profiles receptionist on receptionist.business_id = placement.business_id and receptionist.id = placement.receptionist_id
    where placement.business_id = ${surveys.businessId} and placement.survey_id = ${surveys.id} and receptionist.archived_at is null and not receptionist.is_default
  ), '{}'::text[])`,
};

type SummaryRow = {
  id: string;
  name: string;
  kind: SurveyKind;
  status: SurveyStatus;
  repeatDays: number;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  questionCount: number;
  versionId: string | null;
  version: number | null;
  publishedAt: Date | null;
  unpublishedChanges: boolean;
  receptionistIds: string[];
};

function summaryOf(row: SummaryRow): SurveySummary {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    status: row.status,
    questionCount: row.questionCount,
    currentVersion: row.versionId && row.version !== null && row.publishedAt ? { id: row.versionId, version: row.version, publishedAt: row.publishedAt } : null,
    unpublishedChanges: row.unpublishedChanges,
    receptionistIds: row.receptionistIds,
    repeatDays: row.repeatDays,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    archivedAt: row.archivedAt,
  };
}

const currentVersionJoin = and(eq(surveyVersions.businessId, surveys.businessId), eq(surveyVersions.id, surveys.currentVersionId));

/**
 * The business's surveys without their drafts: the ones in use, newest
 * first, or the 200 archived most recently.
 */
export async function listSurveysInTransaction(tx: DatabaseTransaction, input: { businessId: string; view?: SurveyListView | undefined }): Promise<SurveySummary[]> {
  const isArchived = input.view === "archived";
  const rows = await tx.select(summaryColumns).from(surveys)
    .leftJoin(surveyVersions, currentVersionJoin)
    .where(and(eq(surveys.businessId, input.businessId), isArchived ? eq(surveys.status, "archived") : ne(surveys.status, "archived")))
    .orderBy(desc(isArchived ? surveys.archivedAt : surveys.createdAt), desc(surveys.id))
    .limit(LIST_LIMIT);
  return rows.map(summaryOf);
}

async function readSurvey(tx: DatabaseTransaction, input: { businessId: string; surveyId: string }): Promise<Survey | null> {
  if (!isUuid(input.surveyId)) return null;
  const [row] = await tx.select({ ...summaryColumns, draft: surveys.draft, draftRevision: surveys.draftRevision, published: surveyVersions.definition }).from(surveys)
    .leftJoin(surveyVersions, currentVersionJoin)
    .where(and(eq(surveys.businessId, input.businessId), eq(surveys.id, input.surveyId)))
    .limit(1);
  if (!row) return null;
  const draft = readSurveyDefinition(row.draft);
  return { ...summaryOf(row), draft, draftRevision: row.draftRevision, draftIssues: validateSurveyDefinition(draft), published: row.versionId ? readSurveyDefinition(row.published) : null };
}

async function requireSurvey(tx: DatabaseTransaction, input: { businessId: string; surveyId: string }): Promise<Survey> {
  const survey = await readSurvey(tx, input);
  if (!survey) throw notFound();
  return survey;
}

/** One survey with its draft, or null for one the business doesn't have. */
export async function getSurveyInTransaction(tx: DatabaseTransaction, input: { businessId: string; surveyId: string }): Promise<Survey | null> {
  return await readSurvey(tx, input);
}

type LockedSurvey = { id: string; name: string; status: SurveyStatus; draft: Record<string, unknown>; draftRevision: number; currentVersionId: string | null; repeatDays: number };

/** The survey's row, held until the transaction ends, so two changes to one survey take turns. */
async function lockSurvey(tx: DatabaseTransaction, input: { businessId: string; surveyId: string }): Promise<LockedSurvey> {
  if (!isUuid(input.surveyId)) throw notFound();
  const [row] = await tx.select({ id: surveys.id, name: surveys.name, status: surveys.status, draft: surveys.draft, draftRevision: surveys.draftRevision, currentVersionId: surveys.currentVersionId, repeatDays: surveys.repeatDays })
    .from(surveys)
    .where(and(eq(surveys.businessId, input.businessId), eq(surveys.id, input.surveyId)))
    .limit(1)
    .for("update");
  if (!row) throw notFound();
  return row;
}

const ownSurvey = (businessId: string, surveyId: string) => and(eq(surveys.businessId, businessId), eq(surveys.id, surveyId));

async function writeAudit(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string | null; eventType: string; surveyId: string; payload: Record<string, unknown> }): Promise<void> {
  await tx.insert(auditLogs).values({ businessId: input.businessId, ...(input.actorUserId ? { actorUserId: input.actorUserId } : {}), eventType: input.eventType, entityType: "survey", entityId: input.surveyId, payload: input.payload });
}

/**
 * Conversations read a receptionist's survey from the business's snapshot,
 * so a change to what runs refreshes it. Saving a draft changes nothing
 * that runs, and so refreshes nothing. `mark` tells one refresh from the
 * next for the same reason: the time, unless the caller has something surer.
 */
async function refreshSnapshotForSurvey(tx: DatabaseTransaction, businessId: string, surveyId: string, reason: string, mark: string | number = Date.now()): Promise<void> {
  await enqueueOutbox(tx, { topic: "snapshot.refresh", businessId, aggregateType: "survey", aggregateId: surveyId, dedupeKey: `snapshot:${businessId}:survey:${surveyId}:${reason}:${mark}`, payload: { businessId, reason } });
}

/**
 * Adds a survey as a draft, empty unless it starts from one. A 409 error once
 * the business keeps the most surveys it may. A survey installed from the
 * template library names its template in the audit row.
 */
export async function createSurveyInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; survey: SurveyCreateInput },
): Promise<Survey> {
  const { businessId, survey } = input;
  await lockSurveys(tx, businessId);
  await requireRoom(tx, businessId);
  const [created] = await tx.insert(surveys).values({
    businessId,
    name: survey.name,
    draft: survey.draft ?? emptySurveyDefinition(),
    ...(input.actorUserId ? { createdByUserId: input.actorUserId } : {}),
  }).returning({ id: surveys.id });
  if (!created) throw new Error("Survey could not be created.");
  await writeAudit(tx, { businessId, actorUserId: input.actorUserId, eventType: "survey.created", surveyId: created.id, payload: { name: survey.name, ...(survey.template ? { template: survey.template } : {}) } });
  return await requireSurvey(tx, { businessId, surveyId: created.id });
}

/**
 * Receptionists a survey may be given: the business's own, not archived, and
 * not the default one, which answers the business's own calls and those of
 * every paused receptionist. Paused ones are allowed: the survey runs for
 * them once they resume.
 */
async function requireSurveyReceptionists(tx: DatabaseTransaction, businessId: string, receptionistIds: string[]): Promise<void> {
  if (!receptionistIds.length) return;
  const rows = await tx.select({ id: receptionistProfiles.id, isDefault: receptionistProfiles.isDefault }).from(receptionistProfiles)
    .where(and(eq(receptionistProfiles.businessId, businessId), inArray(receptionistProfiles.id, receptionistIds), sql`${receptionistProfiles.archivedAt} is null`));
  if (rows.length !== receptionistIds.length) throw failure("A receptionist was not found, or is archived.", 404, "receptionist_not_found");
  if (rows.some((row) => row.isDefault)) throw failure("The default receptionist answers the business's own calls, so it can't run a survey. Add a receptionist for the survey.", 409, "default_receptionist");
}

/**
 * Makes `receptionistIds` the receptionists that run the survey, and says
 * whether that changed anything. A 409 error when one of them runs another
 * survey: a receptionist runs one at most.
 */
async function placeSurvey(tx: DatabaseTransaction, input: { businessId: string; actorUserId: string | null; surveyId: string; receptionistIds: string[] }): Promise<boolean> {
  const { businessId, surveyId } = input;
  const placed = await tx.select({ id: surveyPlacements.id, receptionistId: surveyPlacements.receptionistId }).from(surveyPlacements)
    .where(and(eq(surveyPlacements.businessId, businessId), eq(surveyPlacements.surveyId, surveyId)));
  const wanted = new Set(input.receptionistIds);
  const has = new Set(placed.map((row) => row.receptionistId));
  const removed = placed.filter((row) => !wanted.has(row.receptionistId));
  const added = [...wanted].filter((receptionistId) => !has.has(receptionistId));
  if (!removed.length && !added.length) return false;
  await requireSurveyReceptionists(tx, businessId, added);
  if (removed.length) {
    await tx.delete(surveyPlacements).where(and(eq(surveyPlacements.businessId, businessId), inArray(surveyPlacements.id, removed.map((row) => row.id))));
  }
  if (added.length) {
    // The unique index keeps a receptionist to one survey, also against another editor placing it this moment.
    const inserted = await tx.insert(surveyPlacements)
      .values(added.map((receptionistId) => ({ businessId, surveyId, receptionistId, ...(input.actorUserId ? { createdByUserId: input.actorUserId } : {}) })))
      .onConflictDoNothing({ target: [surveyPlacements.businessId, surveyPlacements.receptionistId] })
      .returning({ id: surveyPlacements.id });
    if (inserted.length !== added.length) throw failure("A receptionist runs one survey at a time. Take it off its other survey first.", 409, "receptionist_has_survey");
  }
  await writeAudit(tx, { businessId, actorUserId: input.actorUserId, eventType: "survey.receptionists_changed", surveyId, payload: { added, removed: removed.map((row) => row.receptionistId) } });
  return true;
}

/**
 * Changes a survey's name, repeat window, draft or receptionists. The draft
 * is saved whatever it still lacks, at the revision the editor read: a 409
 * error when someone saved another meanwhile. Nothing here changes the
 * questions conversations run; publishing does.
 */
export async function updateSurveyInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; surveyId: string; patch: SurveyPatch },
): Promise<Survey> {
  const { businessId, patch } = input;
  const current = await lockSurvey(tx, input);
  if (current.status === "archived") throw archived();
  const settings: { name?: string; repeatDays?: number } = {
    ...(patch.name !== undefined && patch.name !== current.name ? { name: patch.name } : {}),
    ...(patch.repeatDays !== undefined && patch.repeatDays !== current.repeatDays ? { repeatDays: patch.repeatDays } : {}),
  };
  let draft: { draft: SurveyDefinition; draftRevision: number } | undefined;
  if (patch.draft) {
    if (patch.draft.revision !== current.draftRevision) throw draftConflict();
    if (!sameSurveyDefinition(current.draft, patch.draft.definition)) draft = { draft: patch.draft.definition, draftRevision: current.draftRevision + 1 };
  }
  const placed = patch.receptionistIds ? await placeSurvey(tx, { businessId, actorUserId: input.actorUserId, surveyId: current.id, receptionistIds: patch.receptionistIds }) : false;
  if (Object.keys(settings).length || draft || placed) {
    await tx.update(surveys).set({ ...settings, ...draft, updatedAt: new Date() }).where(ownSurvey(businessId, current.id));
  }
  if (Object.keys(settings).length) {
    await writeAudit(tx, {
      businessId,
      actorUserId: input.actorUserId,
      eventType: "survey.updated",
      surveyId: current.id,
      payload: Object.fromEntries(Object.entries(settings).map(([field, value]) => [field, { from: current[field as "name" | "repeatDays"], to: value }])),
    });
  }
  if (placed && current.status === "active") await refreshSnapshotForSurvey(tx, businessId, current.id, "survey_receptionists_changed");
  return await requireSurvey(tx, { businessId, surveyId: current.id });
}

/**
 * Publishes the draft as the survey's next version, which new conversations
 * run from then on; conversations under way finish the version they started.
 * A first publication starts the survey; a paused one stays paused. A 422
 * error while the draft lacks something (the survey's draftIssues say what)
 * or its script is too long for a call's instructions (surveyCallLength.ts),
 * a 409 error when the draft isn't the revision its owner was looking at.
 * Publishing a draft that is what already runs changes nothing.
 */
export async function publishSurveyInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; surveyId: string; draftRevision: number },
): Promise<Survey> {
  const { businessId } = input;
  const current = await lockSurvey(tx, input);
  if (current.status === "archived") throw archived();
  if (current.draftRevision !== input.draftRevision) throw draftConflict();
  const definition = readSurveyDefinition(current.draft);
  if (validateSurveyDefinition(definition).length) throw failure("The survey can't be published yet. Fix what the editor marks first.", 422, "survey_incomplete");
  // A call gives its voice model the whole script, which has to fit beside the business's own instructions (surveyCallLength.ts).
  if (!surveyFitsCalls(definition)) throw failure("The survey is too long for a call. Shorten its questions and choices, or remove some.", 422, "survey_too_long_for_calls");
  const versions = and(eq(surveyVersions.businessId, businessId), eq(surveyVersions.surveyId, current.id));
  if (current.currentVersionId) {
    const [running] = await tx.select({ definition: surveyVersions.definition }).from(surveyVersions).where(and(versions, eq(surveyVersions.id, current.currentVersionId))).limit(1);
    if (running && sameSurveyDefinition(running.definition, definition)) return await requireSurvey(tx, { businessId, surveyId: current.id });
  }
  // The survey's row is held, so no other publication numbers a version meanwhile.
  const [latest] = await tx.select({ version: sql<number>`coalesce(max(${surveyVersions.version}), 0)::int` }).from(surveyVersions).where(versions);
  const version = (latest?.version ?? 0) + 1;
  const [published] = await tx.insert(surveyVersions).values({
    businessId,
    surveyId: current.id,
    version,
    definition,
    ...(input.actorUserId ? { publishedByUserId: input.actorUserId } : {}),
  }).returning({ id: surveyVersions.id });
  if (!published) throw new Error("Survey version could not be saved.");
  const status: SurveyStatus = current.status === "draft" ? "active" : current.status;
  // The draft is saved again in the shape just published, so the two compare equal until the next edit.
  await tx.update(surveys).set({ currentVersionId: published.id, status, draft: definition, updatedAt: new Date() }).where(ownSurvey(businessId, current.id));
  await writeAudit(tx, { businessId, actorUserId: input.actorUserId, eventType: "survey.published", surveyId: current.id, payload: { version, versionId: published.id, questions: definition.questions.length } });
  if (status === "active") await refreshSnapshotForSurvey(tx, businessId, current.id, "survey_published", published.id);
  return await requireSurvey(tx, { businessId, surveyId: current.id });
}

/**
 * Pauses a survey, whose receptionists then answer as they would without
 * one, or resumes it. A 409 error for a survey that was never published.
 */
export async function setSurveyStatusInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; surveyId: string; status: "active" | "paused" },
): Promise<Survey> {
  const { businessId } = input;
  const current = await lockSurvey(tx, input);
  if (current.status === "archived") throw archived();
  if (current.status === "draft") throw failure("Publish the survey before it can run.", 409, "survey_not_published");
  if (current.status !== input.status) {
    await tx.update(surveys).set({ status: input.status, updatedAt: new Date() }).where(ownSurvey(businessId, current.id));
    await writeAudit(tx, { businessId, actorUserId: input.actorUserId, eventType: input.status === "paused" ? "survey.paused" : "survey.resumed", surveyId: current.id, payload: {} });
    await refreshSnapshotForSurvey(tx, businessId, current.id, `survey_${input.status}`);
  }
  return await requireSurvey(tx, { businessId, surveyId: current.id });
}

/**
 * Archives a survey: it stops running and leaves the list, its receptionists
 * are free for another survey, and its versions and responses are kept.
 */
export async function archiveSurveyInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; surveyId: string },
): Promise<Survey> {
  const { businessId } = input;
  const current = await lockSurvey(tx, input);
  if (current.status !== "archived") {
    const now = new Date();
    await tx.delete(surveyPlacements).where(and(eq(surveyPlacements.businessId, businessId), eq(surveyPlacements.surveyId, current.id)));
    await tx.update(surveys).set({ status: "archived", archivedAt: now, updatedAt: now }).where(ownSurvey(businessId, current.id));
    await writeAudit(tx, { businessId, actorUserId: input.actorUserId, eventType: "survey.archived", surveyId: current.id, payload: { name: current.name, from: current.status } });
    if (current.status === "active") await refreshSnapshotForSurvey(tx, businessId, current.id, "survey_archived");
  }
  return await requireSurvey(tx, { businessId, surveyId: current.id });
}

/**
 * Brings an archived survey back, paused when it was published and as a
 * draft otherwise, with no receptionists: its owner chooses them again and
 * resumes it. A 409 error once the business keeps the most surveys it may.
 */
export async function restoreSurveyInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; surveyId: string },
): Promise<Survey> {
  const { businessId } = input;
  await lockSurveys(tx, businessId);
  const current = await lockSurvey(tx, input);
  if (current.status === "archived") {
    await requireRoom(tx, businessId);
    const status: SurveyStatus = current.currentVersionId ? "paused" : "draft";
    await tx.update(surveys).set({ status, archivedAt: null, updatedAt: new Date() }).where(ownSurvey(businessId, current.id));
    await writeAudit(tx, { businessId, actorUserId: input.actorUserId, eventType: "survey.restored", surveyId: current.id, payload: { status } });
  }
  return await requireSurvey(tx, { businessId, surveyId: current.id });
}

/**
 * Deletes a survey that was never published, with nothing to keep. A 409
 * error for a published one, which is archived so its responses stay.
 */
export async function deleteSurveyInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; surveyId: string },
): Promise<void> {
  const { businessId } = input;
  const current = await lockSurvey(tx, input);
  if (current.currentVersionId) throw failure("A published survey is archived, not deleted, so its responses are kept.", 409, "survey_published");
  await tx.delete(surveys).where(ownSurvey(businessId, current.id));
  await writeAudit(tx, { businessId, actorUserId: input.actorUserId, eventType: "survey.deleted", surveyId: current.id, payload: { name: current.name } });
}
