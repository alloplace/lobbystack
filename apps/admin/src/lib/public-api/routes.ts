import { knowledgeCallAnswer } from "@lobbystack/agent-core/live/directAnswer";
import {
  applyBillingCatalogForApi,
  billingCatalogDeployment,
  callerPrincipalId,
  cancelAppointmentForApi,
  polarCheckoutConfigured,
  readPolarProductLinks,
  cancelKnowledgeSourceForApi,
  claimPhoneNumberForApi,
  completeOnboardingForApi,
  completeKnowledgeUploadForApi,
  createAppointmentForApi,
  createBusinessForApi,
  createUserForApi,
  enqueueAccountSetupEmail,
  createCalendarConnectLinkForApi,
  createBillingCodeForApi,
  changeBillingSubscriptionForApi,
  createCheckoutForApi,
  createPackCheckoutForApi,
  packCheckoutConfigured,
  createClaimLinkForApi,
  createContactForApi,
  createKnowledgeEntryForApi,
  createKnowledgeSourceForApi,
  createKnowledgeUploadForApi,
  changeReceptionistForApi,
  answerUnansweredQuestionForApi,
  changeKnowledgeAudienceForApi,
  dismissUnansweredQuestionForApi,
  listUnansweredQuestionsForApi,
  createQrLinkForApi,
  createWebsiteRuleForApi,
  deleteWebsiteRuleForApi,
  listWebsiteRulesForApi,
  createReceptionistForApi,
  createRuleForApi,
  createServiceForApi,
  createTeamInvitationForApi,
  createWidgetKeyForApi,
  createWebhookEndpoint,
  deleteCalendarConnectionForApi,
  deleteKnowledgeEntryForApi,
  deleteKnowledgeSourceForApi,
  deleteRuleForApi,
  listBillingCodesForApi,
  revokeBillingCodeForApi,
  deleteServiceForApi,
  deleteWebhookEndpoint,
  endManagedPlanForApi,
  endPromoPlanForApi,
  grantTopUpForApi,
  revokeTopUpForApi,
  expandKnowledgeSourceForApi,
  generateContactPasscodesForApi,
  getAppointmentForApi,
  getAvailabilityForApi,
  getBillingCatalogForApi,
  getStarterKnowledgeForApi,
  applyStarterKnowledgeForApi,
  isStarterKnowledgeEnabled,
  listStarterIndustriesForApi,
  removeStarterKnowledgeForApi,
  upgradeStarterKnowledgeForApi,
  getBillingForApi,
  getBusinessForApi,
  getKnowledgeEntryForApi,
  getKnowledgeSourceForApi,
  getMeForApi,
  getNotificationPreferencesForApi,
  getOnboardingForApi,
  getPlatformMeForApi,
  getPublicProfileForApi,
  getQrLinkForApi,
  getReceptionistForApi,
  getReceptionistProfileForApi,
  getTeamForApi,
  getCallForApi,
  getAiTraceForApi,
  listAiTracesForApi,
  getCheckoutForApi,
  getPackCheckoutForApi,
  createTopUpCheckoutForApi,
  getTopUpCheckoutForApi,
  getSubscriptionChangeForApi,
  getPhoneNumberClaimForApi,
  getContactForApi,
  getWebhookEndpoint,
  idempotencyRequestHash,
  listAccountCalendarsForApi,
  listAppointmentsForApi,
  linkBillingCatalogForApi,
  listBillingCatalogRunsForApi,
  listBillingPlansForApi,
  listBusinessesForApi,
  listCalendarConnectionsForApi,
  listCallsForApi,
  listContactsForApi,
  listKnowledgeEntriesForApi,
  listKnowledgeSourcesForApi,
  listMessagesForApi,
  listPhoneNumbersForApi,
  updatePhoneNumberForApi,
  listRulesForApi,
  listServicesForApi,
  listStaffForApi,
  listQrLinksForApi,
  listReceptionistsForApi,
  listWidgetKeysForApi,
  listWebhookEndpoints,
  PublicApiError,
  releasePhoneNumberForApi,
  removeTeamMemberForApi,
  reorderReceptionistsForApi,
  reorderRulesForApi,
  rescheduleAppointmentForApi,
  resolveActingUserId,
  retryKnowledgeSourceForApi,
  revokeTeamInvitationForApi,
  searchKnowledgeForApi,
  searchPhoneNumbersForApi,
  sendWebhookTestEvent,
  setContactPasscodesForApi,
  setManagedPlanForApi,
  updateBillingForApi,
  updateBusinessForApi,
  updateCalendarConnectionForApi,
  updateContactForApi,
  updateOnboardingForApi,
  updatePublicProfileForApi,
  updateKnowledgeEntryForApi,
  updateKnowledgeSourceForApi,
  updateNotificationPreferencesForApi,
  updateQrLinkForApi,
  updateReceptionistForApi,
  updateReceptionistProfileForApi,
  updateRuleForApi,
  updateServiceForApi,
  updateTeamMemberForApi,
  updateWidgetKeyForApi,
  updateWebhookEndpoint,
  type CalendarAccess,
  type DomainContext,
  type WebhookEndpointDetail,
  type WebhookManager,
} from "@lobbystack/domain";
import { SecretBox } from "@lobbystack/providers";
import {
  billingProviderNames,
  billingProviderOf,
  apiAppointmentCreateSchema,
  apiAppointmentRescheduleSchema,
  apiBillingCatalogApplySchema,
  apiBillingCatalogLinkSchema,
  apiBillingCodeCreateSchema,
  apiBillingTopUpCreateSchema,
  apiBillingUpdateSchema,
  apiBusinessCreateSchema,
  apiUserCreateSchema,
  apiCalendarConnectionUpdateSchema,
  apiCheckoutCreateSchema,
  apiPackCheckoutCreateSchema,
  apiTopUpCheckoutCreateSchema,
  apiClaimLinkCreateSchema,
  apiManagedPlanCreateSchema,
  apiNotificationPreferencesUpdateSchema,
  apiOnboardingCompleteSchema,
  apiOnboardingUpdateSchema,
  apiPhoneNumberClaimCreateSchema,
  apiPhoneNumberSearchSchema,
  apiPhoneNumberUpdateSchema,
  apiPublicProfileUpdateSchema,
  apiBusinessUpdateSchema,
  apiContactCreateSchema,
  apiContactPasscodesGenerateSchema,
  apiContactPasscodesUpdateSchema,
  apiContactUpdateSchema,
  apiKnowledgeEntryCreateSchema,
  apiKnowledgeEntryUpdateSchema,
  apiKnowledgeSearchSchema,
  apiKnowledgeSourceCreateSchema,
  apiKnowledgeSourceUpdateSchema,
  apiKnowledgeUploadCompleteSchema,
  apiKnowledgeUploadCreateSchema,
  apiKnowledgeAudienceChangeSchema,
  apiUnansweredQuestionAnswerSchema,
  apiQrLinkCreateSchema,
  apiWebsiteRuleCreateSchema,
  apiQrLinkUpdateSchema,
  apiReceptionistCreateSchema,
  apiReceptionistProfileUpdateSchema,
  apiReceptionistReorderSchema,
  apiReceptionistUpdateSchema,
  apiRuleCreateSchema,
  apiRuleReorderSchema,
  apiRuleUpdateSchema,
  apiServiceCreateSchema,
  apiServiceUpdateSchema,
  apiStarterKnowledgeApplySchema,
  apiStarterKnowledgeUpgradeCreateSchema,
  apiTeamInvitationCreateSchema,
  apiTeamMemberUpdateSchema,
  apiWebhookEndpointCreateSchema,
  apiWebhookEndpointUpdateSchema,
  apiWidgetKeyCreateSchema,
  apiWidgetKeyUpdateSchema,
  currentBrand,
  isWidgetKeyIssuanceEnabled,
  webhookEventScope,
  type ApiWebhookEndpoint,
  type WebhookEventType,
} from "@lobbystack/shared";

