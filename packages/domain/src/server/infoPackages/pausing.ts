import { and, desc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";

import { auditLogs, infoPackageDeliveries, infoPackageSettings, type DatabaseTransaction } from "@lobbystack/db";
import { INFO_PACKAGE_PAUSE_RULES, INFO_PACKAGE_SEND_LIMITS, infoPackagePauseReason, type InfoPackagePauseReason } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";

import { queueOperatorAlertInTransaction } from "../notifications";
import { loadInfoPackageLimits } from "./limits";
import { refreshSnapshotForInfoPackages } from "./refresh";

// The guards that tell the team about a business's package emails
// (docs/features/info-packages.md#know-when-sending-pauses): sending pauses on
// its own when the emails bounce or are marked as spam too often, and the team
// hears once a day when the plan's allowance stops a receptionist's send.

const DAY_MS = 24 * 60 * 60 * 1000;
/** Emails that went out, whatever became of them after. */
const WENT_OUT = ["sent", "delivered", "bounced", "complained"] as const;

const PAUSE_ALERTS: Record<InfoPackagePauseReason, { subject: string; body: string }> = {
  bounces: {
    subject: "Package emails are paused: too many bounced",
    body: `More than ${INFO_PACKAGE_PAUSE_RULES.bounceShare * 100}% of your info package emails from the last ${INFO_PACKAGE_PAUSE_RULES.bounceWindowDays} days bounced, so the AI receptionist stopped offering and sending packages. An address that bounces was often misheard or mistyped. Look over the Sent tab under Autoresponders, then choose Resume sending on the Autoresponders page.`,
  },
  complaints: {
    subject: "Package emails are paused: marked as spam",
    body: `${INFO_PACKAGE_PAUSE_RULES.complaints} of your info package emails from the last ${INFO_PACKAGE_PAUSE_RULES.complaintWindowDays} days were marked as spam, so the AI receptionist stopped offering and sending packages. Check that each package goes only to people who ask for it, and look over the Sent tab under Autoresponders, then choose Resume sending on the Autoresponders page.`,
  },
};

/** When an owner or an admin last resumed the business's sending: what came before doesn't count toward another pause. */
async function lastResumedAt(tx: DatabaseTransaction, businessId: string): Promise<Date | null> {
  const [row] = await tx.select({ at: auditLogs.createdAt }).from(auditLogs)
    .where(and(eq(auditLogs.businessId, businessId), eq(auditLogs.eventType, "info_package_sending.resumed")))
    .orderBy(desc(auditLogs.createdAt)).limit(1);
  return row?.at ?? null;
}

/** The business's emails that decide a pause, tests aside: those that went out in the bounce window, bounced for good, and were marked as spam in the complaint window. */
export async function infoPackagePauseCounts(tx: DatabaseTransaction, businessId: string, now: Date = new Date()): Promise<{ sent: number; hardBounces: number; complaints: number }> {
  const resumed = await lastResumedAt(tx, businessId);
  const notBefore = (date: Date) => (resumed && resumed > date ? resumed : date);
  const bounceSince = notBefore(new Date(now.getTime() - INFO_PACKAGE_PAUSE_RULES.bounceWindowDays * DAY_MS));
  const complaintSince = notBefore(new Date(now.getTime() - INFO_PACKAGE_PAUSE_RULES.complaintWindowDays * DAY_MS));
  const [row] = await tx.select({
    sent: sql<number>`count(*)::int`,
    hardBounces: sql<number>`(count(*) filter (where ${infoPackageDeliveries.status} = 'bounced' and ${infoPackageDeliveries.statusReason} = 'permanent'))::int`,
    complaints: sql<number>`(count(*) filter (where ${infoPackageDeliveries.status} = 'complained' and ${infoPackageDeliveries.createdAt} >= ${complaintSince}))::int`,
  }).from(infoPackageDeliveries)
    .where(and(eq(infoPackageDeliveries.businessId, businessId), ne(infoPackageDeliveries.request, "test"), inArray(infoPackageDeliveries.status, [...WENT_OUT]), gte(infoPackageDeliveries.createdAt, bounceSince)));
  return { sent: row?.sent ?? 0, hardBounces: row?.hardBounces ?? 0, complaints: row?.complaints ?? 0 };
}

/**
 * Pauses the business's package emails when they bounce or draw complaints
 * too often (INFO_PACKAGE_PAUSE_RULES), after a bounce for good or a
 * complaint. A pause writes an audit row, refreshes the snapshot so no
 * receptionist offers a package, alerts the team and logs
 * `info_package.sending_paused` for the deployment's operator. Answers why
 * it paused, or null when it didn't. A business already paused stays as it is.
 */
export async function pauseInfoPackageSendingIfNeededInTransaction(tx: DatabaseTransaction, input: { businessId: string; now?: Date }): Promise<InfoPackagePauseReason | null> {
  const now = input.now ?? new Date();
  const [settings] = await tx.select({ pausedAt: infoPackageSettings.pausedAt }).from(infoPackageSettings).where(eq(infoPackageSettings.businessId, input.businessId)).limit(1);
  if (!settings || settings.pausedAt) return null;
  const counts = await infoPackagePauseCounts(tx, input.businessId, now);
  const reason = infoPackagePauseReason(counts);
  if (!reason) return null;
  // Two events at once can both find the business over a rule: only the first pauses it.
  const [paused] = await tx.update(infoPackageSettings).set({ pausedAt: now, pausedReason: reason, updatedAt: now })
    .where(and(eq(infoPackageSettings.businessId, input.businessId), isNull(infoPackageSettings.pausedAt))).returning({ businessId: infoPackageSettings.businessId });
  if (!paused) return null;
  await tx.insert(auditLogs).values({ businessId: input.businessId, actorUserId: null, eventType: "info_package_sending.paused", entityType: "info_package_settings", entityId: input.businessId, payload: { reason, ...counts } });
  await refreshSnapshotForInfoPackages(tx, input.businessId, input.businessId, `paused:${now.getTime()}`);
  await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "infoPackages", eventKey: `info-package-paused:${input.businessId}:${now.getTime()}`, ...PAUSE_ALERTS[reason] });
  // The deployment's operator watches for this line: one business's complaints hurt every business's emails.
  logEvent("warn", "info_package.sending_paused", { businessId: input.businessId, reason, ...counts });
  return reason;
}

