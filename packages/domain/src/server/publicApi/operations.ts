import { createHash, randomUUID } from "node:crypto";

import { and, asc, count, desc, eq, inArray, isNotNull, isNull, ne, notExists, sql } from "drizzle-orm";
import { DateTime } from "luxon";

import { agentRules, apiKeys, appointments, auditLogs, billingAccounts, billingCheckoutRequests, billingPlans, billingUsageMonths, businessHours, businessInvitations, businessMemberships, businesses, calendarConnections, contactPasscodes, contacts, knowledgeDocumentReceptionists, knowledgeDocuments, knowledgeSnippetReceptionists, knowledgeSnippets, phoneNumbers, platformPartnerBusinesses, receptionistProfiles, services, storageObjects, users, websiteIngestionJobs, widgetKeys, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import {
  isUuid,
  CONTACT_PASSCODE_DEFAULT_LENGTH,
  CONTACT_PASSCODE_MAX_LENGTH,
  CONTACT_PASSCODE_MIN_LENGTH,
  CONTACT_PASSCODES_MAX_PER_REQUEST,
  PUBLIC_API_AVAILABILITY_MAX_DAYS,
  apiNotificationEvents,
  isContactPasscode,
  isGuessableContactPasscode,
  randomContactPasscode,
  RULES_MAX,
  isApiKeyScope,
  normalizeAuthEmail,
  normalizeWidgetOrigin,
  widgetEmbedSnippet,
  normalizeAppointmentChangePolicy,
  normalizeBookingMode,
  weekdays,
  type ApiAccountCalendar,
  type ApiAppointment,
  type ApiAppointmentCreate,
  type ApiAvailabilitySlot,
  type ApiBilling,
  type ApiBillingUpdate,
  type ApiBusiness,
  type ApiBusinessCreate,
  type ApiBusinessSummary,
  type ApiBusinessUpdate,
  type ApiCalendarConnection,
  type ApiCalendarConnectionUpdate,
  type ApiCalendarConnectLink,
  type ApiCall,
  type ApiCallDetail,
  type ApiAiTrace,
  type ApiAiTraceDetail,
  type ApiCheckout,
  type ApiSubscriptionChange,
  type ApiCheckoutCreate,
  type ApiClaimLink,
  type ApiClaimLinkCreate,
  type ApiContact,
  type ApiContactCreate,
  type ApiContactPasscodesGenerate,
  type ApiContactPasscodesUpdate,
  type ApiContactUpdate,
  type ApiGeneratedContactPasscodes,
  MAX_ARTICLES_PER_AUDIENCE_CHANGE,
  normalizeWebsiteRulePath,
  type ApiKnowledgeAudienceChange,
  type ApiKnowledgeAudienceChangeResult,
  type ApiUnansweredQuestion,
  type ApiUnansweredQuestionAnswer,
  type ApiWebsiteRule,
  type ApiWebsiteRuleCreate,
  type ApiKnowledgeEntry,
  type ApiKnowledgeEntryCreate,
  type ApiKnowledgeEntryUpdate,
  type ApiKnowledgeSource,
  type ApiKnowledgeSourceCreate,
  type ApiKnowledgeSourceUpdate,
  type ApiKnowledgeUpload,
  type ApiKnowledgeUploadComplete,
  type ApiKnowledgeUploadCreate,
  type ApiMe,
  type ApiMessage,
  type ApiNotificationPreferences,
  type ApiNotificationPreferencesUpdate,
  type ApiOnboarding,
  type ApiOnboardingComplete,
  type ApiOnboardingItem,
  type ApiOnboardingUpdate,
  type ApiPhoneNumber,
  type ApiPhoneNumberUpdate,
  type ApiPhoneNumberClaim,
  type ApiPhoneNumberOffer,
  type ApiPhoneNumberSearch,
  type ApiPublicProfile,
  type ApiPublicProfileUpdate,
  type ApiQrLink,
  type ApiQrLinkCreate,
  type ApiQrLinkDetail,
  type ApiQrLinkUpdate,
  type ApiReceptionist,
  type ApiReceptionistCreate,
  type ApiReceptionistProfile,
  type ApiReceptionistProfileUpdate,
  type ApiReceptionistReorder,
  type ApiReceptionistUpdate,
  type ApiRule,
  type ApiRuleCreate,
  type ApiRuleReorder,
  type ApiRuleUpdate,
  type ApiService,
  type ApiServiceCreate,
  type ApiServiceUpdate,
  type ApiStaff,
  type ApiTeam,
  type ApiTeamInvitation,
  type ApiTeamInvitationCreate,
  type ApiTeamMember,
  type ApiTeamMemberUpdate,
  type ApiWidgetConfig,
  type ApiWidgetKey,
  type ApiWidgetKeyCreate,
  type ApiWidgetKeyCreated,
  type ApiWidgetKeyUpdate,
  type BillingSubscriptionAction,
  type PublicProfileSettings,
  billingProviderNames,
  billingProviderOf,
  promoPlanEnding,
} from "@lobbystack/shared";

import { AuthorizationError, requireBusinessAdmin, requireBusinessMembership } from "../../authz";
import { hasAnsweredPhoneCall, loadSetupGuideInTransaction, setupGuideStepIds, updateSetupGuideSkippedStepsInTransaction, type SetupGuideStepId } from "../activation";
import { attributeBusiness } from "../affiliates";
import { listAiTraceResources, loadAiTraceResource } from "../aiTraces";
import { createBillingCheckoutRequestInTransaction, isLiveSubscriptionState, isManagedBillingAccount, isReplacedSubscription, loadPlanChangePayment, PAID_PLAN_CHECKOUT_REFUSAL, setOverageSpendingCapInTransaction, standardCheckoutAllowed, type BillingCheckoutLimit } from "../billing";
import { billingCodeCheckout, type BillingCodeRefusal } from "../billingCodes";
import { listBusinessPacks } from "../billingPacks";
import { listBusinessTopUps, serializeBillingTopUp } from "../billingTopUps";
import { billingSubscriptionChangeShown, createBillingSubscriptionRequestInTransaction, isBillingSubscriptionAction } from "../billingSubscription";
import { bookAppointment, cancelAppointmentInTransaction, findAvailability, rescheduleAppointmentInTransaction, type ApiAudit } from "../booking";
import { assignCalendarStaffInTransaction, disconnectCalendarInTransaction, listCalendarConnectionsInTransaction, resolveCalendarAccessToken, selectCalendarInTransaction } from "../calendar";
import { deleteServiceInTransaction, insertServiceInTransaction, replaceBusinessHoursInTransaction, replaceServiceStaffInTransaction, updateServiceInTransaction } from "../catalog";
import { NUMBER_BEING_REPLACED_MESSAGE, schedulePhoneNumberReleaseInTransaction } from "../compliance";
import { hashContactPasscodes, removeContactPasscodesInTransaction, saveContactPasscodesInTransaction } from "../contactPasscodes";
import type { DomainContext } from "../context";
import { saveTranslationLocaleInTransaction } from "../conversationTranslations";
import { cancelKnowledgeDocumentInTransaction, createKnowledgeDocumentInTransaction, createKnowledgeSnippetInTransaction, deleteKnowledgeDocumentInTransaction, deleteKnowledgeSnippetInTransaction, expandWebsiteCrawlInTransaction, KnowledgeStorageLimitError, ONBOARDING_CRAWL_PAGE_LIMIT, retryKnowledgeDocumentInTransaction, setKnowledgeDocumentActiveInTransaction, updateKnowledgeSnippetInTransaction } from "../knowledge";
import { changeKnowledgeAudienceInTransaction, createWebsiteRuleInTransaction, deleteWebsiteRuleInTransaction, listWebsiteRulesInTransaction, setKnowledgeArticleAudienceInTransaction, type KnowledgeArticleKind, type KnowledgeAudienceChoice, type WebsiteRule } from "../knowledgeAudience";
import { normalizeWebsiteSourceUrl } from "../knowledgeUrl";
import { answerUnansweredQuestionInTransaction, dismissUnansweredQuestionInTransaction, listOpenUnansweredQuestionsInTransaction, type OpenUnansweredQuestion, type UnansweredAnswerAudience } from "../unansweredQuestions";
import { loadNotificationPreferencesInTransaction, loadSavedNotificationPreferencesInTransaction, saveNotificationPreferencesInTransaction } from "../notifications";
import { normalizeOnboardingStage, resolveOnboardingStageForNumbers, resolveOnboardingStageInTransaction, scheduleOnboardingFollowupInTransaction } from "../onboarding";
import { completeUploadInTransaction, insertPendingUploadInTransaction, planUpload, type StorageProvider } from "../storage";
import { expireAbandonedNumberClaimsInTransaction, lockBusinessNumberClaims, NumberSelectionError, numberMarketInTransaction, offerBusinessNumbers, readNumberOffer, reserveApiNumberClaimInTransaction, type NumberInventoryProvider, type NumberOffer, type NumberSelection, type NumberSelectionRefusal } from "../phoneNumbers";
import { getBusinessPublicProfileSettings, PUBLIC_PROFILE_WIDGET_UNAVAILABLE, savePublicProfileInTransaction } from "../publicProfiles";
import { bookingFailureReason, candidateStartTimes, unavailableReasonOf } from "../receptionistActions";
import { isUniqueViolation } from "../requestHelpers";
import { isSharedSmsSender, resolveSmsSender } from "../smsSender";
import { loadBillingContext, loadBusinessPlanLimits } from "../usage";
import { createEntryLinkInTransaction, getEntryLinkInTransaction, listEntryLinkScansInTransaction, listEntryLinksInTransaction, updateEntryLinkInTransaction, type EntryLink, type EntryLinkPatch } from "../entryLinks";
import { setPhoneNumberReceptionistInTransaction, setWidgetKeyReceptionistInTransaction } from "../receptionistEntryPoints";
import type { ReceptionistCreateInput, ReceptionistIdentityPatch } from "../receptionistInput";
import { loadReceptionistView, saveReceptionistProfileInTransaction, type ReceptionistProfilePatch, type ReceptionistView } from "../receptionistProfile";
import {
  archiveReceptionistInTransaction,
  createReceptionistInTransaction,
  listReceptionistsInTransaction,
  makeDefaultReceptionistInTransaction,
  reorderReceptionistsInTransaction,
  restoreReceptionistInTransaction,
  setReceptionistStatusInTransaction,
  updateReceptionistInTransaction,
  type ReceptionistListItem,
} from "../receptionists";
import { deleteAgentRuleInTransaction, insertAgentRuleInTransaction, listAgentRulesInTransaction, lockAgentRulesInTransaction, reorderAgentRulesInTransaction, updateAgentRuleInTransaction } from "../rules";
import { insertWidgetKeyInTransaction, updateWidgetKeyInTransaction, type WidgetKeyPatch } from "../widgetKeys";
import { ianaTimeZone, insertBusinessInTransaction, insertInvitationInTransaction, invitationUrl, isSingleEmailAddress, lockBusinessTeam, removeMemberInTransaction, revokeInvitationInTransaction, updateBusinessInTransaction, updateMemberRoleInTransaction } from "../tenancy";
import { conflict, invalidRequest, notFound, PublicApiError } from "./errors";
import type { ResolvedPlatformKey } from "./platformKeys";
import {
  clockToMinutes,
  decodeCursor,
  FAQ_TAG,
  knowledgeSourceType,
  listAppointmentResources,
  listCallResources,
  listContactResources,
  listKnowledgeEntryResources,
  listKnowledgeSourceResources,
  listMessageResources,
  listPhoneNumberResources,
  listServiceResources,
  listStaffResources,
  loadAppointmentResource,
  loadBusinessResource,
  loadCallDetailResource,
  loadContactResource,
  loadContactResources,
  loadServiceResource,
  notificationEventKeys,
  loadKnowledgeEntryResource,
  loadKnowledgeSourceResource,
  loadPhoneNumberClaimResource,
  loadPhoneNumberResource,
  pageSize,
  serializeCalendarConnection,
  serializeBillingPack,
  serializeContact,
  knowledgeEntryReceptionists,
  serializeNotificationPreferences,
  serializePublicProfile,
  serializeReceptionist,
  serializeRule,
  serializeWidgetKey,
  toPage,
  type Page,
  type PageRequest,
} from "./resources";
import { emitWebhookEventInTransaction } from "./webhooks";

// The v1 public API operations. Each runs inside the API key's business with
// the worker database role and RLS, and reuses the same domain rules as the
// dashboard and the receptionist.

/**
 * The API key's business and id. `actor` names the surface that used the key:
 * the REST API (the default) or the MCP server. Both run these same
 * operations; the audit log tells them apart by actor.
 */
export type ApiActor = "api_key" | "mcp";
/** A request authenticated with an API key, through REST or MCP. */
export type ApiKeyCaller = { businessId: string; apiKeyId: string; grantId?: undefined; userId?: undefined; platformKeyId?: undefined; actor?: ApiActor | undefined };
/** An MCP request authenticated with an OAuth access token: the grant is the owner's consent for one client and business. */
export type OAuthGrantCaller = { businessId: string; grantId: string; userId: string; apiKeyId?: undefined; platformKeyId?: undefined; actor: "mcp" };
/**
 * A REST request authenticated with a platform key from PLATFORM_API_KEYS. It
 * acts on the business in the LobbyStack-Business header, as the account the
 * key's owner_email names. The partner travels with it for attribution.
 */
export type PlatformKeyCaller = { businessId: string; platformKeyId: string; partnerId: string; actingUserId: string; apiKeyId?: undefined; grantId?: undefined; userId?: undefined; actor: "platform_key" };
export type ApiCaller = ApiKeyCaller | OAuthGrantCaller | PlatformKeyCaller;

/**
 * The id that owns rate limits and idempotency records for a caller. API keys
 * keep their bare id, so REST and MCP requests with one key share them; OAuth
 * grants and platform keys are prefixed so they can never collide with a key id.
 */
export function callerPrincipalId(caller: ApiCaller): string {
  if (caller.grantId !== undefined) return `grant:${caller.grantId}`;
  if (caller.platformKeyId !== undefined) return `platform:${caller.platformKeyId}`;
  return caller.apiKeyId;
}

/**
 * Audit fields for a change made by a caller. The key or grant id is recorded,
 * never a secret. A platform key also records its partner and the account it
 * acts as, so every change traces back to who made it.
 */
export function callerAudit(caller: ApiCaller): ApiAudit {
  if (caller.grantId !== undefined) return { actorUserId: caller.userId, payload: { actor: "mcp", grantId: caller.grantId } };
  if (caller.platformKeyId !== undefined) return { actorUserId: null, payload: { actor: "platform_key", platformKeyId: caller.platformKeyId, partnerId: caller.partnerId, actingUserId: caller.actingUserId } };
  return { actorUserId: null, payload: { actor: caller.actor ?? "api_key", apiKeyId: caller.apiKeyId } };
}

/**
 * The person an API call acts for, for operations that need one, such as
 * number claims, checkout and invites. A platform key acts as its
 * owner and an OAuth grant as the user who granted it. A per-business key acts
 * as the person who created it, but only while they are still an owner or
 * admin of the business; otherwise the call is refused with key_owner_inactive.
 */
export async function resolveActingUserId(context: DomainContext, caller: ApiCaller): Promise<string> {
  if (caller.grantId !== undefined) return caller.userId;
  if (caller.platformKeyId !== undefined) return caller.actingUserId;
  return await inBusiness(context, caller, (tx) => actingUserIdInTransaction(tx, caller));
}

/** resolveActingUserId inside the transaction that acts, for a check that has to hold until it commits. */
async function actingUserIdInTransaction(tx: DatabaseTransaction, caller: ApiCaller): Promise<string> {
  if (caller.grantId !== undefined) return caller.userId;
  if (caller.platformKeyId !== undefined) return caller.actingUserId;
  const [key] = await tx.select({ createdByUserId: apiKeys.createdByUserId }).from(apiKeys).where(and(eq(apiKeys.id, caller.apiKeyId), eq(apiKeys.businessId, caller.businessId))).limit(1);
  const userId = key?.createdByUserId;
  if (!userId) throw keyOwnerInactive();
  try {
    await requireBusinessAdmin(tx, { userId, businessId: caller.businessId });
  } catch (error) {
    if (error instanceof AuthorizationError) throw keyOwnerInactive();
    throw error;
  }
  return userId;
}

/**
 * The person a team change acts for, checked under the team lock, so the key's
 * creator can't be demoted or removed between the check and the change.
 */
async function teamActorInTransaction(tx: DatabaseTransaction, caller: ApiCaller): Promise<string> {
  await lockBusinessTeam(tx, caller.businessId);
  return await actingUserIdInTransaction(tx, caller);
}

function keyOwnerInactive(): PublicApiError {
  return new PublicApiError(403, "key_owner_inactive", "This API key's creator is no longer an owner or admin of the business, so the key can't do this. Create a new key.");
}

export async function inBusiness<T>(context: DomainContext, caller: ApiCaller, callback: (tx: DatabaseTransaction) => Promise<T>): Promise<T> {
  return await withBusinessTransaction(context.db, { businessId: caller.businessId, actorType: "worker" }, callback);
}

export async function audit(tx: DatabaseTransaction, caller: ApiCaller, input: { eventType: string; entityType: string; entityId?: string; payload?: Record<string, unknown> }) {
  await tx.insert(auditLogs).values({ businessId: caller.businessId, eventType: input.eventType, entityType: input.entityType, ...(input.entityId ? { entityId: input.entityId } : {}), ...(callerAudit(caller).actorUserId ? { actorUserId: callerAudit(caller).actorUserId } : {}), payload: { ...callerAudit(caller).payload, ...input.payload } });
}

function apiChange(caller: ApiCaller) {
  return { source: "api" as const, audit: callerAudit(caller) };
}

function assertTimeZone(value: string, field: string): void {
  if (!ianaTimeZone(value)) {
    throw invalidRequest(`${field} is not a valid IANA time zone.`, [{ path: field, message: "Use an IANA time zone such as America/Toronto." }]);
  }
}

// Business

/** The key and its business, for integrations to test a connection. Needs no scope. */
export async function getMeForApi(context: DomainContext, caller: ApiKeyCaller): Promise<ApiMe> {
  return await inBusiness(context, caller, async (tx) => {
    const [row] = await tx.select({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, scopes: apiKeys.scopes, createdAt: apiKeys.createdAt, businessName: businesses.name }).from(apiKeys).innerJoin(businesses, eq(businesses.id, apiKeys.businessId)).where(and(eq(apiKeys.businessId, caller.businessId), eq(apiKeys.id, caller.apiKeyId))).limit(1);
    if (!row) throw notFound("API key");
    return { api_key: { id: row.id, name: row.name, prefix: row.prefix, scopes: row.scopes.filter(isApiKeyScope), created_at: row.createdAt.toISOString() }, business: { id: caller.businessId, name: row.businessName } };
  });
}

/** GET /me for a platform key: the key, its partner and access, and the business in the header, if any. */
export async function getPlatformMeForApi(context: DomainContext, key: ResolvedPlatformKey, caller: PlatformKeyCaller | null): Promise<ApiMe> {
  let business: ApiMe["business"] = null;
  if (caller) {
    const { businessId } = caller;
    const [row] = await inBusiness(context, caller, async (tx) => await tx.select({ name: businesses.name }).from(businesses).where(eq(businesses.id, businessId)).limit(1));
    if (!row) throw notFound("Business");
    business = { id: businessId, name: row.name };
  }
  return {
    api_key: { id: key.platformKeyId, name: key.name, prefix: key.prefix, scopes: key.scopes, created_at: key.createdAt },
    business,
    platform: { partner: key.partnerId, access: key.access },
  };
}

export async function getBusinessForApi(context: DomainContext, caller: ApiCaller): Promise<ApiBusiness> {
  return await inBusiness(context, caller, async (tx) => {
    const business = await loadBusinessResource(tx, caller.businessId);
    if (!business) throw notFound("Business");
    return business;
  });
}

export async function updateBusinessForApi(context: DomainContext, caller: ApiCaller, input: ApiBusinessUpdate): Promise<ApiBusiness> {
  if (input.timezone !== undefined) assertTimeZone(input.timezone, "timezone");
  const fields = { ...(input.name !== undefined ? { name: input.name } : {}), ...(input.timezone !== undefined ? { timezone: input.timezone } : {}), ...(input.locale !== undefined ? { defaultLocale: input.locale } : {}), ...(input.website_url !== undefined ? { websiteUrl: input.website_url } : {}), ...(input.business_type !== undefined ? { businessType: input.business_type } : {}) };
  const callEmails = { ...(input.call_transcript_recipients !== undefined ? { callTranscriptRecipients: input.call_transcript_recipients } : {}), ...(input.call_transcript_content !== undefined ? { callTranscriptContent: input.call_transcript_content } : {}) };
  if (!Object.keys(fields).length && input.hours === undefined && input.ai_traces_enabled === undefined && !Object.keys(callEmails).length && input.translation_locale === undefined) throw invalidRequest("Send at least one field to update.");
  return await inBusiness(context, caller, async (tx) => {
    if (Object.keys(fields).length) await updateBusinessInTransaction(tx, { businessId: caller.businessId, ...fields, audit: callerAudit(caller) });
    // These three are read when used, by each AI turn, each call's email as it's queued and sent, and each translation, so they need no snapshot refresh.
    if (input.ai_traces_enabled !== undefined) await tx.update(businesses).set({ aiTracesEnabled: input.ai_traces_enabled, updatedAt: new Date() }).where(eq(businesses.id, caller.businessId));
    if (Object.keys(callEmails).length) await tx.update(businesses).set({ ...callEmails, updatedAt: new Date() }).where(eq(businesses.id, caller.businessId));
    if (input.translation_locale !== undefined) await saveTranslationLocaleInTransaction(tx, { businessId: caller.businessId, locale: input.translation_locale, audit: callerAudit(caller) });
    if (input.hours !== undefined) {
      await tx.update(businesses).set({ updatedAt: new Date() }).where(eq(businesses.id, caller.businessId));
      try {
        await replaceBusinessHoursInTransaction(tx, { businessId: caller.businessId, hours: input.hours.map((window) => ({ dayOfWeek: weekdays.indexOf(window.day), openMinutes: clockToMinutes(window.open), closeMinutes: clockToMinutes(window.close) })) });
      } catch (error) {
        throw invalidRequest(error instanceof Error ? error.message : "hours are invalid.", [{ path: "hours", message: error instanceof Error ? error.message : "Invalid hours." }]);
      }
    }
    await audit(tx, caller, { eventType: "api.business.updated", entityType: "business", entityId: caller.businessId, payload: { fields: Object.keys(input) } });
    const business = await loadBusinessResource(tx, caller.businessId);
    if (!business) throw notFound("Business");
    return business;
  });
}

// Billing

/** The plan in force, as the server enforces it, and this month's overage spend against the cap. */
export async function loadBilling(tx: DatabaseTransaction, businessId: string): Promise<ApiBilling> {
  const { plan, planCode, capCents } = await loadBillingContext(tx, businessId);
  const [account] = await tx.select({ source: billingAccounts.source, subscriptionId: billingAccounts.subscriptionId, subscriptionState: billingAccounts.subscriptionState, billingInterval: billingAccounts.billingInterval, currentPeriodEnd: billingAccounts.currentPeriodEnd, planEnds: billingAccounts.planEnds, endWith: billingAccounts.endWith, cancelAt: billingAccounts.cancelAt, nextPlanCode: billingAccounts.nextPlanCode, nextInterval: billingAccounts.nextInterval, nextChangeAt: billingAccounts.nextChangeAt, replacedSubscriptionId: billingAccounts.replacedSubscriptionId }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId)).limit(1);
  // A subscription a prepaid pack replaced counts as ended while the provider ends it, whatever its own state, end date or next change says.
  const replaced = isReplacedSubscription(account);
  // A promo plan's end, and what its renewal does; a plan that keeps going has neither.
  const [promo] = planCode ? await tx.select({ ends: billingPlans.ends }).from(billingPlans).where(eq(billingPlans.code, planCode)).limit(1) : [];
  const planEndsWith = planCode && account?.planEnds ? promoPlanEnding(account.endWith, promo?.ends) : null;
  const periodKey = new Date().toISOString().slice(0, 7);
  const [month] = await tx.select({ overageSpendCents: billingUsageMonths.overageSpendCents }).from(billingUsageMonths).where(and(eq(billingUsageMonths.businessId, businessId), eq(billingUsageMonths.periodKey, periodKey))).limit(1);
  const spend = month?.overageSpendCents ?? 0;
  // Interval, period and cap belong to a Starter or Pro subscription; an older one's values don't carry over.
  const paid = plan === "starter" || plan === "pro";
  const cap = paid ? capCents : null;
  return {
    plan,
    promo_plan: planCode,
    plan_ends: planEndsWith && account?.planEnds ? account.planEnds.toISOString() : null,
    plan_ends_with: planEndsWith,
    managed: isManagedBillingAccount(account),
    subscription_state: replaced ? null : account?.subscriptionState ?? null,
    billing_interval: paid && (account?.billingInterval === "monthly" || account?.billingInterval === "annual") ? account.billingInterval : null,
    current_period_end: paid && account?.currentPeriodEnd ? account.currentPeriodEnd.toISOString() : null,
    cancels_at: account?.cancelAt && isLiveSubscriptionState(account.subscriptionState) && !replaced ? account.cancelAt.toISOString() : null,
    next_change: !replaced && account?.nextPlanCode && (account.nextInterval === "monthly" || account.nextInterval === "annual") && account.nextChangeAt ? { plan: account.nextPlanCode, interval: account.nextInterval, at: account.nextChangeAt.toISOString() } : null,
    payment_action_url: replaced ? null : await loadPlanChangePayment(tx, { businessId, subscriptionId: account?.subscriptionId ?? null }),
    spending_cap_cents: cap,
    overage_spend_cents: spend,
    spending_cap_reached: cap !== null && spend > 0 && spend >= cap,
    provider: billingProviderOf(process.env),
    provider_name: billingProviderNames[billingProviderOf(process.env)],
    packs: (await listBusinessPacks(tx, businessId)).map(serializeBillingPack),
    top_ups: (await listBusinessTopUps(tx, businessId)).map(serializeBillingTopUp),
  };
}

