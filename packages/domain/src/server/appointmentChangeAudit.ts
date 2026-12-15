/** Who made an API change: the audit row's actor user (OAuth grants act for a user) and payload (actor and credential id). */
export type ApiAudit = { actorUserId: string | null; payload: Record<string, unknown> };

/** Who changed an appointment. "scheduler": the booking was cancelled or moved in the scheduler it was booked in. */
export type AppointmentChangeSource = { source: "operator"; userId: string } | { source: "caller"; callId?: string } | { source: "api"; audit: ApiAudit } | { source: "scheduler"; provider: string };

/** The audit row's actor and payload for a change. */
export function changeAudit(change: AppointmentChangeSource): { actorUserId: string | null; payload: Record<string, unknown> } {
  if (change.source === "operator") return { actorUserId: change.userId, payload: { source: "operator" } };
  if (change.source === "api") return { actorUserId: change.audit.actorUserId, payload: { source: "api", ...change.audit.payload } };
  if (change.source === "scheduler") return { actorUserId: null, payload: { source: "scheduler", provider: change.provider } };
  return { actorUserId: null, payload: { source: "caller" } };
}
