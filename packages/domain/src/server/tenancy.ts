import { createHash, randomBytes, randomUUID } from "node:crypto";

import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";

import { enqueueOutbox, withBusinessTransaction, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { apiKeys, auditLogs, businessInvitations, businessMemberships, businesses, calendarConnections, receptionistProfiles, staff, users, webhookEndpoints } from "@lobbystack/db";
import { accountBusinessCap, brandAccountLimits, currentBrand, defaultAppointmentChangePolicy, defaultReceptionistName, highestBusinessCap, isRuntimeLocale, normalizeAuthEmail, parseDeploymentMode, receptionistsAreListings, runtimeLocales, type BillingAccounts, type BusinessDetails, type InterfaceLocale, type RuntimeLocale } from "@lobbystack/shared";

import { requireBusinessAdmin, requireBusinessMembership } from "../authz";
import { saveBusinessDetailsInTransaction } from "./businessDetails";
import { disconnectCalendarInTransaction } from "./calendar";
import type { DomainContext } from "./context";
import { onboardingStageAfterName } from "./onboarding";
import { queueStarterFactsRefreshInTransaction } from "./starterKnowledgeTracking";
import { loadBillingContext, planInForce, type PlanInForce } from "./usage";

export type BusinessRole = "business_owner" | "business_admin" | "scheduler" | "viewer";

export type CreateBusinessInput = {
  userId: string;
  name: string;
  slug?: string;
  timezone: string;
  businessType: string;
  deploymentMode?: string;
  /** How many businesses one account may own, and on each plan; this deployment's (deploymentBusinessCaps) when left out. */
  businessCaps?: BillingAccounts;
  /** Whether its receptionists are listings (insertBusinessInTransaction); the brand's when left out. */
  listings?: boolean;
  /** The owner's name and the address the first onboarding step asks for, checked (requireBusinessDetails). */
  details?: BusinessDetails | undefined;
};

function cleanSlug(slug: string): string {
  const result = slug.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (result.length < 2 || result.length > 120) {
    throw Object.assign(new Error("Business slug must be between 2 and 120 characters."), { status: 400 });
  }
  return result;
}

/**
 * How many businesses one account may own on this deployment, and on each
 * plan: its brand's billing.json accounts section, as the build carries it.
 * It is empty when the file leaves the section out, and every account may
 * then own 10. Each business adds recurring worker jobs, so the file can't
 * allow more than 500.
 */
export function deploymentBusinessCaps(): BillingAccounts {
  return brandAccountLimits(currentBrand().id);
}

/** The deployment mode a new business gets: self-hosted on a self-hosted server, cloud otherwise. */
function newBusinessDeploymentMode(deploymentMode: string | undefined): string {
  return deploymentMode ?? (parseDeploymentMode(process.env.DEPLOYMENT_MODE) === "self_hosted_standard" ? "self_hosted_standard" : "cloud");
}

/** The plan a new business starts on, until it buys a plan or a pack: Free on a cloud deployment, self-host on a self-hosted one. */
function newBusinessPlan(deploymentMode: string | undefined): PlanInForce {
  return planInForce(newBusinessDeploymentMode(deploymentMode), null, false);
}

/**
 * The refusal when the account already owns as many businesses as it may.
 * upgrade: a higher plan on one of its businesses would let it own more.
 */
export function businessLimitReached(limit: number, upgrade = false): Error {
  const owned = `This account already owns ${limit} ${limit === 1 ? "business" : "businesses"}`;
  const message = upgrade ? `${owned}, the most its plans allow. A higher plan on one of its businesses allows more.` : `${owned}, the most one account can own.`;
  return Object.assign(new Error(message), { status: 409, code: "business_limit", limit, upgrade });
}

/** How many businesses an account owns, as the limit counts them, and the most it may own. */
export type BusinessAllowance = {
  /** The open businesses the account owns. */
  owned: number;
  /** The most it may own: what the best plan among its businesses, and the one it would own next, allows. */
  max: number;
  /** Whether a plan none of those businesses is on allows more, so a higher plan on one of them lets the account own more. */
  upgrade: boolean;
};

type OwnedBusinessPlan = { businessId: string; deploymentMode: string; plan: string | null; planCode: string | null; subscriptionState: string | null; subscriptionId: string | null; replacedSubscriptionId: string | null; livePack: boolean };

/**
 * The account's allowance once it owns target too: the open businesses it
 * owns, not counting exceptBusinessId (one it is taking over, which it may
 * own already), and what the best plan among theirs and target's allows
 * (accountBusinessCap). The transaction must act for userId:
 * app.list_user_business_plans answers only for the signed-in account.
 */
async function businessAllowanceInTransaction(tx: DatabaseTransaction, input: { userId: string; target: PlanInForce; exceptBusinessId?: string | undefined; caps?: BillingAccounts | undefined }): Promise<BusinessAllowance> {
  const rows = await tx.execute<OwnedBusinessPlan>(sql`select business_id as "businessId", deployment_mode as "deploymentMode", plan, plan_code as "planCode", subscription_state as "subscriptionState", subscription_id as "subscriptionId", replaced_subscription_id as "replacedSubscriptionId", live_pack as "livePack" from app.list_user_business_plans(${input.userId})`);
  const owned = rows.rows.filter((row) => row.businessId !== input.exceptBusinessId);
  const caps = input.caps ?? deploymentBusinessCaps();
  const max = accountBusinessCap(caps, [...owned.map((row) => planInForce(row.deploymentMode, row, row.livePack)), input.target]);
  // A self-hosted business has no plan to move to.
  return { owned: owned.length, max, upgrade: input.target.plan !== "self_host" && highestBusinessCap(caps) > max };
}

/**
 * Refuses with business_limit when the account already owns as many
 * businesses as it may own once it owns this one too: as many as the best
 * plan among them allows. businessId names a business it is taking over,
 * whose plan counts and which isn't counted, since it may own it already; the
 * transaction must be bound to it. Without businessId the business is a new
 * one, on the plan a new business starts on. It counts what the workspace list
 * shows as the account's: open businesses it is an owner of. It locks the
 * account's row first, so two creates or claims at once count each other.
 * Every way an account comes to own a business checks it, except a platform
 * key's POST /businesses, whose businesses wait for their customer to claim
 * them, which this checks.
 */
export async function assertBusinessAllowanceInTransaction(tx: DatabaseTransaction, input: { userId: string; businessId?: string; deploymentMode?: string | undefined; caps?: BillingAccounts | undefined }): Promise<void> {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, input.userId)).for("update");
  const target = input.businessId ? await loadBillingContext(tx, input.businessId) : newBusinessPlan(input.deploymentMode);
  const allowance = await businessAllowanceInTransaction(tx, { userId: input.userId, target: { plan: target.plan, planCode: target.planCode }, exceptBusinessId: input.businessId, caps: input.caps });
  if (allowance.owned >= allowance.max) throw businessLimitReached(allowance.max, allowance.upgrade);
}