import { getAuthDatabase } from "../auth";
import { billingCallLimits, checkBillingCallLimit } from "../billing-limit";
import { runAfterResponse } from "../after-response";
import { getDatabase } from "../databases";
import { reportServerError } from "../error-reporting";
import { createDomainContext } from "../domain-context";
import { enforceFixedWindow, fixedWindowLimit } from "../fixed-window-limit";
import { calendarSigningConfigured, createCalendarConnectLink } from "../google-calendar-oauth";
import { googleCalendarProvider } from "../google-calendar-provider";
import { checkPhoneNumberSearchLimit } from "../phone-number-search-limit";
import { checkPromoCodeLimit } from "../promo-code-limit";
import { getStorageProvider } from "../storage";
import { getNumberClaimTokenSecret, getTwilioProvider, twilioConfigured } from "../twilio-provider";
import { hasVerifiedPhone } from "../verified-phone";
import { data, handleApiRequest, pageQuery, queryParam, readApiBody, uuidParam, type ApiCredential, type RestApiCaller } from "./http";
import { packageRoutes } from "./package-routes";
import { surveyRoutes } from "./survey-routes";

// One function per v1 operation. The route files under app/api/v1 only bind
// these to HTTP methods, so tests can call the same functions.

type Params<T extends string> = { params: Promise<Record<T, string>> };

function toApiEndpoint(endpoint: WebhookEndpointDetail): ApiWebhookEndpoint {
  return { id: endpoint.id, url: endpoint.url, description: endpoint.description, events: endpoint.events, status: endpoint.status, disabled_reason: endpoint.disabled_reason, created_at: endpoint.created_at, updated_at: endpoint.updated_at };
}

// An event carries the same data as the matching read endpoint, so subscribing to it needs that read scope.
function requireEventScopes(credential: ApiCredential, events: readonly WebhookEventType[]): void {
  const missing = [...new Set(events.map((event) => webhookEventScope[event]))].filter((scope) => !credential.scopes.includes(scope));
  if (missing.length) throw new PublicApiError(403, "insufficient_scope", `This API key needs ${missing.join(", ")} to subscribe to these events.`);
}

function webhookManager(caller: RestApiCaller): WebhookManager {
  if (caller.platformKeyId !== undefined) return { kind: "platform_key", platformKeyId: caller.platformKeyId, partnerId: caller.partnerId, actingUserId: caller.actingUserId };
  return { kind: "api_key", apiKeyId: caller.apiKeyId };
}

/** Whether this deployment can sell a plan and interval through Polar, as the dashboard decides: the catalog's link, or before one its variable. */
async function checkoutAvailable(context: DomainContext, plan: "starter" | "pro", interval: "monthly" | "annual"): Promise<boolean> {
  if (!polarCheckoutConfigured(process.env)) return false;
  return (await readPolarProductLinks(context)).productFor(plan, interval) !== null;
}

/** A managed plan bypasses Polar and the catalog is every business's, so only the operator's own platform keys, with access to every business, may manage either. */
function requireOperatorKey(credential: ApiCredential, action = `manage a plan outside ${billingProviderNames[billingProviderOf(process.env)]}`): void {
  if (credential.kind !== "platform_key" || credential.access !== "all") throw new PublicApiError(403, "forbidden", `Only an operator's platform key, one with access to every business, can ${action}.`);
}

/** The brand this deployment shows and its billing provider's settings, for the billing catalog. */
function billingDeployment() {
  return billingCatalogDeployment(currentBrand().id, process.env);
}

/**
 * Each promo code a key tries is a guess at a secret, so a business can try 10
 * codes an hour, as on the dashboard, a key 20 across the businesses it
 * reaches, and the person the key acts for 20, here and on the dashboard
 * together, however many keys and businesses they have.
 */
async function requirePromoCodeAllowed(caller: RestApiCaller, userId: string): Promise<void> {
  const result = await checkPromoCodeLimit({ businessId: caller.businessId, userId, keyId: callerPrincipalId(caller) });
  if (result.allowed) return;
  if (result.status === 503) throw new PublicApiError(503, "rate_limit_unavailable", "Promo codes are unavailable for a moment. Retry shortly.", undefined, { "Retry-After": "5" });
  // The limits count in fixed one-hour windows.
  const retryAfter = 3_600 - (Math.floor(Date.now() / 1_000) % 3_600);
  const limit = result.reason === "rate_limit_key_hour" ? "A key can try 20 codes an hour across the businesses it reaches"
    : result.reason === "rate_limit_user_hour" ? "The person this key acts for can try 20 codes an hour, with their dashboard and keys together"
    : "A business can try 10 codes an hour";
  throw new PublicApiError(429, "rate_limited", `Too many promo codes. ${limit}. Retry in ${retryAfter} seconds.`, undefined, { "Retry-After": String(retryAfter) });
}

/** Each new checkout is a call to Polar, so it counts against the dashboard's limits for the business and for the person it is made out to. */
async function requireCheckoutAllowed(subject: { businessId: string; userId: string }): Promise<void> {
  const result = await checkBillingCallLimit("checkout", subject);
  if (result.allowed) return;
  if (result.status === 503) throw new PublicApiError(503, "rate_limit_unavailable", "Checkout is unavailable for a moment. Retry shortly.", undefined, { "Retry-After": "5" });
  // The limits count in fixed one-hour windows.
  const retryAfter = 3_600 - (Math.floor(Date.now() / 1_000) % 3_600);
  const { business, person } = billingCallLimits.checkout;
  const limit = result.reason === "rate_limit_user_hour" ? `The person a checkout is made out to can have ${person} started an hour across businesses` : `A business can start ${business} an hour`;
  throw new PublicApiError(429, "rate_limited", `Too many checkouts. ${limit}. Retry in ${retryAfter} seconds.`, undefined, { "Retry-After": String(retryAfter) });
}

/** A key searches numbers as the account it acts as, so its searches count against that account's dashboard limit. */
async function requireNumberSearchAllowed(userId: string): Promise<void> {
  const result = await checkPhoneNumberSearchLimit({ userId, initial: false });
  if (result.allowed) return;
  if (result.status === 503) throw new PublicApiError(503, "rate_limit_unavailable", "Number search is unavailable for a moment. Retry shortly.", undefined, { "Retry-After": "5" });
  // The limit counts in fixed 10-minute windows.
  const retryAfter = 600 - (Math.floor(Date.now() / 1_000) % 600);
  throw new PublicApiError(429, "rate_limited", `Too many number searches. The account this key acts as can search 20 times in 10 minutes. Retry in ${retryAfter} seconds.`, undefined, { "Retry-After": String(retryAfter) });
}

/** Each invitation sends an email, so a key's invitations count against its account's dashboard limit of 20 an hour. */
async function requireInvitationAllowed(userId: string): Promise<void> {
  const result = await enforceFixedWindow([fixedWindowLimit("team-invite", "user-hour", userId, 20, 60 * 60, "rate_limit_user_hour")]);
  if (result.allowed) return;
  if (result.status === 503) throw new PublicApiError(503, "rate_limit_unavailable", "Invitations are unavailable for a moment. Retry shortly.", undefined, { "Retry-After": "5" });
  // The limit counts in fixed one-hour windows.
  const retryAfter = 3_600 - (Math.floor(Date.now() / 1_000) % 3_600);
  throw new PublicApiError(429, "rate_limited", `Too many invitations. The account this key acts as can invite 20 people an hour. Retry in ${retryAfter} seconds.`, undefined, { "Retry-After": String(retryAfter) });
}

/** Each new account sends a setup email, so a platform key can make 20 accounts an hour. */
async function requireAccountCreationAllowed(platformKeyId: string): Promise<void> {
  const result = await enforceFixedWindow([fixedWindowLimit("platform-user-create", "key-hour", platformKeyId, 20, 60 * 60, "rate_limit_key_hour")]);
  if (result.allowed) return;
  if (result.status === 503) throw new PublicApiError(503, "rate_limit_unavailable", "Account creation is unavailable for a moment. Retry shortly.", undefined, { "Retry-After": "5" });
  // The limit counts in fixed one-hour windows.
  const retryAfter = 3_600 - (Math.floor(Date.now() / 1_000) % 3_600);
  throw new PublicApiError(429, "rate_limited", `Too many new accounts. A platform key can create 20 accounts an hour. Retry in ${retryAfter} seconds.`, undefined, { "Retry-After": String(retryAfter) });
}

/** The dashboard's public address, or this request's origin without one. The widget's script, the calendar link and profile pages are served there. */
function appOrigin(request: Request): string {
  try {
    return new URL(process.env.APP_BASE_URL ?? "").origin;
  } catch {
    return new URL(request.url).origin;
  }
}

/** Industry starter knowledge is offered where STARTER_KNOWLEDGE_ENABLED is on (docs/features/starter-knowledge.md). */
function requireStarterKnowledge(): void {
  if (!isStarterKnowledgeEnabled()) throw new PublicApiError(403, "forbidden", "Industry starter knowledge isn't available on this deployment.");
}