/**
 * Tells the team, once a day, that the receptionist couldn't email a package
 * because the plan's emails for the month, or a quarter of them in a day,
 * were used. A plan without package emails, or without a limit, tells nobody.
 */
export async function alertInfoPackageLimitInTransaction(tx: DatabaseTransaction, input: { businessId: string; reason: "monthly_limit" | "daily_limit"; now?: Date }): Promise<void> {
  const now = input.now ?? new Date();
  const { emailsPerMonth } = await loadInfoPackageLimits(tx, input.businessId);
  if (!emailsPerMonth) return;
  const perDay = Math.max(1, Math.floor(emailsPerMonth * INFO_PACKAGE_SEND_LIMITS.dailyShareOfMonth));
  const body = input.reason === "monthly_limit"
    ? `The AI receptionist couldn't email an info package because your plan's ${emailsPerMonth} package emails for this month are used. Until the month ends (UTC), it offers to take a message instead. Settings > Usage shows what is used.`
    : `The AI receptionist couldn't email an info package because your business sent ${perDay} in the last 24 hours, the most one day allows on your plan. It offers to take a message instead until fewer went out in the last 24 hours. If today wasn't unusually busy, someone may be asking for packages to use up your plan's emails.`;
  await queueOperatorAlertInTransaction(tx, {
    businessId: input.businessId,
    eventKind: "infoPackages",
    // One alert a day: the unique event key drops the rest.
    eventKey: `info-package-limit:${input.businessId}:${now.toISOString().slice(0, 10)}`,
    subject: "Package emails reached their limit",
    body,
  });
}
