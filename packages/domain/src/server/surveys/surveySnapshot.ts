import { and, asc, eq } from "drizzle-orm";

import { surveyPlacements, surveyVersions, surveys, type DatabaseTransaction } from "@lobbystack/db";
import { readSurveyDefinition, type SnapshotSurvey } from "@lobbystack/shared";

// What the business's snapshot keeps of its surveys (docs/features/surveys.md):
// each running survey once, as the version conversations ask, and which
// receptionist runs which. A call or chat reads its receptionist's view of the
// snapshot, so a conversation needs no query of its own to know its survey,
// and a survey that changes shows once the snapshot is refreshed: publishing,
// pausing, resuming, archiving and choosing receptionists all queue a refresh
// (surveys.ts).

export type SnapshotSurveys = {
  /** The running surveys the given receptionists use, each once, oldest first. */
  surveys: SnapshotSurvey[];
  /** Receptionist id to the id of the survey its conversations run. */
  byReceptionist: Map<string, string>;
};

/**
 * The surveys that run for these receptionists: the ones that are active,
 * have a published version and are placed on one of them as its whole
 * conversation. Pass the receptionists a survey may run for, so not the
 * default one and none that is archived: a placement outlives both changes.
 * A draft, a paused or an archived survey runs for no one, and the draft's
 * unpublished edits are never read.
 */
export async function loadSnapshotSurveys(tx: DatabaseTransaction, input: { businessId: string; receptionistIds: readonly string[] }): Promise<SnapshotSurveys> {
  const byReceptionist = new Map<string, string>();
  if (!input.receptionistIds.length) return { surveys: [], byReceptionist };
  const eligible = new Set(input.receptionistIds);
  const rows = await tx
    .select({
      receptionistId: surveyPlacements.receptionistId,
      surveyId: surveys.id,
      versionId: surveyVersions.id,
      version: surveyVersions.version,
      definition: surveyVersions.definition,
    })
    .from(surveyPlacements)
    .innerJoin(surveys, and(eq(surveys.businessId, surveyPlacements.businessId), eq(surveys.id, surveyPlacements.surveyId)))
    .innerJoin(surveyVersions, and(eq(surveyVersions.businessId, surveys.businessId), eq(surveyVersions.id, surveys.currentVersionId)))
    .where(and(eq(surveyPlacements.businessId, input.businessId), eq(surveyPlacements.mode, "conversation"), eq(surveys.status, "active")))
    .orderBy(asc(surveys.createdAt), asc(surveys.id), asc(surveyPlacements.receptionistId));
  const found = new Map<string, SnapshotSurvey>();
  for (const row of rows) {
    if (!eligible.has(row.receptionistId)) continue;
    byReceptionist.set(row.receptionistId, row.surveyId);
    if (!found.has(row.surveyId)) {
      found.set(row.surveyId, { id: row.surveyId, versionId: row.versionId, version: row.version, definition: readSurveyDefinition(row.definition) });
    }
  }
  return { surveys: [...found.values()], byReceptionist };
}

/**
 * Whether this receptionist's conversations are a survey now: loadSnapshotSurveys'
 * rule for one receptionist, without reading the survey. For a receptionist a
 * survey may run for, so not the default one and none that is archived. The
 * database keeps an active survey from having no version
 * (surveys_running_has_version).
 */
export async function receptionistRunsSurveyInTransaction(tx: DatabaseTransaction, input: { businessId: string; receptionistId: string }): Promise<boolean> {
  const [running] = await tx
    .select({ surveyId: surveys.id })
    .from(surveyPlacements)
    .innerJoin(surveys, and(eq(surveys.businessId, surveyPlacements.businessId), eq(surveys.id, surveyPlacements.surveyId)))
    .where(and(eq(surveyPlacements.businessId, input.businessId), eq(surveyPlacements.receptionistId, input.receptionistId), eq(surveyPlacements.mode, "conversation"), eq(surveys.status, "active")))
    .limit(1);
  return Boolean(running);
}