export async function getBillingForApi(context: DomainContext, caller: ApiCaller): Promise<ApiBilling> {
  return await inBusiness(context, caller, async (tx) => await loadBilling(tx, caller.businessId));
}

/** Sets or removes the overage cap. Only Starter and Pro plans have one; sending the cap it already has changes nothing. */
export async function updateBillingForApi(context: DomainContext, caller: ApiCaller, input: ApiBillingUpdate): Promise<ApiBilling> {
  return await inBusiness(context, caller, async (tx) => {
    const { plan, capCents } = await loadBillingContext(tx, caller.businessId);
    if (plan !== "starter" && plan !== "pro") throw conflict("Spending caps are available on Starter and Pro plans.");
    if (input.spending_cap_cents !== capCents) {
      await setOverageSpendingCapInTransaction(tx, { businessId: caller.businessId, capCents: input.spending_cap_cents });
      await audit(tx, caller, { eventType: "api.billing.updated", entityType: "billing_account", entityId: caller.businessId, payload: { spendingCapCents: input.spending_cap_cents } });
    }
    return await loadBilling(tx, caller.businessId);
  });
}

/** A cancel, resume or keep request as the API shows it; done once the account shows the change, as the provider's webhook brings it. */
async function loadSubscriptionChange(tx: DatabaseTransaction, businessId: string, changeId: string): Promise<ApiSubscriptionChange> {
  const [row] = await tx.select().from(billingCheckoutRequests).where(and(eq(billingCheckoutRequests.businessId, businessId), eq(billingCheckoutRequests.id, changeId))).limit(1);
  if (!row || !isBillingSubscriptionAction(row.target)) throw notFound("Subscription change");
  const [account] = await tx.select({ cancelAt: billingAccounts.cancelAt, nextPlanCode: billingAccounts.nextPlanCode }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId)).limit(1);
  // One the business moved to a managed plan from reads as failed, as a checkout does.
  const status = row.status === "canceled" ? "error" : (["pending", "processing", "changed", "error"] as const).find((value) => value === row.status) ?? "pending";
  return {
    id: row.id,
    action: row.target,
    status,
    error: status === "error" ? row.error : null,
    done: status === "changed" && billingSubscriptionChangeShown(account, row.target),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

async function loadCheckout(tx: DatabaseTransaction, businessId: string, checkoutId: string): Promise<ApiCheckout> {
  const [row] = await tx.select().from(billingCheckoutRequests).where(and(eq(billingCheckoutRequests.businessId, businessId), eq(billingCheckoutRequests.id, checkoutId))).limit(1);
  if (!row || (row.target !== "starter" && row.target !== "pro") || (row.billingInterval !== "monthly" && row.billingInterval !== "annual")) throw notFound("Checkout");
  const [account] = await tx.select({ plan: billingAccounts.plan, planCode: billingAccounts.planCode, billingInterval: billingAccounts.billingInterval, subscriptionState: billingAccounts.subscriptionState }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId)).limit(1);
  // A checkout canceled because the business moved to a managed plan reads as failed.
  const status = row.status === "canceled" ? "error" : (["pending", "processing", "ready", "changed", "error"] as const).find((value) => value === row.status) ?? "pending";
  return {
    id: row.id,
    plan: row.target,
    interval: row.billingInterval,
    status,
    promo_plan: row.planCode,
    checkout_url: status === "ready" ? row.checkoutUrl : null,
    error: status === "error" ? row.error : null,
    // The dashboard counts a checkout as paid the same way, once Polar's webhook has moved the business onto the plan.
    paid: (status === "ready" || status === "changed") && account?.plan === row.target && account.planCode === row.planCode && account.billingInterval === row.billingInterval && ["active", "trialing"].includes(account.subscriptionState ?? ""),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

/**
 * The person a checkout is made out to, whose email Polar fills in and sends
 * receipts to. A per-business key acts for its creator, who must still be an
 * owner or admin. A platform key acts for an owner of the business other than
 * the key's own account, and is refused while there is none: every business the
 * key onboards would otherwise carry one email in Polar, which can tie their
 * payments together. purchase names what is bought in that refusal.
 */
export async function checkoutPayerId(context: DomainContext, caller: ApiCaller, purchase = "a plan"): Promise<string> {
  if (caller.platformKeyId === undefined) return await resolveActingUserId(context, caller);
  const [owner] = await inBusiness(context, caller, async (tx) => await tx.select({ userId: businessMemberships.userId }).from(businessMemberships).where(and(eq(businessMemberships.businessId, caller.businessId), eq(businessMemberships.role, "business_owner"), eq(businessMemberships.status, "active"), ne(businessMemberships.userId, caller.actingUserId))).orderBy(asc(businessMemberships.createdAt)).limit(1));
  if (!owner) throw conflict(`Only the business's own owner can pay for ${purchase}, and this business hasn't been claimed yet. Send the claim link first, or give it a managed plan.`);
  return owner.userId;
}

/** The dashboard's checkout request, whose refusals, such as another plan change in progress, are the API's 409. */
async function checkoutRequest(tx: DatabaseTransaction, input: Parameters<typeof createBillingCheckoutRequestInTransaction>[1]): ReturnType<typeof createBillingCheckoutRequestInTransaction> {
  try {
    return await createBillingCheckoutRequestInTransaction(tx, input);
  } catch (error) {
    throw apiErrorFromDomain(error, "Checkout");
  }
}

const promoRefusals: Record<BillingCodeRefusal, () => PublicApiError> = {
  // Every reason a code doesn't work reads the same, so the answer doesn't help anyone guess codes.
  invalid: () => invalidRequest("This promo code isn't valid for this business.", [{ path: "promo_code", message: "Not valid." }]),
  current: () => conflict("This business is already on the plan this code unlocks."),
  interval: () => conflict("The plan this code unlocks isn't sold with this interval."),
};

/**
 * Asks Polar for a page where the customer pays. Like the dashboard, it sells
 * any plan to a free business or one on a prepaid pack, whose packs the new
 * subscription ends, and Pro to a Starter one, which the worker does
 * by changing the Starter subscription rather than with a page; other changes
 * to a paid plan happen in Polar's billing portal. A promo code's plan is sold
 * to a free, prepaid, Starter or Pro business alike. Callers say whether this
 * deployment sells a standard plan and interval, and limit promo code tries
 * in checkPromoCode, which runs once the key may pay for the business, before
 * the code is looked up, so a key that is refused spends none of its tries.
 * The payer's open request for the same checkout comes back instead of a new
 * one; checkLimit runs only before a new one is made.
 */
export async function createCheckoutForApi(context: DomainContext, caller: ApiCaller, input: ApiCheckoutCreate, options: { available: boolean; checkPromoCode?: () => Promise<void>; checkLimit?: BillingCheckoutLimit }): Promise<ApiCheckout> {
  if (!options.available) throw conflict(input.plan === "promo" ? `This deployment doesn't sell plans through ${billingProviderNames[billingProviderOf(process.env)]}.` : "This deployment doesn't sell that plan and interval.");
  const userId = await checkoutPayerId(context, caller);
  return await inBusiness(context, caller, async (tx) => {
    const [account] = await tx.select({ source: billingAccounts.source, subscriptionState: billingAccounts.subscriptionState }).from(billingAccounts).where(eq(billingAccounts.businessId, caller.businessId)).limit(1);
    if (isManagedBillingAccount(account)) throw conflict("This business is on a managed plan, billed directly by the operator.");
    if (input.plan === "promo") {
      await options.checkPromoCode?.();
      const sale = await billingCodeCheckout(tx, { businessId: caller.businessId, code: input.promo_code ?? "", billingInterval: input.interval });
      if ("refusal" in sale) throw promoRefusals[sale.refusal]();
      const checkout = await checkoutRequest(tx, { userId, businessId: caller.businessId, target: sale.offer.tier, billingInterval: input.interval, billingEmail: input.billing_email, promo: { planCode: sale.offer.plan, codeId: sale.offer.codeId }, checkLimit: options.checkLimit });
      if (checkout.created) await audit(tx, caller, { eventType: "api.billing.checkout_started", entityType: "billing_checkout_request", entityId: checkout.id, payload: { plan: sale.offer.tier, promoPlan: sale.offer.plan, codeId: sale.offer.codeId, interval: input.interval, payerUserId: userId } });
      return await loadCheckout(tx, caller.businessId, checkout.id);
    }
    if (!standardCheckoutAllowed((await loadBillingContext(tx, caller.businessId)).plan, input.plan)) throw conflict(PAID_PLAN_CHECKOUT_REFUSAL);
    const checkout = await checkoutRequest(tx, { userId, businessId: caller.businessId, target: input.plan, billingInterval: input.interval, billingEmail: input.billing_email, checkLimit: options.checkLimit });
    if (checkout.created) await audit(tx, caller, { eventType: "api.billing.checkout_started", entityType: "billing_checkout_request", entityId: checkout.id, payload: { plan: input.plan, interval: input.interval, payerUserId: userId } });
    return await loadCheckout(tx, caller.businessId, checkout.id);
  });
}

/**
 * Cancels the plan at its renewal, resumes it, or keeps it, as Settings >
 * Plan does on a provider that does these in the app. Made in the name of
 * the person the key acts for, or the owner for a platform key.
 */
export async function changeBillingSubscriptionForApi(context: DomainContext, caller: ApiCaller, action: BillingSubscriptionAction, options: { checkLimit?: BillingCheckoutLimit } = {}): Promise<ApiSubscriptionChange> {
  const userId = await checkoutPayerId(context, caller);
  return await inBusiness(context, caller, async (tx) => {
    let change: { id: string; created: boolean };
    try {
      change = await createBillingSubscriptionRequestInTransaction(tx, { userId, businessId: caller.businessId, action, checkLimit: options.checkLimit });
    } catch (error) {
      throw apiErrorFromDomain(error, "Subscription");
    }
    if (change.created) await audit(tx, caller, { eventType: `api.billing.plan_${action}_requested`, entityType: "billing_checkout_request", entityId: change.id, payload: { action, requestedByUserId: userId } });
    return await loadSubscriptionChange(tx, caller.businessId, change.id);
  });
}

export async function getSubscriptionChangeForApi(context: DomainContext, caller: ApiCaller, changeId: string): Promise<ApiSubscriptionChange> {
  return await inBusiness(context, caller, async (tx) => await loadSubscriptionChange(tx, caller.businessId, changeId));
}

export async function getCheckoutForApi(context: DomainContext, caller: ApiCaller, checkoutId: string): Promise<ApiCheckout> {
  return await inBusiness(context, caller, async (tx) => await loadCheckout(tx, caller.businessId, checkoutId));
}

// Phone numbers. A claim buys a real number, so the dashboard's plan,
// replacement and quota rules apply; only the onboarding stage order doesn't.

const numberSelectionRefusals: Record<NumberSelectionRefusal, (message: string) => PublicApiError> = {
  stage: (message) => conflict(message),
  replacement_used: () => conflict("This business already used its one number replacement."),
  active_number_required: () => conflict("This business needs an active number before it can pick a replacement."),
  paid_plan_required: () => conflict("The business's plan doesn't include a phone number. Start one that does with POST /billing/checkout."),
  unsupported_country: () => invalidRequest("Phone numbers are available in US, CA, GB and AU.", [{ path: "country", message: "Use US, CA, GB or AU." }]),
};

// What app.reserve_api_number_claim raises, as the API answers it.
const numberClaimRefusals: Record<string, () => PublicApiError> = {
  number_claim_in_progress: () => conflict("Another number claim for this business is still in progress. Wait for it to finish, then try again."),
  business_number_exists: () => conflict("This business already has a phone number. Release it first, or replace it with POST /phone-numbers/{phone_number_id}/replace."),
  dedicated_number_requires_paid_plan: () => conflict("The business's plan doesn't include a phone number. Start one that does with POST /billing/checkout."),
  // The database knows only that a window is full, so Retry-After is its length, at most a day.
  number_claim_rate_limited: () => new PublicApiError(429, "rate_limited", "Too many numbers were claimed in the last hour. Try again later.", undefined, { "Retry-After": "3600" }),
  daily_claim_quota_reached: () => new PublicApiError(429, "rate_limited", "Too many numbers were claimed today. Try again tomorrow.", undefined, { "Retry-After": "86400" }),
  monthly_claim_quota_reached: () => new PublicApiError(429, "rate_limited", "Too many numbers were claimed in the last 30 days. Try again later.", undefined, { "Retry-After": "86400" }),
  replacement_already_used: () => conflict("This business already used its one number replacement."),
  replacement_already_reserved: () => conflict("A replacement for this business's number is already in progress."),
  active_number_required: () => conflict("Only an active number that isn't scheduled for release can be replaced."),
  replacement_number_must_differ: () => invalidRequest("Pick a number other than the one being replaced.", [{ path: "offer_token", message: "The same number as the one being replaced." }]),
};

// The carrier's errors never reach the caller as their own: its 401 or 403
// would read as the caller's key. A filter it refuses, or a kind of number a
// country doesn't have, is a 400; anything else is our failure.
function numberSearchError(error: unknown): unknown {
  const status = typeof error === "object" && error !== null && "status" in error ? (error as { status: unknown }).status : undefined;
  if (status === 400) return invalidRequest("The carrier can't search with these filters. Check area_code, city, region and postal_code.");
  if (status === 404) return invalidRequest("The carrier has no numbers of this kind in this country.", [{ path: "kind", message: "Not offered in this country." }]);
  return new Error("The carrier's number search failed.", { cause: error });
}

function numberClaimError(error: unknown): unknown {
  const cause = typeof error === "object" && error !== null && "cause" in error ? (error as { cause: unknown }).cause : undefined;
  for (const value of [cause, error]) {
    const message = typeof value === "object" && value !== null && "message" in value ? (value as { message: unknown }).message : undefined;
    if (typeof message === "string" && Object.hasOwn(numberClaimRefusals, message)) return numberClaimRefusals[message]!();
  }
  return error;
}

/** Refuses a number id that isn't this business's, or a number that can't be replaced. */
async function requireReplaceableNumber(tx: DatabaseTransaction, businessId: string, phoneNumberId: string): Promise<void> {
  const [number] = await tx.select({ status: phoneNumbers.status, reclaimScheduledAt: phoneNumbers.reclaimScheduledAt }).from(phoneNumbers).where(and(eq(phoneNumbers.id, phoneNumberId), eq(phoneNumbers.businessId, businessId))).limit(1);
  if (!number) throw notFound("Phone number");
  if (number.status !== "active" || number.reclaimScheduledAt) throw conflict("Only an active number that isn't scheduled for release can be replaced.");
}

export async function listPhoneNumbersForApi(context: DomainContext, caller: ApiCaller): Promise<ApiPhoneNumber[]> {
  return await inBusiness(context, caller, async (tx) => await listPhoneNumberResources(tx, caller.businessId));
}

/** Points a number at a receptionist, as the dashboard's Phone Number settings do. */
export async function updatePhoneNumberForApi(context: DomainContext, caller: ApiCaller, phoneNumberId: string, input: ApiPhoneNumberUpdate): Promise<ApiPhoneNumber> {
  return await inBusiness(context, caller, async (tx) => {
    const number = await loadPhoneNumberResource(tx, caller.businessId, phoneNumberId);
    if (!number || number.status === "released") throw notFound("Phone number");
    const receptionistId = input.receptionist_id.toLowerCase();
    if (number.receptionist_id === receptionistId) return number;
    await asApiErrors(() => setPhoneNumberReceptionistInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, phoneNumberId: number.id, receptionistId }));
    await audit(tx, caller, { eventType: "api.phone_number.receptionist_changed", entityType: "phone_number", entityId: number.id, payload: { receptionistId } });
    return (await loadPhoneNumberResource(tx, caller.businessId, number.id)) ?? number;
  });
}

/**
 * Finds numbers the business can claim, as offers signed for the account the
 * caller acts as. `replaces` asks for replacement offers instead.
 * `beforeSearch` runs once the business may search, just before the carrier
 * is asked, so a refused search uses up no search limit.
 */
export async function searchPhoneNumbersForApi(context: DomainContext, caller: ApiCaller, input: ApiPhoneNumberSearch, options: { userId: string; provider: NumberInventoryProvider; claimTokenSecret: string; beforeSearch?: (() => Promise<void>) | undefined }): Promise<ApiPhoneNumberOffer[]> {
  const purpose = input.replaces ? "replacement" : "onboarding";
  const selection: Partial<NumberSelection> = {
    ...(input.country ? { countryCode: input.country } : {}),
    ...(input.kind ? { kind: input.kind } : {}),
    ...(input.area_code ? { areaCode: input.area_code } : {}),
    ...(input.city ? { city: input.city } : {}),
    ...(input.region ? { regionCode: input.region } : {}),
    ...(input.postal_code ? { postalCode: input.postal_code } : {}),
  };
  const market = await inBusiness(context, caller, async (tx) => {
    if (input.replaces) await requireReplaceableNumber(tx, caller.businessId, input.replaces);
    try {
      return await numberMarketInTransaction(tx, { businessId: caller.businessId, purpose, selection, enforceStage: false });
    } catch (error) {
      if (error instanceof NumberSelectionError) throw numberSelectionRefusals[error.reason](error.message);
      throw error;
    }
  });
  await options.beforeSearch?.();
  let offers: Awaited<ReturnType<typeof offerBusinessNumbers>>;
  try {
    offers = await offerBusinessNumbers({ businessId: caller.businessId, userId: options.userId, purpose, market, selection, limit: input.limit, claimTokenSecret: options.claimTokenSecret }, options.provider);
  } catch (error) {
    throw numberSearchError(error);
  }
  return offers.map((offer) => ({
    phone_number: offer.phoneE164,
    country: offer.countryCode as ApiPhoneNumberOffer["country"],
    kind: offer.kind,
    locality: offer.locality ?? null,
    region: offer.region ?? null,
    capabilities: { voice: offer.capabilities.voice, sms: offer.capabilities.sms },
    offer_token: offer.claimToken,
    expires_at: offer.expiresAt.toISOString(),
  }));
}