/**
 * The IANA time zone a value names, spelled the way Intl lists it, such as
 * America/Vancouver for " america/vancouver", or undefined when it names none.
 * UTC offsets such as +05:00 don't name a zone.
 */
export function ianaTimeZone(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const zone = value.trim();
  if (zone.length > 80 || !/^[A-Za-z][\w+-]*(?:\/[\w+-]+)*$/.test(zone)) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
  } catch {
    return undefined;
  }
  // Intl accepts any letter case. resolvedOptions() would also swap in legacy names such as Asia/Calcutta, so only the case is fixed.
  return Intl.supportedValuesOf("timeZone").find((known) => known.toLowerCase() === zone.toLowerCase()) ?? zone;
}

function requireIanaTimeZone(value: unknown): string {
  const zone = ianaTimeZone(value);
  if (!zone) throw Object.assign(new Error("timezone must be an IANA time zone, such as America/Toronto."), { status: 400, code: "invalid_timezone" });
  return zone;
}

/** A business's default customer language must be one calls can open in. */
function requireRuntimeLocale(value: unknown): RuntimeLocale {
  const locale = typeof value === "string" ? value.trim() : value;
  if (!isRuntimeLocale(locale)) throw Object.assign(new Error(`defaultLocale must be one of ${runtimeLocales.join(", ")}.`), { status: 400, code: "invalid_locale" });
  return locale;
}

/**
 * Creates a business for the person naming it in the dashboard, as its owner,
 * with the owner's name and the address they gave, and makes it their active
 * one. Its onboarding goes on from the name: to the plan step where the
 * deployment has one, else to the website step, and the answer says which
 * (onboardingStageAfterName).
 */
export async function createBusiness(
  context: DomainContext,
  input: CreateBusinessInput,
): Promise<{ businessId: string; membershipId: string; onboardingStage: "plan" | "website" }> {
  const timezone = requireIanaTimeZone(input.timezone);
  // Refuse a bad slug before taking any locks.
  if (input.slug !== undefined) cleanSlug(input.slug);
  const businessId = randomUUID();
  const onboardingStage = onboardingStageAfterName();
  return await withBusinessTransaction(context.db, {
    userId: input.userId,
    businessId,
    actorType: "system",
  }, async (tx) => {
    await assertBusinessAllowanceInTransaction(tx, { userId: input.userId, deploymentMode: input.deploymentMode, caps: input.businessCaps });
    const created = await insertBusinessInTransaction(tx, { businessId, userId: input.userId, name: input.name, slug: input.slug, timezone, businessType: input.businessType, deploymentMode: input.deploymentMode, onboardingStage, listings: input.listings });
    if (input.details) await saveBusinessDetailsInTransaction(tx, { businessId, details: input.details, actorUserId: input.userId, listings: input.listings });
    await tx.update(users).set({ activeBusinessId: businessId, updatedAt: new Date() }).where(eq(users.id, input.userId));
    return { ...created, onboardingStage };
  });
}

/**
 * Inserts a business with what every new business needs: its owner, the staff
 * member that stands for it, its default receptionist's settings, and its
 * first snapshot. Where receptionists are listings (`listings`, the brand's by
 * default), the default listing answers from the articles for everyone and
 * its own, not every article.
 * The transaction must be scoped to businessId, and timezone must already be
 * an IANA name. A generated slug gets a random suffix when taken; a taken slug
 * the caller chose fails with a unique violation. The business starts on the
 * website step unless onboardingStage says the plan step: the dashboard asks
 * for the plan first where the deployment has that step, and a business made
 * through the API, which doesn't follow the steps, starts as it always did.
 */