const googleCalendarUnavailable = () => new PublicApiError(403, "forbidden", "Google Calendar isn't available on this deployment.");

/** Refuses where Google Calendar isn't set up: the OAuth client, and ENCRYPTION_KEY for the tokens the callback stores. Returns that key. */
function requireGoogleCalendar(): string {
  const encryptionKey = process.env.ENCRYPTION_KEY;
  if (!encryptionKey || !process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.GOOGLE_REDIRECT_URI) throw googleCalendarUnavailable();
  return encryptionKey;
}

function calendarAccess(): CalendarAccess {
  const box = new SecretBox(requireGoogleCalendar());
  const provider = googleCalendarProvider();
  return { decryptToken: (value) => box.decrypt(value), encryptToken: (value) => box.encrypt(value), refreshAccessToken: (input) => provider.refreshAccessToken(input), listCalendars: (input) => provider.listCalendars(input) };
}

function dateParam(request: Request, name: string): Date | undefined {
  const value = queryParam(request, name);
  if (value === undefined) return undefined;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new PublicApiError(400, "invalid_request", `${name} must be an ISO 8601 timestamp.`);
  return parsed;
}

function optionalUuidParam(request: Request, name: string): string | undefined {
  const value = queryParam(request, name);
  return value === undefined ? undefined : uuidParam(value, name);
}

function textParam(request: Request, name: string, maxLength: number): string | undefined {
  const value = queryParam(request, name)?.trim();
  if (!value) return undefined;
  if (value.length > maxLength) throw new PublicApiError(400, "invalid_request", `${name} can be up to ${maxLength} characters.`, [{ path: name, message: `At most ${maxLength} characters.` }]);
  return value;
}

/** ?receptionist_id=, a receptionist the request is about; absent means the default one. */
function receptionistQuery(request: Request): string | undefined {
  const value = queryParam(request, "receptionist_id");
  return value === undefined ? undefined : uuidParam(value, "receptionist_id");
}

function booleanParam(request: Request, name: string): boolean | undefined {
  const value = queryParam(request, name);
  if (value === undefined) return undefined;
  if (value !== "true" && value !== "false") throw new PublicApiError(400, "invalid_request", `${name} must be true or false.`);
  return value === "true";
}

function integerParam(request: Request, name: string, min: number, max: number): number | undefined {
  const value = queryParam(request, name);
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) throw new PublicApiError(400, "invalid_request", `${name} must be a whole number from ${min} to ${max}.`);
  return Number(value);
}

function enumParam<T extends string>(request: Request, name: string, values: readonly T[]): T | undefined {
  const value = queryParam(request, name);
  if (value === undefined) return undefined;
  if (!values.includes(value as T)) throw new PublicApiError(400, "invalid_request", `${name} must be one of: ${values.join(", ")}.`);
  return value as T;
}