/**
 * Claims an offer, or with `replaces` a replacement offer for that number, and
 * queues its purchase. The offer must be for this business and the account
 * the caller acts as.
 */
export async function claimPhoneNumberForApi(context: DomainContext, caller: ApiCaller, input: { offerToken: string; replaces?: string | undefined }, options: { userId: string; claimTokenSecret: string }): Promise<ApiPhoneNumberClaim> {
  const purpose = input.replaces ? "replacement" : "onboarding";
  let offer: NumberOffer;
  try {
    offer = readNumberOffer(input.offerToken, options.claimTokenSecret);
  } catch {
    throw invalidRequest("The offer is invalid or has expired. Search again.", [{ path: "offer_token", message: "Invalid or expired." }]);
  }
  if (offer.businessId !== caller.businessId || offer.userId !== options.userId) throw invalidRequest("This offer was made for another business or account. Search again with this key.", [{ path: "offer_token", message: "Made for another business or account." }]);
  if (offer.purpose !== purpose) throw invalidRequest(purpose === "replacement" ? "This offer is for a new number. Claim it with POST /phone-numbers/claims." : "This offer is for a replacement. Claim it with POST /phone-numbers/{phone_number_id}/replace.", [{ path: "offer_token", message: "The wrong kind of offer." }]);
  return await inBusiness(context, caller, async (tx) => {
    if (input.replaces) await requireReplaceableNumber(tx, caller.businessId, input.replaces);
    let claimId: string;
    try {
      claimId = await reserveApiNumberClaimInTransaction(tx, { businessId: caller.businessId, userId: options.userId, offer, claimToken: input.offerToken, replacingPhoneNumberId: input.replaces ?? null, quotaByBusiness: caller.platformKeyId !== undefined, requestKey: randomUUID() });
    } catch (error) {
      throw numberClaimError(error);
    }
    await audit(tx, caller, { eventType: "api.phone_number.claim_started", entityType: "number_claim", entityId: claimId, payload: { phoneNumber: offer.e164, ...(input.replaces ? { replacesPhoneNumberId: input.replaces } : {}) } });
    const claim = await loadPhoneNumberClaimResource(tx, caller.businessId, claimId);
    if (!claim) throw new Error("The number claim could not be read back.");
    return claim;
  });
}

export async function getPhoneNumberClaimForApi(context: DomainContext, caller: ApiCaller, claimId: string): Promise<ApiPhoneNumberClaim> {
  const claim = await inBusiness(context, caller, async (tx) => {
    await expireAbandonedNumberClaimsInTransaction(tx, caller.businessId);
    return await loadPhoneNumberClaimResource(tx, caller.businessId, claimId);
  });
  if (!claim) throw notFound("Claim");
  return claim;
}

/**
 * Schedules the number's release now. A number already on its way out comes
 * back as it is, and one whose replacement is still being bought is a 409.
 */
export async function releasePhoneNumberForApi(context: DomainContext, caller: ApiCaller, phoneNumberId: string): Promise<ApiPhoneNumber> {
  return await inBusiness(context, caller, async (tx) => {
    // Take the claims' lock before reading, so concurrent releases see each other.
    await lockBusinessNumberClaims(tx, caller.businessId);
    const number = await loadPhoneNumberResource(tx, caller.businessId, phoneNumberId);
    if (!number) throw notFound("Phone number");
    if (number.status !== "active" || (number.release_scheduled_at !== null && Date.parse(number.release_scheduled_at) <= Date.now())) return number;
    const outcome = await schedulePhoneNumberReleaseInTransaction(tx, { businessId: caller.businessId, phoneNumberId });
    if (outcome === "being_replaced") throw conflict(NUMBER_BEING_REPLACED_MESSAGE);
    if (outcome === "scheduled") await audit(tx, caller, { eventType: "api.phone_number.release_scheduled", entityType: "phone_number", entityId: phoneNumberId, payload: { phoneNumber: number.phone_number } });
    return (await loadPhoneNumberResource(tx, caller.businessId, phoneNumberId)) ?? number;
  });
}

// Onboarding. The API ignores the dashboard's step order: it reports what the
// business has, and completion checks only what the dashboard can't finish without.

// The setup guide step each skippable item stands for.
const onboardingSetupSteps: Record<ApiOnboardingUpdate["skip_steps"][number], SetupGuideStepId> = { knowledge: "sources", phone_number: "phoneNumber", full_site_read: "fullScan", test_call: "testCall" };

const onboardingHints: Record<ApiOnboardingItem, string> = {
  business_details: "Set a name and time zone with PATCH /business.",
  knowledge: "Add a website with POST /knowledge/sources, or knowledge with POST /knowledge.",
  greeting: "Save a greeting with PATCH /receptionist.",
  plan: "Start a paid plan with POST /billing/checkout.",
  phone_number: "Claim a number with POST /phone-numbers/claims, or send skip_number.",
  full_site_read: "Read the rest of the website with POST /knowledge/sources/{source_id}/expand.",
  test_call: "Call the business's number once.",
};

async function loadOnboarding(tx: DatabaseTransaction, businessId: string): Promise<ApiOnboarding> {
  const [business] = await tx.select({ name: businesses.name, timezone: businesses.timezone, stage: businesses.onboardingStage }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!business) throw notFound("Business");
  const [profile] = await tx.select({ greeting: receptionistProfiles.greeting }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true))).limit(1);
  const [indexed] = await tx.select({ count: count() }).from(knowledgeDocuments).where(and(eq(knowledgeDocuments.businessId, businessId), eq(knowledgeDocuments.status, "indexed")));
  const [entries] = await tx.select({ count: count() }).from(knowledgeSnippets).where(and(eq(knowledgeSnippets.businessId, businessId), eq(knowledgeSnippets.active, true)));
  const { steps } = await loadSetupGuideInTransaction(tx, businessId);
  const { plan, limits } = await loadBusinessPlanLimits(tx, businessId);
  // A prepaid pack is bought like a plan, and its own limits say whether it includes a number.
  const paid = plan === "starter" || plan === "pro" || plan === "enterprise" || plan === "prepaid";
  // A hosted plan needs its number when it includes one: claims follow the plan's own count, which a promo plan can set to none.
  const needsNumber = plan !== "self_host" && limits.includedBusinessNumbers !== 0;
  const answeredCall = await hasAnsweredPhoneCall(tx, businessId);
  const item = (id: ApiOnboardingItem, done: boolean, skipped: boolean, required: boolean) => ({ id, status: done ? "done" as const : skipped ? "skipped" as const : "missing" as const, required });
  const checklist = [
    item("business_details", business.name.trim().length > 0 && business.timezone.trim().length > 0, false, true),
    item("knowledge", Number(indexed?.count ?? 0) + Number(entries?.count ?? 0) > 0, steps.sources === "skipped", false),
    // A business without a saved profile answers with the default greeting, as GET /receptionist shows.
    item("greeting", !profile || profile.greeting.trim().length > 0, false, false),
    item("plan", paid, !paid, false),
    item("phone_number", steps.phoneNumber === "complete", steps.phoneNumber === "skipped", needsNumber),
    item("full_site_read", steps.fullScan === "complete", steps.fullScan === "skipped", false),
    // From the command line there is no browser test call, so the first answered call to the number counts.
    item("test_call", steps.testCall === "complete" || answeredCall, steps.testCall === "skipped", false),
  ];
  // The step the dashboard shows: a business on a plan without a number goes back from the number steps to its plan.
  const stage = resolveOnboardingStageForNumbers(normalizeOnboardingStage(business.stage), limits.includedBusinessNumbers);
  const complete = stage === "complete";
  return { stage, complete, checklist, missing: complete ? [] : checklist.filter((entry) => entry.required && entry.status === "missing").map((entry) => entry.id) };
}

export async function getOnboardingForApi(context: DomainContext, caller: ApiCaller): Promise<ApiOnboarding> {
  return await inBusiness(context, caller, async (tx) => await loadOnboarding(tx, caller.businessId));
}

export async function updateOnboardingForApi(context: DomainContext, caller: ApiCaller, input: ApiOnboardingUpdate): Promise<ApiOnboarding> {
  return await inBusiness(context, caller, async (tx) => {
    const wanted = new Set<string>(input.skip_steps.map((step) => onboardingSetupSteps[step]));
    const changed = await updateSetupGuideSkippedStepsInTransaction(tx, caller.businessId, (current) => {
      const guide = new Set<string>(setupGuideStepIds);
      const skipped = current.filter((step) => guide.has(step));
      // The same steps in another order change nothing.
      if (skipped.length === wanted.size && skipped.every((step) => wanted.has(step))) return current;
      return [...current.filter((step) => !guide.has(step)), ...setupGuideStepIds.filter((step) => wanted.has(step))];
    });
    if (!changed) throw notFound("Business");
    if (changed.after !== changed.before) await audit(tx, caller, { eventType: "api.onboarding.updated", entityType: "business", entityId: caller.businessId, payload: { skipSteps: input.skip_steps } });
    return await loadOnboarding(tx, caller.businessId);
  });
}

/**
 * Finishes onboarding once the business has what the dashboard requires. A
 * referral credits an affiliate only while onboarding is still open, as the
 * dashboard's last step does; attributeBusiness runs as the system actor, so
 * the caller passes a context whose database role can be one.
 */
export async function completeOnboardingForApi(context: DomainContext, caller: ApiCaller, input: ApiOnboardingComplete, options: { attribution?: { context: DomainContext; referredUserId: string } | undefined } = {}): Promise<ApiOnboarding> {
  const refusal = (onboarding: ApiOnboarding): PublicApiError | null => {
    const missing = onboarding.missing.filter((id) => !(id === "phone_number" && input.skip_number));
    return missing.length ? new PublicApiError(409, "conflict", `The business isn't ready to finish onboarding. Missing: ${missing.join(", ")}.`, missing.map((id) => ({ path: id, message: onboardingHints[id] }))) : null;
  };
  const { onboarding: before, partnerOnboarded } = await inBusiness(context, caller, async (tx) => ({
    onboarding: await loadOnboarding(tx, caller.businessId),
    partnerOnboarded: (await tx.select({ businessId: platformPartnerBusinesses.businessId }).from(platformPartnerBusinesses).where(eq(platformPartnerBusinesses.businessId, caller.businessId)).limit(1)).length > 0,
  }));
  if (before.complete) return before;
  // A business a partner onboarded came through the partner, whose own account
  // owns it, so no affiliate is credited with it, whichever key asks.
  if (input.referral_code && partnerOnboarded) throw invalidRequest("A business a partner onboarded can't credit a referral.", [{ path: "referral_code", message: "Not accepted for a business a partner onboarded." }]);
  const notReady = refusal(before);
  if (notReady) throw notReady;
  if (input.referral_code && options.attribution) await attributeBusiness(options.attribution.context, { businessId: caller.businessId, referredUserId: options.attribution.referredUserId, referralCode: input.referral_code, source: "referral_link" });
  return await inBusiness(context, caller, async (tx) => {
    await tx.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, caller.businessId)).for("no key update");
    const current = await loadOnboarding(tx, caller.businessId);
    if (current.complete) return current;
    const stillNotReady = refusal(current);
    if (stillNotReady) throw stillNotReady;
    const source = input.source?.trim() || null;
    const completedAt = new Date();
    await tx.update(businesses).set({ onboardingAttribution: source, onboardingStage: "complete", updatedAt: completedAt }).where(eq(businesses.id, caller.businessId));
    // The founder's check-in is for people who set up their own business. It
    // goes to the first owner, which for a partner's business is the partner's account.
    if (caller.platformKeyId === undefined && !partnerOnboarded) await scheduleOnboardingFollowupInTransaction(tx, caller.businessId, completedAt);
    await audit(tx, caller, { eventType: "api.onboarding.completed", entityType: "business", entityId: caller.businessId, payload: { skipNumber: Boolean(input.skip_number), ...(source ? { source } : {}) } });
    return await loadOnboarding(tx, caller.businessId);
  });
}

// Team. People join through invitations they accept with a verified account
// for the invited email; a claim link is an owner invitation that also takes
// the account that sent it off the team, which is how an operator or partner
// hands over a business it set up.

type TeamInvitationRow = { id: string; email: string; role: string; transfersOwnership: boolean; expiresAt: Date; createdAt: Date };
const teamInvitationColumns = { id: businessInvitations.id, email: businessInvitations.email, role: businessInvitations.role, transfersOwnership: businessInvitations.transfersOwnership, expiresAt: businessInvitations.expiresAt, createdAt: businessInvitations.createdAt };

function serializeTeamInvitation(row: TeamInvitationRow): ApiTeamInvitation {
  return { id: row.id, email: row.email, role: row.role as ApiTeamInvitation["role"], status: row.expiresAt.getTime() <= Date.now() ? "expired" : "pending", transfers_ownership: row.transfersOwnership, expires_at: row.expiresAt.toISOString(), created_at: row.createdAt.toISOString() };
}

// The worker role may read the name and email of any account, so it joins them in directly.
function selectTeamMembers(tx: DatabaseTransaction, businessId: string, membershipId?: string) {
  return tx.select({ id: businessMemberships.id, userId: businessMemberships.userId, name: users.name, email: users.email, role: businessMemberships.role, joinedAt: businessMemberships.createdAt }).from(businessMemberships).innerJoin(users, eq(users.id, businessMemberships.userId)).where(and(eq(businessMemberships.businessId, businessId), eq(businessMemberships.status, "active"), membershipId === undefined ? undefined : eq(businessMemberships.id, membershipId)));
}

function serializeTeamMember(row: { id: string; userId: string; name: string | null; email: string; role: string; joinedAt: Date }): ApiTeamMember {
  return { id: row.id, user_id: row.userId, name: row.name, email: row.email, role: row.role as ApiTeamMember["role"], joined_at: row.joinedAt.toISOString() };
}

async function loadTeamMember(tx: DatabaseTransaction, businessId: string, membershipId: string): Promise<ApiTeamMember | null> {
  const [row] = await selectTeamMembers(tx, businessId, membershipId).limit(1);
  return row ? serializeTeamMember(row) : null;
}

function teamEmail(value: string): string {
  const normalized = normalizeAuthEmail(value);
  if (!isSingleEmailAddress(normalized)) throw invalidRequest("Enter one valid email address.", [{ path: "email", message: "One address, such as sam@example.com." }]);
  return normalized;
}

const lastOwner = () => conflict("A business keeps at least one owner. Hand it over with POST /team/claim-link first.");

export async function getTeamForApi(context: DomainContext, caller: ApiCaller): Promise<ApiTeam> {
  return await inBusiness(context, caller, async (tx) => {
    const members = await selectTeamMembers(tx, caller.businessId).orderBy(asc(businessMemberships.createdAt), asc(businessMemberships.id));
    const invitations = await tx.select(teamInvitationColumns).from(businessInvitations).where(and(eq(businessInvitations.businessId, caller.businessId), eq(businessInvitations.status, "pending"))).orderBy(desc(businessInvitations.createdAt), desc(businessInvitations.id));
    return { members: members.map(serializeTeamMember), invitations: invitations.map(serializeTeamInvitation) };
  });
}

/**
 * Invites someone as the account the caller acts as. `beforeSend` runs once
 * the request is valid, just before the email is queued, so a refused one
 * uses up no invitation limit.
 */
export async function createTeamInvitationForApi(context: DomainContext, caller: ApiCaller, input: ApiTeamInvitationCreate, options: { userId: string; beforeSend?: (() => Promise<void>) | undefined }): Promise<ApiTeamInvitation> {
  const normalizedEmail = teamEmail(input.email);
  await options.beforeSend?.();
  return await inBusiness(context, caller, async (tx) => {
    const { invitationId } = await insertInvitationInTransaction(tx, { businessId: caller.businessId, invitedByUserId: options.userId, normalizedEmail, role: input.role, audit: callerAudit(caller) });
    const [row] = await tx.select(teamInvitationColumns).from(businessInvitations).where(eq(businessInvitations.id, invitationId)).limit(1);
    return serializeTeamInvitation(row!);
  });
}

/**
 * Team changes, like invitations, need a per-business key whose creator is
 * still an owner or admin, so a demoted or removed admin's key can't restore
 * their role or change anyone else's.
 */
export async function revokeTeamInvitationForApi(context: DomainContext, caller: ApiCaller, invitationId: string): Promise<void> {
  await inBusiness(context, caller, async (tx) => {
    await teamActorInTransaction(tx, caller);
    if (!await revokeInvitationInTransaction(tx, { businessId: caller.businessId, invitationId, audit: callerAudit(caller) })) throw notFound("Invitation");
  });
}

/** Changes a member's role, as revokeTeamInvitationForApi checks. A member demoted below admin loses their API keys. */
export async function updateTeamMemberForApi(context: DomainContext, caller: ApiCaller, membershipId: string, input: ApiTeamMemberUpdate): Promise<ApiTeamMember> {
  return await inBusiness(context, caller, async (tx) => {
    const actorUserId = await teamActorInTransaction(tx, caller);
    const current = await loadTeamMember(tx, caller.businessId, membershipId);
    if (!current) throw notFound("Team member");
    if (current.role === input.role) return current;
    const outcome = await updateMemberRoleInTransaction(tx, { businessId: caller.businessId, membershipId, role: input.role, actorUserId, audit: callerAudit(caller) });
    if (outcome === "not_found") throw notFound("Team member");
    if (outcome === "final_owner") throw lastOwner();
    return (await loadTeamMember(tx, caller.businessId, membershipId))!;
  });
}

/** Takes a member off the team with their API keys, as revokeTeamInvitationForApi checks. */
export async function removeTeamMemberForApi(context: DomainContext, caller: ApiCaller, membershipId: string): Promise<void> {
  await inBusiness(context, caller, async (tx) => {
    const actorUserId = await teamActorInTransaction(tx, caller);
    const outcome = await removeMemberInTransaction(tx, { businessId: caller.businessId, membershipId, actorUserId, audit: callerAudit(caller) }, async () => (await selectTeamMembers(tx, caller.businessId, membershipId).limit(1))[0]?.email);
    if (outcome === "not_found") throw notFound("Team member");
    if (outcome === "final_owner") throw lastOwner();
  });
}

/**
 * Hands the business over (D2): an owner invitation that also takes the
 * account the caller acts as off the team once accepted, so that account must
 * own the business. A new claim link revokes the open one.
 */
export async function createClaimLinkForApi(context: DomainContext, caller: ApiCaller, input: ApiClaimLinkCreate, options: { userId: string; beforeSend?: (() => Promise<void>) | undefined }): Promise<ApiClaimLink> {
  const normalizedEmail = teamEmail(input.email);
  const owns = async (tx: DatabaseTransaction) => (await tx.select({ role: businessMemberships.role }).from(businessMemberships).where(and(eq(businessMemberships.businessId, caller.businessId), eq(businessMemberships.userId, options.userId), eq(businessMemberships.status, "active"))).limit(1))[0]?.role === "business_owner";
  const notOwner = () => conflict("Only an owner can hand the business over, and the account this key acts as doesn't own it.");
  if (!await inBusiness(context, caller, owns)) throw notOwner();
  await options.beforeSend?.();
  return await inBusiness(context, caller, async (tx) => {
    await lockBusinessTeam(tx, caller.businessId);
    if (!await owns(tx)) throw notOwner();
    await tx.update(businessInvitations).set({ status: "revoked", updatedAt: new Date() }).where(and(eq(businessInvitations.businessId, caller.businessId), eq(businessInvitations.status, "pending"), eq(businessInvitations.transfersOwnership, true)));
    const { invitationId, token } = await insertInvitationInTransaction(tx, { businessId: caller.businessId, invitedByUserId: options.userId, normalizedEmail, role: "business_owner", transfersOwnership: true, audit: callerAudit(caller) });
    const [row] = await tx.select(teamInvitationColumns).from(businessInvitations).where(eq(businessInvitations.id, invitationId)).limit(1);
    return { invitation: serializeTeamInvitation(row!), url: invitationUrl(token) };
  });
}

// Website chat widget keys

/** The configuration as the dashboard stores it, from the API's snake_case. */
function widgetConfigFromApi(config: ApiWidgetConfig): Record<string, unknown> {
  const lead = config.lead_form;
  return {
    ...(config.color !== undefined ? { color: config.color } : {}),
    ...(config.position !== undefined ? { position: config.position } : {}),
    ...(config.title !== undefined ? { title: config.title } : {}),
    ...(config.subtitle !== undefined ? { subtitle: config.subtitle } : {}),
    ...(config.greeting !== undefined ? { greeting: config.greeting } : {}),
    ...(config.locale !== undefined ? { localeOverride: config.locale } : {}),
    ...(lead !== undefined ? { leadForm: { enabled: lead.enabled, ...(lead.require_phone !== undefined ? { requirePhone: lead.require_phone } : {}), ...(lead.require_email !== undefined ? { requireEmail: lead.require_email } : {}), ...(lead.show_before_chat !== undefined ? { showBeforeChat: lead.show_before_chat } : {}) } } : {}),
    ...(config.live_chat !== undefined ? { liveChat: { enabled: config.live_chat.enabled } } : {}),
  };
}

function widgetOrigins(values: string[]): string[] {
  return [...new Set(values.map(normalizeWidgetOrigin))];
}