export async function insertBusinessInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; userId: string; name: string; slug?: string | undefined; timezone: string; businessType: string; deploymentMode?: string | undefined; defaultLocale?: string | undefined; websiteUrl?: string | undefined; onboardingStage?: "plan" | "website" | undefined; listings?: boolean | undefined },
): Promise<{ businessId: string; membershipId: string }> {
  const { businessId, timezone } = input;
  const name = input.name.trim();
  const defaultLocale = input.defaultLocale === undefined ? undefined : requireRuntimeLocale(input.defaultLocale);
  const generatedSlug = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 96).replace(/-$/, "") || "business";
  const baseSlug = input.slug === undefined ? generatedSlug : cleanSlug(input.slug);
  // Inserting a slug that another open transaction has inserted waits for it to end, and two transactions that each
  // hold a slug the other wants deadlock. A generated slug that another transaction is making gets a suffix instead.
  const baseSlugFree = input.slug !== undefined || (await tx.execute<{ locked: boolean }>(sql`select pg_try_advisory_xact_lock(hashtextextended(${`business-slug:${baseSlug}`}, 0)) as locked`)).rows[0]?.locked === true;
  let business: { id: string } | undefined;
  for (let attempt = baseSlugFree ? 0 : 1; attempt < 5; attempt++) {
    const insert = tx.insert(businesses).values({
      id: businessId,
      name,
      slug: attempt === 0 ? baseSlug : `${baseSlug}-${randomBytes(6).toString("hex")}`,
      timezone,
      businessType: input.businessType,
      // A self-hosted server's businesses get its unlimited plan, not the cloud's free one. Any other mode, development included, keeps them cloud, as before:
      // every mode but cloud skips billing and the paid-plan check on numbers.
      deploymentMode: newBusinessDeploymentMode(input.deploymentMode),
      onboardingStage: input.onboardingStage ?? "website",
      // Settings every receptionist shares. The summary starts as the business
      // name; summarySource marks it as the placeholder.
      summary: name,
      summarySource: "placeholder",
      appointmentChangePolicy: defaultAppointmentChangePolicy,
      ...(defaultLocale !== undefined ? { defaultLocale } : {}),
      ...(input.websiteUrl !== undefined ? { websiteUrl: input.websiteUrl } : {}),
    });
    // Only generated slugs are replaceable. Target this constraint explicitly
    // so unrelated insert failures still roll back the transaction.
    [business] = await (input.slug === undefined ? insert.onConflictDoNothing({ target: businesses.slug }) : insert).returning({ id: businesses.id });
    if (business) break;
  }
  if (!business) {
    throw new Error("Business could not be created.");
  }
  const [membership] = await tx.insert(businessMemberships).values({
    businessId,
    userId: input.userId,
    role: "business_owner",
    status: "active",
  }).returning({ id: businessMemberships.id });
  if (!membership) {
    throw new Error("Business owner membership could not be created.");
  }
  // Booking assigns every appointment to a staff member. Businesses that don't
  // manage a team get one hidden member that stands for the business itself.
  await tx.insert(staff).values({ businessId, name, timezone });
  // The database made the business's default receptionist with it, "Front
  // desk" in its language (migration 0143); sign-up gives it these settings.
  const [receptionist] = await tx.update(receptionistProfiles).set({
    greeting: `Thanks for calling ${name}.`,
    tone: "warm and direct",
    bookingPolicy: "Only confirm a booking after availability is checked.",
    voiceInstructions: "Sound calm, confident, and concise. Escalate urgent requests to a human when policy requires it.",
    smsInstructions: "Keep replies concise and friendly. Ask one follow-up question at a time.",
    transferMode: "on_request",
    ...((input.listings ?? receptionistsAreListings()) ? { knowledgeScope: "audience" as const } : {}),
  }).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true))).returning({ id: receptionistProfiles.id });
  if (!receptionist) {
    throw new Error("The business's default receptionist could not be set up.");
  }
  await enqueueOutbox(tx, {
    topic: "snapshot.refresh",
    businessId,
    aggregateType: "business",
    aggregateId: businessId,
    dedupeKey: `business:${businessId}:snapshot:initial`,
    payload: { businessId, reason: "business_created" },
  });
  return { businessId, membershipId: membership.id };
}

/**
 * One of the businesses the person belongs to, as the workspace list shows
 * it. isRoot marks a business that is any owner's root business, the one
 * they've owned longest, which can't be deleted; isAccountRoot marks the
 * person's own (migration 0129).
 */
export type UserBusiness = { businessId: string; name: string; slug: string; role: string; active: boolean; timezone: string; businessType: string; defaultLocale: string; websiteUrl: string | null; onboardingStage: string; createdAt: string; isRoot: boolean; isAccountRoot: boolean };

async function userBusinessesInTransaction(tx: DatabaseTransaction, userId: string): Promise<UserBusiness[]> {
  const [user] = await tx.select({ activeBusinessId: users.activeBusinessId }).from(users).where(eq(users.id, userId)).limit(1);
  const rows = await tx.execute<{ businessId: string; name: string; slug: string; role: string; timezone: string; businessType: string; defaultLocale: string; websiteUrl: string | null; onboardingStage: string; createdAt: Date; isRoot: boolean; isAccountRoot: boolean }>(sql`select business_id as "businessId", name, slug, role, timezone, business_type as "businessType", default_locale as "defaultLocale", website_url as "websiteUrl", onboarding_stage as "onboardingStage", created_at as "createdAt", is_root as "isRoot", is_account_root as "isAccountRoot" from app.list_user_businesses(${userId})`);
  return rows.rows.map((row) => ({ ...row, active: row.businessId === user?.activeBusinessId, createdAt: new Date(row.createdAt).toISOString() }));
}

/** The businesses the person belongs to. */
export async function listUserBusinesses(db: Database, userId: string): Promise<UserBusiness[]> {
  return await withBusinessTransaction(db, { userId, actorType: "operator" }, async (tx) => await userBusinessesInTransaction(tx, userId));
}

/**
 * The account's workspaces, with its allowance as the sidebar shows it: how
 * many open businesses it owns, and the most it may own, counting the plan a
 * new business starts on, as creating one would (assertBusinessAllowanceInTransaction).
 */
export async function listUserBusinessesWithAllowance(db: Database, userId: string, caps?: BillingAccounts): Promise<{ businesses: UserBusiness[]; businessLimit: BusinessAllowance }> {
  return await withBusinessTransaction(db, { userId, actorType: "operator" }, async (tx) => {
    const list = await userBusinessesInTransaction(tx, userId);
    return { businesses: list, businessLimit: await businessAllowanceInTransaction(tx, { userId, target: newBusinessPlan(undefined), caps }) };
  });
}

export async function updateBusiness(
  context: DomainContext,
  input: { userId: string; businessId: string; name?: string; timezone?: string; businessType?: string; defaultLocale?: string; websiteUrl?: string | null; details?: BusinessDetails | undefined; listings?: boolean | undefined },
): Promise<void> {
  await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    await updateBusinessInTransaction(tx, { ...input, audit: { actorUserId: input.userId } });
  });
}

/** Who changed the business, for the audit log: the account, and the API key or grant that acted for it. */
export type BusinessChangeAudit = { actorUserId: string | null; payload?: Record<string, unknown> };