export const v1 = {
  getMe: (request: Request) => handleApiRequest(request, "getMe", async ({ context, caller, credential }) => {
    if (credential.kind === "platform_key") return { body: data(await getPlatformMeForApi(context, credential, caller?.platformKeyId !== undefined ? caller : null)) };
    if (caller?.apiKeyId === undefined) throw new Error("A per-business key always has its business.");
    return { body: data(await getMeForApi(context, caller)) };
  }),
  getBusiness: (request: Request) => handleApiRequest(request, "getBusiness", async ({ context, caller }) => ({ body: data(await getBusinessForApi(context, caller)) })),
  updateBusiness: (request: Request) => handleApiRequest(request, "updateBusiness", async ({ context, caller }) => ({ body: data(await updateBusinessForApi(context, caller, await readApiBody(request, apiBusinessUpdateSchema))) })),
  createBusiness: (request: Request) => handleApiRequest(request, "createBusiness", async ({ context, credential, actingUserId, idempotencyKey }) => {
    if (!idempotencyKey) throw new Error("POST /businesses requires an Idempotency-Key.");
    const body = await readApiBody(request, apiBusinessCreateSchema);
    const result = await createBusinessForApi(context, { key: credential, actingUserId, idempotencyKey, requestHash: idempotencyRequestHash(body), body });
    return { body: data(result.business), ...(result.replayed ? { headers: { "Idempotent-Replayed": "true" } } : {}) };
  }),
  createUser: (request: Request) => handleApiRequest(request, "createUser", async ({ credential, idempotencyKey }) => {
    if (!idempotencyKey) throw new Error("POST /users requires an Idempotency-Key.");
    const body = await readApiBody(request, apiUserCreateSchema);
    // Only the auth role may write accounts.
    const result = await createUserForApi(getAuthDatabase().db, { key: credential, idempotencyKey, body, beforeCreate: () => requireAccountCreationAllowed(credential.platformKeyId) });
    // A retry queues the setup email the first try may have missed; the account's dedupe key sends it once.
    if (!result.user.email_verified) await enqueueAccountSetupEmail(getDatabase("lobbystack_app").db, { user: result.user, appBaseUrl: appOrigin(request) });
    return { body: data(result.user), ...(result.replayed ? { headers: { "Idempotent-Replayed": "true" } } : {}) };
  }),
  listBusinesses: (request: Request) => handleApiRequest(request, "listBusinesses", async ({ context, credential }) => ({ body: await listBusinessesForApi(context, { partnerId: credential.partnerId, ...pageQuery(request) }) })),
  getBilling: (request: Request) => handleApiRequest(request, "getBilling", async ({ context, caller }) => ({ body: data(await getBillingForApi(context, caller)) })),
  updateBilling: (request: Request) => handleApiRequest(request, "updateBilling", async ({ context, caller }) => ({ body: data(await updateBillingForApi(context, caller, await readApiBody(request, apiBillingUpdateSchema))) })),
  createCheckout: (request: Request) => handleApiRequest(request, "createCheckout", async ({ context, caller }) => {
    const body = await readApiBody(request, apiCheckoutCreateSchema);
    if (body.plan === "promo") {
      const userId = await resolveActingUserId(context, caller);
      const checkPromoCode = () => requirePromoCodeAllowed(caller, userId);
      return { body: data(await createCheckoutForApi(context, caller, body, { available: polarCheckoutConfigured(process.env), checkPromoCode, checkLimit: requireCheckoutAllowed })) };
    }
    return { body: data(await createCheckoutForApi(context, caller, body, { available: await checkoutAvailable(context, body.plan, body.interval), checkLimit: requireCheckoutAllowed })) };
  }),
  listBillingPlans: (request: Request) => handleApiRequest(request, "listBillingPlans", async ({ context }) => ({ body: data(await listBillingPlansForApi(context)) })),
  getCheckout: (request: Request, { params }: Params<"checkout_id">) => handleApiRequest(request, "getCheckout", async ({ context, caller }) => ({ body: data(await getCheckoutForApi(context, caller, uuidParam((await params).checkout_id, "checkout_id"))) })),
  // A prepaid pack's checkout is a call to the billing provider too, counted with plan checkouts.
  createPackCheckout: (request: Request) => handleApiRequest(request, "createPackCheckout", async ({ context, caller }) => ({ body: data(await createPackCheckoutForApi(context, caller, await readApiBody(request, apiPackCheckoutCreateSchema), { available: packCheckoutConfigured(process.env), checkLimit: requireCheckoutAllowed })) })),
  getPackCheckout: (request: Request, { params }: Params<"checkout_id">) => handleApiRequest(request, "getPackCheckout", async ({ context, caller }) => ({ body: data(await getPackCheckoutForApi(context, caller, uuidParam((await params).checkout_id, "checkout_id"))) })),
  // A top-up's checkout is a call to the billing provider as a pack's is, counted with plan checkouts.
  createTopUpCheckout: (request: Request) => handleApiRequest(request, "createTopUpCheckout", async ({ context, caller }) => ({ body: data(await createTopUpCheckoutForApi(context, caller, await readApiBody(request, apiTopUpCheckoutCreateSchema), { available: packCheckoutConfigured(process.env), checkLimit: requireCheckoutAllowed })) })),
  getTopUpCheckout: (request: Request, { params }: Params<"checkout_id">) => handleApiRequest(request, "getTopUpCheckout", async ({ context, caller }) => ({ body: data(await getTopUpCheckoutForApi(context, caller, uuidParam((await params).checkout_id, "checkout_id"))) })),
  // Each new change is a call to the billing provider, so it counts toward the checkout limits.
  cancelBillingPlan: (request: Request) => handleApiRequest(request, "cancelBillingPlan", async ({ context, caller }) => ({ body: data(await changeBillingSubscriptionForApi(context, caller, "cancel", { checkLimit: requireCheckoutAllowed })) })),
  resumeBillingPlan: (request: Request) => handleApiRequest(request, "resumeBillingPlan", async ({ context, caller }) => ({ body: data(await changeBillingSubscriptionForApi(context, caller, "resume", { checkLimit: requireCheckoutAllowed })) })),
  keepBillingPlan: (request: Request) => handleApiRequest(request, "keepBillingPlan", async ({ context, caller }) => ({ body: data(await changeBillingSubscriptionForApi(context, caller, "keep", { checkLimit: requireCheckoutAllowed })) })),
  getSubscriptionChange: (request: Request, { params }: Params<"change_id">) => handleApiRequest(request, "getSubscriptionChange", async ({ context, caller }) => ({ body: data(await getSubscriptionChangeForApi(context, caller, uuidParam((await params).change_id, "change_id"))) })),
  setManagedPlan: (request: Request) => handleApiRequest(request, "setManagedPlan", async ({ context, caller, credential }) => {
    requireOperatorKey(credential);
    await readApiBody(request, apiManagedPlanCreateSchema);
    return { body: data(await setManagedPlanForApi(context, caller)) };
  }),
  endManagedPlan: (request: Request) => handleApiRequest(request, "endManagedPlan", async ({ context, caller, credential }) => {
    requireOperatorKey(credential);
    return { body: data(await endManagedPlanForApi(context, caller)) };
  }),
  endPromoPlan: (request: Request) => handleApiRequest(request, "endPromoPlan", async ({ context, caller, credential }) => {
    requireOperatorKey(credential, "end a promo plan");
    return { body: data(await endPromoPlanForApi(context, caller)) };
  }),
  // A top-up adds to what a business may use without a payment, so only the operator's own keys give or take one.
  createTopUp: (request: Request) => handleApiRequest(request, "createTopUp", async ({ context, caller, credential }) => {
    requireOperatorKey(credential, "grant a top-up");
    return { status: 201, body: data(await grantTopUpForApi(context, caller, await readApiBody(request, apiBillingTopUpCreateSchema))) };
  }),
  revokeTopUp: (request: Request, { params }: Params<"top_up_id">) => handleApiRequest(request, "revokeTopUp", async ({ context, caller, credential }) => {
    requireOperatorKey(credential, "revoke a top-up");
    return { body: data(await revokeTopUpForApi(context, caller, uuidParam((await params).top_up_id, "top_up_id"))) };
  }),
  getBillingCatalog: (request: Request) => handleApiRequest(request, "getBillingCatalog", async ({ context, credential }) => {
    requireOperatorKey(credential, "manage the billing catalog");
    return { body: data(await getBillingCatalogForApi(context, { deployment: billingDeployment() })) };
  }),
  applyBillingCatalog: (request: Request) => handleApiRequest(request, "applyBillingCatalog", async ({ context, credential, idempotencyKey }) => {
    requireOperatorKey(credential, "manage the billing catalog");
    const body = await readApiBody(request, apiBillingCatalogApplySchema);
    const result = await applyBillingCatalogForApi(context, { caller: { platformKeyId: credential.platformKeyId, partnerId: credential.partnerId }, idempotencyKey, body, deployment: billingDeployment() });
    return { status: result.status, body: data(result.run), ...(result.replayed ? { headers: { "Idempotent-Replayed": "true" } } : {}) };
  }),
  linkBillingCatalog: (request: Request) => handleApiRequest(request, "linkBillingCatalog", async ({ context, credential, idempotencyKey }) => {
    requireOperatorKey(credential, "manage the billing catalog");
    const body = await readApiBody(request, apiBillingCatalogLinkSchema);
    const result = await linkBillingCatalogForApi(context, { caller: { platformKeyId: credential.platformKeyId, partnerId: credential.partnerId }, idempotencyKey, body, deployment: billingDeployment() });
    return { status: result.status, body: data(result.run), ...(result.replayed ? { headers: { "Idempotent-Replayed": "true" } } : {}) };
  }),
  listBillingCatalogRuns: (request: Request) => handleApiRequest(request, "listBillingCatalogRuns", async ({ context, credential }) => {
    requireOperatorKey(credential, "manage the billing catalog");
    return { body: await listBillingCatalogRunsForApi(context, { ...pageQuery(request), kind: queryParam(request, "kind") }) };
  }),
  createBillingCode: (request: Request) => handleApiRequest(request, "createBillingCode", async ({ context, credential, idempotencyKey }) => {
    requireOperatorKey(credential, "manage promo codes");
    const body = await readApiBody(request, apiBillingCodeCreateSchema);
    const result = await createBillingCodeForApi(context, { caller: { platformKeyId: credential.platformKeyId, partnerId: credential.partnerId }, idempotencyKey, body, brandName: currentBrand().appName, baseUrl: appOrigin(request) });
    return { status: 201, body: data(result.code), ...(result.replayed ? { headers: { "Idempotent-Replayed": "true" } } : {}) };
  }),
  listBillingCodes: (request: Request) => handleApiRequest(request, "listBillingCodes", async ({ context, credential }) => {
    requireOperatorKey(credential, "manage promo codes");
    return { body: await listBillingCodesForApi(context, { ...pageQuery(request), plan: textParam(request, "plan", 48), kind: textParam(request, "kind", 8), businessId: optionalUuidParam(request, "business_id"), baseUrl: appOrigin(request) }) };
  }),
  revokeBillingCode: (request: Request, { params }: Params<"code_id">) => handleApiRequest(request, "revokeBillingCode", async ({ context, credential }) => {
    requireOperatorKey(credential, "manage promo codes");
    return { body: data(await revokeBillingCodeForApi(context, { codeId: uuidParam((await params).code_id, "code_id"), baseUrl: appOrigin(request) })) };
  }),
  listPhoneNumbers: (request: Request) => handleApiRequest(request, "listPhoneNumbers", async ({ context, caller }) => ({ body: { data: await listPhoneNumbersForApi(context, caller), next_cursor: null, has_more: false } })),
  searchPhoneNumbers: (request: Request) => handleApiRequest(request, "searchPhoneNumbers", async ({ context, caller }) => {
    // A deployment without Twilio answers 503 phone_numbers_unavailable, before the search counts against the limit.
    if (!twilioConfigured()) throw new PublicApiError(503, "phone_numbers_unavailable", "Phone numbers aren't set up on this deployment.");
    const body = await readApiBody(request, apiPhoneNumberSearchSchema);
    const userId = await resolveActingUserId(context, caller);
    return { body: { data: await searchPhoneNumbersForApi(context, caller, body, { userId, provider: getTwilioProvider(), claimTokenSecret: getNumberClaimTokenSecret(), beforeSearch: () => requireNumberSearchAllowed(userId) }), next_cursor: null, has_more: false } };
  }),
  createPhoneNumberClaim: (request: Request) => handleApiRequest(request, "createPhoneNumberClaim", async ({ context, caller }) => {
    const body = await readApiBody(request, apiPhoneNumberClaimCreateSchema);
    const userId = await resolveActingUserId(context, caller);
    return { body: data(await claimPhoneNumberForApi(context, caller, { offerToken: body.offer_token }, { userId, claimTokenSecret: getNumberClaimTokenSecret() })) };
  }),
  getPhoneNumberClaim: (request: Request, { params }: Params<"claim_id">) => handleApiRequest(request, "getPhoneNumberClaim", async ({ context, caller }) => ({ body: data(await getPhoneNumberClaimForApi(context, caller, uuidParam((await params).claim_id, "claim_id"))) })),
  updatePhoneNumber: (request: Request, { params }: Params<"phone_number_id">) => handleApiRequest(request, "updatePhoneNumber", async ({ context, caller }) => {
    const phoneNumberId = uuidParam((await params).phone_number_id, "phone_number_id");
    return { body: data(await updatePhoneNumberForApi(context, caller, phoneNumberId, await readApiBody(request, apiPhoneNumberUpdateSchema))) };
  }),
  releasePhoneNumber: (request: Request, { params }: Params<"phone_number_id">) => handleApiRequest(request, "releasePhoneNumber", async ({ context, caller }) => ({ body: data(await releasePhoneNumberForApi(context, caller, uuidParam((await params).phone_number_id, "phone_number_id"))) })),
  replacePhoneNumber: (request: Request, { params }: Params<"phone_number_id">) => handleApiRequest(request, "replacePhoneNumber", async ({ context, caller }) => {
    const phoneNumberId = uuidParam((await params).phone_number_id, "phone_number_id");
    const body = await readApiBody(request, apiPhoneNumberClaimCreateSchema);
    const userId = await resolveActingUserId(context, caller);
    return { body: data(await claimPhoneNumberForApi(context, caller, { offerToken: body.offer_token, replaces: phoneNumberId }, { userId, claimTokenSecret: getNumberClaimTokenSecret() })) };
  }),
  getOnboarding: (request: Request) => handleApiRequest(request, "getOnboarding", async ({ context, caller }) => ({ body: data(await getOnboardingForApi(context, caller)) })),
  updateOnboarding: (request: Request) => handleApiRequest(request, "updateOnboarding", async ({ context, caller }) => ({ body: data(await updateOnboardingForApi(context, caller, await readApiBody(request, apiOnboardingUpdateSchema))) })),
  completeOnboarding: (request: Request) => handleApiRequest(request, "completeOnboarding", async ({ context, caller }) => {
    const body = await readApiBody(request, apiOnboardingCompleteSchema);
    // A partner onboarding businesses must not credit them to an affiliate code.
    if (body.referral_code !== undefined && caller.platformKeyId !== undefined) throw new PublicApiError(400, "invalid_request", "A platform key can't credit a referral. The business's owner can, with an API key they created.", [{ path: "referral_code", message: "Not accepted with a platform key." }]);
    // Affiliate attribution runs as the system actor, which only the app's database role can be, as in the dashboard.
    const attribution = body.referral_code !== undefined ? { context: createDomainContext(), referredUserId: await resolveActingUserId(context, caller) } : undefined;
    return { body: data(await completeOnboardingForApi(context, caller, body, { attribution })) };
  }),
  getTeam: (request: Request) => handleApiRequest(request, "getTeam", async ({ context, caller }) => ({ body: data(await getTeamForApi(context, caller)) })),
  createTeamInvitation: (request: Request) => handleApiRequest(request, "createTeamInvitation", async ({ context, caller }) => {
    const body = await readApiBody(request, apiTeamInvitationCreateSchema);
    const userId = await resolveActingUserId(context, caller);
    return { body: data(await createTeamInvitationForApi(context, caller, body, { userId, beforeSend: () => requireInvitationAllowed(userId) })) };
  }),
  revokeTeamInvitation: (request: Request, { params }: Params<"invitation_id">) => handleApiRequest(request, "revokeTeamInvitation", async ({ context, caller }) => {
    const invitationId = uuidParam((await params).invitation_id, "invitation_id");
    await revokeTeamInvitationForApi(context, caller, invitationId);
    return { body: data({ id: invitationId, deleted: true }) };
  }),
  updateTeamMember: (request: Request, { params }: Params<"membership_id">) => handleApiRequest(request, "updateTeamMember", async ({ context, caller }) => {
    const membershipId = uuidParam((await params).membership_id, "membership_id");
    return { body: data(await updateTeamMemberForApi(context, caller, membershipId, await readApiBody(request, apiTeamMemberUpdateSchema))) };
  }),
  removeTeamMember: (request: Request, { params }: Params<"membership_id">) => handleApiRequest(request, "removeTeamMember", async ({ context, caller }) => {
    const membershipId = uuidParam((await params).membership_id, "membership_id");
    await removeTeamMemberForApi(context, caller, membershipId);
    return { body: data({ id: membershipId, deleted: true }) };
  }),
  createClaimLink: (request: Request) => handleApiRequest(request, "createClaimLink", async ({ context, caller }) => {
    const body = await readApiBody(request, apiClaimLinkCreateSchema);
    const userId = await resolveActingUserId(context, caller);
    return { body: data(await createClaimLinkForApi(context, caller, body, { userId, beforeSend: () => requireInvitationAllowed(userId) })) };
  }),
  listWidgetKeys: (request: Request) => handleApiRequest(request, "listWidgetKeys", async ({ context, caller }) => ({ body: { data: await listWidgetKeysForApi(context, caller, { appOrigin: appOrigin(request) }), next_cursor: null, has_more: false } })),
  createWidgetKey: (request: Request) => handleApiRequest(request, "createWidgetKey", async ({ context, caller }) => {
    if (!isWidgetKeyIssuanceEnabled(process.env)) throw new PublicApiError(403, "forbidden", "Website chat widgets aren't available on this deployment yet.");
    return { body: data(await createWidgetKeyForApi(context, caller, await readApiBody(request, apiWidgetKeyCreateSchema), { appOrigin: appOrigin(request) })) };
  }),
  updateWidgetKey: (request: Request, { params }: Params<"widget_key_id">) => handleApiRequest(request, "updateWidgetKey", async ({ context, caller }) => {
    const widgetKeyId = uuidParam((await params).widget_key_id, "widget_key_id");
    return { body: data(await updateWidgetKeyForApi(context, caller, widgetKeyId, await readApiBody(request, apiWidgetKeyUpdateSchema), { appOrigin: appOrigin(request) })) };
  }),
  getPublicProfile: (request: Request) => handleApiRequest(request, "getPublicProfile", async ({ context, caller }) => ({ body: data(await getPublicProfileForApi(context, caller, { appOrigin: appOrigin(request) })) })),
  updatePublicProfile: (request: Request) => handleApiRequest(request, "updatePublicProfile", async ({ context, caller }) => ({ body: data(await updatePublicProfileForApi(context, caller, await readApiBody(request, apiPublicProfileUpdateSchema), { appOrigin: appOrigin(request) })) })),
  listRules: (request: Request) => handleApiRequest(request, "listRules", async ({ context, caller }) => ({ body: { data: await listRulesForApi(context, caller), next_cursor: null, has_more: false } })),
  createRule: (request: Request) => handleApiRequest(request, "createRule", async ({ context, caller }) => ({ body: data(await createRuleForApi(context, caller, await readApiBody(request, apiRuleCreateSchema))) })),
  updateRule: (request: Request, { params }: Params<"rule_id">) => handleApiRequest(request, "updateRule", async ({ context, caller }) => {
    const ruleId = uuidParam((await params).rule_id, "rule_id");
    return { body: data(await updateRuleForApi(context, caller, ruleId, await readApiBody(request, apiRuleUpdateSchema))) };
  }),
  deleteRule: (request: Request, { params }: Params<"rule_id">) => handleApiRequest(request, "deleteRule", async ({ context, caller }) => {
    const ruleId = uuidParam((await params).rule_id, "rule_id");
    await deleteRuleForApi(context, caller, ruleId);
    return { body: data({ id: ruleId, deleted: true }) };
  }),
  reorderRules: (request: Request) => handleApiRequest(request, "reorderRules", async ({ context, caller }) => ({ body: { data: await reorderRulesForApi(context, caller, await readApiBody(request, apiRuleReorderSchema)), next_cursor: null, has_more: false } })),
  getReceptionist: (request: Request) => handleApiRequest(request, "getReceptionist", async ({ context, caller }) => ({ body: data(await getReceptionistForApi(context, caller, { receptionistId: receptionistQuery(request) })) })),
  updateReceptionist: (request: Request) => handleApiRequest(request, "updateReceptionist", async ({ context, caller }) => {
    const receptionistId = receptionistQuery(request);
    return { body: data(await updateReceptionistForApi(context, caller, await readApiBody(request, apiReceptionistUpdateSchema), { receptionistId })) };
  }),
  changeKnowledgeAudience: (request: Request) => handleApiRequest(request, "changeKnowledgeAudience", async ({ context, caller }) => ({ body: data(await changeKnowledgeAudienceForApi(context, caller, await readApiBody(request, apiKnowledgeAudienceChangeSchema))) })),
  listUnansweredQuestions: (request: Request) => handleApiRequest(request, "listUnansweredQuestions", async ({ context, caller }) => ({ body: await listUnansweredQuestionsForApi(context, caller, { ...pageQuery(request), receptionistId: receptionistQuery(request) }) })),
  answerUnansweredQuestion: (request: Request, { params }: Params<"question_id">) => handleApiRequest(request, "answerUnansweredQuestion", async ({ context, caller }) => {
    const questionId = uuidParam((await params).question_id, "question_id");
    return { body: data(await answerUnansweredQuestionForApi(context, caller, questionId, await readApiBody(request, apiUnansweredQuestionAnswerSchema))) };
  }),
  dismissUnansweredQuestion: (request: Request, { params }: Params<"question_id">) => handleApiRequest(request, "dismissUnansweredQuestion", async ({ context, caller }) => {
    const questionId = uuidParam((await params).question_id, "question_id");
    await dismissUnansweredQuestionForApi(context, caller, questionId);
    return { body: data({ id: questionId, dismissed: true as const }) };
  }),
  listWebsiteRules: (request: Request) => handleApiRequest(request, "listWebsiteRules", async ({ context, caller }) => ({ body: { data: await listWebsiteRulesForApi(context, caller), next_cursor: null, has_more: false } })),
  createWebsiteRule: (request: Request) => handleApiRequest(request, "createWebsiteRule", async ({ context, caller }) => ({ body: data(await createWebsiteRuleForApi(context, caller, await readApiBody(request, apiWebsiteRuleCreateSchema))) })),
  deleteWebsiteRule: (request: Request, { params }: Params<"rule_id">) => handleApiRequest(request, "deleteWebsiteRule", async ({ context, caller }) => {
    const ruleId = uuidParam((await params).rule_id, "rule_id");
    await deleteWebsiteRuleForApi(context, caller, ruleId);
    return { body: data({ id: ruleId, deleted: true }) };
  }),
  listQrLinks: (request: Request) => handleApiRequest(request, "listQrLinks", async ({ context, caller }) => ({ body: { data: await listQrLinksForApi(context, caller, { receptionistId: receptionistQuery(request), status: enumParam(request, "status", ["active", "paused"] as const) }, { appOrigin: appOrigin(request) }), next_cursor: null, has_more: false } })),
  createQrLink: (request: Request) => handleApiRequest(request, "createQrLink", async ({ context, caller }) => ({ body: data(await createQrLinkForApi(context, caller, await readApiBody(request, apiQrLinkCreateSchema), { appOrigin: appOrigin(request) })) })),
  getQrLink: (request: Request, { params }: Params<"qr_link_id">) => handleApiRequest(request, "getQrLink", async ({ context, caller }) => ({ body: data(await getQrLinkForApi(context, caller, uuidParam((await params).qr_link_id, "qr_link_id"), { appOrigin: appOrigin(request), days: integerParam(request, "days", 1, 400) })) })),
  updateQrLink: (request: Request, { params }: Params<"qr_link_id">) => handleApiRequest(request, "updateQrLink", async ({ context, caller }) => {
    const qrLinkId = uuidParam((await params).qr_link_id, "qr_link_id");
    return { body: data(await updateQrLinkForApi(context, caller, qrLinkId, await readApiBody(request, apiQrLinkUpdateSchema), { appOrigin: appOrigin(request) })) };
  }),
  listReceptionists: (request: Request) => handleApiRequest(request, "listReceptionists", async ({ context, caller }) => ({ body: { data: await listReceptionistsForApi(context, caller, { archived: booleanParam(request, "archived") }), next_cursor: null, has_more: false } })),
  createReceptionist: (request: Request) => handleApiRequest(request, "createReceptionist", async ({ context, caller }) => ({ body: data(await createReceptionistForApi(context, caller, await readApiBody(request, apiReceptionistCreateSchema))) })),
  reorderReceptionists: (request: Request) => handleApiRequest(request, "reorderReceptionists", async ({ context, caller }) => ({ body: { data: await reorderReceptionistsForApi(context, caller, await readApiBody(request, apiReceptionistReorderSchema)), next_cursor: null, has_more: false } })),
  getReceptionistProfile: (request: Request, { params }: Params<"receptionist_id">) => handleApiRequest(request, "getReceptionistProfile", async ({ context, caller }) => ({ body: data(await getReceptionistProfileForApi(context, caller, uuidParam((await params).receptionist_id, "receptionist_id"))) })),
  updateReceptionistProfile: (request: Request, { params }: Params<"receptionist_id">) => handleApiRequest(request, "updateReceptionistProfile", async ({ context, caller }) => {
    const receptionistId = uuidParam((await params).receptionist_id, "receptionist_id");
    return { body: data(await updateReceptionistProfileForApi(context, caller, receptionistId, await readApiBody(request, apiReceptionistProfileUpdateSchema))) };
  }),
  pauseReceptionist: (request: Request, { params }: Params<"receptionist_id">) => handleApiRequest(request, "pauseReceptionist", async ({ context, caller }) => ({ body: data(await changeReceptionistForApi(context, caller, uuidParam((await params).receptionist_id, "receptionist_id"), "pause")) })),
  resumeReceptionist: (request: Request, { params }: Params<"receptionist_id">) => handleApiRequest(request, "resumeReceptionist", async ({ context, caller }) => ({ body: data(await changeReceptionistForApi(context, caller, uuidParam((await params).receptionist_id, "receptionist_id"), "resume")) })),
  archiveReceptionist: (request: Request, { params }: Params<"receptionist_id">) => handleApiRequest(request, "archiveReceptionist", async ({ context, caller }) => ({ body: data(await changeReceptionistForApi(context, caller, uuidParam((await params).receptionist_id, "receptionist_id"), "archive")) })),
  restoreReceptionist: (request: Request, { params }: Params<"receptionist_id">) => handleApiRequest(request, "restoreReceptionist", async ({ context, caller }) => ({ body: data(await changeReceptionistForApi(context, caller, uuidParam((await params).receptionist_id, "receptionist_id"), "restore")) })),
  makeDefaultReceptionist: (request: Request, { params }: Params<"receptionist_id">) => handleApiRequest(request, "makeDefaultReceptionist", async ({ context, caller }) => ({ body: data(await changeReceptionistForApi(context, caller, uuidParam((await params).receptionist_id, "receptionist_id"), "make_default")) })),
  createCalendarConnectLink: (request: Request) => handleApiRequest(request, "createCalendarConnectLink", async ({ context, caller }) => {
    requireGoogleCalendar();
    if (!calendarSigningConfigured()) throw googleCalendarUnavailable();
    const origin = appOrigin(request);
    return { body: data(await createCalendarConnectLinkForApi(context, caller, { link: ({ businessId }) => createCalendarConnectLink({ origin, businessId }) })) };
  }),
  listCalendarConnections: (request: Request) => handleApiRequest(request, "listCalendarConnections", async ({ context, caller }) => ({ body: { data: await listCalendarConnectionsForApi(context, caller), next_cursor: null, has_more: false } })),
  listAccountCalendars: (request: Request, { params }: Params<"connection_id">) => handleApiRequest(request, "listAccountCalendars", async ({ context, caller }) => {
    const connectionId = uuidParam((await params).connection_id, "connection_id");
    return { body: { data: await listAccountCalendarsForApi(context, caller, connectionId, calendarAccess), next_cursor: null, has_more: false } };
  }),
  updateCalendarConnection: (request: Request, { params }: Params<"connection_id">) => handleApiRequest(request, "updateCalendarConnection", async ({ context, caller }) => {
    const connectionId = uuidParam((await params).connection_id, "connection_id");
    return { body: data(await updateCalendarConnectionForApi(context, caller, connectionId, await readApiBody(request, apiCalendarConnectionUpdateSchema), calendarAccess)) };
  }),
  deleteCalendarConnection: (request: Request, { params }: Params<"connection_id">) => handleApiRequest(request, "deleteCalendarConnection", async ({ context, caller }) => {
    const connectionId = uuidParam((await params).connection_id, "connection_id");
    await deleteCalendarConnectionForApi(context, caller, connectionId);
    return { body: data({ id: connectionId, deleted: true }) };
  }),
  // Alerts belong to the account the key acts as, which RLS lets change only its own: they run with the dashboard's database role.
  getNotificationPreferences: (request: Request) => handleApiRequest(request, "getNotificationPreferences", async ({ context, caller }) => {
    const userId = await resolveActingUserId(context, caller);
    return { body: data(await getNotificationPreferencesForApi(createDomainContext(), caller, { userId, phoneVerified: await hasVerifiedPhone(userId) })) };
  }),
  updateNotificationPreferences: (request: Request) => handleApiRequest(request, "updateNotificationPreferences", async ({ context, caller }) => {
    const body = await readApiBody(request, apiNotificationPreferencesUpdateSchema);
    const userId = await resolveActingUserId(context, caller);
    return { body: data(await updateNotificationPreferencesForApi(createDomainContext(), caller, body, { userId, phoneVerified: await hasVerifiedPhone(userId) })) };
  }),
  listServices: (request: Request) => handleApiRequest(request, "listServices", async ({ context, caller }) => ({ body: { data: await listServicesForApi(context, caller, { includeInactive: booleanParam(request, "include_inactive") }), next_cursor: null, has_more: false } })),
  createService: (request: Request) => handleApiRequest(request, "createService", async ({ context, caller }) => ({ body: data(await createServiceForApi(context, caller, await readApiBody(request, apiServiceCreateSchema))) })),
  updateService: (request: Request, { params }: Params<"service_id">) => handleApiRequest(request, "updateService", async ({ context, caller }) => {
    const serviceId = uuidParam((await params).service_id, "service_id");
    return { body: data(await updateServiceForApi(context, caller, serviceId, await readApiBody(request, apiServiceUpdateSchema))) };
  }),
  deleteService: (request: Request, { params }: Params<"service_id">) => handleApiRequest(request, "deleteService", async ({ context, caller }) => {
    const serviceId = uuidParam((await params).service_id, "service_id");
    await deleteServiceForApi(context, caller, serviceId);
    return { body: data({ id: serviceId, deleted: true }) };
  }),
  listStaff: (request: Request) => handleApiRequest(request, "listStaff", async ({ context, caller }) => ({ body: { data: await listStaffForApi(context, caller), next_cursor: null, has_more: false } })),

  listAiTraces: (request: Request) => handleApiRequest(request, "listAiTraces", async ({ context, caller }) => ({ body: await listAiTracesForApi(context, caller, { ...pageQuery(request), callId: optionalUuidParam(request, "call_id"), conversationId: optionalUuidParam(request, "conversation_id") }) })),
  getAiTrace: (request: Request, { params }: Params<"trace_id">) => handleApiRequest(request, "getAiTrace", async ({ context, caller }) => ({ body: data(await getAiTraceForApi(context, caller, uuidParam((await params).trace_id, "trace_id"))) })),
  listCalls: (request: Request) => handleApiRequest(request, "listCalls", async ({ context, caller }) => ({ body: await listCallsForApi(context, caller, { ...pageQuery(request), startedAfter: dateParam(request, "started_after"), startedBefore: dateParam(request, "started_before"), receptionistId: receptionistQuery(request) }) })),
  getCall: (request: Request, { params }: Params<"call_id">) => handleApiRequest(request, "getCall", async ({ context, caller }) => ({ body: data(await getCallForApi(context, caller, uuidParam((await params).call_id, "call_id"))) })),

  listContacts: (request: Request) => handleApiRequest(request, "listContacts", async ({ context, caller }) => ({ body: await listContactsForApi(context, caller, { ...pageQuery(request), phone: queryParam(request, "phone"), email: queryParam(request, "email"), name: textParam(request, "name", 200) }) })),
  createContact: (request: Request) => handleApiRequest(request, "createContact", async ({ context, caller }) => ({ body: data(await createContactForApi(context, caller, await readApiBody(request, apiContactCreateSchema))) })),
  getContact: (request: Request, { params }: Params<"contact_id">) => handleApiRequest(request, "getContact", async ({ context, caller }) => ({ body: data(await getContactForApi(context, caller, uuidParam((await params).contact_id, "contact_id"))) })),
  updateContact: (request: Request, { params }: Params<"contact_id">) => handleApiRequest(request, "updateContact", async ({ context, caller }) => {
    const contactId = uuidParam((await params).contact_id, "contact_id");
    return { body: data(await updateContactForApi(context, caller, contactId, await readApiBody(request, apiContactUpdateSchema))) };
  }),
  setContactPasscodes: (request: Request) => handleApiRequest(request, "setContactPasscodes", async ({ context, caller }) => ({ body: { data: await setContactPasscodesForApi(context, caller, await readApiBody(request, apiContactPasscodesUpdateSchema)), next_cursor: null, has_more: false } })),
  // The answer is the only copy of each new PIN, so nothing on the way may keep it.
  generateContactPasscodes: (request: Request) => handleApiRequest(request, "generateContactPasscodes", async ({ context, caller }) => ({ body: data(await generateContactPasscodesForApi(context, caller, await readApiBody(request, apiContactPasscodesGenerateSchema))), headers: { "Cache-Control": "no-store" } })),

  listAppointments: (request: Request) => handleApiRequest(request, "listAppointments", async ({ context, caller }) => ({ body: await listAppointmentsForApi(context, caller, { ...pageQuery(request), status: enumParam(request, "status", ["confirmed", "cancelled"] as const), startsAfter: dateParam(request, "starts_after"), startsBefore: dateParam(request, "starts_before"), contactId: queryParam(request, "contact_id") === undefined ? undefined : uuidParam(queryParam(request, "contact_id"), "contact_id") }) })),
  getAvailability: (request: Request) => handleApiRequest(request, "getAvailability", async ({ context, caller }) => {
    const serviceId = uuidParam(queryParam(request, "service_id"), "service_id");
    const startDate = queryParam(request, "start_date");
    if (!startDate) throw new PublicApiError(400, "invalid_request", "start_date is required.", [{ path: "start_date", message: "Required." }]);
    const staffId = queryParam(request, "staff_id") === undefined ? undefined : uuidParam(queryParam(request, "staff_id"), "staff_id");
    return { body: { data: await getAvailabilityForApi(context, caller, { serviceId, startDate, endDate: queryParam(request, "end_date"), staffId }), next_cursor: null, has_more: false } };
  }),
  createAppointment: (request: Request) => handleApiRequest(request, "createAppointment", async ({ context, caller }) => ({ body: data(await createAppointmentForApi(context, caller, await readApiBody(request, apiAppointmentCreateSchema))) })),
  getAppointment: (request: Request, { params }: Params<"appointment_id">) => handleApiRequest(request, "getAppointment", async ({ context, caller }) => ({ body: data(await getAppointmentForApi(context, caller, uuidParam((await params).appointment_id, "appointment_id"))) })),
  cancelAppointment: (request: Request, { params }: Params<"appointment_id">) => handleApiRequest(request, "cancelAppointment", async ({ context, caller }) => ({ body: data(await cancelAppointmentForApi(context, caller, uuidParam((await params).appointment_id, "appointment_id"))) })),
  rescheduleAppointment: (request: Request, { params }: Params<"appointment_id">) => handleApiRequest(request, "rescheduleAppointment", async ({ context, caller }) => {
    const appointmentId = uuidParam((await params).appointment_id, "appointment_id");
    return { body: data(await rescheduleAppointmentForApi(context, caller, appointmentId, await readApiBody(request, apiAppointmentRescheduleSchema))) };
  }),

  listMessages: (request: Request) => handleApiRequest(request, "listMessages", async ({ context, caller }) => ({ body: await listMessagesForApi(context, caller, { ...pageQuery(request), status: enumParam(request, "status", ["open", "done"] as const), receptionistId: receptionistQuery(request) }) })),
  listKnowledgeEntries: (request: Request) => handleApiRequest(request, "listKnowledgeEntries", async ({ context, caller }) => ({ body: await listKnowledgeEntriesForApi(context, caller, { ...pageQuery(request), type: enumParam(request, "type", ["text", "faq"] as const) }) })),
  createKnowledgeEntry: (request: Request) => handleApiRequest(request, "createKnowledgeEntry", async ({ context, caller }) => ({ body: data(await createKnowledgeEntryForApi(context, caller, await readApiBody(request, apiKnowledgeEntryCreateSchema))) })),
  getKnowledgeEntry: (request: Request, { params }: Params<"entry_id">) => handleApiRequest(request, "getKnowledgeEntry", async ({ context, caller }) => ({ body: data(await getKnowledgeEntryForApi(context, caller, uuidParam((await params).entry_id, "entry_id"))) })),
  updateKnowledgeEntry: (request: Request, { params }: Params<"entry_id">) => handleApiRequest(request, "updateKnowledgeEntry", async ({ context, caller }) => {
    const entryId = uuidParam((await params).entry_id, "entry_id");
    return { body: data(await updateKnowledgeEntryForApi(context, caller, entryId, await readApiBody(request, apiKnowledgeEntryUpdateSchema))) };
  }),
  deleteKnowledgeEntry: (request: Request, { params }: Params<"entry_id">) => handleApiRequest(request, "deleteKnowledgeEntry", async ({ context, caller }) => {
    const entryId = uuidParam((await params).entry_id, "entry_id");
    await deleteKnowledgeEntryForApi(context, caller, entryId);
    return { body: data({ id: entryId, deleted: true }) };
  }),
  listKnowledgeSources: (request: Request) => handleApiRequest(request, "listKnowledgeSources", async ({ context, caller }) => ({ body: await listKnowledgeSourcesForApi(context, caller, { ...pageQuery(request), type: enumParam(request, "type", ["website", "page", "file"] as const), status: enumParam(request, "status", ["pending", "processing", "indexed", "error", "cancelled"] as const) }) })),
  createKnowledgeSource: (request: Request) => handleApiRequest(request, "createKnowledgeSource", async ({ context, caller }) => ({ body: data(await createKnowledgeSourceForApi(context, caller, await readApiBody(request, apiKnowledgeSourceCreateSchema))) })),
  getKnowledgeSource: (request: Request, { params }: Params<"source_id">) => handleApiRequest(request, "getKnowledgeSource", async ({ context, caller }) => ({ body: data(await getKnowledgeSourceForApi(context, caller, uuidParam((await params).source_id, "source_id"))) })),
  updateKnowledgeSource: (request: Request, { params }: Params<"source_id">) => handleApiRequest(request, "updateKnowledgeSource", async ({ context, caller }) => {
    const sourceId = uuidParam((await params).source_id, "source_id");
    return { body: data(await updateKnowledgeSourceForApi(context, caller, sourceId, await readApiBody(request, apiKnowledgeSourceUpdateSchema))) };
  }),
  deleteKnowledgeSource: (request: Request, { params }: Params<"source_id">) => handleApiRequest(request, "deleteKnowledgeSource", async ({ context, caller }) => {
    const sourceId = uuidParam((await params).source_id, "source_id");
    await deleteKnowledgeSourceForApi(context, caller, sourceId);
    return { body: data({ id: sourceId, deleted: true }) };
  }),
  expandKnowledgeSource: (request: Request, { params }: Params<"source_id">) => handleApiRequest(request, "expandKnowledgeSource", async ({ context, caller }) => ({ body: data(await expandKnowledgeSourceForApi(context, caller, uuidParam((await params).source_id, "source_id"))) })),
  retryKnowledgeSource: (request: Request, { params }: Params<"source_id">) => handleApiRequest(request, "retryKnowledgeSource", async ({ context, caller }) => ({ body: data(await retryKnowledgeSourceForApi(context, caller, uuidParam((await params).source_id, "source_id"))) })),
  createKnowledgeUpload: (request: Request) => handleApiRequest(request, "createKnowledgeUpload", async ({ context, caller }) => ({ body: data(await createKnowledgeUploadForApi(context, caller, await readApiBody(request, apiKnowledgeUploadCreateSchema), getStorageProvider())) })),
  completeKnowledgeUpload: (request: Request, { params }: Params<"upload_id">) => handleApiRequest(request, "completeKnowledgeUpload", async ({ context, caller }) => {
    const uploadId = uuidParam((await params).upload_id, "upload_id");
    return { body: data(await completeKnowledgeUploadForApi(context, caller, uploadId, await readApiBody(request, apiKnowledgeUploadCompleteSchema), getStorageProvider())) };
  }),
  cancelKnowledgeSource: (request: Request, { params }: Params<"source_id">) => handleApiRequest(request, "cancelKnowledgeSource", async ({ context, caller }) => ({ body: data(await cancelKnowledgeSourceForApi(context, caller, uuidParam((await params).source_id, "source_id"))) })),
  searchKnowledge: (request: Request) => handleApiRequest(request, "searchKnowledge", async ({ context, caller }) => {
    const input = await readApiBody(request, apiKnowledgeSearchSchema);
    return { body: data(await searchKnowledgeForApi(context, caller, input, { callAnswer: knowledgeCallAnswer })) };
  }),
  listStarterIndustries: (request: Request) => handleApiRequest(request, "listStarterIndustries", async () => {
    requireStarterKnowledge();
    return { body: { data: listStarterIndustriesForApi(), next_cursor: null, has_more: false } };
  }),
  getStarterKnowledge: (request: Request) => handleApiRequest(request, "getStarterKnowledge", async ({ context, caller }) => {
    requireStarterKnowledge();
    return { body: data(await getStarterKnowledgeForApi(context, caller)) };
  }),
  applyStarterKnowledge: (request: Request) => handleApiRequest(request, "applyStarterKnowledge", async ({ context, caller }) => {
    requireStarterKnowledge();
    return { body: data(await applyStarterKnowledgeForApi(context, caller, await readApiBody(request, apiStarterKnowledgeApplySchema))) };
  }),
  removeStarterKnowledge: (request: Request) => handleApiRequest(request, "removeStarterKnowledge", async ({ context, caller }) => {
    requireStarterKnowledge();
    return { body: data(await removeStarterKnowledgeForApi(context, caller)) };
  }),
  // An upgrade reaches every business with the industry's starter knowledge, so only the operator's own keys run one.
  upgradeStarterKnowledge: (request: Request) => handleApiRequest(request, "upgradeStarterKnowledge", async ({ context, credential, actingUserId }) => {
    requireStarterKnowledge();
    requireOperatorKey(credential, "upgrade businesses' starter knowledge");
    const body = await readApiBody(request, apiStarterKnowledgeUpgradeCreateSchema);
    // A business that fails is reported and left for the next run; the others go on.
    const onError = (error: unknown, businessId: string) => runAfterResponse(() => reportServerError(error, { operation: "public_api.upgradeStarterKnowledge", businessId }));
    const result = await upgradeStarterKnowledgeForApi(context, { key: { platformKeyId: credential.platformKeyId, partnerId: credential.partnerId, actingUserId }, body, onError });
    return { status: body.dry_run ? 200 : 202, body: data(result) };
  }),

  ...surveyRoutes,
  ...packageRoutes,

  listWebhooks: (request: Request) => handleApiRequest(request, "listWebhooks", async ({ context, caller }) => ({ body: { data: (await listWebhookEndpoints(context, { businessId: caller.businessId, manager: webhookManager(caller) })).map(toApiEndpoint), next_cursor: null, has_more: false } })),
  createWebhook: (request: Request) => handleApiRequest(request, "createWebhook", async ({ context, caller, credential }) => {
    const body = await readApiBody(request, apiWebhookEndpointCreateSchema);
    requireEventScopes(credential, body.events);
    const created = await createWebhookEndpoint(context, { businessId: caller.businessId, manager: webhookManager(caller), url: body.url, events: body.events, description: body.description });
    return { body: data({ ...toApiEndpoint(created.endpoint), secret: created.secret }) };
  }),
  getWebhook: (request: Request, { params }: Params<"webhook_id">) => handleApiRequest(request, "getWebhook", async ({ context, caller }) => ({ body: data(toApiEndpoint(await getWebhookEndpoint(context, { businessId: caller.businessId, manager: webhookManager(caller), endpointId: uuidParam((await params).webhook_id, "webhook_id") }))) })),
  updateWebhook: (request: Request, { params }: Params<"webhook_id">) => handleApiRequest(request, "updateWebhook", async ({ context, caller, credential }) => {
    const endpointId = uuidParam((await params).webhook_id, "webhook_id");
    const body = await readApiBody(request, apiWebhookEndpointUpdateSchema);
    // A new url redirects the endpoint's existing events, so check those too.
    if (body.events !== undefined || body.url !== undefined) requireEventScopes(credential, body.events ?? (await getWebhookEndpoint(context, { businessId: caller.businessId, manager: webhookManager(caller), endpointId })).events);
    return { body: data(toApiEndpoint(await updateWebhookEndpoint(context, { businessId: caller.businessId, manager: webhookManager(caller), endpointId, url: body.url, events: body.events, description: body.description, status: body.status }))) };
  }),
  deleteWebhook: (request: Request, { params }: Params<"webhook_id">) => handleApiRequest(request, "deleteWebhook", async ({ context, caller }) => {
    const endpointId = uuidParam((await params).webhook_id, "webhook_id");
    await deleteWebhookEndpoint(context, { businessId: caller.businessId, manager: webhookManager(caller), endpointId });
    return { body: data({ id: endpointId, deleted: true }) };
  }),
  testWebhook: (request: Request, { params }: Params<"webhook_id">) => handleApiRequest(request, "testWebhook", async ({ context, caller }) => ({ body: data(await sendWebhookTestEvent(context, { businessId: caller.businessId, manager: webhookManager(caller), endpointId: uuidParam((await params).webhook_id, "webhook_id") })) })),
};