/** JSON with sorted keys, so two configurations compare by value. */
function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${sortedJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
  return JSON.stringify(value);
}

/** Every widget key, with the script tag for each, served from the dashboard's own origin. */
export async function listWidgetKeysForApi(context: DomainContext, caller: ApiCaller, options: { appOrigin: string }): Promise<ApiWidgetKey[]> {
  return await inBusiness(context, caller, async (tx) => (await tx.select().from(widgetKeys).where(eq(widgetKeys.businessId, caller.businessId)).orderBy(desc(widgetKeys.createdAt), desc(widgetKeys.id))).map((row) => serializeWidgetKey(row, options.appOrigin)));
}

/** Creates a widget key and the script tag for it, served from the dashboard's own origin. */
export async function createWidgetKeyForApi(context: DomainContext, caller: ApiCaller, input: ApiWidgetKeyCreate, options: { appOrigin: string }): Promise<ApiWidgetKeyCreated> {
  return await inBusiness(context, caller, async (tx) => {
    const inserted = await insertWidgetKeyInTransaction(tx, { businessId: caller.businessId, label: input.label, allowedOrigins: widgetOrigins(input.allowed_origins), config: widgetConfigFromApi(input.config ?? {}) });
    const { key } = inserted;
    // A new key names the default receptionist unless the request names another.
    const row = input.receptionist_id
      ? { ...inserted.row, receptionistId: (await asApiErrors(() => setWidgetKeyReceptionistInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, widgetKeyId: inserted.row.id, receptionistId: input.receptionist_id!.toLowerCase() }))).receptionistId }
      : inserted.row;
    await audit(tx, caller, { eventType: "api.widget_key.created", entityType: "widget_key", entityId: row.id });
    return { ...serializeWidgetKey(row, options.appOrigin), key, embed_snippet: widgetEmbedSnippet(options.appOrigin, key) };
  });
}

export async function updateWidgetKeyForApi(context: DomainContext, caller: ApiCaller, widgetKeyId: string, input: ApiWidgetKeyUpdate, options: { appOrigin: string }): Promise<ApiWidgetKey> {
  if (Object.keys(input).length === 0) throw invalidRequest("Send at least one field to update.");
  return await inBusiness(context, caller, async (tx) => {
    const [current] = await tx.select().from(widgetKeys).where(and(eq(widgetKeys.id, widgetKeyId), eq(widgetKeys.businessId, caller.businessId))).limit(1).for("no key update");
    if (!current) throw notFound("Widget key");
    const before = serializeWidgetKey(current, options.appOrigin);
    // A revoked key may be on a page someone else controls, so it stays off.
    if (before.status === "revoked" && input.status !== undefined && input.status !== "revoked") throw conflict("A revoked widget key can't be turned back on. Create a new one.");
    const patch: WidgetKeyPatch = {};
    if (input.label !== undefined && input.label !== before.label) patch.label = input.label;
    // Compare what the widget would use, so sending back what GET showed changes nothing.
    if (input.allowed_origins !== undefined) {
      const origins = widgetOrigins(input.allowed_origins);
      if (sortedJson([...origins].sort()) !== sortedJson([...before.allowed_origins].sort())) patch.allowedOrigins = origins;
    }
    if (input.config !== undefined) {
      const config = widgetConfigFromApi(input.config);
      if (sortedJson(serializeWidgetKey({ ...current, config }, options.appOrigin).config) !== sortedJson(before.config)) patch.config = config;
    }
    if (input.status !== undefined && input.status !== before.status) patch.status = input.status;
    const receptionistId = input.receptionist_id?.toLowerCase();
    const newReceptionist = receptionistId !== undefined && receptionistId !== before.receptionist_id;
    if (Object.keys(patch).length === 0 && !newReceptionist) return before;
    let row = current;
    if (Object.keys(patch).length) {
      const updated = await updateWidgetKeyInTransaction(tx, { businessId: caller.businessId, widgetKeyId, patch });
      if (!updated) throw notFound("Widget key");
      row = updated;
    }
    if (newReceptionist) row = { ...row, receptionistId: (await asApiErrors(() => setWidgetKeyReceptionistInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, widgetKeyId, receptionistId: receptionistId! }))).receptionistId };
    await audit(tx, caller, { eventType: "api.widget_key.updated", entityType: "widget_key", entityId: widgetKeyId, payload: { fields: [...Object.keys(patch), ...(newReceptionist ? ["receptionist_id"] : [])] } });
    return serializeWidgetKey(row, options.appOrigin);
  });
}

// Public profile page. The API changes the same settings as Settings >
// Public profile, with the same checks.

/** The settings with the fields sent over them, and the address parts sent over the address. */
function publicProfileWith(current: PublicProfileSettings, input: ApiPublicProfileUpdate): PublicProfileSettings {
  const address = input.address ?? {};
  const or = <T>(value: T | undefined, fallback: T): T => (value === undefined ? fallback : value);
  return {
    published: or(input.published, current.published),
    category: or(input.category, current.category),
    description: or(input.description, current.description),
    address: {
      line1: or(address.line1, current.address.line1),
      line2: or(address.line2, current.address.line2),
      city: or(address.city, current.address.city),
      region: or(address.region, current.address.region),
      postalCode: or(address.postal_code, current.address.postalCode),
      countryCode: or(address.country_code, current.address.countryCode),
    },
    publicEmail: or(input.public_email, current.publicEmail),
    showPhone: or(input.show_phone, current.showPhone),
    showHours: or(input.show_hours, current.showHours),
    showServices: or(input.show_services, current.showServices),
    showMap: or(input.show_map, current.showMap),
    widgetKeyId: or(input.widget_key_id, current.widgetKeyId),
    widgetMode: or(input.widget_mode, current.widgetMode),
  };
}

export async function getPublicProfileForApi(context: DomainContext, caller: ApiCaller, options: { appOrigin: string }): Promise<ApiPublicProfile> {
  return await inBusiness(context, caller, async (tx) => serializePublicProfile(await getBusinessPublicProfileSettings(tx, { businessId: caller.businessId }), options.appOrigin));
}

/**
 * Changes the fields sent, over the saved settings or, the first time, the
 * defaults the dashboard starts from, which are saved with them. Values a
 * saved page already has change nothing, so it isn't written or audited.
 */
export async function updatePublicProfileForApi(context: DomainContext, caller: ApiCaller, input: ApiPublicProfileUpdate, options: { appOrigin: string }): Promise<ApiPublicProfile> {
  if (Object.values(input).every((value) => value === undefined)) throw invalidRequest("Send at least one field to update.");
  return await inBusiness(context, caller, async (tx) => {
    const view = await getBusinessPublicProfileSettings(tx, { businessId: caller.businessId, lock: true });
    const settings = publicProfileWith(view.settings, input);
    const before = serializePublicProfile(view, options.appOrigin);
    const after = serializePublicProfile({ ...view, settings }, options.appOrigin);
    const sent = (Object.keys(input) as Array<keyof ApiPublicProfileUpdate>).filter((field) => input[field] !== undefined);
    const fields = view.saved ? sent.filter((field) => sortedJson(after[field]) !== sortedJson(before[field])) : sent;
    if (!fields.length) return before;
    // A widget other than the saved one must be active; the saved one may have been paused since.
    const savedWidgetKeyId = view.saved ? view.settings.widgetKeyId : null;
    if (settings.widgetKeyId && settings.widgetKeyId !== savedWidgetKeyId && !view.widgetKeys.some((key) => key.id === settings.widgetKeyId)) {
      throw invalidRequest(PUBLIC_PROFILE_WIDGET_UNAVAILABLE, [{ path: "widget_key_id", message: "Use the id of an active widget key from GET /widget-keys." }]);
    }
    await savePublicProfileInTransaction(tx, { businessId: caller.businessId, settings, audit: callerAudit(caller) });
    await audit(tx, caller, { eventType: "api.public_profile.updated", entityType: "business", entityId: caller.businessId, payload: { fields } });
    return serializePublicProfile(await getBusinessPublicProfileSettings(tx, { businessId: caller.businessId }), options.appOrigin);
  });
}

// Calendars. Google asks the calendar's owner to agree in a browser, so the
// API hands out a link that starts that flow in the dashboard, then manages
// the connections it creates as the integrations page does.

/** What the API needs from Google for a connection: its tokens, kept encrypted, and its calendars. */
export type CalendarAccess = {
  decryptToken: (value: string) => string;
  encryptToken: (value: string) => string;
  refreshAccessToken: (input: { refreshToken: string }) => Promise<{ accessToken: string; expiresIn: number; refreshToken?: string }>;
  listCalendars: (input: { accessToken: string }) => Promise<Array<{ id: string; summary: string; primary: boolean; accessRole?: string }>>;
};

type AccountCalendar = Awaited<ReturnType<CalendarAccess["listCalendars"]>>[number];

/** Booking adds appointments to the calendar it reads, so it needs one it may write to, as in the dashboard. */
function isWritableCalendar(calendar: AccountCalendar): boolean {
  return calendar.accessRole === "owner" || calendar.accessRole === "writer";
}

// Google refused the stored authorization, or none is stored, so only connecting again helps.
function needsReconnect(error: unknown): boolean {
  return error instanceof Error && (error.message === "Google Calendar authorization requires reconnection." || (error as { reconnectRequired?: unknown }).reconnectRequired === true);
}

/** The status Google answered a failed calendar request with, which the provider's error carries. */
function googleStatus(error: unknown): unknown {
  return typeof error === "object" && error !== null ? (error as { responseStatus?: unknown }).responseStatus : undefined;
}

/** The account's calendars, with a token refreshed under the connection's lock when it's about to expire. */
async function accountCalendars(context: DomainContext, caller: ApiCaller, connectionId: string, access: CalendarAccess): Promise<AccountCalendar[]> {
  const list = async (forceRefresh: boolean) => await access.listCalendars({ accessToken: await resolveCalendarAccessToken(context, { businessId: caller.businessId, connectionId, decryptToken: access.decryptToken, encryptToken: access.encryptToken, refreshAccessToken: access.refreshAccessToken, forceRefresh }) });
  try {
    return await list(false).catch(async (error: unknown) => {
      // A token revoked in the Google account still looks unexpired here.
      // Refreshing it once either works or shows that the grant is gone.
      if (googleStatus(error) === 401) return await list(true);
      throw error;
    });
  } catch (error) {
    if (needsReconnect(error) || googleStatus(error) === 401) throw conflict("Google no longer accepts this connection. Connect the calendar again with POST /calendars/google/connect.");
    // Disconnected since it was read.
    if (error instanceof Error && error.message === "Calendar connection is unavailable.") throw notFound("Calendar connection");
    // Google's own errors never reach the caller: its 401 would read as the caller's key.
    throw new Error("Google Calendar couldn't list the account's calendars.", { cause: error });
  }
}

async function loadCalendarConnection(tx: DatabaseTransaction, businessId: string, connectionId: string) {
  return (await listCalendarConnectionsInTransaction(tx, { businessId, connectionId }))[0] ?? null;
}

/** Records the link and returns it. `link` signs it in the admin app, which serves the page it opens. */
export async function createCalendarConnectLinkForApi(context: DomainContext, caller: ApiCaller, options: { link: (input: { businessId: string }) => { url: string; expiresAt: Date } }): Promise<ApiCalendarConnectLink> {
  return await inBusiness(context, caller, async (tx) => {
    const { url, expiresAt } = options.link({ businessId: caller.businessId });
    await audit(tx, caller, { eventType: "api.calendar.connect_link_created", entityType: "business", entityId: caller.businessId, payload: { provider: "google", expiresAt: expiresAt.toISOString() } });
    return { url, expires_at: expiresAt.toISOString() };
  });
}

export async function listCalendarConnectionsForApi(context: DomainContext, caller: ApiCaller): Promise<ApiCalendarConnection[]> {
  return await inBusiness(context, caller, async (tx) => (await listCalendarConnectionsInTransaction(tx, { businessId: caller.businessId })).map(serializeCalendarConnection));
}

export async function listAccountCalendarsForApi(context: DomainContext, caller: ApiCaller, connectionId: string, access: () => CalendarAccess): Promise<ApiAccountCalendar[]> {
  const connection = await inBusiness(context, caller, async (tx) => await loadCalendarConnection(tx, caller.businessId, connectionId));
  if (!connection) throw notFound("Calendar connection");
  return (await accountCalendars(context, caller, connectionId, access())).map((calendar) => ({ id: calendar.id, name: calendar.summary, primary: calendar.primary, writable: isWritableCalendar(calendar), selected: calendar.id === connection.selectedCalendarId }));
}

/** Picks the calendar or the staff member. `access` is called only when a new calendar has to be checked with Google. */
export async function updateCalendarConnectionForApi(context: DomainContext, caller: ApiCaller, connectionId: string, input: ApiCalendarConnectionUpdate, access: () => CalendarAccess): Promise<ApiCalendarConnection> {
  if (Object.keys(input).length === 0) throw invalidRequest("Send at least one field to update.");
  const current = await inBusiness(context, caller, async (tx) => await loadCalendarConnection(tx, caller.businessId, connectionId));
  if (!current) throw notFound("Calendar connection");
  const calendarId = input.calendar_id !== undefined && input.calendar_id !== current.selectedCalendarId ? input.calendar_id : undefined;
  if (calendarId !== undefined) {
    const picked = (await accountCalendars(context, caller, connectionId, access())).find((calendar) => calendar.id === calendarId);
    if (!picked) throw invalidRequest("The connected account has no calendar with this id.", [{ path: "calendar_id", message: "Use an id from GET /calendars/{connection_id}/calendars." }]);
    if (!isWritableCalendar(picked)) throw invalidRequest("Appointments can't be added to this calendar. Pick one the account can change.", [{ path: "calendar_id", message: "Not writable." }]);
  }
  return await inBusiness(context, caller, async (tx) => {
    // Held to the end, so a disconnect can't land between the checks and the changes.
    const [locked] = await tx.select({ staffId: calendarConnections.staffId, selectedCalendarId: calendarConnections.selectedCalendarId }).from(calendarConnections).where(and(eq(calendarConnections.id, connectionId), eq(calendarConnections.businessId, caller.businessId), ne(calendarConnections.status, "disconnected"))).limit(1).for("no key update");
    if (!locked) throw notFound("Calendar connection");
    const fields: string[] = [];
    // A calendar_id not checked with Google above was the connection's own calendar
    // when the request began. If someone picked another since, it goes back, as any later write would.
    if (input.calendar_id !== undefined && input.calendar_id !== locked.selectedCalendarId) {
      if (!await selectCalendarInTransaction(tx, { businessId: caller.businessId, connectionId, calendarId: input.calendar_id })) throw notFound("Calendar connection");
      fields.push("calendar_id");
    }
    if (input.staff_id !== undefined && input.staff_id !== locked.staffId) {
      const outcome = await assignCalendarStaffInTransaction(tx, { businessId: caller.businessId, connectionId, staffId: input.staff_id });
      if (outcome === "staff_not_found") throw invalidRequest("staff_id isn't an active staff member of the business.", [{ path: "staff_id", message: "Use an active staff member's id from GET /staff." }]);
      if (outcome === "not_found") throw notFound("Calendar connection");
      fields.push("staff_id");
    }
    if (fields.length) await audit(tx, caller, { eventType: "api.calendar_connection.updated", entityType: "calendar_connection", entityId: connectionId, payload: { fields } });
    return serializeCalendarConnection((await loadCalendarConnection(tx, caller.businessId, connectionId))!);
  });
}

export async function deleteCalendarConnectionForApi(context: DomainContext, caller: ApiCaller, connectionId: string): Promise<void> {
  await inBusiness(context, caller, async (tx) => {
    const disconnected = await disconnectCalendarInTransaction(tx, { businessId: caller.businessId, connectionId });
    if (!disconnected) throw notFound("Calendar connection");
    await audit(tx, caller, { eventType: "api.calendar_connection.disconnected", entityType: "calendar_connection", entityId: connectionId, payload: { provider: disconnected.provider } });
  });
}

// Alert settings. Each person on the team has their own, and RLS lets only
// that person change them, so these run as the account the key acts as, with
// the dashboard's database role: pass an app-role context, not the worker's.

async function asTeamMember<T>(context: DomainContext, caller: ApiCaller, userId: string, run: (tx: DatabaseTransaction) => Promise<T>): Promise<T> {
  return await withBusinessTransaction(context.db, { userId, businessId: caller.businessId, actorType: "operator" }, async (tx) => {
    try {
      await requireBusinessMembership(tx, { userId, businessId: caller.businessId });
    } catch (error) {
      if (error instanceof AuthorizationError) throw conflict("The account this key acts as isn't on the business's team, so it gets no alerts about it.");
      throw error;
    }
    return await run(tx);
  });
}

const textsUnavailable: Record<NonNullable<ApiNotificationPreferences["sms"]["unavailable_reason"]>, string> = {
  sender_missing: "This deployment has no number to send alert texts from, so texts can't be turned on.",
  phone_unverified: "The account this key acts as has no verified mobile number. Its owner adds one in the dashboard's notification settings, which also asks for consent to alert texts.",
  consent_required: "The account this key acts as hasn't agreed to alert texts. Its owner turns texts on once in the dashboard's notification settings, which asks for that consent.",
};

const callEmailsUnavailable: Record<NonNullable<ApiNotificationPreferences["call_transcript"]["unavailable_reason"]>, string> = {
  turned_off: "The business sends no email after calls: its call_transcript_recipients is nobody.",
  owners_and_admins_only: "The business sends the email after each call to owners and admins only, and the account this key acts as is neither.",
};

/** `phoneVerified` comes from the account, which only the auth database can read. */
export async function getNotificationPreferencesForApi(context: DomainContext, caller: ApiCaller, options: { userId: string; phoneVerified: boolean }): Promise<ApiNotificationPreferences> {
  return await asTeamMember(context, caller, options.userId, async (tx) => serializeNotificationPreferences(await loadNotificationPreferencesInTransaction(tx, { userId: options.userId, businessId: caller.businessId, phoneVerified: options.phoneVerified })));
}

/**
 * Changes the settings sent and keeps the rest as the person saved them, texts
 * included while they can't be sent. A text can be turned on only while it can
 * be sent: the person's consent comes from the dashboard alone.
 */
export async function updateNotificationPreferencesForApi(context: DomainContext, caller: ApiCaller, input: ApiNotificationPreferencesUpdate, options: { userId: string; phoneVerified: boolean }): Promise<ApiNotificationPreferences> {
  if (Object.keys(input).length === 0) throw invalidRequest("Send at least one field to update.");
  return await asTeamMember(context, caller, options.userId, async (tx) => {
    const target = { userId: options.userId, businessId: caller.businessId, phoneVerified: options.phoneVerified };
    const saved = await loadSavedNotificationPreferencesInTransaction(tx, target);
    const before = serializeNotificationPreferences(await loadNotificationPreferencesInTransaction(tx, target));
    if (input.events?.call_transcript?.sms === true) throw invalidRequest("The email after each call goes by email only, so its sms stays false.", [{ path: "events.call_transcript.sms", message: "Must be false." }]);
    if (before.sms.unavailable_reason && (input.sms_enabled === true || apiNotificationEvents.some((event) => input.events?.[event]?.sms === true))) throw conflict(textsUnavailable[before.sms.unavailable_reason]);
    if (before.call_transcript.unavailable_reason && input.events?.call_transcript?.email === true && !saved.eventPreferences.callTranscript.email) throw conflict(callEmailsUnavailable[before.call_transcript.unavailable_reason]);
    const eventPreferences = { ...saved.eventPreferences };
    for (const event of apiNotificationEvents) {
      const change = input.events?.[event];
      const key = notificationEventKeys[event];
      if (change) eventPreferences[key] = { email: change.email ?? eventPreferences[key].email, sms: change.sms ?? eventPreferences[key].sms };
    }
    const next = {
      emailEnabled: input.email_enabled ?? saved.emailEnabled,
      smsEnabled: input.sms_enabled ?? saved.smsEnabled,
      eventPreferences,
      dailySummaryEnabled: input.daily_summary?.enabled ?? saved.dailySummaryEnabled,
      dailySummarySendTime: input.daily_summary?.send_time !== undefined ? input.daily_summary.send_time : saved.dailySummarySendTime,
    };
    if (next.dailySummaryEnabled && !next.dailySummarySendTime) throw invalidRequest("A daily summary that is on needs a send_time.", [{ path: "daily_summary.send_time", message: "Required while the summary is on." }]);
    const fields = [
      ...(next.emailEnabled !== saved.emailEnabled ? ["email_enabled"] : []),
      ...(next.smsEnabled !== saved.smsEnabled ? ["sms_enabled"] : []),
      ...(apiNotificationEvents.some((event) => { const key = notificationEventKeys[event]; return next.eventPreferences[key].email !== saved.eventPreferences[key].email || next.eventPreferences[key].sms !== saved.eventPreferences[key].sms; }) ? ["events"] : []),
      ...(next.dailySummaryEnabled !== saved.dailySummaryEnabled || next.dailySummarySendTime !== saved.dailySummarySendTime ? ["daily_summary"] : []),
    ];
    if (fields.length === 0) return before;
    await saveNotificationPreferencesInTransaction(tx, { userId: options.userId, businessId: caller.businessId, ...next });
    await audit(tx, caller, { eventType: "api.notification_preferences.updated", entityType: "user", entityId: options.userId, payload: { fields } });
    return serializeNotificationPreferences(await loadNotificationPreferencesInTransaction(tx, target));
  });
}

// Rules the receptionist follows

export async function listRulesForApi(context: DomainContext, caller: ApiCaller): Promise<ApiRule[]> {
  return await inBusiness(context, caller, async (tx) => (await listAgentRulesInTransaction(tx, { businessId: caller.businessId })).map(serializeRule));
}