/** Who made a change in the dashboard, for its audit row: the person signed in. */
export function operatorAudit(userId: string): BusinessChangeAudit {
  return { actorUserId: userId, payload: { actor: "operator" } };
}

/**
 * Updates basic business fields and refreshes the receptionist's snapshot, and
 * saves the first onboarding step's details when they're sent, with the
 * address as the first listing's where receptionists are listings (`listings`,
 * the brand's by default; saveBusinessDetailsInTransaction). Callers
 * authorize first.
 */
export async function updateBusinessInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; name?: string; timezone?: string; businessType?: string; defaultLocale?: string; websiteUrl?: string | null; details?: BusinessDetails | undefined; listings?: boolean | undefined; audit?: BusinessChangeAudit },
): Promise<void> {
  const timezone = input.timezone === undefined ? undefined : requireIanaTimeZone(input.timezone);
  const defaultLocale = input.defaultLocale === undefined ? undefined : requireRuntimeLocale(input.defaultLocale);
  const values = { ...(input.name !== undefined ? { name: input.name.trim() } : {}), ...(timezone !== undefined ? { timezone } : {}), ...(input.businessType !== undefined ? { businessType: input.businessType.trim() } : {}), ...(defaultLocale !== undefined ? { defaultLocale } : {}), ...(input.websiteUrl !== undefined ? { websiteUrl: input.websiteUrl } : {}), updatedAt: new Date() };
  if (Object.keys(values).length === 1 && !input.details) throw new Error("At least one business field is required.");
  // The receptionist doesn't know the owner's name. The page's address reaches it only while the page is published,
  // and the listing's location when the step copies it: both saves queue their own snapshot refresh.
  if (input.details) await saveBusinessDetailsInTransaction(tx, { businessId: input.businessId, details: input.details, actorUserId: input.audit?.actorUserId ?? null, listings: input.listings });
  if (Object.keys(values).length === 1) return;
  // The language before this change, read under the row's lock, so a change made at the same time reads this one's.
  const before = defaultLocale === undefined ? undefined : (await tx.select({ defaultLocale: businesses.defaultLocale }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1).for("update"))[0];
  const [business] = await tx.update(businesses).set(values).where(eq(businesses.id, input.businessId)).returning({ id: businesses.id });
  if (!business) throw new Error("Business not found.");
  // shortcut: every staff row today is the default member that stands for the business; once staff set their own zones, update only that member.
  if (timezone !== undefined) await tx.update(staff).set({ timezone, updatedAt: new Date() }).where(eq(staff.businessId, input.businessId));
  if (before && defaultLocale !== undefined) await renameDefaultReceptionistForLanguage(tx, { businessId: input.businessId, from: before.defaultLocale, to: defaultLocale, audit: input.audit });
  await enqueueOutbox(tx, { topic: "snapshot.refresh", businessId: input.businessId, aggregateType: "business", aggregateId: input.businessId, dedupeKey: `business:${input.businessId}:snapshot:${Date.now()}`, payload: { businessId: input.businessId, reason: "business_updated" } });
  // The starter answers that name the business or its website.
  if (input.name !== undefined || input.websiteUrl !== undefined) await queueStarterFactsRefreshInTransaction(tx, input.businessId);
}

/**
 * The default receptionist takes the new language's "Front desk" while it has
 * the old language's, the name the code gave it, and keeps any other name:
 * one someone wrote, or another language's "Front desk", which someone chose.
 * The rename is in the audit log, as a rename on the Receptionists page is.
 */
async function renameDefaultReceptionistForLanguage(tx: DatabaseTransaction, input: { businessId: string; from: string; to: string; audit?: BusinessChangeAudit | undefined }): Promise<void> {
  const from = defaultReceptionistName(input.from);
  const to = defaultReceptionistName(input.to);
  if (from === to) return;
  const renamed = await tx.update(receptionistProfiles).set({ name: to, updatedAt: new Date() })
    .where(and(eq(receptionistProfiles.businessId, input.businessId), eq(receptionistProfiles.isDefault, true), eq(receptionistProfiles.name, from)))
    .returning({ id: receptionistProfiles.id });
  if (!renamed.length) return;
  const actorUserId = input.audit?.actorUserId;
  await tx.insert(auditLogs).values(renamed.map((row) => ({
    businessId: input.businessId,
    ...(actorUserId ? { actorUserId } : {}),
    eventType: "receptionist.updated",
    entityType: "receptionist",
    entityId: row.id,
    payload: { ...input.audit?.payload, fields: ["name"], from, to, reason: "business_language" },
  })));
}

export async function switchWorkspace(
  context: DomainContext,
  input: { userId: string; businessId: string },
): Promise<void> {
  await withBusinessTransaction(context.db, {
    userId: input.userId,
    businessId: input.businessId,
    actorType: "operator",
  }, async (tx) => {
    await requireBusinessMembership(tx, input);
    await tx.update(users).set({ activeBusinessId: input.businessId, updatedAt: new Date() }).where(eq(users.id, input.userId));
  });
}

/**
 * The lock every change to a business's team takes: role changes, removals,
 * accepting an invitation and sending a claim link. Taken first, it keeps the
 * last owner from being demoted twice at once without two transactions waiting
 * on each other's rows.
 */