/** Adds a rule after the others. A business keeps up to RULES_MAX rules, so the API can always send them all in one reorder. */
export async function createRuleForApi(context: DomainContext, caller: ApiCaller, input: ApiRuleCreate): Promise<ApiRule> {
  return await inBusiness(context, caller, async (tx) => {
    await lockAgentRulesInTransaction(tx, caller.businessId);
    const [count] = await tx.select({ rules: sql<number>`count(*)::int` }).from(agentRules).where(eq(agentRules.businessId, caller.businessId));
    if ((count?.rules ?? 0) >= RULES_MAX) throw conflict(`A business can have up to ${RULES_MAX} rules. Delete one first.`);
    const rule = await insertAgentRuleInTransaction(tx, { businessId: caller.businessId, title: input.title, content: input.content, active: input.active });
    await audit(tx, caller, { eventType: "api.rule.created", entityType: "agent_rule", entityId: rule.id });
    return serializeRule(rule);
  });
}

/** Changes the fields sent. Values the rule already has change nothing, so an unchanged rule isn't written, audited or refreshed. */
export async function updateRuleForApi(context: DomainContext, caller: ApiCaller, ruleId: string, input: ApiRuleUpdate): Promise<ApiRule> {
  if (Object.values(input).every((value) => value === undefined)) throw invalidRequest("Send at least one field to update.");
  return await inBusiness(context, caller, async (tx) => {
    const [current] = await tx.select().from(agentRules).where(and(eq(agentRules.businessId, caller.businessId), eq(agentRules.id, ruleId))).limit(1).for("no key update");
    if (!current) throw notFound("Rule");
    const changes = {
      ...(input.title !== undefined && input.title !== current.title ? { title: input.title } : {}),
      ...(input.content !== undefined && input.content !== current.content ? { content: input.content } : {}),
      ...(input.active !== undefined && input.active !== current.active ? { active: input.active } : {}),
    };
    if (!Object.keys(changes).length) return serializeRule(current);
    const rule = await updateAgentRuleInTransaction(tx, { businessId: caller.businessId, ruleId, ...changes });
    if (!rule) throw notFound("Rule");
    await audit(tx, caller, { eventType: "api.rule.updated", entityType: "agent_rule", entityId: ruleId, payload: { fields: Object.keys(changes) } });
    return serializeRule(rule);
  });
}

export async function deleteRuleForApi(context: DomainContext, caller: ApiCaller, ruleId: string): Promise<void> {
  await inBusiness(context, caller, async (tx) => {
    if (!await deleteAgentRuleInTransaction(tx, { businessId: caller.businessId, ruleId })) throw notFound("Rule");
    await audit(tx, caller, { eventType: "api.rule.deleted", entityType: "agent_rule", entityId: ruleId });
  });
}

/**
 * Puts every rule in the order sent. The list has to name each of the
 * business's rules once, so no rule is left in an old position. The order the
 * rules already have changes nothing.
 */
export async function reorderRulesForApi(context: DomainContext, caller: ApiCaller, input: ApiRuleReorder): Promise<ApiRule[]> {
  return await inBusiness(context, caller, async (tx) => {
    // Hold the order first, so a rule added meanwhile can't slip past the check below.
    await lockAgentRulesInTransaction(tx, caller.businessId);
    const current = await listAgentRulesInTransaction(tx, { businessId: caller.businessId });
    const ruleIds = input.rule_ids.map((ruleId) => ruleId.toLowerCase());
    const missing = current.filter((rule) => !ruleIds.includes(rule.id)).map((rule) => rule.id);
    const unknown = ruleIds.filter((ruleId) => !current.some((rule) => rule.id === ruleId));
    if (missing.length || unknown.length || new Set(ruleIds).size !== ruleIds.length) {
      throw invalidRequest("Send every rule id once, in the new order.", [
        ...(missing.length ? [{ path: "rule_ids", message: `Missing: ${missing.join(", ")}.` }] : []),
        ...(unknown.length ? [{ path: "rule_ids", message: `Not this business's rules: ${unknown.join(", ")}.` }] : []),
        ...(new Set(ruleIds).size !== ruleIds.length ? [{ path: "rule_ids", message: "An id is sent more than once." }] : []),
      ]);
    }
    // The order the rules already have changes nothing, unless two rules share a position: then writing it settles the tie.
    const distinctPositions = current.every((rule, index) => index === 0 || rule.sortOrder > current[index - 1]!.sortOrder);
    if (distinctPositions && ruleIds.every((ruleId, index) => current[index]?.id === ruleId)) return current.map(serializeRule);
    if (!await reorderAgentRulesInTransaction(tx, { businessId: caller.businessId, ruleIds })) throw invalidRequest("Send every rule id once, in the new order.");
    await audit(tx, caller, { eventType: "api.rules.reordered", entityType: "agent_rule", payload: { ruleIds } });
    return (await listAgentRulesInTransaction(tx, { businessId: caller.businessId })).map(serializeRule);
  });
}

/**
 * The dashboard's refusals as the v1 API words them, with the dashboard's own
 * message: the plan's receptionists all in use is plan_limit_reached, since a
 * plan with more fixes it; any other 409, such as an archived receptionist, a
 * conflict; a 404 not_found; and a 400 invalid_request.
 */
async function asApiErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const { status, code } = error instanceof Error ? (error as { status?: unknown; code?: unknown }) : { status: undefined, code: undefined };
    if (status === 409 && code === "receptionist_limit") throw new PublicApiError(409, "plan_limit_reached", (error as Error).message);
    if (status === 409) throw conflict((error as Error).message);
    if (status === 404) throw new PublicApiError(404, "not_found", (error as Error).message);
    if (status === 400) throw invalidRequest((error as Error).message);
    throw error;
  }
}

// Receptionist settings


const receptionistApiFields: Record<keyof ReceptionistProfilePatch, keyof ApiReceptionistUpdate> = {
  greeting: "greeting",
  tone: "tone",
  summary: "summary",
  bookingPolicy: "booking_policy",
  voiceInstructions: "voice_instructions",
  smsInstructions: "sms_instructions",
  chatInstructions: "chat_instructions",
  transferMode: "transfer_mode",
  transferNumber: "transfer_number",
  appointmentChangePolicy: "appointment_change_policy",
  bookingMode: "booking_mode",
  recordingNotice: "recording_notice",
};

/**
 * The receptionist the v1 receptionist resource is, with the settings every
 * receptionist shares: the default one, or receptionistId's when it isn't
 * archived. Every business has a default from the moment it exists
 * (migration 0143), so none means the business is out of sight.
 */
async function loadSettingsReceptionist(tx: DatabaseTransaction, businessId: string, lock: boolean, receptionistId?: string | undefined): Promise<ReceptionistView> {
  if (receptionistId !== undefined && !isUuid(receptionistId)) throw notFound("Receptionist");
  const receptionist = await loadReceptionistView(tx, { businessId, lock, ...(receptionistId ? { receptionistId: receptionistId.toLowerCase() } : {}) });
  if (!receptionist) throw notFound(receptionistId ? "Receptionist" : "Business");
  return receptionist;
}

export async function getReceptionistForApi(context: DomainContext, caller: ApiCaller, options: { receptionistId?: string | undefined } = {}): Promise<ApiReceptionist> {
  return await inBusiness(context, caller, async (tx) => serializeReceptionist(await loadSettingsReceptionist(tx, caller.businessId, false, options.receptionistId)));
}

/**
 * Changes the fields sent. Values the receptionist already has change nothing,
 * so an unchanged receptionist isn't written, audited or refreshed. Sending a
 * summary makes it the business's own, so AI won't replace it, even when the
 * text is the same.
 */
export async function updateReceptionistForApi(context: DomainContext, caller: ApiCaller, input: ApiReceptionistUpdate, options: { receptionistId?: string | undefined } = {}): Promise<ApiReceptionist> {
  if (Object.values(input).every((value) => value === undefined)) throw invalidRequest("Send at least one field to update.");
  return await inBusiness(context, caller, async (tx) => {
    const current = await loadSettingsReceptionist(tx, caller.businessId, true, options.receptionistId);
    const policy = input.appointment_change_policy;
    const requested: ReceptionistProfilePatch = {
      ...(input.greeting !== undefined ? { greeting: input.greeting } : {}),
      ...(input.tone !== undefined ? { tone: input.tone } : {}),
      ...(input.summary !== undefined ? { summary: input.summary } : {}),
      ...(input.booking_policy !== undefined ? { bookingPolicy: input.booking_policy } : {}),
      ...(input.voice_instructions !== undefined ? { voiceInstructions: input.voice_instructions } : {}),
      ...(input.sms_instructions !== undefined ? { smsInstructions: input.sms_instructions } : {}),
      ...(input.chat_instructions !== undefined ? { chatInstructions: input.chat_instructions } : {}),
      ...(input.transfer_mode !== undefined ? { transferMode: input.transfer_mode } : {}),
      ...(input.transfer_number !== undefined ? { transferNumber: input.transfer_number } : {}),
      ...(input.booking_mode !== undefined ? { bookingMode: input.booking_mode } : {}),
      ...(input.recording_notice !== undefined ? { recordingNotice: input.recording_notice } : {}),
      ...(policy ? { appointmentChangePolicy: { enabled: policy.enabled, allowCancel: policy.allow_cancel, allowReschedule: policy.allow_reschedule, verificationMode: policy.verification_mode } } : {}),
    };
    const unchanged = (field: keyof ReceptionistProfilePatch): boolean => {
      if (field === "summary") return requested.summary === current.summary && current.summarySource === "operator";
      if (field === "appointmentChangePolicy") return JSON.stringify(requested.appointmentChangePolicy) === JSON.stringify(normalizeAppointmentChangePolicy(current.appointmentChangePolicy));
      return requested[field] === current[field];
    };
    const patch = Object.fromEntries(Object.entries(requested).filter(([field]) => !unchanged(field as keyof ReceptionistProfilePatch))) as ReceptionistProfilePatch;
    const regenerateSummary = input.regenerate_summary === true;
    if (!Object.keys(patch).length && !regenerateSummary) return serializeReceptionist(current);
    const profile = await saveReceptionistProfileInTransaction(tx, { businessId: caller.businessId, receptionistId: current.id, patch, regenerateSummary });
    if (!profile) throw new Error("The receptionist settings could not be saved.");
    const fields = [...(Object.keys(patch) as Array<keyof ReceptionistProfilePatch>).map((field) => receptionistApiFields[field]), ...(regenerateSummary ? ["regenerate_summary"] : [])];
    await audit(tx, caller, { eventType: "api.receptionist.updated", entityType: "receptionist_profile", entityId: profile.id, payload: { fields } });
    return serializeReceptionist(profile);
  });
}

// Receptionists

const RECEPTIONIST_PAGE_SIZE = 50;

/** A receptionist as the v1 API shows it, with how many numbers, widget keys and QR links open it. */
function serializeReceptionistProfile(row: ReceptionistListItem): ApiReceptionistProfile {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    handle: row.handle,
    is_default: row.isDefault,
    status: row.status,
    listed: row.listed,
    position: row.sortOrder,
    locale: row.locale as ApiReceptionistProfile["locale"],
    knowledge_scope: row.knowledgeScope,
    phone_numbers: row.phoneNumbers,
    widget_keys: row.widgetKeys,
    entry_links: row.entryLinks,
    archived_at: row.archivedAt ? row.archivedAt.toISOString() : null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

async function loadReceptionistProfile(tx: DatabaseTransaction, businessId: string, receptionistId: string): Promise<ApiReceptionistProfile> {
  if (!isUuid(receptionistId)) throw notFound("Receptionist");
  const [row] = (await listReceptionistsInTransaction(tx, { businessId, receptionistId: receptionistId.toLowerCase(), pageSize: 1 })).receptionists;
  if (!row) throw notFound("Receptionist");
  return serializeReceptionistProfile(row);
}

async function listReceptionistProfiles(tx: DatabaseTransaction, businessId: string, archived: boolean): Promise<ApiReceptionistProfile[]> {
  const rows: ReceptionistListItem[] = [];
  for (let page = 1; ; page += 1) {
    const result = await listReceptionistsInTransaction(tx, { businessId, view: archived ? "archived" : "current", page, pageSize: RECEPTIONIST_PAGE_SIZE });
    rows.push(...result.receptionists);
    if (!result.receptionists.length || rows.length >= result.total) break;
  }
  return rows.map(serializeReceptionistProfile);
}


/** The receptionists that aren't archived, or the archived ones, the default first, then in the business's order. */
export async function listReceptionistsForApi(context: DomainContext, caller: ApiCaller, options: { archived?: boolean | undefined } = {}): Promise<ApiReceptionistProfile[]> {
  return await inBusiness(context, caller, async (tx) => await listReceptionistProfiles(tx, caller.businessId, options.archived === true));
}

export async function getReceptionistProfileForApi(context: DomainContext, caller: ApiCaller, receptionistId: string): Promise<ApiReceptionistProfile> {
  return await inBusiness(context, caller, async (tx) => await loadReceptionistProfile(tx, caller.businessId, receptionistId));
}

/** Adds a receptionist within the plan's limit, as AI agents in the dashboard does. */
export async function createReceptionistForApi(context: DomainContext, caller: ApiCaller, input: ApiReceptionistCreate): Promise<ApiReceptionistProfile> {
  return await inBusiness(context, caller, async (tx) => {
    const receptionist: ReceptionistCreateInput = {
      name: input.name,
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.handle ? { handle: input.handle } : {}),
      ...(input.locale !== undefined ? { locale: input.locale } : {}),
      ...(input.knowledge_scope ? { knowledgeScope: input.knowledge_scope } : {}),
      ...(input.listed !== undefined ? { listed: input.listed } : {}),
      ...(input.copy_from_id ? { copyFromId: input.copy_from_id.toLowerCase() } : {}),
    };
    const created = await asApiErrors(() => createReceptionistInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, receptionist }));
    await audit(tx, caller, { eventType: "api.receptionist_profile.created", entityType: "receptionist_profile", entityId: created.id });
    return await loadReceptionistProfile(tx, caller.businessId, created.id);
  });
}

/** Changes the fields sent. Values the receptionist already has change nothing. */
export async function updateReceptionistProfileForApi(context: DomainContext, caller: ApiCaller, receptionistId: string, input: ApiReceptionistProfileUpdate): Promise<ApiReceptionistProfile> {
  if (Object.values(input).every((value) => value === undefined)) throw invalidRequest("Send at least one field to update.");
  return await inBusiness(context, caller, async (tx) => {
    const current = await loadReceptionistProfile(tx, caller.businessId, receptionistId);
    if (current.archived_at) throw conflict("Restore the receptionist before changing it.");
    const patch: ReceptionistIdentityPatch = {};
    if (input.name !== undefined && input.name !== current.name) patch.name = input.name;
    if (input.description !== undefined && input.description !== current.description) patch.description = input.description;
    if (input.handle !== undefined && input.handle !== current.handle) patch.handle = input.handle;
    if (input.locale !== undefined && input.locale !== current.locale) patch.locale = input.locale;
    if (input.knowledge_scope !== undefined && input.knowledge_scope !== current.knowledge_scope) patch.knowledgeScope = input.knowledge_scope;
    if (input.listed !== undefined && input.listed !== current.listed) patch.listed = input.listed;
    if (!Object.keys(patch).length) return current;
    await asApiErrors(() => updateReceptionistInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, receptionistId: current.id, patch }));
    await audit(tx, caller, { eventType: "api.receptionist_profile.updated", entityType: "receptionist_profile", entityId: current.id, payload: { fields: Object.keys(patch).sort() } });
    return await loadReceptionistProfile(tx, caller.businessId, current.id);
  });
}

export type ReceptionistAction = "pause" | "resume" | "archive" | "restore" | "make_default";

/**
 * Pauses, resumes, archives, restores or makes default a receptionist, with
 * the dashboard's rules. Asking for the state it's already in changes
 * nothing, so a retry is safe.
 */
export async function changeReceptionistForApi(context: DomainContext, caller: ApiCaller, receptionistId: string, action: ReceptionistAction): Promise<ApiReceptionistProfile> {
  return await inBusiness(context, caller, async (tx) => {
    const current = await loadReceptionistProfile(tx, caller.businessId, receptionistId);
    const { businessId } = caller;
    const actorUserId = callerAudit(caller).actorUserId;
    const already = action === "archive" ? current.archived_at !== null
      : action === "restore" ? current.archived_at === null
        : action === "make_default" ? current.is_default
          : current.archived_at === null && current.status === (action === "pause" ? "paused" : "active");
    if (already) return current;
    if (current.archived_at && action !== "restore") throw conflict("Restore the receptionist first.");
    await asApiErrors(async () => {
      if (action === "pause" || action === "resume") await setReceptionistStatusInTransaction(tx, { businessId, actorUserId, receptionistId: current.id, status: action === "pause" ? "paused" : "active" });
      else if (action === "archive") await archiveReceptionistInTransaction(tx, { businessId, actorUserId, receptionistId: current.id });
      else if (action === "restore") await restoreReceptionistInTransaction(tx, { businessId, actorUserId, receptionistId: current.id });
      else await makeDefaultReceptionistInTransaction(tx, { businessId, actorUserId, receptionistId: current.id });
    });
    await audit(tx, caller, { eventType: `api.receptionist_profile.${action}`, entityType: "receptionist_profile", entityId: current.id });
    return await loadReceptionistProfile(tx, businessId, current.id);
  });
}

/** Puts every receptionist that isn't archived in the order sent. The order they already have changes nothing. */
export async function reorderReceptionistsForApi(context: DomainContext, caller: ApiCaller, input: ApiReceptionistReorder): Promise<ApiReceptionistProfile[]> {
  return await inBusiness(context, caller, async (tx) => {
    const receptionistIds = input.receptionist_ids.map((receptionistId) => receptionistId.toLowerCase());
    const current = await listReceptionistProfiles(tx, caller.businessId, false);
    const missing = current.filter((receptionist) => !receptionistIds.includes(receptionist.id)).map((receptionist) => receptionist.id);
    const unknown = receptionistIds.filter((receptionistId) => !current.some((receptionist) => receptionist.id === receptionistId));
    const repeated = new Set(receptionistIds).size !== receptionistIds.length;
    if (missing.length || unknown.length || repeated) {
      throw invalidRequest("Send every receptionist that isn't archived once, in the new order.", [
        ...(missing.length ? [{ path: "receptionist_ids", message: `Missing: ${missing.join(", ")}.` }] : []),
        ...(unknown.length ? [{ path: "receptionist_ids", message: `Not among the business's receptionists that aren't archived: ${unknown.join(", ")}.` }] : []),
        ...(repeated ? [{ path: "receptionist_ids", message: "An id is sent more than once." }] : []),
      ]);
    }
    // Lists put the default receptionist first; the order sent is the positions, which change nothing when they already match.
    const byPosition = [...current].sort((first, second) => first.position - second.position);
    const distinct = byPosition.every((receptionist, index) => index === 0 || receptionist.position > byPosition[index - 1]!.position);
    if (distinct && receptionistIds.every((receptionistId, index) => byPosition[index]?.id === receptionistId)) return current;
    await reorderReceptionistsInTransaction(tx, { businessId: caller.businessId, receptionistIds });
    await audit(tx, caller, { eventType: "api.receptionists.reordered", entityType: "receptionist_profile", payload: { receptionistIds } });
    return await listReceptionistProfiles(tx, caller.businessId, false);
  });
}

// QR links

const QR_LINK_PAGE_SIZE = 50;

function serializeQrLink(link: EntryLink, appOrigin: string): ApiQrLink {
  return {
    id: link.id,
    code: link.code,
    url: `${appOrigin}/q/${link.code}`,
    label: link.label,
    status: link.status,
    receptionist_id: link.receptionistId,
    opens_receptionist_id: link.opensReceptionistId,
    scans_last_30_days: link.scansLast30Days,
    scans_kept: link.scansKept,
    last_scanned_on: link.lastScannedOn,
    created_at: link.createdAt.toISOString(),
    updated_at: link.updatedAt.toISOString(),
  };
}

/** Every QR link, as the QR code page lists them, read a page at a time. */
export async function listQrLinksForApi(context: DomainContext, caller: ApiCaller, filters: { receptionistId?: string | undefined; status?: "active" | "paused" | undefined }, options: { appOrigin: string }): Promise<ApiQrLink[]> {
  return await inBusiness(context, caller, async (tx) => {
    const links: EntryLink[] = [];
    for (let page = 1; ; page += 1) {
      const result = await listEntryLinksInTransaction(tx, { businessId: caller.businessId, receptionistId: filters.receptionistId?.toLowerCase(), status: filters.status, page, pageSize: QR_LINK_PAGE_SIZE });
      links.push(...result.links);
      if (!result.links.length || links.length >= result.total) break;
    }
    return links.map((link) => serializeQrLink(link, options.appOrigin));
  });
}

/** A link with its scans per day: the last 30 days unless days says otherwise, up to the 13 months kept. */
export async function getQrLinkForApi(context: DomainContext, caller: ApiCaller, qrLinkId: string, options: { appOrigin: string; days?: number | undefined }): Promise<ApiQrLinkDetail> {
  return await inBusiness(context, caller, async (tx) => {
    const link = await getEntryLinkInTransaction(tx, { businessId: caller.businessId, linkId: qrLinkId.toLowerCase() });
    if (!link) throw notFound("QR link");
    const scans = await listEntryLinkScansInTransaction(tx, { businessId: caller.businessId, linkId: link.id, ...(options.days !== undefined ? { days: options.days } : {}) });
    return { ...serializeQrLink(link, options.appOrigin), scans: scans.map((scan) => ({ day: scan.day, scans: scan.scans })) };
  });
}