export async function lockBusinessTeam(tx: DatabaseTransaction, businessId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('team:' || ${businessId}::uuid::text, 0))`);
}

/** Exactly one plain address: mail transports send a comma or semicolon list to every recipient. */
export function isSingleEmailAddress(normalizedEmail: string): boolean {
  return /^[^\s@,;:<>()"]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(normalizedEmail);
}

/** Where an invitation's email sends its recipient to accept it. */
export function invitationUrl(token: string): string {
  // Invitations may go to someone without an account preference. Let the
  // compatibility entry point negotiate their locale before redirecting.
  return `${process.env.APP_BASE_URL ?? "http://localhost"}/accept-invite?token=${encodeURIComponent(token)}`;
}

type TeamAuditEvent = "team.invitation_created" | "team.claim_link_created" | "team.invitation_revoked" | "team.invitation_accepted" | "team.member_updated" | "team.member_removed";

/**
 * Writes a team change's audit row in the transaction that makes the change,
 * so the dashboard and the v1 API record each change once, the same way. The
 * payload holds IDs, roles and counts, never an email address, and names the
 * member's account, since their membership row goes if the business is
 * deleted and its audit log stays.
 */
async function auditTeamChange(
  tx: DatabaseTransaction,
  input: { businessId: string; audit: BusinessChangeAudit; eventType: TeamAuditEvent; entityType: "business_invitation" | "business_membership"; entityId: string; payload: Record<string, unknown> },
): Promise<void> {
  await tx.insert(auditLogs).values({
    businessId: input.businessId,
    ...(input.audit.actorUserId ? { actorUserId: input.audit.actorUserId } : {}),
    eventType: input.eventType,
    entityType: input.entityType,
    entityId: input.entityId,
    payload: { ...input.audit.payload, ...input.payload },
  });
}

/**
 * Records an invitation the caller may send, with its audit row, and queues
 * its email. The email must already be normalized and valid. It names the
 * business and whoever sent it, and is written in `locale`, or in English
 * without one. An invitation that hands the business over is a claim link.
 */
export async function insertInvitationInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; invitedByUserId: string; normalizedEmail: string; role: BusinessRole; transfersOwnership?: boolean; locale?: InterfaceLocale | undefined; audit: BusinessChangeAudit },
): Promise<{ invitationId: string; token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const invitationId = randomUUID();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await tx.insert(businessInvitations).values({
    id: invitationId,
    businessId: input.businessId,
    invitedByUserId: input.invitedByUserId,
    email: input.normalizedEmail,
    normalizedEmail: input.normalizedEmail,
    role: input.role,
    tokenHash,
    expiresAt,
    transfersOwnership: input.transfersOwnership ?? false,
  });
  await auditTeamChange(tx, { businessId: input.businessId, audit: input.audit, eventType: input.transfersOwnership ? "team.claim_link_created" : "team.invitation_created", entityType: "business_invitation", entityId: invitationId, payload: { role: input.role } });
  const business = (await tx.select({ name: businesses.name }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1))[0];
  const inviter = (await tx.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, input.invitedByUserId)).limit(1))[0];
  const url = invitationUrl(token);
  await enqueueOutbox(tx, {
    topic: "email.send",
    businessId: input.businessId,
    aggregateType: "business_invitation",
    aggregateId: invitationId,
    dedupeKey: `invitation:${invitationId}:send`,
    payload: {
      invitationId,
      email: input.normalizedEmail,
      token,
      template: "invitation",
      url,
      variables: {
        url,
        role: input.role,
        transfersOwnership: String(input.transfersOwnership ?? false),
        ...(input.locale ? { locale: input.locale } : {}),
        ...(business?.name ? { businessName: business.name } : {}),
        ...(inviter?.name ? { inviterName: inviter.name } : {}),
        ...(inviter?.email ? { inviterEmail: inviter.email } : {}),
      },
    },
  });
  return { invitationId, token, expiresAt };
}

/** `locale` is the inviter's dashboard language, which the email is written in. */
export async function inviteMember(
  context: DomainContext,
  input: { userId: string; businessId: string; email: string; role: BusinessRole; locale?: InterfaceLocale | undefined },
): Promise<{ invitationId: string; token: string }> {
  const normalizedEmail = normalizeAuthEmail(input.email);
  if (!isSingleEmailAddress(normalizedEmail)) {
    throw Object.assign(new Error("Enter one valid email address."), { status: 400 });
  }
  return await withBusinessTransaction(context.db, {
    userId: input.userId,
    businessId: input.businessId,
    actorType: "operator",
  }, async (tx) => {
    await requireBusinessAdmin(tx, { userId: input.userId, businessId: input.businessId });
    const { invitationId, token } = await insertInvitationInTransaction(tx, { businessId: input.businessId, invitedByUserId: input.userId, normalizedEmail, role: input.role, locale: input.locale, audit: operatorAudit(input.userId) });
    return { invitationId, token };
  });
}

/** What a handover turned off, so the dashboard can tell the new owner. */
export type HandoverTurnedOff = { webhookEndpoints: number; calendarConnections: number };

/**
 * Stops the business's data reaching whoever set it up: the webhook endpoints
 * the sender made in the dashboard or with their API keys, those any partner's
 * platform key made (the handover unlinks every partner), and the calendars
 * the sender connected. The new owner can turn the endpoints back on and
 * connect their own calendar.
 */
async function turnOffSenderConnections(tx: DatabaseTransaction, input: { businessId: string; senderUserId: string; ownerUserId: string }): Promise<HandoverTurnedOff> {
  const now = new Date();
  const senderKeys = tx.select({ id: apiKeys.id }).from(apiKeys).where(and(eq(apiKeys.businessId, input.businessId), eq(apiKeys.createdByUserId, input.senderUserId)));
  const endpoints = await tx.update(webhookEndpoints).set({ status: "disabled", disabledReason: "manual", disabledAt: now, updatedAt: now }).where(and(
    eq(webhookEndpoints.businessId, input.businessId),
    eq(webhookEndpoints.status, "enabled"),
    or(eq(webhookEndpoints.createdByUserId, input.senderUserId), inArray(webhookEndpoints.createdByApiKeyId, senderKeys), isNotNull(webhookEndpoints.createdByPlatformKeyId)),
  )).returning({ id: webhookEndpoints.id });
  const connections = await tx.select({ id: calendarConnections.id }).from(calendarConnections).where(and(eq(calendarConnections.businessId, input.businessId), eq(calendarConnections.ownerUserId, input.senderUserId), ne(calendarConnections.status, "disconnected")));
  const disconnected: { id: string; provider: string }[] = [];
  for (const { id } of connections) {
    const connection = await disconnectCalendarInTransaction(tx, { businessId: input.businessId, connectionId: id });
    if (connection) disconnected.push({ id, provider: connection.provider });
  }
  const audits = [
    ...endpoints.map(({ id }) => ({ businessId: input.businessId, actorUserId: input.ownerUserId, eventType: "webhook_endpoint.updated", entityType: "webhook_endpoint", entityId: id, payload: { actor: "system", reason: "handover", fields: ["status"] } })),
    ...disconnected.map(({ id, provider }) => ({ businessId: input.businessId, actorUserId: input.ownerUserId, eventType: "calendar_connection.disconnected", entityType: "calendar_connection", entityId: id, payload: { provider, reason: "handover" } })),
  ];
  if (audits.length) await tx.insert(auditLogs).values(audits);
  return { webhookEndpoints: endpoints.length, calendarConnections: disconnected.length };
}

export async function acceptInvitation(
  context: DomainContext,
  input: { userId: string; tokenHash: string; email: string | null | undefined; emailVerified: boolean | null | undefined; businessCaps?: BillingAccounts },
): Promise<{ businessId: string; role: string; turnedOff?: HandoverTurnedOff }> {
  const resolved = await context.db.execute<{ business_id: string }>(sql`select app.resolve_business_by_invitation(${input.tokenHash}) as business_id`);
  const businessId = resolved.rows[0]?.business_id;
  if (!businessId) {
    throw new Error("Invitation is invalid or expired.");
  }
  return await withBusinessTransaction(context.db, { userId: input.userId, actorType: "system", businessId }, async (tx) => {
    await lockBusinessTeam(tx, businessId);
    const rows = await tx.select().from(businessInvitations).where(and(eq(businessInvitations.tokenHash, input.tokenHash), eq(businessInvitations.status, "pending"))).limit(1);
    const invitation = rows[0];
    if (!invitation || invitation.expiresAt <= new Date()) {
      throw new Error("Invitation is invalid or expired.");
    }
    // A forwarded or leaked link must not let a different account join.
    if (!input.emailVerified || !input.email || normalizeAuthEmail(input.email) !== invitation.normalizedEmail) {
      throw Object.assign(new Error("Sign in with the verified email address this invitation was sent to."), { status: 403 });
    }
    // Only an owner can hand the business over, and the sender may have stopped being one since.
    if (invitation.transfersOwnership && invitation.invitedByUserId !== input.userId) {
      const [sender] = await tx.select({ role: businessMemberships.role }).from(businessMemberships).where(and(eq(businessMemberships.businessId, invitation.businessId), eq(businessMemberships.userId, invitation.invitedByUserId), eq(businessMemberships.status, "active"))).limit(1);
      if (sender?.role !== "business_owner") throw Object.assign(new Error("This claim link no longer works. Ask whoever sent it for a new one."), { status: 409 });
    }
    // Claim the invitation before joining, so a second accept of the same token fails.
    const [claimed] = await tx.update(businessInvitations).set({ status: "accepted", acceptedByUserId: input.userId, acceptedAt: new Date(), updatedAt: new Date() }).where(and(eq(businessInvitations.id, invitation.id), eq(businessInvitations.status, "pending"))).returning({ id: businessInvitations.id });
    if (!claimed) {
      throw new Error("Invitation is invalid or expired.");
    }
    if (invitation.transfersOwnership) {
      // Taking a business over counts against the account's limit like creating one.
      await assertBusinessAllowanceInTransaction(tx, { userId: input.userId, businessId: invitation.businessId, caps: input.businessCaps });
      // A claim link makes the claimant an owner even if they were already on the team.
      await tx.insert(businessMemberships).values({ businessId: invitation.businessId, userId: input.userId, role: "business_owner", status: "active" }).onConflictDoUpdate({
        target: [businessMemberships.businessId, businessMemberships.userId],
        set: { role: "business_owner", status: "active", updatedAt: new Date() },
      });
      await auditTeamChange(tx, { businessId: invitation.businessId, audit: operatorAudit(input.userId), eventType: "team.invitation_accepted", entityType: "business_invitation", entityId: invitation.id, payload: { role: "business_owner", transfersOwnership: true } });
      // The business is theirs now, so the account that set it up loses its access:
      // its place on the team, the invitations it sent (it holds their links), its
      // API keys for the business, any partner's platform-key link to it, and the
      // webhooks and calendars that would keep sending it the business's data.
      let turnedOff: HandoverTurnedOff | undefined;
      if (invitation.invitedByUserId !== input.userId) {
        const [sender] = await tx.update(businessMemberships).set({ status: "removed", updatedAt: new Date() }).where(and(eq(businessMemberships.businessId, invitation.businessId), eq(businessMemberships.userId, invitation.invitedByUserId), eq(businessMemberships.status, "active"))).returning({ id: businessMemberships.id, role: businessMemberships.role });
        const invitationsRevoked = (await tx.update(businessInvitations).set({ status: "revoked", updatedAt: new Date() }).where(and(eq(businessInvitations.businessId, invitation.businessId), eq(businessInvitations.invitedByUserId, invitation.invitedByUserId), eq(businessInvitations.status, "pending"))).returning({ id: businessInvitations.id })).length;
        turnedOff = await turnOffSenderConnections(tx, { businessId: invitation.businessId, senderUserId: invitation.invitedByUserId, ownerUserId: input.userId });
        const apiKeysRevoked = await revokeMemberApiKeys(tx, { businessId: invitation.businessId, userId: invitation.invitedByUserId, revokedByUserId: input.userId });
        // The new owner's claim took the sender off the team, as turnOffSenderConnections records its part.
        if (sender) await auditTeamChange(tx, { businessId: invitation.businessId, audit: { actorUserId: input.userId, payload: { actor: "system", reason: "handover" } }, eventType: "team.member_removed", entityType: "business_membership", entityId: sender.id, payload: { memberUserId: invitation.invitedByUserId, role: sender.role, invitationsRevoked, apiKeysRevoked } });
        await tx.execute(sql`select app.finish_business_handover(${invitation.businessId}::uuid, ${invitation.invitedByUserId}::uuid)`);
      }
      // As with a claimed prospect demo, the dashboard opens on the business they now own.
      await tx.update(users).set({ activeBusinessId: invitation.businessId, updatedAt: new Date() }).where(eq(users.id, input.userId));
      return { businessId: invitation.businessId, role: "business_owner", ...(turnedOff ? { turnedOff } : {}) };
    }
    // An active member keeps their role, so an owner who accepts a viewer invite stays owner.
    const [joined] = await tx.insert(businessMemberships).values({
      businessId: invitation.businessId,
      userId: input.userId,
      role: invitation.role,
      status: "active",
    }).onConflictDoUpdate({
      target: [businessMemberships.businessId, businessMemberships.userId],
      set: { role: invitation.role, status: "active", updatedAt: new Date() },
      setWhere: ne(businessMemberships.status, "active"),
    }).returning({ role: businessMemberships.role });
    const role = joined?.role ?? (await tx.select({ role: businessMemberships.role }).from(businessMemberships).where(and(eq(businessMemberships.businessId, invitation.businessId), eq(businessMemberships.userId, input.userId))).limit(1))[0]!.role;
    await auditTeamChange(tx, { businessId: invitation.businessId, audit: operatorAudit(input.userId), eventType: "team.invitation_accepted", entityType: "business_invitation", entityId: invitation.id, payload: { role: invitation.role, ...(role !== invitation.role ? { keptRole: role } : {}) } });
    return { businessId: invitation.businessId, role };
  });
}

export async function previewInvitation(
  context: DomainContext,
  input: { tokenHash: string },
): Promise<{ businessName: string; email: string; expired: boolean; status: string } | null> {
  const resolved = await context.db.execute<{ business_id: string }>(sql`select app.resolve_business_by_invitation(${input.tokenHash}) as business_id`);
  const businessId = resolved.rows[0]?.business_id;
  if (!businessId) return null;
  return await withBusinessTransaction(context.db, { actorType: "system", businessId }, async (tx) => {
    const rows = await tx.select({
      businessName: businesses.name,
      email: businessInvitations.email,
      expiresAt: businessInvitations.expiresAt,
      status: businessInvitations.status,
    }).from(businessInvitations).innerJoin(businesses, eq(businesses.id, businessInvitations.businessId)).where(and(eq(businessInvitations.tokenHash, input.tokenHash), eq(businessInvitations.businessId, businessId))).limit(1);
    const invitation = rows[0];
    return invitation ? { businessName: invitation.businessName, email: invitation.email, expired: invitation.expiresAt <= new Date(), status: invitation.status } : null;
  });
}

/** "unchanged" when the member already has the role asked for: nothing is saved or audited. */
export type TeamChangeOutcome = "changed" | "unchanged" | "not_found" | "final_owner";

/** Whether the active membership is the business's last active owner. The caller holds the team lock. */
async function isFinalOwner(tx: DatabaseTransaction, businessId: string, role: string): Promise<boolean> {
  if (role !== "business_owner") return false;
  const owners = await tx.select({ id: businessMemberships.id }).from(businessMemberships).where(and(eq(businessMemberships.businessId, businessId), eq(businessMemberships.role, "business_owner"), eq(businessMemberships.status, "active")));
  return owners.length <= 1;
}

/**
 * Revokes the API keys a member made for the business. Only owners and admins
 * make keys, and a key keeps every scope it was given, so a member who stops
 * being one, or leaves, keeps none of them.
 */
async function revokeMemberApiKeys(tx: DatabaseTransaction, input: { businessId: string; userId: string; revokedByUserId?: string | undefined }): Promise<number> {
  const revoked = await tx.update(apiKeys).set({ revokedAt: new Date(), revokedByUserId: input.revokedByUserId ?? null, updatedAt: new Date() }).where(and(eq(apiKeys.businessId, input.businessId), eq(apiKeys.createdByUserId, input.userId), isNull(apiKeys.revokedAt))).returning({ id: apiKeys.id });
  return revoked.length;
}

/**
 * Changes an active member's role, with its audit row. A business always
 * keeps an owner, and a member demoted below admin loses their API keys.
 * `actorUserId` revokes them; `audit` says who made the change.
 */
export async function updateMemberRoleInTransaction(tx: DatabaseTransaction, input: { businessId: string; membershipId: string; role: Exclude<BusinessRole, "business_owner">; actorUserId?: string | undefined; audit: BusinessChangeAudit }): Promise<TeamChangeOutcome> {
  await lockBusinessTeam(tx, input.businessId);
  const membership = (await tx.select({ role: businessMemberships.role, userId: businessMemberships.userId }).from(businessMemberships).where(and(eq(businessMemberships.id, input.membershipId), eq(businessMemberships.businessId, input.businessId), eq(businessMemberships.status, "active"))).limit(1))[0];
  if (!membership) return "not_found";
  if (await isFinalOwner(tx, input.businessId, membership.role)) return "final_owner";
  if (membership.role === input.role) return "unchanged";
  await tx.update(businessMemberships).set({ role: input.role, updatedAt: new Date() }).where(and(eq(businessMemberships.id, input.membershipId), eq(businessMemberships.businessId, input.businessId), eq(businessMemberships.status, "active")));
  const apiKeysRevoked = input.role === "business_admin" ? 0 : await revokeMemberApiKeys(tx, { businessId: input.businessId, userId: membership.userId, revokedByUserId: input.actorUserId });
  await auditTeamChange(tx, { businessId: input.businessId, audit: input.audit, eventType: "team.member_updated", entityType: "business_membership", entityId: input.membershipId, payload: { memberUserId: membership.userId, role: input.role, previousRole: membership.role, apiKeysRevoked } });
  return "changed";
}

/**
 * Takes an active member off the team, with the pending invitations they sent
 * (the inviter holds the link) or received, either of which would let them
 * back in, and the API keys they made, and writes its audit row. The app role
 * can't read other people's users rows, so the caller says how to find the
 * member's email.
 */
export async function removeMemberInTransaction(tx: DatabaseTransaction, input: { businessId: string; membershipId: string; actorUserId?: string | undefined; audit: BusinessChangeAudit }, memberEmail: () => Promise<string | undefined>): Promise<TeamChangeOutcome> {
  await lockBusinessTeam(tx, input.businessId);
  const membership = (await tx.select({ role: businessMemberships.role, userId: businessMemberships.userId }).from(businessMemberships).where(and(eq(businessMemberships.id, input.membershipId), eq(businessMemberships.businessId, input.businessId), eq(businessMemberships.status, "active"))).limit(1))[0];
  if (!membership) return "not_found";
  if (await isFinalOwner(tx, input.businessId, membership.role)) return "final_owner";
  const email = await memberEmail();
  // Invitations, keys and the audit row go first: a member removing
  // themselves can't reach the business's rows once their membership is gone.
  const invitationsRevoked = (await tx.update(businessInvitations).set({ status: "revoked", updatedAt: new Date() }).where(and(eq(businessInvitations.businessId, input.businessId), eq(businessInvitations.status, "pending"), or(eq(businessInvitations.invitedByUserId, membership.userId), email ? eq(businessInvitations.normalizedEmail, normalizeAuthEmail(email)) : undefined))).returning({ id: businessInvitations.id })).length;
  const apiKeysRevoked = await revokeMemberApiKeys(tx, { businessId: input.businessId, userId: membership.userId, revokedByUserId: input.actorUserId });
  await auditTeamChange(tx, { businessId: input.businessId, audit: input.audit, eventType: "team.member_removed", entityType: "business_membership", entityId: input.membershipId, payload: { memberUserId: membership.userId, role: membership.role, invitationsRevoked, apiKeysRevoked } });
  await tx.update(businessMemberships).set({ status: "removed", updatedAt: new Date() }).where(and(eq(businessMemberships.id, input.membershipId), eq(businessMemberships.businessId, input.businessId), eq(businessMemberships.status, "active")));
  return "changed";
}

/** Revokes a pending invitation, with its audit row. False when the business has no such pending invitation. */
export async function revokeInvitationInTransaction(tx: DatabaseTransaction, input: { businessId: string; invitationId: string; audit: BusinessChangeAudit }): Promise<boolean> {
  const [revoked] = await tx.update(businessInvitations).set({ status: "revoked", updatedAt: new Date() }).where(and(eq(businessInvitations.id, input.invitationId), eq(businessInvitations.businessId, input.businessId), eq(businessInvitations.status, "pending"))).returning({ role: businessInvitations.role });
  if (!revoked) return false;
  await auditTeamChange(tx, { businessId: input.businessId, audit: input.audit, eventType: "team.invitation_revoked", entityType: "business_invitation", entityId: input.invitationId, payload: { role: revoked.role } });
  return true;
}

export async function updateMemberRole(
  context: DomainContext,
  input: { userId: string; businessId: string; membershipId: string; role: Exclude<BusinessRole, "business_owner"> },
): Promise<void> {
  await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    const outcome = await updateMemberRoleInTransaction(tx, { ...input, actorUserId: input.userId, audit: operatorAudit(input.userId) });
    if (outcome === "not_found") throw new Error("Membership not found.");
    if (outcome === "final_owner") throw new Error("The final owner cannot be changed.");
  });
}

export async function removeMember(
  context: DomainContext,
  input: { userId: string; businessId: string; membershipId: string },
): Promise<void> {
  await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    // RLS hides the member's users row from the app role; this function returns their email.
    const outcome = await removeMemberInTransaction(tx, { ...input, actorUserId: input.userId, audit: operatorAudit(input.userId) }, async () => (await tx.execute<{ email: string }>(sql`select email from app.list_business_members(${input.businessId}::uuid) where membership_id = ${input.membershipId}::uuid`)).rows[0]?.email);
    if (outcome === "not_found") throw new Error("Membership not found.");
    if (outcome === "final_owner") throw new Error("The final owner cannot be removed.");
  });
}

export async function revokeInvitation(
  context: DomainContext,
  input: { userId: string; businessId: string; invitationId: string },
): Promise<void> {
  await withBusinessTransaction(context.db, { ...input, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    if (!await revokeInvitationInTransaction(tx, { ...input, audit: operatorAudit(input.userId) })) throw new Error("Invitation not found or already resolved.");
  });
}

/** The interface language a person chose, or null when they have never chosen one. */
export async function readUserInterfaceLocale(authDb: Database, input: { userId: string }): Promise<string | null> {
  const [row] = await authDb.select({ locale: users.preferredLocale }).from(users).where(eq(users.id, input.userId)).limit(1);
  return row?.locale ?? null;
}

/** Saves the interface language a person chose. The caller checks it is one the app has. */
export async function setUserInterfaceLocale(authDb: Database, input: { userId: string; locale: string }): Promise<void> {
  await authDb.update(users).set({ preferredLocale: input.locale, updatedAt: new Date() }).where(eq(users.id, input.userId));
}

/** Whether the business lets the browser send usage telemetry. Null when the business is gone. */
export async function readBusinessTelemetryPreferenceInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<boolean | null> {
  const [row] = await tx.select({ telemetryEnabled: businesses.telemetryEnabled }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1);
  return row?.telemetryEnabled ?? null;
}

/** Turns the browser's usage telemetry on or off for the business. */
export async function setBusinessTelemetryPreferenceInTransaction(tx: DatabaseTransaction, input: { businessId: string; telemetryEnabled: boolean }): Promise<void> {
  await tx.update(businesses).set({ telemetryEnabled: input.telemetryEnabled, updatedAt: new Date() }).where(eq(businesses.id, input.businessId));
}