/** Makes a link with the dashboard's rules: an unknown or archived receptionist is a 404, the business's 1,000th link a 409. */
export async function createQrLinkForApi(context: DomainContext, caller: ApiCaller, input: ApiQrLinkCreate, options: { appOrigin: string }): Promise<ApiQrLink> {
  return await inBusiness(context, caller, async (tx) => {
    const link = await asApiErrors(() => createEntryLinkInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, link: { receptionistId: input.receptionist_id.toLowerCase(), label: input.label ?? "" } }));
    await audit(tx, caller, { eventType: "api.qr_link.created", entityType: "entry_link", entityId: link.id });
    return serializeQrLink(link, options.appOrigin);
  });
}

/** Changes the fields sent; values the link already has change nothing. */
export async function updateQrLinkForApi(context: DomainContext, caller: ApiCaller, qrLinkId: string, input: ApiQrLinkUpdate, options: { appOrigin: string }): Promise<ApiQrLink> {
  if (Object.values(input).every((value) => value === undefined)) throw invalidRequest("Send at least one field to update.");
  return await inBusiness(context, caller, async (tx) => {
    const current = await getEntryLinkInTransaction(tx, { businessId: caller.businessId, linkId: qrLinkId.toLowerCase() });
    if (!current) throw notFound("QR link");
    const patch: EntryLinkPatch = {
      ...(input.receptionist_id !== undefined && input.receptionist_id.toLowerCase() !== current.receptionistId ? { receptionistId: input.receptionist_id.toLowerCase() } : {}),
      ...(input.label !== undefined && input.label !== current.label ? { label: input.label } : {}),
      ...(input.status !== undefined && input.status !== current.status ? { status: input.status } : {}),
    };
    if (!Object.keys(patch).length) return serializeQrLink(current, options.appOrigin);
    const link = await asApiErrors(() => updateEntryLinkInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, linkId: current.id, patch }));
    await audit(tx, caller, { eventType: "api.qr_link.updated", entityType: "entry_link", entityId: link.id, payload: { fields: Object.keys(patch).sort() } });
    return serializeQrLink(link, options.appOrigin);
  });
}

// Who knowledge is for, and website rules

/**
 * Changes who the entries and sources named are for, as the Knowledge page's
 * selection does. Those the business doesn't have are skipped; the answer
 * counts the rest. One audit entry covers the change.
 */
export async function changeKnowledgeAudienceForApi(context: DomainContext, caller: ApiCaller, input: ApiKnowledgeAudienceChange): Promise<ApiKnowledgeAudienceChangeResult> {
  const snippetIds = [...new Set((input.entry_ids ?? []).map((entryId) => entryId.toLowerCase()))];
  const documentIds = [...new Set((input.source_ids ?? []).map((sourceId) => sourceId.toLowerCase()))];
  if (!snippetIds.length && !documentIds.length) throw invalidRequest("Name at least one entry or source.", [{ path: "entry_ids", message: "Send entry_ids, source_ids or both." }]);
  if (snippetIds.length + documentIds.length > MAX_ARTICLES_PER_AUDIENCE_CHANGE) throw invalidRequest(`Change up to ${MAX_ARTICLES_PER_AUDIENCE_CHANGE} entries and sources at once.`);
  if (input.audience === "everyone" && input.mode !== undefined) throw invalidRequest("mode goes with audience chosen.", [{ path: "mode", message: "Leave it out when audience is everyone." }]);
  const choice = audienceChoice(input);
  const change = choice?.audience === "chosen"
    ? { documentIds, snippetIds, audience: "chosen" as const, mode: input.mode ?? "replace", receptionistIds: choice.receptionistIds }
    : { documentIds, snippetIds, audience: "everyone" as const };
  return await inBusiness(context, caller, async (tx) => {
    const covered = await asApiErrors(() => changeKnowledgeAudienceInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, change }));
    await audit(tx, caller, { eventType: "api.knowledge.audience_changed", entityType: "knowledge", payload: { audience: change.audience, ...(change.audience === "chosen" ? { mode: change.mode } : {}), entries: covered.snippets, sources: covered.documents } });
    return { entries: covered.snippets, sources: covered.documents };
  });
}

// Unanswered questions

const QUESTIONS_PAGE_MAX = 50;

// The Questions page orders questions by how often they're asked, which
// changes as they're asked, so a page's cursor is where the next one starts.
function encodeQuestionsCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset })).toString("base64url");
}

function decodeQuestionsCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { o?: unknown };
    if (typeof parsed.o === "number" && Number.isSafeInteger(parsed.o) && parsed.o >= 0) return parsed.o;
  } catch {
    // Falls through to the error.
  }
  throw invalidRequest("cursor is invalid. Pass the next_cursor value from the previous page.");
}

function serializeUnansweredQuestion(question: OpenUnansweredQuestion): ApiUnansweredQuestion {
  return {
    id: question.id,
    question: question.question,
    times_asked: question.timesAsked,
    first_asked_at: question.firstAskedAt.toISOString(),
    last_asked_at: question.lastAskedAt.toISOString(),
    last_channel: question.lastChannel as ApiUnansweredQuestion["last_channel"],
    last_call_id: question.lastCallId,
    last_conversation_id: question.lastConversationId,
    asked_of: question.askedOf.map((asker) => ({ receptionist_id: asker.receptionistId, name: asker.name, archived: asker.archived, times_asked: asker.timesAsked, last_asked_at: asker.lastAskedAt.toISOString() })),
  };
}

/** The open questions, most asked first, a page at a time, with the Questions page's own query. */
export async function listUnansweredQuestionsForApi(context: DomainContext, caller: ApiCaller, request: PageRequest & { receptionistId?: string | undefined }): Promise<Page<ApiUnansweredQuestion>> {
  if (request.limit !== undefined && (!Number.isInteger(request.limit) || request.limit < 1 || request.limit > QUESTIONS_PAGE_MAX)) throw invalidRequest(`limit must be an integer from 1 to ${QUESTIONS_PAGE_MAX}.`);
  const limit = pageSize(request.limit);
  const offset = decodeQuestionsCursor(request.cursor);
  return await inBusiness(context, caller, async (tx) => {
    const page = await asApiErrors(() => listOpenUnansweredQuestionsInTransaction(tx, { businessId: caller.businessId, receptionistId: request.receptionistId?.toLowerCase() ?? null, limit, offset, counts: false }));
    const next = offset + page.questions.length;
    const hasMore = page.questions.length > 0 && next < page.openCount;
    return { data: page.questions.map(serializeUnansweredQuestion), next_cursor: hasMore ? encodeQuestionsCursor(next) : null, has_more: hasMore };
  });
}

/** Who an answer is for: everyone unless audience says asked, or chosen with receptionist_ids. */
function answerAudience(input: ApiUnansweredQuestionAnswer): UnansweredAnswerAudience {
  if (input.audience === "asked") {
    if (input.receptionist_ids !== undefined) throw invalidRequest("receptionist_ids goes with audience chosen.", [{ path: "receptionist_ids", message: "Leave it out when audience is asked." }]);
    return { audience: "asked" };
  }
  return audienceChoice({ audience: input.audience, receptionist_ids: input.receptionist_ids }) ?? { audience: "everyone" };
}

/** Answers a question as the Questions page does, and returns the text entry the answer became. */
export async function answerUnansweredQuestionForApi(context: DomainContext, caller: ApiCaller, questionId: string, input: ApiUnansweredQuestionAnswer): Promise<ApiKnowledgeEntry> {
  const audience = answerAudience(input);
  return await inBusiness(context, caller, async (tx) => {
    const answered = await asApiErrors(() => answerUnansweredQuestionInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, questionId: questionId.toLowerCase(), answer: input.answer, audience }));
    await audit(tx, caller, { eventType: "api.unanswered_question.answered", entityType: "unanswered_question", entityId: questionId.toLowerCase(), payload: { knowledgeSnippetId: answered.snippetId, audience: answered.audience } });
    return await requireKnowledgeEntry(tx, caller.businessId, answered.snippetId);
  });
}

export async function dismissUnansweredQuestionForApi(context: DomainContext, caller: ApiCaller, questionId: string): Promise<void> {
  await inBusiness(context, caller, async (tx) => {
    await asApiErrors(() => dismissUnansweredQuestionInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, questionId: questionId.toLowerCase() }));
    await audit(tx, caller, { eventType: "api.unanswered_question.dismissed", entityType: "unanswered_question", entityId: questionId.toLowerCase() });
  });
}

function serializeWebsiteRule(rule: WebsiteRule): ApiWebsiteRule {
  return { id: rule.id, source_id: rule.rootDocumentId, site_url: rule.siteUrl, path_prefix: rule.pathPrefix, receptionist_id: rule.receptionistId, pages: rule.pages, created_at: rule.createdAt.toISOString() };
}

export async function listWebsiteRulesForApi(context: DomainContext, caller: ApiCaller): Promise<ApiWebsiteRule[]> {
  return await inBusiness(context, caller, async (tx) => (await listWebsiteRulesInTransaction(tx, { businessId: caller.businessId })).map(serializeWebsiteRule));
}

/** Adds a rule with the Knowledge page's checks, and gives it the pages already read. */
export async function createWebsiteRuleForApi(context: DomainContext, caller: ApiCaller, input: ApiWebsiteRuleCreate): Promise<ApiWebsiteRule> {
  const pathPrefix = normalizeWebsiteRulePath(input.path_prefix);
  if (!pathPrefix) throw invalidRequest("Enter a path on the site, such as /stores/kitsilano/.", [{ path: "path_prefix", message: "Use a path or an address on the site, without ? or #." }]);
  return await inBusiness(context, caller, async (tx) => {
    const rule = await asApiErrors(() => createWebsiteRuleInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, rule: { rootDocumentId: input.source_id.toLowerCase(), pathPrefix, receptionistId: input.receptionist_id.toLowerCase() } }));
    await audit(tx, caller, { eventType: "api.website_rule.created", entityType: "knowledge_website_rule", entityId: rule.id });
    return serializeWebsiteRule(rule);
  });
}

export async function deleteWebsiteRuleForApi(context: DomainContext, caller: ApiCaller, ruleId: string): Promise<void> {
  await inBusiness(context, caller, async (tx) => {
    if (!await deleteWebsiteRuleInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, ruleId: ruleId.toLowerCase() })) throw notFound("Website rule");
    await audit(tx, caller, { eventType: "api.website_rule.deleted", entityType: "knowledge_website_rule", entityId: ruleId.toLowerCase() });
  });
}

// Businesses, for platform keys

/**
 * The id POST /businesses gives the business made for one platform key and
 * Idempotency-Key, so a retry finds that business instead of making another.
 * A UUIDv8 from SHA-256: other keys can't produce it.
 */
export function platformBusinessId(platformKeyId: string, idempotencyKey: string): string {
  const bytes = createHash("sha256").update(`lobbystack:platform-business:v1:${platformKeyId}:${idempotencyKey}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Creates a business for a platform key. The key's owner owns it until the
 * customer claims it, and every key of the key's partner may act on it. The
 * Idempotency-Key decides the business id, so a retry returns the business it
 * made, and a different body with the same key is idempotency_key_reused.
 * The audit row keeps the request's hash for that check.
 */
export async function createBusinessForApi(
  context: DomainContext,
  input: { key: ResolvedPlatformKey; actingUserId: string; idempotencyKey: string; requestHash: string; body: ApiBusinessCreate },
): Promise<{ business: ApiBusiness; replayed: boolean }> {
  const timezone = ianaTimeZone(input.body.timezone);
  if (!timezone) throw invalidRequest("timezone is not a valid IANA time zone.", [{ path: "timezone", message: "Use an IANA time zone such as America/Toronto." }]);
  const businessId = platformBusinessId(input.key.platformKeyId, input.idempotencyKey);
  const caller: PlatformKeyCaller = { businessId, platformKeyId: input.key.platformKeyId, partnerId: input.key.partnerId, actingUserId: input.actingUserId, actor: "platform_key" };
  const created = async (): Promise<ApiBusiness | null> => await inBusiness(context, caller, async (tx) => {
    const [row] = await tx.select({ payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, businessId), eq(auditLogs.eventType, "api.business.created"))).limit(1);
    if (!row) return null;
    if ((row.payload as { requestHash?: unknown } | null)?.requestHash !== input.requestHash) throw new PublicApiError(422, "idempotency_key_reused", "This Idempotency-Key was used with a different request body.");
    // A business since suspended or unlinked from the partner is gone for this key, as on every other endpoint.
    const [business] = await tx.select({ status: businesses.status }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    const [link] = await tx.select({ businessId: platformPartnerBusinesses.businessId }).from(platformPartnerBusinesses).where(and(eq(platformPartnerBusinesses.businessId, businessId), eq(platformPartnerBusinesses.partnerId, input.key.partnerId))).limit(1);
    if (business?.status !== "active" || !link) throw notFound("Business");
    return await loadBusinessResource(tx, businessId);
  });

  const existing = await created();
  if (existing) return { business: existing, replayed: true };
  try {
    const business = await inBusiness(context, caller, async (tx) => {
      await insertBusinessInTransaction(tx, { businessId, userId: input.actingUserId, name: input.body.name, slug: input.body.slug, timezone, businessType: input.body.business_type ?? "service_company", defaultLocale: input.body.locale, websiteUrl: input.body.website_url });
      await tx.insert(platformPartnerBusinesses).values({ businessId, partnerId: input.key.partnerId, createdByPlatformKeyId: input.key.platformKeyId });
      await audit(tx, caller, { eventType: "api.business.created", entityType: "business", entityId: businessId, payload: { requestHash: input.requestHash } });
      return await loadBusinessResource(tx, businessId);
    });
    if (!business) throw new Error("The new business could not be read back.");
    return { business, replayed: false };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // A retry that ran at the same time created it first.
    const raced = await created();
    if (raced) return { business: raced, replayed: true };
    throw conflict("Another business already uses this slug.");
  }
}

/** The active businesses a partner onboarded, newest first. */
export async function listBusinessesForApi(context: DomainContext, input: { partnerId: string } & PageRequest): Promise<Page<ApiBusinessSummary>> {
  const limit = pageSize(input.limit);
  const cursor = decodeCursor(input.cursor);
  // The links and businesses are tenant-isolated, so a resolver reads one partner's page.
  const summaries = await withBusinessTransaction(context.db, { actorType: "worker" }, async (tx) => {
    const rows = (await tx.execute<{ business_id: string; name: string; timezone: string; default_locale: string; website_url: string | null; onboarding_stage: string; created_at: Date | string }>(sql`select business_id, name, timezone, default_locale, website_url, onboarding_stage, created_at from app.list_platform_partner_businesses(${input.partnerId}, ${cursor?.at.toISOString() ?? null}::timestamptz, ${cursor?.id ?? null}::uuid, ${limit + 1}::int)`)).rows;
    const page: ApiBusinessSummary[] = [];
    // One business at a time: the dashboard's step can depend on a plan read in that business's own scope.
    for (const row of rows) {
      page.push({
        id: row.business_id,
        name: row.name,
        timezone: row.timezone,
        locale: row.default_locale,
        website_url: row.website_url,
        onboarding_stage: await resolveOnboardingStageInTransaction(tx, row.business_id, row.onboarding_stage),
        created_at: new Date(row.created_at).toISOString(),
      });
    }
    return page;
  });
  return toPage(summaries, limit, (summary) => summary, (summary) => ({ at: new Date(summary.created_at), id: summary.id }));
}

export async function listServicesForApi(context: DomainContext, caller: ApiCaller, options: { includeInactive?: boolean | undefined } = {}): Promise<ApiService[]> {
  return await inBusiness(context, caller, async (tx) => await listServiceResources(tx, caller.businessId, options));
}

/**
 * A slug made from a service's name the way the dashboard makes one: its Latin
 * letters and digits joined by hyphens, cut to the column's 120 characters.
 * Empty for a name with no Latin letters or digits.
 */
function serviceSlugFrom(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120).replace(/-+$/, "");
}

function serviceSlugTaken(slug: string): PublicApiError {
  return conflict(`Another service already uses the slug ${slug}.`);
}

async function requireFreeServiceSlug(tx: DatabaseTransaction, businessId: string, slug: string, serviceId?: string): Promise<void> {
  const [taken] = await tx.select({ id: services.id }).from(services).where(and(eq(services.businessId, businessId), eq(services.slug, slug), isNull(services.deletedAt), ...(serviceId ? [ne(services.id, serviceId)] : []))).limit(1);
  if (taken) throw serviceSlugTaken(slug);
}

async function setServiceStaff(tx: DatabaseTransaction, businessId: string, serviceId: string, staffIds: string[]): Promise<boolean> {
  const result = await replaceServiceStaffInTransaction(tx, { businessId, serviceId, staffIds });
  if (result.unknownStaffIds.length) throw invalidRequest("staff_ids lists staff members this business doesn't have.", [{ path: "staff_ids", message: `Unknown staff: ${result.unknownStaffIds.join(", ")}.` }]);
  return result.changed;
}

async function loadService(tx: DatabaseTransaction, businessId: string, serviceId: string): Promise<ApiService> {
  const service = await loadServiceResource(tx, businessId, serviceId);
  if (!service) throw notFound("Service");
  return service;
}

export async function createServiceForApi(context: DomainContext, caller: ApiCaller, input: ApiServiceCreate): Promise<ApiService> {
  const slug = input.slug ?? serviceSlugFrom(input.name);
  if (!slug) throw invalidRequest("Send a slug: this name has no letters or digits to make one from.", [{ path: "slug", message: "Required for this name." }]);
  return await inBusiness(context, caller, async (tx) => {
    await requireFreeServiceSlug(tx, caller.businessId, slug);
    let serviceId: string;
    try {
      serviceId = (await insertServiceInTransaction(tx, { businessId: caller.businessId, name: input.name, slug, durationMinutes: input.duration_minutes, description: input.description, active: input.active })).id;
    } catch (error) {
      // Another request took the slug after the check above.
      if (isUniqueViolation(error)) throw serviceSlugTaken(slug);
      throw error;
    }
    if (input.staff_ids?.length) await setServiceStaff(tx, caller.businessId, serviceId, input.staff_ids);
    await audit(tx, caller, { eventType: "api.service.created", entityType: "service", entityId: serviceId });
    return await loadService(tx, caller.businessId, serviceId);
  });
}

/** Changes the fields sent. Values the service already has change nothing, so an unchanged service isn't written, audited or refreshed. */
export async function updateServiceForApi(context: DomainContext, caller: ApiCaller, serviceId: string, input: ApiServiceUpdate): Promise<ApiService> {
  if (Object.values(input).every((value) => value === undefined)) throw invalidRequest("Send at least one field to update.");
  return await inBusiness(context, caller, async (tx) => {
    // "no key update" still lets bookings that reference the service check their foreign key meanwhile.
    const [current] = await tx.select().from(services).where(and(eq(services.businessId, caller.businessId), eq(services.id, serviceId), isNull(services.deletedAt))).limit(1).for("no key update");
    if (!current) throw notFound("Service");
    const changes = {
      ...(input.name !== undefined && input.name !== current.name ? { name: input.name } : {}),
      ...(input.slug !== undefined && input.slug !== current.slug ? { slug: input.slug } : {}),
      ...(input.description !== undefined && input.description !== current.description ? { description: input.description } : {}),
      ...(input.duration_minutes !== undefined && input.duration_minutes !== current.durationMinutes ? { durationMinutes: input.duration_minutes } : {}),
      ...(input.active !== undefined && input.active !== current.active ? { active: input.active } : {}),
    };
    const fields: string[] = Object.keys(changes).map((field) => (field === "durationMinutes" ? "duration_minutes" : field));
    if (changes.slug !== undefined) await requireFreeServiceSlug(tx, caller.businessId, changes.slug, serviceId);
    if (fields.length) {
      try {
        await updateServiceInTransaction(tx, { businessId: caller.businessId, serviceId, ...changes });
      } catch (error) {
        if (isUniqueViolation(error) && changes.slug !== undefined) throw serviceSlugTaken(changes.slug);
        throw error;
      }
    }
    if (input.staff_ids !== undefined && await setServiceStaff(tx, caller.businessId, serviceId, input.staff_ids)) {
      // A change of staff alone still moves updated_at, so clients that sync by it see it.
      if (!fields.length) await tx.update(services).set({ updatedAt: new Date() }).where(and(eq(services.businessId, caller.businessId), eq(services.id, serviceId)));
      fields.push("staff_ids");
    }
    if (fields.length) await audit(tx, caller, { eventType: "api.service.updated", entityType: "service", entityId: serviceId, payload: { fields } });
    return await loadService(tx, caller.businessId, serviceId);
  });
}

/** Removes a service from the catalog, as deleteService explains. */
export async function deleteServiceForApi(context: DomainContext, caller: ApiCaller, serviceId: string): Promise<void> {
  await inBusiness(context, caller, async (tx) => {
    if (!await deleteServiceInTransaction(tx, { businessId: caller.businessId, serviceId })) throw notFound("Service");
    await audit(tx, caller, { eventType: "api.service.deleted", entityType: "service", entityId: serviceId });
  });
}

export async function listStaffForApi(context: DomainContext, caller: ApiCaller): Promise<ApiStaff[]> {
  return await inBusiness(context, caller, async (tx) => await listStaffResources(tx, caller.businessId));
}

/**
 * A staff_id must name an active staff member of this business who takes the
 * service. Anything else is a 400 rather than a "no availability" 409.
 */
async function assertBookableStaff(tx: DatabaseTransaction, businessId: string, staffId: string, serviceId: string, path = "staff_id"): Promise<void> {
  const member = (await listStaffResources(tx, businessId)).find((row) => row.id === staffId);
  if (!member || !member.active) throw invalidRequest(`${path} is not an active staff member of this business.`, [{ path, message: "Unknown or inactive staff member." }]);
  if (!member.service_ids.includes(serviceId)) throw invalidRequest(`${path} does not take this service.`, [{ path, message: "This staff member isn't assigned to the service." }]);
}

// Calls

export async function listCallsForApi(context: DomainContext, caller: ApiCaller, request: Parameters<typeof listCallResources>[2]): Promise<Page<ApiCall>> {
  return await inBusiness(context, caller, async (tx) => await listCallResources(tx, caller.businessId, request));
}

export async function getCallForApi(context: DomainContext, caller: ApiCaller, callId: string): Promise<ApiCallDetail> {
  return await inBusiness(context, caller, async (tx) => {
    const call = await loadCallDetailResource(tx, caller.businessId, callId);
    if (!call) throw notFound("Call");
    return call;
  });
}

export async function listAiTracesForApi(context: DomainContext, caller: ApiCaller, request: Parameters<typeof listAiTraceResources>[2]): Promise<Page<ApiAiTrace>> {
  return await inBusiness(context, caller, async (tx) => await listAiTraceResources(tx, caller.businessId, request));
}

export async function getAiTraceForApi(context: DomainContext, caller: ApiCaller, traceId: string): Promise<ApiAiTraceDetail> {
  return await inBusiness(context, caller, async (tx) => {
    const trace = await loadAiTraceResource(tx, caller.businessId, traceId);
    if (!trace) throw notFound("AI trace");
    return trace;
  });
}

// Contacts

export async function listContactsForApi(context: DomainContext, caller: ApiCaller, request: Parameters<typeof listContactResources>[2]): Promise<Page<ApiContact>> {
  return await inBusiness(context, caller, async (tx) => await listContactResources(tx, caller.businessId, request));
}

export async function getContactForApi(context: DomainContext, caller: ApiCaller, contactId: string): Promise<ApiContact> {
  return await inBusiness(context, caller, async (tx) => {
    const contact = await loadContactResource(tx, caller.businessId, contactId);
    if (!contact) throw notFound("Contact");
    return contact;
  });
}

export async function createContactForApi(context: DomainContext, caller: ApiCaller, input: ApiContactCreate): Promise<ApiContact> {
  if (input.timezone !== undefined) assertTimeZone(input.timezone, "timezone");
  try {
    return await inBusiness(context, caller, async (tx) => {
      if (input.phone) {
        const [existing] = await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.businessId, caller.businessId), eq(contacts.phone, input.phone))).limit(1);
        if (existing) throw conflict(`A contact with this phone number already exists: ${existing.id}.`);
      }
      const [row] = await tx.insert(contacts).values({
        businessId: caller.businessId,
        name: input.name,
        phone: input.phone,
        email: input.email,
        preferredLocale: input.locale,
        timezone: input.timezone,
      }).returning();
      if (!row) throw new Error("The contact could not be created.");
      await audit(tx, caller, { eventType: "api.contact.created", entityType: "contact", entityId: row.id });
      await emitWebhookEventInTransaction(tx, { businessId: caller.businessId, type: "contact.created", resourceId: row.id });
      return serializeContact(row, null);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict("A contact with this phone number already exists.");
    throw error;
  }
}

export async function updateContactForApi(context: DomainContext, caller: ApiCaller, contactId: string, input: ApiContactUpdate): Promise<ApiContact> {
  if (input.timezone) assertTimeZone(input.timezone, "timezone");
  const patch = {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.phone !== undefined ? { phone: input.phone } : {}),
    ...(input.email !== undefined ? { email: input.email } : {}),
    ...(input.locale !== undefined ? { preferredLocale: input.locale } : {}),
    ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
  };
  if (!Object.keys(patch).length) throw invalidRequest("Send at least one field to update.");
  try {
    return await inBusiness(context, caller, async (tx) => {
      const [row] = await tx.update(contacts).set({ ...patch, updatedAt: new Date() }).where(and(eq(contacts.businessId, caller.businessId), eq(contacts.id, contactId))).returning({ id: contacts.id });
      if (!row) throw notFound("Contact");
      await audit(tx, caller, { eventType: "api.contact.updated", entityType: "contact", entityId: row.id, payload: { fields: Object.keys(patch) } });
      const contact = await loadContactResource(tx, caller.businessId, row.id);
      if (!contact) throw notFound("Contact");
      return contact;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict("Another contact already has this phone number.");
    throw error;
  }
}

// Keypad PINs. Only a slow hash of each PIN is kept, so these hash before
// their write transaction, which then holds the contacts so none is deleted
// before its PIN is saved.

/** Lowercased contact ids, refusing one sent twice. */
function distinctContactIds(contactIds: readonly string[], path: (index: number) => string): string[] {
  const lowered = contactIds.map((contactId) => contactId.toLowerCase());
  const repeated = lowered.flatMap((contactId, index) => (lowered.indexOf(contactId) < index ? [{ path: path(index), message: "This contact is already in the list." }] : []));
  if (repeated.length) throw invalidRequest("Send each contact once.", repeated);
  return lowered;
}

/** Refuses ids the business has no contact for. With lock, holds the contacts until the transaction ends. */
async function requireContacts(tx: DatabaseTransaction, businessId: string, contactIds: readonly string[], path: (index: number) => string, lock: boolean): Promise<void> {
  const query = tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.businessId, businessId), inArray(contacts.id, [...contactIds])));
  const found = new Set((lock ? await query.for("key share") : await query).map((row) => row.id));
  const unknown = contactIds.flatMap((contactId, index) => (found.has(contactId) ? [] : [{ path: path(index), message: "Unknown contact." }]));
  if (unknown.length) throw invalidRequest("Some contacts aren't this business's.", unknown);
}

/** Contacts a request without contact_ids gives a PIN: the ones that can call in by phone and have none. */
function lacksPasscode(tx: DatabaseTransaction, businessId: string) {
  return and(eq(contacts.businessId, businessId), isNotNull(contacts.phone), notExists(tx.select({ contactId: contactPasscodes.contactId }).from(contactPasscodes).where(eq(contactPasscodes.contactId, contacts.id))));
}

async function auditContacts(tx: DatabaseTransaction, caller: ApiCaller, eventType: string, contactIds: readonly string[]): Promise<void> {
  if (!contactIds.length) return;
  const { actorUserId, payload } = callerAudit(caller);
  await tx.insert(auditLogs).values(contactIds.map((contactId) => ({ businessId: caller.businessId, eventType, entityType: "contact", entityId: contactId, ...(actorUserId ? { actorUserId } : {}), payload })));
}

/**
 * Sets contacts' PINs, or removes them where the PIN is null: all of them, or
 * none when a contact isn't the business's. A new PIN also unlocks a locked
 * one. Only owners and admins set PINs in the dashboard, so a per-business key
 * whose creator no longer is one is refused.
 */
export async function setContactPasscodesForApi(context: DomainContext, caller: ApiCaller, input: ApiContactPasscodesUpdate): Promise<ApiContact[]> {
  const path = (index: number) => `passcodes.${index}.contact_id`;
  const contactIds = distinctContactIds(input.passcodes.map((entry) => entry.contact_id), path);
  const weak = input.passcodes.flatMap((entry, index) => (entry.passcode === null || (isContactPasscode(entry.passcode) && !isGuessableContactPasscode(entry.passcode)) ? [] : [{ path: `passcodes.${index}.passcode`, message: `Use ${CONTACT_PASSCODE_MIN_LENGTH} to ${CONTACT_PASSCODE_MAX_LENGTH} digits that aren't easy to guess.` }]));
  if (weak.length) throw invalidRequest("Some PINs can't be used.", weak);
  await resolveActingUserId(context, caller);
  await inBusiness(context, caller, async (tx) => await requireContacts(tx, caller.businessId, contactIds, path, false));
  const toSet = input.passcodes.flatMap((entry, index) => (entry.passcode === null ? [] : [{ contactId: contactIds[index]!, passcode: entry.passcode }]));
  const toRemove = input.passcodes.flatMap((entry, index) => (entry.passcode === null ? [contactIds[index]!] : []));
  const hashes = await hashContactPasscodes(toSet);
  return await inBusiness(context, caller, async (tx) => {
    await requireContacts(tx, caller.businessId, contactIds, path, true);
    const saved = await saveContactPasscodesInTransaction(tx, { businessId: caller.businessId, hashes: toSet.map((entry, index) => ({ contactId: entry.contactId, passcodeHash: hashes[index]! })), replace: true, now: new Date() });
    const removed = await removeContactPasscodesInTransaction(tx, { businessId: caller.businessId, contactIds: toRemove });
    await auditContacts(tx, caller, "api.contact.passcode_set", saved);
    await auditContacts(tx, caller, "api.contact.passcode_removed", removed);
    return await loadContactResources(tx, caller.businessId, contactIds);
  });
}

/**
 * Gives contacts a random PIN and returns each PIN this once. contact_ids
 * names the contacts, replacing PINs they have. Without it, contacts that can
 * call in and have no PIN get one, oldest first,
 * CONTACT_PASSCODES_MAX_PER_REQUEST at a time, and remaining counts the rest.
 * Only owners and admins set PINs, as for setContactPasscodesForApi.
 */
export async function generateContactPasscodesForApi(context: DomainContext, caller: ApiCaller, input: ApiContactPasscodesGenerate): Promise<ApiGeneratedContactPasscodes> {
  const path = (index: number) => `contact_ids.${index}`;
  const named = input.contact_ids ? distinctContactIds(input.contact_ids, path) : undefined;
  const length = input.length ?? CONTACT_PASSCODE_DEFAULT_LENGTH;
  await resolveActingUserId(context, caller);
  const contactIds = await inBusiness(context, caller, async (tx) => {
    if (!named) return (await tx.select({ id: contacts.id }).from(contacts).where(lacksPasscode(tx, caller.businessId)).orderBy(asc(contacts.createdAt), asc(contacts.id)).limit(CONTACT_PASSCODES_MAX_PER_REQUEST)).map((row) => row.id);
    await requireContacts(tx, caller.businessId, named, path, false);
    return named;
  });
  const passcodes = contactIds.map((contactId) => ({ contactId, passcode: randomContactPasscode(length) }));
  const hashes = await hashContactPasscodes(passcodes);
  const generated = passcodes.map((entry, index) => ({ ...entry, passcodeHash: hashes[index]! }));
  return await inBusiness(context, caller, async (tx) => {
    let present = generated;
    if (named) {
      await requireContacts(tx, caller.businessId, named, path, true);
    } else if (contactIds.length) {
      // A contact deleted since it was picked is left out.
      const kept = new Set((await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.businessId, caller.businessId), inArray(contacts.id, contactIds))).for("key share")).map((row) => row.id));
      present = generated.filter((entry) => kept.has(entry.contactId));
    }
    // Without contact_ids, a contact given a PIN meanwhile keeps that one.
    const saved = new Set(await saveContactPasscodesInTransaction(tx, { businessId: caller.businessId, hashes: present, replace: Boolean(named), now: new Date() }));
    const given = present.filter((entry) => saved.has(entry.contactId));
    await auditContacts(tx, caller, "api.contact.passcode_generated", given.map((entry) => entry.contactId));
    const newPasscodes = new Map(given.map((entry) => [entry.contactId, entry.passcode]));
    const updated = await loadContactResources(tx, caller.businessId, given.map((entry) => entry.contactId));
    const [remaining] = await tx.select({ count: count() }).from(contacts).where(lacksPasscode(tx, caller.businessId));
    return { contacts: updated.map((contact) => ({ ...contact, new_passcode: newPasscodes.get(contact.id)! })), remaining: Number(remaining?.count ?? 0) };
  });
}

// Appointments

export async function listAppointmentsForApi(context: DomainContext, caller: ApiCaller, request: Parameters<typeof listAppointmentResources>[2]): Promise<Page<ApiAppointment>> {
  return await inBusiness(context, caller, async (tx) => await listAppointmentResources(tx, caller.businessId, request));
}

export async function getAppointmentForApi(context: DomainContext, caller: ApiCaller, appointmentId: string): Promise<ApiAppointment> {
  return await inBusiness(context, caller, async (tx) => {
    const appointment = await loadAppointmentResource(tx, caller.businessId, appointmentId);
    if (!appointment) throw notFound("Appointment");
    return appointment;
  });
}

async function bookingContext(tx: DatabaseTransaction, businessId: string) {
  const [business] = await tx.select({ timezone: businesses.timezone }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!business) throw notFound("Business");
  // The API books as the default receptionist does.
  const [profile] = await tx.select({ bookingMode: receptionistProfiles.bookingMode }).from(receptionistProfiles).where(and(eq(receptionistProfiles.businessId, businessId), eq(receptionistProfiles.isDefault, true))).limit(1);
  return { timezone: business.timezone, bookingMode: normalizeBookingMode(profile?.bookingMode) };
}

/** The API books under the same rule the receptionist does: only in instant booking mode. */
function assertInstantBooking(bookingMode: "instant" | "request" | "off"): void {
  if (bookingMode === "off") throw new PublicApiError(409, "booking_disabled", "Booking is turned off for this business.");
  if (bookingMode === "request") throw new PublicApiError(409, "booking_requires_confirmation", "This business takes appointment requests that the team confirms. It does not accept direct bookings.");
}

function bookingError(error: unknown): never {
  if (error instanceof PublicApiError) throw error;
  const reason = bookingFailureReason(error);
  if (unavailableReasonOf(error) === "no_hours") throw new PublicApiError(409, "slot_unavailable", "The business has no opening hours, so no time is available. Set hours with PATCH /business first.");
  if (unavailableReasonOf(error) || reason === "no_staff_available") throw new PublicApiError(409, "slot_unavailable", "That time is not available. Pick another time from GET /availability.");
  if (reason === "service_unavailable") throw invalidRequest("service_id is not an active service.", [{ path: "service_id", message: "Not an active service." }]);
  if (reason === "invalid_request") throw invalidRequest(error instanceof Error ? error.message : "The request is invalid.");
  throw error;
}

export async function getAvailabilityForApi(context: DomainContext, caller: ApiCaller, input: { serviceId: string; startDate: string; endDate?: string | undefined; staffId?: string | undefined }): Promise<ApiAvailabilitySlot[]> {
  const loaded = await inBusiness(context, caller, async (tx) => {
    const [service] = await tx.select({ id: services.id, durationMinutes: services.durationMinutes }).from(services).where(and(eq(services.businessId, caller.businessId), eq(services.id, input.serviceId), eq(services.active, true))).limit(1);
    if (!service) throw invalidRequest("service_id is not an active service.", [{ path: "service_id", message: "Not an active service." }]);
    const { timezone } = await bookingContext(tx, caller.businessId);
    const hours = await tx.select({ dayOfWeek: businessHours.dayOfWeek, openMinutes: businessHours.openMinutes, closeMinutes: businessHours.closeMinutes }).from(businessHours).where(eq(businessHours.businessId, caller.businessId));
    if (input.staffId) await assertBookableStaff(tx, caller.businessId, input.staffId, service.id);
    return { service, timezone, hours };
  });
  const start = DateTime.fromISO(input.startDate, { zone: loaded.timezone });
  const end = DateTime.fromISO(input.endDate ?? input.startDate, { zone: loaded.timezone });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) || !start.isValid) throw invalidRequest("start_date must be a date as YYYY-MM-DD.", [{ path: "start_date", message: "Use YYYY-MM-DD." }]);
  if ((input.endDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(input.endDate)) || !end.isValid) throw invalidRequest("end_date must be a date as YYYY-MM-DD.", [{ path: "end_date", message: "Use YYYY-MM-DD." }]);
  const days = Math.round(end.diff(start, "days").days) + 1;
  if (days < 1) throw invalidRequest("end_date must be on or after start_date.");
  if (days > PUBLIC_API_AVAILABILITY_MAX_DAYS) throw invalidRequest(`The date range can span up to ${PUBLIC_API_AVAILABILITY_MAX_DAYS} days.`);
  const candidates = Array.from({ length: days }, (_, index) => start.plus({ days: index }).toISODate()!).flatMap((date) => candidateStartTimes({ date, timezone: loaded.timezone, hours: loaded.hours, durationMinutes: loaded.service.durationMinutes })).sort();
  const open: string[] = [];
  // Same check the receptionist uses for each opening, a few at a time.
  for (let index = 0; index < candidates.length; index += 6) {
    const batch = candidates.slice(index, index + 6);
    const results = await Promise.all(batch.map(async (startsAt) => (await findAvailability(context, { businessId: caller.businessId, serviceId: loaded.service.id, startsAt, timezone: loaded.timezone, ...(input.staffId ? { staffIds: [input.staffId] } : {}) })).length > 0));
    batch.forEach((startsAt, position) => { if (results[position]) open.push(startsAt); });
  }
  return open.map((startsAt) => ({ starts_at: new Date(startsAt).toISOString(), ends_at: new Date(new Date(startsAt).getTime() + loaded.service.durationMinutes * 60_000).toISOString() }));
}

export async function createAppointmentForApi(context: DomainContext, caller: ApiCaller, input: ApiAppointmentCreate): Promise<ApiAppointment> {
  const startsAt = new Date(input.starts_at);
  if (startsAt.getTime() <= Date.now()) throw invalidRequest("starts_at must be in the future.", [{ path: "starts_at", message: "Must be in the future." }]);
  const prepared = await inBusiness(context, caller, async (tx) => {
    const { timezone, bookingMode } = await bookingContext(tx, caller.businessId);
    assertInstantBooking(bookingMode);
    let contactPhone = input.contact_phone;
    if (input.contact_id) {
      const [contact] = await tx.select({ phone: contacts.phone }).from(contacts).where(and(eq(contacts.businessId, caller.businessId), eq(contacts.id, input.contact_id))).limit(1);
      if (!contact) throw invalidRequest("contact_id does not match a contact.", [{ path: "contact_id", message: "Unknown contact." }]);
      if (!contact.phone) throw invalidRequest("That contact has no phone number. Send contact_phone instead.", [{ path: "contact_id", message: "Contact has no phone number." }]);
      if (contactPhone && contactPhone !== contact.phone) throw invalidRequest("contact_phone does not match the contact's phone number.");
      contactPhone = contact.phone;
    }
    if (input.staff_id) await assertBookableStaff(tx, caller.businessId, input.staff_id, input.service_id);
    // The shared number's toll-free verification covers consent the receptionist
    // collects on a call, not consent a business asserts through the API or MCP.
    // A business that texts from the shared number (cloud, without a number of
    // its own) can't opt customers in here.
    const consentCounts = !isSharedSmsSender(await resolveSmsSender(tx, caller.businessId));
    return { timezone, contactPhone: contactPhone!, consentCounts };
  });
  let appointmentId: string;
  try {
    ({ appointmentId } = await bookAppointment(context, {
      businessId: caller.businessId,
      serviceId: input.service_id,
      startsAt: startsAt.toISOString(),
      timezone: prepared.timezone,
      contactPhone: prepared.contactPhone,
      sourceChannel: "api",
      apiAudit: callerAudit(caller),
      ...(input.contact_name ? { contactName: input.contact_name } : {}),
      ...(input.staff_id ? { preferredStaffId: input.staff_id } : {}),
      ...(input.sms_consent && prepared.consentCounts ? { smsConsent: "agreed" as const } : {}),
    }));
  } catch (error) {
    bookingError(error);
  }
  return await getAppointmentForApi(context, caller, appointmentId);
}

export async function cancelAppointmentForApi(context: DomainContext, caller: ApiCaller, appointmentId: string): Promise<ApiAppointment> {
  return await inBusiness(context, caller, async (tx) => {
    const result = await cancelAppointmentInTransaction(tx, { businessId: caller.businessId, appointmentId, change: apiChange(caller) });
    if (result === "missing") throw notFound("Appointment");
    const appointment = await loadAppointmentResource(tx, caller.businessId, appointmentId);
    if (!appointment) throw notFound("Appointment");
    return appointment;
  });
}

export async function rescheduleAppointmentForApi(context: DomainContext, caller: ApiCaller, appointmentId: string, input: { starts_at: string; staff_id?: string | undefined }): Promise<ApiAppointment> {
  const startsAt = new Date(input.starts_at);
  if (startsAt.getTime() <= Date.now()) throw invalidRequest("starts_at must be in the future.", [{ path: "starts_at", message: "Must be in the future." }]);
  try {
    return await inBusiness(context, caller, async (tx) => {
      const { bookingMode } = await bookingContext(tx, caller.businessId);
      assertInstantBooking(bookingMode);
      const [existing] = await tx.select({ status: appointments.status, serviceId: appointments.serviceId, staffId: appointments.staffId }).from(appointments).where(and(eq(appointments.businessId, caller.businessId), eq(appointments.id, appointmentId))).limit(1);
      if (!existing) throw notFound("Appointment");
      if (existing.status === "canceled") throw conflict("A cancelled appointment cannot be rescheduled.");
      if (input.staff_id) await assertBookableStaff(tx, caller.businessId, input.staff_id, existing.serviceId);
      if (input.staff_id && input.staff_id !== existing.staffId) {
        // Calendar sync updates the event on the staff member's own calendar. Moving
        // between staff with their own calendars would leave the old event behind.
        const [ownCalendar] = await tx.select({ id: calendarConnections.id }).from(calendarConnections).where(and(eq(calendarConnections.businessId, caller.businessId), ne(calendarConnections.status, "disconnected"), inArray(calendarConnections.staffId, [existing.staffId, input.staff_id]))).limit(1);
        if (ownCalendar) throw conflict("This appointment can't move to another staff member because one of them has their own connected calendar. Cancel it and book a new one instead.");
      }
      const moved = await rescheduleAppointmentInTransaction(tx, { businessId: caller.businessId, appointmentId, startsAt: startsAt.toISOString(), change: apiChange(caller), ...(input.staff_id ? { staffId: input.staff_id } : {}) });
      if (!moved) throw notFound("Appointment");
      const appointment = await loadAppointmentResource(tx, caller.businessId, appointmentId);
      if (!appointment) throw notFound("Appointment");
      return appointment;
    });
  } catch (error) {
    bookingError(error);
  }
}

// Messages and knowledge

export async function listMessagesForApi(context: DomainContext, caller: ApiCaller, request: Parameters<typeof listMessageResources>[2]): Promise<Page<ApiMessage>> {
  return await inBusiness(context, caller, async (tx) => await listMessageResources(tx, caller.businessId, request));
}

/**
 * Who an entry or source is for, from audience and receptionist_ids, as the
 * Knowledge page sets it; undefined when neither is sent. receptionist_ids
 * goes with chosen, and chosen needs at least one.
 */
function audienceChoice(input: { audience?: "everyone" | "chosen" | undefined; receptionist_ids?: string[] | undefined }): KnowledgeAudienceChoice | undefined {
  if (input.audience === undefined) {
    if (input.receptionist_ids !== undefined) throw invalidRequest("Send audience chosen with receptionist_ids.", [{ path: "audience", message: "chosen makes it for the receptionists in receptionist_ids." }]);
    return undefined;
  }
  if (input.audience === "everyone") {
    if (input.receptionist_ids !== undefined) throw invalidRequest("receptionist_ids goes with audience chosen.", [{ path: "receptionist_ids", message: "Leave it out when audience is everyone." }]);
    return { audience: "everyone" };
  }
  if (!input.receptionist_ids?.length) throw invalidRequest("Choose at least one receptionist.", [{ path: "receptionist_ids", message: "Name the receptionists, from GET /receptionists." }]);
  return { audience: "chosen", receptionistIds: [...new Set(input.receptionist_ids.map((receptionistId) => receptionistId.toLowerCase()))] };
}

/**
 * Whether an article is already for exactly who choice names: the same
 * receptionists, whether someone chose them or a website rule did, since GET
 * shows them alike, so sending back what GET returned changes nothing.
 * POST /knowledge/audience with replace makes a rule's choice someone's own.
 */
async function hasAudience(tx: DatabaseTransaction, businessId: string, article: { kind: KnowledgeArticleKind; id: string; audience: string }, choice: KnowledgeAudienceChoice): Promise<boolean> {
  if (choice.audience === "everyone") return article.audience !== "chosen";
  if (article.audience !== "chosen") return false;
  const links = article.kind === "snippet"
    ? await tx.select({ receptionistId: knowledgeSnippetReceptionists.receptionistId }).from(knowledgeSnippetReceptionists).where(and(eq(knowledgeSnippetReceptionists.businessId, businessId), eq(knowledgeSnippetReceptionists.snippetId, article.id)))
    : await tx.select({ receptionistId: knowledgeDocumentReceptionists.receptionistId }).from(knowledgeDocumentReceptionists).where(and(eq(knowledgeDocumentReceptionists.businessId, businessId), eq(knowledgeDocumentReceptionists.documentId, article.id)));
  const wanted = new Set(choice.receptionistIds);
  return links.length === wanted.size && links.every((link) => wanted.has(link.receptionistId));
}

/** Sets who an article is for with the Knowledge page's rules: an unknown receptionist is a 404, an archived one a 409. */
async function setAudience(tx: DatabaseTransaction, caller: ApiCaller, kind: KnowledgeArticleKind, articleId: string, choice: KnowledgeAudienceChoice): Promise<void> {
  await asApiErrors(() => setKnowledgeArticleAudienceInTransaction(tx, { businessId: caller.businessId, actorUserId: callerAudit(caller).actorUserId, kind, articleId, choice }));
}

async function requireKnowledgeEntry(tx: DatabaseTransaction, businessId: string, entryId: string): Promise<ApiKnowledgeEntry> {
  const entry = await loadKnowledgeEntryResource(tx, businessId, entryId);
  if (!entry) throw notFound("Knowledge entry");
  return entry;
}

export async function createKnowledgeEntryForApi(context: DomainContext, caller: ApiCaller, input: ApiKnowledgeEntryCreate): Promise<ApiKnowledgeEntry> {
  const choice = audienceChoice(input);
  return await inBusiness(context, caller, async (tx) => {
    const snippet = await createKnowledgeSnippetInTransaction(tx, input.type === "faq"
      ? { businessId: caller.businessId, title: input.question, content: input.answer, tags: [FAQ_TAG] }
      : { businessId: caller.businessId, title: input.title, content: input.content });
    if (choice?.audience === "chosen") await setAudience(tx, caller, "snippet", snippet.id, choice);
    await audit(tx, caller, { eventType: "api.knowledge.created", entityType: "knowledge_snippet", entityId: snippet.id, payload: { type: input.type, ...(choice?.audience === "chosen" ? { audience: "chosen" } : {}) } });
    return await requireKnowledgeEntry(tx, caller.businessId, snippet.id);
  });
}

export async function listKnowledgeEntriesForApi(context: DomainContext, caller: ApiCaller, request: PageRequest & { type?: "text" | "faq" | undefined }): Promise<Page<ApiKnowledgeEntry>> {
  return await inBusiness(context, caller, async (tx) => await listKnowledgeEntryResources(tx, caller.businessId, request));
}

export async function getKnowledgeEntryForApi(context: DomainContext, caller: ApiCaller, entryId: string): Promise<ApiKnowledgeEntry> {
  return await inBusiness(context, caller, async (tx) => {
    const entry = await loadKnowledgeEntryResource(tx, caller.businessId, entryId);
    if (!entry) throw notFound("Knowledge entry");
    return entry;
  });
}

/**
 * Changes the fields sent. Values the entry already has change nothing, so an
 * unchanged entry isn't written, audited or refreshed. The labels sent replace
 * the entry's own, and an FAQ keeps the tag that makes it an FAQ.
 */
export async function updateKnowledgeEntryForApi(context: DomainContext, caller: ApiCaller, entryId: string, input: ApiKnowledgeEntryUpdate): Promise<ApiKnowledgeEntry> {
  if (Object.values(input).every((value) => value === undefined)) throw invalidRequest("Send at least one field to update.");
  const choice = audienceChoice(input);
  return await inBusiness(context, caller, async (tx) => {
    const [current] = await tx.select().from(knowledgeSnippets).where(and(eq(knowledgeSnippets.businessId, caller.businessId), eq(knowledgeSnippets.id, entryId))).limit(1).for("update");
    if (!current) throw notFound("Knowledge entry");
    const tags = input.tags === undefined ? undefined : [...new Set([...(current.tags.includes(FAQ_TAG) ? [FAQ_TAG] : []), ...input.tags.filter((tag) => tag !== FAQ_TAG)])];
    const changes = {
      ...(input.title !== undefined && input.title !== current.title ? { title: input.title } : {}),
      ...(input.content !== undefined && input.content !== current.content ? { content: input.content } : {}),
      ...(tags !== undefined && JSON.stringify(tags) !== JSON.stringify(current.tags) ? { tags } : {}),
      ...(input.priority !== undefined && input.priority !== current.priority ? { priority: input.priority } : {}),
      ...(input.active !== undefined && input.active !== current.active ? { active: input.active } : {}),
    };
    const audienceChanged = choice !== undefined && !await hasAudience(tx, caller.businessId, { kind: "snippet", id: current.id, audience: current.audience }, choice);
    if (!Object.keys(changes).length && !audienceChanged) return await requireKnowledgeEntry(tx, caller.businessId, current.id);
    if (Object.keys(changes).length && !await updateKnowledgeSnippetInTransaction(tx, { businessId: caller.businessId, snippetId: current.id, ...changes })) throw notFound("Knowledge entry");
    if (audienceChanged) await setAudience(tx, caller, "snippet", current.id, choice);
    await audit(tx, caller, { eventType: "api.knowledge.updated", entityType: "knowledge_snippet", entityId: current.id, payload: { fields: [...Object.keys(changes), ...(audienceChanged ? ["audience"] : [])] } });
    return await requireKnowledgeEntry(tx, caller.businessId, current.id);
  });
}

export async function deleteKnowledgeEntryForApi(context: DomainContext, caller: ApiCaller, entryId: string): Promise<void> {
  await inBusiness(context, caller, async (tx) => {
    if (!await deleteKnowledgeSnippetInTransaction(tx, { businessId: caller.businessId, snippetId: entryId })) throw notFound("Knowledge entry");
    await audit(tx, caller, { eventType: "api.knowledge.deleted", entityType: "knowledge_snippet", entityId: entryId });
  });
}

// Knowledge sources: websites, the pages their crawls read, and uploaded files.

/**
 * Gives a domain error that carries an HTTP status its v1 code. The
 * dashboard's domain functions throw these; the API answers with them.
 */
export function apiErrorFromDomain(error: unknown, what: string): unknown {
  if (error instanceof PublicApiError || typeof error !== "object" || error === null) return error;
  if (error instanceof KnowledgeStorageLimitError) return new PublicApiError(409, "plan_limit_reached", error.message);
  const { status, code } = error as { status?: unknown; code?: unknown };
  const message = error instanceof Error ? error.message : "The request is invalid.";
  if (code === "website_url_invalid") return invalidRequest(message, [{ path: "url", message }]);
  if (status === 404) return notFound(what);
  if (status === 409) return conflict(message);
  if (status === 400 || status === 422) return invalidRequest(message);
  return error;
}

type KnowledgeSourceState = { id: string; sourceType: string; status: string; jobId: string | null; pageLimit: number | null };

function selectKnowledgeSource(tx: DatabaseTransaction, businessId: string) {
  return tx
    .select({ id: knowledgeDocuments.id, sourceType: knowledgeDocuments.sourceType, status: knowledgeDocuments.status, jobId: websiteIngestionJobs.id, pageLimit: websiteIngestionJobs.pageLimit })
    .from(knowledgeDocuments)
    .leftJoin(websiteIngestionJobs, and(eq(websiteIngestionJobs.rootDocumentId, knowledgeDocuments.id), eq(websiteIngestionJobs.businessId, businessId)));
}

/**
 * A source that can be read again: a website the API or dashboard added (the
 * root of its crawl) or an uploaded file. A page a crawl read is a source too,
 * but crawling one on its own would fight its website's crawl, so it is refused.
 */
async function requireKnowledgeSource(tx: DatabaseTransaction, businessId: string, documentId: string): Promise<KnowledgeSourceState> {
  const [source] = await selectKnowledgeSource(tx, businessId).where(and(eq(knowledgeDocuments.businessId, businessId), eq(knowledgeDocuments.id, documentId))).limit(1);
  if (!source) throw notFound("Knowledge source");
  if (knowledgeSourceType(source) === "page") throw invalidRequest("This page has no crawl of its own. Act on the website that read it, or delete the page and add its address as a website.");
  return source;
}

async function changeKnowledgeSource(context: DomainContext, caller: ApiCaller, documentId: string, change: { eventType: string; run: (tx: DatabaseTransaction, source: KnowledgeSourceState) => Promise<unknown> }): Promise<ApiKnowledgeSource> {
  return await inBusiness(context, caller, async (tx) => {
    const source = await requireKnowledgeSource(tx, caller.businessId, documentId);
    try {
      await change.run(tx, source);
    } catch (error) {
      throw apiErrorFromDomain(error, "Knowledge source");
    }
    await audit(tx, caller, { eventType: change.eventType, entityType: "knowledge_document", entityId: documentId });
    const loaded = await loadKnowledgeSourceResource(tx, caller.businessId, documentId);
    if (!loaded) throw notFound("Knowledge source");
    return loaded;
  });
}

/**
 * Starts reading a website with a sample crawl. A site that is already a source
 * returns that source, read again at its own page limit if its last crawl failed
 * or was cancelled. A page an earlier crawl read is not a new source.
 */
export async function createKnowledgeSourceForApi(context: DomainContext, caller: ApiCaller, input: ApiKnowledgeSourceCreate): Promise<ApiKnowledgeSource> {
  return await inBusiness(context, caller, async (tx) => {
    let url: string;
    try {
      url = normalizeWebsiteSourceUrl(input.url);
    } catch (error) {
      throw apiErrorFromDomain(error, "Knowledge source");
    }
    const [existing] = await selectKnowledgeSource(tx, caller.businessId).where(and(eq(knowledgeDocuments.businessId, caller.businessId), eq(knowledgeDocuments.sourceUrl, url))).limit(1);
    if (existing && !existing.jobId) throw conflict(`This address is already source ${existing.id}, a page with no crawl of its own. Delete that source, then add the address again.`);
    let documentId: string;
    if (existing) {
      documentId = existing.id;
      if (["cancelled", "error"].includes(existing.status)) {
        await retryKnowledgeDocumentInTransaction(tx, { businessId: caller.businessId, documentId, crawlLimit: existing.pageLimit ?? ONBOARDING_CRAWL_PAGE_LIMIT });
        await audit(tx, caller, { eventType: "api.knowledge_source.retried", entityType: "knowledge_document", entityId: documentId });
      }
    } else {
      documentId = await createKnowledgeDocumentInTransaction(tx, { businessId: caller.businessId, title: url, sourceType: "website", sourceUrl: url, sample: true });
      await audit(tx, caller, { eventType: "api.knowledge_source.created", entityType: "knowledge_document", entityId: documentId, payload: { type: "website" } });
    }
    const source = await loadKnowledgeSourceResource(tx, caller.businessId, documentId);
    if (!source) throw new Error("The knowledge source could not be read back.");
    return source;
  });
}

export async function expandKnowledgeSourceForApi(context: DomainContext, caller: ApiCaller, documentId: string): Promise<ApiKnowledgeSource> {
  return await changeKnowledgeSource(context, caller, documentId, { eventType: "api.knowledge_source.expanded", run: async (tx) => await expandWebsiteCrawlInTransaction(tx, { businessId: caller.businessId, documentId }) });
}

/** Reads a source again at the page limit it last crawled with, so a sample stays a sample. Refused while it is still being read. */
export async function retryKnowledgeSourceForApi(context: DomainContext, caller: ApiCaller, documentId: string): Promise<ApiKnowledgeSource> {
  return await changeKnowledgeSource(context, caller, documentId, {
    eventType: "api.knowledge_source.retried",
    run: async (tx, source) => {
      if (source.status === "processing") throw conflict("This source is still being read. Cancel it first, or wait for it to finish.");
      await retryKnowledgeDocumentInTransaction(tx, { businessId: caller.businessId, documentId, crawlLimit: source.pageLimit ?? undefined });
    },
  });
}

export async function cancelKnowledgeSourceForApi(context: DomainContext, caller: ApiCaller, documentId: string): Promise<ApiKnowledgeSource> {
  return await changeKnowledgeSource(context, caller, documentId, { eventType: "api.knowledge_source.cancelled", run: async (tx) => await cancelKnowledgeDocumentInTransaction(tx, { businessId: caller.businessId, documentId }) });
}

export async function listKnowledgeSourcesForApi(context: DomainContext, caller: ApiCaller, request: PageRequest & { type?: ApiKnowledgeSource["type"] | undefined; status?: ApiKnowledgeSource["status"] | undefined }): Promise<Page<ApiKnowledgeSource>> {
  return await inBusiness(context, caller, async (tx) => await listKnowledgeSourceResources(tx, caller.businessId, request));
}

export async function getKnowledgeSourceForApi(context: DomainContext, caller: ApiCaller, documentId: string): Promise<ApiKnowledgeSource> {
  return await inBusiness(context, caller, async (tx) => {
    const source = await loadKnowledgeSourceResource(tx, caller.businessId, documentId);
    if (!source) throw notFound("Knowledge source");
    return source;
  });
}

/** Turns a website, page or file off or back on, or changes who it's for. Values it already has change nothing. */
export async function updateKnowledgeSourceForApi(context: DomainContext, caller: ApiCaller, documentId: string, input: ApiKnowledgeSourceUpdate): Promise<ApiKnowledgeSource> {
  if (Object.values(input).every((value) => value === undefined)) throw invalidRequest("Send at least one field to update.");
  const choice = audienceChoice(input);
  return await inBusiness(context, caller, async (tx) => {
    const [current] = await tx.select({ id: knowledgeDocuments.id, active: knowledgeDocuments.active, audience: knowledgeDocuments.audience }).from(knowledgeDocuments).where(and(eq(knowledgeDocuments.businessId, caller.businessId), eq(knowledgeDocuments.id, documentId))).limit(1).for("update");
    if (!current) throw notFound("Knowledge source");
    const activeChanged = input.active !== undefined && current.active !== input.active;
    if (activeChanged) await setKnowledgeDocumentActiveInTransaction(tx, { businessId: caller.businessId, documentId: current.id, active: input.active! });
    const audienceChanged = choice !== undefined && !await hasAudience(tx, caller.businessId, { kind: "document", id: current.id, audience: current.audience }, choice);
    if (audienceChanged) await setAudience(tx, caller, "document", current.id, choice);
    if (activeChanged || audienceChanged) {
      await audit(tx, caller, { eventType: "api.knowledge_source.updated", entityType: "knowledge_document", entityId: current.id, payload: { fields: [...(activeChanged ? ["active"] : []), ...(audienceChanged ? ["audience"] : [])], ...(activeChanged ? { active: input.active } : {}) } });
    }
    const source = await loadKnowledgeSourceResource(tx, caller.businessId, documentId);
    if (!source) throw notFound("Knowledge source");
    return source;
  });
}

/** Deletes a website, page or file and its indexed text. A website's crawl stops; the pages it read stay. */
export async function deleteKnowledgeSourceForApi(context: DomainContext, caller: ApiCaller, documentId: string): Promise<void> {
  await inBusiness(context, caller, async (tx) => {
    if (!await deleteKnowledgeDocumentInTransaction(tx, { businessId: caller.businessId, documentId })) throw notFound("Knowledge source");
    await audit(tx, caller, { eventType: "api.knowledge_source.deleted", entityType: "knowledge_document", entityId: documentId });
  });
}

// File uploads: reserve, PUT the bytes to storage, then complete.

/** Reserves a document upload and returns the signed URL to PUT its bytes to. */
export async function createKnowledgeUploadForApi(context: DomainContext, caller: ApiCaller, input: ApiKnowledgeUploadCreate, storage: StorageProvider): Promise<ApiKnowledgeUpload> {
  const request = { businessId: caller.businessId, purpose: "knowledge", fileName: input.file_name, contentType: input.content_type, length: input.length, checksum: input.checksum_sha256 };
  const planned = planUpload(request);
  await inBusiness(context, caller, async (tx) => {
    await insertPendingUploadInTransaction(tx, { ...request, ...planned });
    await audit(tx, caller, { eventType: "api.knowledge_upload.created", entityType: "storage_object", entityId: planned.objectId, payload: { contentType: input.content_type, length: input.length } });
  });
  const upload = await storage.createUpload({ key: planned.key, contentType: input.content_type, length: input.length, checksum: input.checksum_sha256 });
  return { upload_id: planned.objectId, upload_url: upload.url, upload_headers: upload.headers ?? {}, expires_at: upload.expiresAt?.toISOString() ?? null };
}

/** The source an upload already became, for a completion that is repeated or lost a race. */
async function completedUpload(context: DomainContext, caller: ApiCaller, uploadId: string): Promise<ApiKnowledgeSource> {
  return await inBusiness(context, caller, async (tx) => {
    const [document] = await tx.select({ id: knowledgeDocuments.id }).from(knowledgeDocuments).where(and(eq(knowledgeDocuments.businessId, caller.businessId), eq(knowledgeDocuments.storageObjectId, uploadId))).limit(1);
    const source = document ? await loadKnowledgeSourceResource(tx, caller.businessId, document.id) : null;
    if (!source) throw notFound("Upload");
    return source;
  });
}

/**
 * Checks the stored file against its upload request, then makes it a file
 * source queued to be read. Completing again returns the same source.
 */
export async function completeKnowledgeUploadForApi(context: DomainContext, caller: ApiCaller, uploadId: string, input: ApiKnowledgeUploadComplete, storage: StorageProvider): Promise<ApiKnowledgeSource> {
  const choice = audienceChoice(input);
  const object = await inBusiness(context, caller, async (tx) => (await tx.select().from(storageObjects).where(and(eq(storageObjects.id, uploadId), eq(storageObjects.businessId, caller.businessId), eq(storageObjects.purpose, "knowledge"))).limit(1))[0]);
  if (!object) throw notFound("Upload");
  if (object.status === "ready") return await completedUpload(context, caller, uploadId);
  if (object.status !== "pending" || (object.expiresAt && object.expiresAt.getTime() <= Date.now())) throw notFound("Upload");
  const metadata = await storage.headObject({ key: object.objectKey });
  if (!metadata) throw conflict("The file hasn't arrived yet. Send it with PUT to upload_url, then complete the upload. If upload_url has expired, start a new upload.");
  if (metadata.length !== object.contentLength || metadata.contentType !== object.contentType || (object.checksum && metadata.checksum !== object.checksum)) {
    throw invalidRequest("The stored file doesn't match its upload request. Check its size, content type and SHA-256, then start a new upload.");
  }
  try {
    return await inBusiness(context, caller, async (tx) => {
      const documentId = await completeUploadInTransaction(tx, { businessId: caller.businessId, objectId: uploadId, purpose: "knowledge", fileName: object.fileName, metadata, title: input.title, tags: input.tags });
      if (!documentId) throw new Error("The knowledge upload made no document.");
      if (choice?.audience === "chosen") await setAudience(tx, caller, "document", documentId, choice);
      await audit(tx, caller, { eventType: "api.knowledge_upload.completed", entityType: "knowledge_document", entityId: documentId, payload: { uploadId } });
      const source = await loadKnowledgeSourceResource(tx, caller.businessId, documentId);
      if (!source) throw new Error("The file source could not be read back.");
      return source;
    });
  } catch (error) {
    // Another request completed it first.
    if (error instanceof Error && error.message === "Upload is missing or already finalized.") return await completedUpload(context, caller, uploadId);
    throw apiErrorFromDomain(error, "Upload");
  }
}
