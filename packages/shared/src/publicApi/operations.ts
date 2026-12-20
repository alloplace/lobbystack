import { z } from "zod";
import { DEFAULT_APP_NAME } from "../branding";
import { INFO_PACKAGE_EMAIL_STATUSES } from "../infoPackages";
import { SURVEY_RESULTS_NONE, surveyResponseChannels } from "../surveys/results";

import { BUSINESS_HEADER, CONTACT_PASSCODES_MAX_PER_REQUEST, PUBLIC_API_AVAILABILITY_MAX_DAYS, PUBLIC_API_DEFAULT_PAGE_SIZE, PUBLIC_API_DEFAULT_RATE_LIMIT_PER_MINUTE, PUBLIC_API_MAX_PAGE_SIZE, PUBLIC_API_VERSION, WEBHOOK_TEST_EVENT_TYPE, apiKeyScopes, businessApiKeyScopes, webhookEventScope, webhookEventTypes, type ApiKeyScope, type BusinessApiKeyScope, type WebhookEventType } from "./constants";
import {
  apiAccountCalendarSchema,
  apiAppointmentCreateSchema,
  apiAppointmentRescheduleSchema,
  apiAppointmentSchema,
  apiAvailabilitySlotSchema,
  apiBillingCatalogApplySchema,
  apiBillingCatalogLinkSchema,
  apiBillingCatalogRunSchema,
  apiBillingPlansSchema,
  apiBillingCatalogSchema,
  apiBillingCodeCreateSchema,
  apiBillingCodeSchema,
  apiBillingSchema,
  apiBillingUpdateSchema,
  apiBusinessCreateSchema,
  apiBusinessSchema,
  apiBusinessSummarySchema,
  apiUserCreateSchema,
  apiUserSchema,
  apiBusinessUpdateSchema,
  apiCallDetailSchema,
  apiAiTraceSchema,
  apiAiTraceDetailSchema,
  apiCallSchema,
  apiCalendarConnectionSchema,
  apiCalendarConnectionUpdateSchema,
  apiCalendarConnectLinkSchema,
  apiCheckoutCreateSchema,
  apiClaimLinkCreateSchema,
  apiClaimLinkSchema,
  apiCheckoutSchema,
  apiPackCheckoutCreateSchema,
  apiPackCheckoutSchema,
  apiSubscriptionChangeSchema,
  apiContactCreateSchema,
  apiContactPasscodesGenerateSchema,
  apiContactPasscodesUpdateSchema,
  apiContactSchema,
  apiContactUpdateSchema,
  apiDeletedSchema,
  apiErrorSchema,
  apiGeneratedContactPasscodesSchema,
  apiKnowledgeAudienceChangeResultSchema,
  apiKnowledgeAudienceChangeSchema,
  apiKnowledgeEntryCreateSchema,
  apiKnowledgeEntrySchema,
  apiKnowledgeEntryUpdateSchema,
  apiKnowledgeSearchResultSchema,
  apiKnowledgeSearchSchema,
  apiKnowledgeSourceCreateSchema,
  apiKnowledgeSourceSchema,
  apiKnowledgeSourceUpdateSchema,
  apiKnowledgeUploadCompleteSchema,
  apiKnowledgeUploadCreateSchema,
  apiKnowledgeUploadSchema,
  apiManagedPlanCreateSchema,
  apiMeSchema,
  apiMessageSchema,
  apiNotificationPreferencesSchema,
  apiNotificationPreferencesUpdateSchema,
  apiOnboardingCompleteSchema,
  apiOnboardingSchema,
  apiOnboardingUpdateSchema,
  apiPhoneNumberClaimCreateSchema,
  apiPhoneNumberClaimSchema,
  apiPhoneNumberOfferSchema,
  apiPhoneNumberSchema,
  apiPhoneNumberSearchSchema,
  apiPhoneNumberUpdateSchema,
  apiPublicProfileSchema,
  apiPublicProfileUpdateSchema,
  apiUnansweredQuestionAnswerSchema,
  apiUnansweredQuestionDismissedSchema,
  apiUnansweredQuestionSchema,
  apiWebsiteRuleCreateSchema,
  apiWebsiteRuleSchema,
  apiReceptionistSchema,
  apiReceptionistUpdateSchema,
  apiRuleCreateSchema,
  apiRuleReorderSchema,
  apiRuleSchema,
  apiRuleUpdateSchema,
  apiServiceCreateSchema,
  apiServiceSchema,
  apiServiceUpdateSchema,
  apiStaffSchema,
  apiTeamInvitationCreateSchema,
  apiTeamInvitationSchema,
  apiTeamMemberSchema,
  apiTeamMemberUpdateSchema,
  apiTeamSchema,
  apiWebhookEndpointCreateSchema,
  apiWebhookEndpointSchema,
  apiWebhookEndpointUpdateSchema,
  apiWebhookEndpointWithSecretSchema,
  apiWebhookEventSchemas,
  apiWebhookTestEventSchema,
  apiWebhookTestResultSchema,
  apiWidgetKeyCreateSchema,
  apiWidgetKeyCreatedSchema,
  apiWidgetKeySchema,
  apiWidgetKeyUpdateSchema,
} from "./schemas";
import { apiStarterIndustrySchema, apiStarterKnowledgeApplySchema, apiStarterKnowledgeRemovedSchema, apiStarterKnowledgeSchema, apiStarterKnowledgeUpgradeCreateSchema, apiStarterKnowledgeUpgradeSchema } from "./starterKnowledgeSchemas";
import { apiReceptionistLocationSchema, apiReceptionistLocationUpdateSchema } from "./locationSchemas";
import { apiReceptionistHoursSchema, apiReceptionistHoursUpdateSchema } from "./receptionistHoursSchemas";
import { apiTextReplySettingsSchema, apiTextReplySettingsUpdateSchema, apiTextReplySettingsUpdatedSchema } from "./textReplySchemas";
import { apiTextSchema } from "./textSchemas";
import { apiReceptionistCreateSchema, apiReceptionistProfileSchema, apiReceptionistProfileUpdateSchema, apiReceptionistReorderSchema } from "./receptionistSchemas";
import { apiQrLinkCreateSchema, apiQrLinkDetailSchema, apiQrLinkSchema, apiQrLinkUpdateSchema } from "./qrLinkSchemas";
import { apiInfoPackageDetailSchema, apiInfoPackageEmailSchema, apiInfoPackageSchema, apiInfoPackageSendSchema } from "./packageSchemas";
import { apiSurveyCreateSchema, apiSurveyDetailSchema, apiSurveyPublishSchema, apiSurveyResponseSchema, apiSurveySchema, apiSurveyUpdateSchema } from "./surveySchemas";
import { apiBillingTopUpCreateSchema, apiBillingTopUpSchema, apiTopUpCheckoutCreateSchema, apiTopUpCheckoutSchema } from "./topUpSchemas";

type Param = { name: string; in: "path" | "query" | "header"; required?: boolean; description: string; schema: Record<string, unknown> };

export type ApiOperation = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  /** Older paths that serve the same operation, kept for the clients written before path. */
  aliases?: readonly string[];
  summary: string;
  description?: string;
  tag: string;
  /** null: any valid key may call it. */
  scope: ApiKeyScope | null;
  /**
   * Most operations act on one business: a per-business key's own, or the one
   * a platform key names in the LobbyStack-Business header. optional: a
   * platform key may leave the header out. none: the operation acts on no one
   * business, so only platform keys may call it.
   */
  business?: "optional" | "none";
  params?: Param[];
  list?: boolean;
  /** true: Idempotency-Key makes retries safe. required: the request must send one. */
  idempotent?: boolean | "required";
  request?: string;
  response: string;
  status: 200 | 201 | 202;
};

const idParam = (name: string, what: string): Param => ({ name, in: "path", required: true, description: `The ${what} id.`, schema: { type: "string", format: "uuid" } });
const pageParams: Param[] = [
  { name: "limit", in: "query", description: `Items per page, 1 to ${PUBLIC_API_MAX_PAGE_SIZE}. Defaults to ${PUBLIC_API_DEFAULT_PAGE_SIZE}.`, schema: { type: "integer", minimum: 1, maximum: PUBLIC_API_MAX_PAGE_SIZE } },
  { name: "cursor", in: "query", description: "The next_cursor value from the previous page.", schema: { type: "string" } },
];

/** What narrows a survey's responses, as the filters of its results page do. */
/** What narrows the package emails, as the Sent log's filters do. */
const packageEmailFilterParams: Param[] = [
  { name: "package_id", in: "query", description: "Only this package's emails, from GET /packages.", schema: { type: "string", format: "uuid" } },
  { name: "call_id", in: "query", description: "Only the emails asked for on this call, from GET /calls.", schema: { type: "string", format: "uuid" } },
  { name: "contact_id", in: "query", description: "Only the emails to this contact, from GET /contacts.", schema: { type: "string", format: "uuid" } },
  { name: "status", in: "query", description: "Only the emails with this status, such as requested for the requests waiting for the team.", schema: { type: "string", enum: [...INFO_PACKAGE_EMAIL_STATUSES] } },
];

const surveyResponseFilterParams: Param[] = [
  { name: "start_date", in: "query", description: "Only responses that started on this day or later, YYYY-MM-DD. A day runs from midnight to midnight in the business's time zone.", schema: { type: "string", format: "date" } },
  { name: "end_date", in: "query", description: "Only responses that started on this day or earlier, YYYY-MM-DD.", schema: { type: "string", format: "date" } },
  { name: "channel", in: "query", description: "voice for phone calls, web_voice for calls from a browser, or web_chat for website chats.", schema: { type: "string", enum: [...surveyResponseChannels] } },
  { name: "receptionist_id", in: "query", description: "Only the responses this receptionist took, from GET /receptionists.", schema: { type: "string", format: "uuid" } },
  { name: "qr_link_id", in: "query", description: `Only the responses this QR link brought, from GET /qr-links, or ${SURVEY_RESULTS_NONE} for the ones no QR link brought.`, schema: { type: "string" } },
  { name: "language", in: "query", description: `Only the responses in this language, as a code such as en, or ${SURVEY_RESULTS_NONE} for the ones whose language isn't known.`, schema: { type: "string" } },
  { name: "cohort_id", in: "query", description: "Only the responses in this cohort.", schema: { type: "string", format: "uuid" } },
  { name: "include_tests", in: "query", description: "true also lists the team's own test conversations.", schema: { type: "boolean" } },
  { name: "include_repeats", in: "query", description: "true also lists repeats: what a person answered again within the survey's repeat_days of their response that counts.", schema: { type: "boolean" } },
];

/**
 * Every v1 endpoint. Route handlers look up their required scope here, so the
 * scope the docs list is the scope the server enforces.
 */
export const apiOperations = {
  getMe: { method: "GET", path: "/me", tag: "Business", summary: "Check an API key", description: "Returns the key and its business. Any valid key can call it, whatever its scopes, so integrations use it to test a connection. A platform key can call it without the LobbyStack-Business header.", scope: null, business: "optional", response: "Me", status: 200 },
  getBusiness: { method: "GET", path: "/business", tag: "Business", summary: "Get the business", scope: "business:read", response: "Business", status: 200 },
  updateBusiness: { method: "PATCH", path: "/business", tag: "Business", summary: "Update the business", description: "Updates basic fields and opening hours. Sending hours replaces the whole week.", scope: "business:write", request: "BusinessUpdate", response: "Business", status: 200 },
  createBusiness: { method: "POST", path: "/businesses", tag: "Platform", summary: "Create a business", description: "Platform keys only. Creates a business owned by the account in the key's owner_email, and lets every key of the same partner act on it. Idempotency-Key is required: a retry with the same value returns the business it created, however much later, and a different body with that value is a 422.", scope: "businesses:create", business: "none", idempotent: "required", request: "BusinessCreate", response: "Business", status: 201 },
  listBusinesses: { method: "GET", path: "/businesses", tag: "Platform", summary: "List onboarded businesses", description: "Platform keys only. Lists the active businesses the key's partner onboarded, newest first.", scope: "business:read", business: "none", list: true, params: [...pageParams], response: "BusinessSummary", status: 200 },
  createUser: { method: "POST", path: "/users", tag: "Platform", summary: "Create a user", description: "Platform keys only. Creates an account with no password and an unverified email, and emails the person a link to set a password, which also verifies the email. Use it for an owner who has no account yet, then send them a claim link. An email that already has an account is a 409. Idempotency-Key is required: a retry with the same value returns the account it created, and a different email with that value is a 422. A platform key can create 20 accounts an hour; a retry doesn't count.", scope: "users:create", business: "none", idempotent: "required", request: "UserCreate", response: "User", status: 201 },
  getReceptionist: { method: "GET", path: "/receptionist", tag: "Receptionist", summary: "Get the receptionist settings", description: "How the receptionist greets callers, what it says about the business, when it transfers calls and what it may book: the default receptionist's, or another's with receptionist_id.", scope: "business:read", params: [{ name: "receptionist_id", in: "query", description: "The receptionist whose settings these are, from GET /receptionists. Left out, the default receptionist's.", schema: { type: "string", format: "uuid" } }], response: "Receptionist", status: 200 },
  updateReceptionist: { method: "PATCH", path: "/receptionist", tag: "Receptionist", summary: "Update the receptionist settings", description: "Changes the fields sent and leaves the rest: the default receptionist's, or another's with receptionist_id. summary, recording_notice and appointment_change_policy are the business's, so they change for every receptionist. Calls and chats pick up the change once the business snapshot refreshes. The business default caller language is locale on PATCH /business; another receptionist's is locale on PATCH /receptionists/{receptionist_id}.", scope: "business:write", params: [{ name: "receptionist_id", in: "query", description: "The receptionist whose settings these are, from GET /receptionists. Left out, the default receptionist's.", schema: { type: "string", format: "uuid" } }], request: "ReceptionistUpdate", response: "Receptionist", status: 200 },
  listReceptionists: { method: "GET", path: "/receptionists", tag: "Receptionist", summary: "List receptionists", description: "The business's receptionists, the default one first, then in the business's order, all in one page: those that aren't archived, or the archived ones with archived=true. Each says how many numbers, widget keys and QR links open it.", scope: "business:read", list: true, params: [{ name: "archived", in: "query", description: "true lists the archived receptionists instead.", schema: { type: "boolean" } }], response: "ReceptionistProfile", status: 200 },
  getReceptionistProfile: { method: "GET", path: "/receptionists/{receptionist_id}", tag: "Receptionist", summary: "Get a receptionist", description: "Archived receptionists too.", scope: "business:read", params: [idParam("receptionist_id", "receptionist")], response: "ReceptionistProfile", status: 200 },
  createReceptionist: { method: "POST", path: "/receptionists", tag: "Receptionist", summary: "Add a receptionist", description: "Adds an active receptionist with the default receptionist's greeting, instructions and booking, or those of copy_from_id. It goes last in the order, or into name order while the receptionists go by name. A 409 plan_limit_reached when the plan's active receptionists are all in use, which a plan with more fixes, and a 409 conflict when the business already keeps the deployment's most or the page address is taken. Send location to give it its own address in the same request; where receptionists are listings, a listing needs one, and a body without it is a 400 naming location.street_name.", scope: "business:write", idempotent: true, request: "ReceptionistCreate", response: "ReceptionistProfile", status: 201 },
  updateReceptionistProfile: { method: "PATCH", path: "/receptionists/{receptionist_id}", tag: "Receptionist", summary: "Update a receptionist", description: "Changes its name, what it helps with, page address, language, knowledge or listing. Values it already has change nothing. Restore an archived receptionist before changing it.", scope: "business:write", params: [idParam("receptionist_id", "receptionist")], request: "ReceptionistProfileUpdate", response: "ReceptionistProfile", status: 200 },
  pauseReceptionist: { method: "POST", path: "/receptionists/{receptionist_id}/pause", tag: "Receptionist", summary: "Pause a receptionist", description: "Its numbers, widget keys and QR links answer as the default receptionist until it's resumed. The default receptionist can't be paused. Pausing a paused one changes nothing.", scope: "business:write", params: [idParam("receptionist_id", "receptionist")], response: "ReceptionistProfile", status: 200 },
  resumeReceptionist: { method: "POST", path: "/receptionists/{receptionist_id}/resume", tag: "Receptionist", summary: "Resume a receptionist", description: "It answers its numbers, widget keys and QR links again. A 409 plan_limit_reached when the plan's active receptionists are all in use.", scope: "business:write", params: [idParam("receptionist_id", "receptionist")], response: "ReceptionistProfile", status: 200 },
  archiveReceptionist: { method: "POST", path: "/receptionists/{receptionist_id}/archive", tag: "Receptionist", summary: "Archive a receptionist", description: "It leaves the list, and its numbers, widget keys and QR links answer as the default receptionist; its calls, chats and questions keep it. The default receptionist can't be archived. Archiving an archived one changes nothing.", scope: "business:write", params: [idParam("receptionist_id", "receptionist")], response: "ReceptionistProfile", status: 200 },
  restoreReceptionist: { method: "POST", path: "/receptionists/{receptionist_id}/restore", tag: "Receptionist", summary: "Restore a receptionist", description: "Brings an archived receptionist back, last in the order. It comes back paused when the plan's active receptionists are all in use, and with a numbered page address when another took its own. Restoring one that isn't archived changes nothing.", scope: "business:write", params: [idParam("receptionist_id", "receptionist")], response: "ReceptionistProfile", status: 200 },
  makeDefaultReceptionist: { method: "POST", path: "/receptionists/{receptionist_id}/make-default", tag: "Receptionist", summary: "Make a receptionist the default", description: "It answers the business page and whatever names no receptionist, in the business's language, from every knowledge entry; where receptionists are listings it keeps the knowledge it had. The previous default keeps its numbers, widget keys and links. A paused receptionist can't be the default.", scope: "business:write", params: [idParam("receptionist_id", "receptionist")], response: "ReceptionistProfile", status: 200 },
  getReceptionistLocation: { method: "GET", path: "/receptionists/{receptionist_id}/location", tag: "Receptionist", summary: "Get a receptionist's location", description: "Its address and About this location, which its calls and chats read before any knowledge, its page shows and its QR signs name. A 404 not_found when it has none: it then gives the business page's address while the page is published, except where receptionists are listings, where a listing without one gives no address. Archived receptionists too.", scope: "business:read", params: [idParam("receptionist_id", "receptionist")], response: "ReceptionistLocation", status: 200 },
  updateReceptionistLocation: { method: "PATCH", path: "/receptionists/{receptionist_id}/location", tag: "Receptionist", summary: "Set a receptionist's location", description: "Gives the receptionist a location, or changes the fields sent and keeps the rest; an empty string or null removes a field. A new location without country_code takes the business page's country, and is a 400 when the page has none. A location needs a street, a city or a postal code, and a unit or street number only with its street; in Canada and the United States the province or state is a two-letter code and the postal code is in the country's form. About this location is up to 2,000 characters and about 1,000 tokens. Each refusal is a 400 naming the field in details. Values it already has change nothing. An archived receptionist is a 409: restore it first. Calls and chats pick up the change once the business snapshot refreshes.", scope: "business:write", params: [idParam("receptionist_id", "receptionist")], request: "ReceptionistLocationUpdate", response: "ReceptionistLocation", status: 200 },
  deleteReceptionistLocation: { method: "DELETE", path: "/receptionists/{receptionist_id}/location", tag: "Receptionist", summary: "Remove a receptionist's location", description: "Its calls, chats and page then give the business page's address while the page is published, as before it had one. Removing a location it doesn't have changes nothing. Where receptionists are listings, a listing keeps its address: removing one it has is a 409 conflict whose details name street_name with the code listing_address. An archived receptionist is a 409.", scope: "business:write", params: [idParam("receptionist_id", "receptionist")], response: "Deleted", status: 200 },
  getReceptionistHours: { method: "GET", path: "/receptionists/{receptionist_id}/hours", tag: "Receptionist", summary: "Get a receptionist's opening hours", description: "The week its calls and chats give, its page shows and bookings from its calls and chats must fit: its own when own is true, else the business's. Archived receptionists too.", scope: "business:read", params: [idParam("receptionist_id", "receptionist")], response: "ReceptionistHours", status: 200 },
  replaceReceptionistHours: { method: "PATCH", path: "/receptionists/{receptionist_id}/hours", tag: "Receptionist", summary: "Set a receptionist's opening hours", description: "Gives the receptionist a week of its own, replacing any it had, such as a store open on Saturdays when the office isn't. Its calls and chats then give these hours, its page shows them, and bookings from its calls and chats must fit them; dashboard and API bookings keep the business's. Windows that overlap, more than four on a day or a close before the open are a 400 naming hours in details. The default receptionist keeps the business's hours: a 409. An archived receptionist is a 409: restore it first. The same week again changes nothing. Calls and chats pick up the change once the business snapshot refreshes.", scope: "business:write", params: [idParam("receptionist_id", "receptionist")], request: "ReceptionistHoursUpdate", response: "ReceptionistHours", status: 200 },
  deleteReceptionistHours: { method: "DELETE", path: "/receptionists/{receptionist_id}/hours", tag: "Receptionist", summary: "Remove a receptionist's opening hours", description: "It then keeps the business's hours, as before it had its own. Removing hours it doesn't have changes nothing. An archived receptionist is a 409.", scope: "business:write", params: [idParam("receptionist_id", "receptionist")], response: "Deleted", status: 200 },
  getTextReplySettings: { method: "GET", path: "/text-reply-settings", tag: "Receptionist", summary: "Get the Answer texts setting", description: "Whether the receptionists answer the texts people send the business's number, whether the business texts from a Canadian local number of its own, the only kind replies go out from, and whether each receptionist answers its own texts. A 404 while the deployment doesn't answer texts, as the dashboard then shows nothing of it.", scope: "business:read", response: "TextReplySettings", status: 200 },
  updateTextReplySettings: { method: "PATCH", path: "/text-reply-settings", tag: "Receptionist", summary: "Turn Answer texts on or off", description: "mode always has the receptionists of the business answer texts from Canadian phones, each unless its own texts are off; off leaves every text to the team. receptionists switches each receptionist named on or off, the others staying as they are. Turning the business's on is a 409 until the business texts from a Canadian local number of its own (canadian_number). Turning it, or a receptionist, on leaves with the team the open text conversations a team member wrote in during the last 12 hours (kept_with_team). An unknown receptionist is a 404 and an archived one a 409, and then nothing in the request changes. Turning off always works, and what already is changes nothing. A 404 while the deployment doesn't answer texts.", scope: "business:write", request: "TextReplySettingsUpdate", response: "TextReplySettingsUpdated", status: 200 },
  reorderReceptionists: { method: "POST", path: "/receptionists/reorder", tag: "Receptionist", summary: "Put the receptionists in order", description: "Send every receptionist that isn't archived once, in the new order, which pickers and the business page follow after the default receptionist. Returns them as GET /receptionists lists them.", scope: "business:write", list: true, request: "ReceptionistReorder", response: "ReceptionistProfile", status: 200 },
  listQrLinks: { method: "GET", path: "/qr-links", tag: "QR links", summary: "List QR links", description: "The business's QR links, newest first, all in one page, each with its scans.", scope: "business:read", list: true, params: [{ name: "receptionist_id", in: "query", description: "Only the links that name this receptionist, which leaves out external links.", schema: { type: "string", format: "uuid" } }, { name: "status", in: "query", description: "active or paused.", schema: { type: "string", enum: ["active", "paused"] } }], response: "QrLink", status: 200 },
  createQrLink: { method: "POST", path: "/qr-links", tag: "QR links", summary: "Make a QR link", description: "Makes a short link, for a printed sign, to a receptionist's page or, with external_url, to a web address on another website; either way each scan is counted. A 404 when the receptionist is unknown or archived; a paused one is fine, and its link opens the default receptionist until it resumes. A 400 for a web address that isn't https, is on a private name or an IP address, or is on this dashboard's own domain. A 409 once the business keeps 1,000 links.", scope: "business:write", idempotent: true, request: "QrLinkCreate", response: "QrLink", status: 201 },
  getQrLink: { method: "GET", path: "/qr-links/{qr_link_id}", tag: "QR links", summary: "Get a QR link", description: "With its scans per day.", scope: "business:read", params: [idParam("qr_link_id", "QR link"), { name: "days", in: "query", description: "How many UTC days of scans, today included: 1 to 400. Scans are kept 13 months.", schema: { type: "integer", minimum: 1, maximum: 400, default: 30 } }], response: "QrLinkDetail", status: 200 },
  updateQrLink: { method: "PATCH", path: "/qr-links/{qr_link_id}", tag: "QR links", summary: "Update a QR link", description: "Changes its label or status, and its receptionist or, for an external link, its web address; a link stays the kind it was made, so a 400 for the other one's field. Its code never changes, so printed signs keep working. Values it already has change nothing.", scope: "business:write", params: [idParam("qr_link_id", "QR link")], request: "QrLinkUpdate", response: "QrLink", status: 200 },
  listRules: { method: "GET", path: "/rules", tag: "Receptionist", summary: "List rules", description: "Every rule, active or not, in the order the receptionist reads them, all in one page. Calls follow the first 50 active rules.", scope: "business:read", list: true, response: "Rule", status: 200 },
  createRule: { method: "POST", path: "/rules", tag: "Receptionist", summary: "Add a rule", description: "Adds an instruction the receptionist follows, after the existing rules. A business can have up to 100 rules; one more is a 409.", scope: "business:write", idempotent: true, request: "RuleCreate", response: "Rule", status: 201 },
  updateRule: { method: "PATCH", path: "/rules/{rule_id}", tag: "Receptionist", summary: "Update a rule", description: "Changes the fields sent. Values the rule already has change nothing.", scope: "business:write", params: [idParam("rule_id", "rule")], request: "RuleUpdate", response: "Rule", status: 200 },
  deleteRule: { method: "DELETE", path: "/rules/{rule_id}", tag: "Receptionist", summary: "Delete a rule", scope: "business:write", params: [idParam("rule_id", "rule")], response: "Deleted", status: 200 },
  reorderRules: { method: "POST", path: "/rules/reorder", tag: "Receptionist", summary: "Put the rules in order", description: "Send every rule id once, in the new order. Returns the rules in that order.", scope: "business:write", list: true, request: "RuleReorder", response: "Rule", status: 200 },
  getBilling: { method: "GET", path: "/billing", tag: "Billing", summary: "Get the plan and spending", scope: "billing:manage", response: "Billing", status: 200 },
  updateBilling: { method: "PATCH", path: "/billing", tag: "Billing", summary: "Set the spending cap", description: "Sets or removes the cap on a Starter or Pro plan's usage over its allowance each month. Another plan is a 409.", scope: "billing:manage", request: "BillingUpdate", response: "Billing", status: 200 },
  createCheckout: { method: "POST", path: "/billing/checkout", tag: "Billing", summary: "Start a checkout", description: "Asks the billing provider for a page where the customer pays for a plan. Poll GET /billing/checkout/{checkout_id} until status is ready, then send them checkout_url. As in the dashboard, a free business or one on a prepaid pack can buy either plan, and a Starter business can move to Pro. Once a new subscription starts, it ends the business's packs, active and frozen ones alike, and the minutes left on them, with no refund. A Starter business already pays, so its move to Pro needs no page: the provider changes that subscription and charges the difference to the saved payment method, and status becomes changed. Other changes happen in the provider's billing portal and are a 409, as are a managed plan and a plan this deployment doesn't sell. With plan promo and a promo_code, it sells the plan the code unlocks, with that plan's discount, to a free business, one on a prepaid pack, or a Starter or Pro business; one that already pays has its subscription moved, as above. A code that doesn't work for the business, for any reason, is a 400 on promo_code. A business can try 10 codes an hour, a key 20 across the businesses it reaches, and the person the key acts for 20, with their dashboard and their other keys. Each new checkout is a call to the provider, so a business can start 10 an hour, and the person it is made out to 20 across businesses, with the dashboard's; past either it is a 429. The same plan, interval and billing_email asked for again while that person's checkout is still pending or processing returns that checkout, which counts nothing. Otherwise a business that already pays changes plan one checkout at a time, so a new one while another of its checkouts is pending or processing is a 409. For any business, a new checkout while one of its pack checkouts is pending or processing is a 409 too. With a platform key the checkout is made out to the business's owner, so a business nobody has claimed yet is a 409. Each business has its own customer at the provider, made on its first checkout with the payer's email or billing_email, and one email can pay for any number of businesses: on Polar the customer is a team customer the email owns. A checkout whose email the provider doesn't accept ends in error, and another with a different billing_email works.", scope: "billing:manage", idempotent: true, request: "CheckoutCreate", response: "Checkout", status: 202 },
  listBillingPlans: { method: "GET", path: "/billing/plans", tag: "Billing", summary: "List the plans", description: "The standard plans this deployment offers, as the dashboard's plan cards show them: what each includes, its overage rates, and its prices with whether checkout can sell them here. They come from the deployment's billing catalog once a billing.json is applied, in its currency, and before that from the running code, in US dollars. Every business sees the same plans.", scope: "billing:manage", response: "BillingPlans", status: 200 },
  getCheckout: { method: "GET", path: "/billing/checkout/{checkout_id}", tag: "Billing", summary: "Check a checkout", scope: "billing:manage", params: [idParam("checkout_id", "checkout")], response: "Checkout", status: 200 },
  createPackCheckout: { method: "POST", path: "/billing/packs/checkout", tag: "Billing", summary: "Start a checkout for a prepaid pack", description: "Asks the billing provider for a page where the customer pays once for a prepaid pack of minutes. Poll GET /billing/packs/checkout/{checkout_id} until status is ready, then send them checkout_url. A free business, one on a pack already, and one on a monthly Starter or Pro plan can buy one; on a monthly plan, the pack replaces the plan once paid, and the plan ends. A business that pays for a yearly plan is a 409 until that plan ends, as is one with a payment past due until it is settled, and one whose upgrade still waits for its payment. A managed plan, a self-hosted deployment, the Enterprise plan and a pack this deployment doesn't sell are a 409 too. A business makes one purchase at a time, so a new checkout while a plan checkout, a subscription change or another pack checkout of the business is pending or processing is a 409. The same pack and billing_email asked for again while that person's checkout is still pending or processing returns that checkout, which counts nothing. Each new checkout is a call to the provider, and counts toward a checkout's limits: past them it is a 429. With a platform key the checkout is made out to the business's owner, so a business nobody has claimed yet is a 409. Each business has its own customer at the provider, made on its first checkout with the payer's email or billing_email, and one email can pay for any number of businesses: on Polar the customer is a team customer the email owns. A checkout whose email the provider doesn't accept fails, and another with a different billing_email works.", scope: "billing:manage", idempotent: true, request: "PackCheckoutCreate", response: "PackCheckout", status: 202 },
  getPackCheckout: { method: "GET", path: "/billing/packs/checkout/{checkout_id}", tag: "Billing", summary: "Check a checkout for a prepaid pack", scope: "billing:manage", params: [idParam("checkout_id", "pack checkout")], response: "PackCheckout", status: 200 },
  cancelBillingPlan: { method: "POST", path: "/billing/cancellation", tag: "Billing", summary: "Cancel the plan at its renewal", description: "Asks the billing provider to end the business's subscription at its renewal. The business keeps the plan until then, usage past its allowance until then is still invoiced, and then it is on the free plan. A plan already set to end is a 409. Only on a billing provider that does this in the app, Stripe; on Polar it happens in the provider's billing portal, and the request is a 409. A business without a live subscription is a 404, and one on a managed plan a 409, as is a change while another change or checkout of the business is pending or processing. The same change asked for again while the person's earlier one is still pending or processing returns that one. Each new change is a call to the provider, and counts toward a checkout's limits: past them it is a 429. With a platform key the change is made in the name of the business's owner. Poll GET /billing/subscription-changes/{change_id} until status is changed or error.", scope: "billing:manage", idempotent: true, response: "SubscriptionChange", status: 202 },
  resumeBillingPlan: { method: "DELETE", path: "/billing/cancellation", tag: "Billing", summary: "Resume a cancelled plan", description: "Undoes a cancellation before the renewal, so the plan renews again. A plan not set to end is a 409. Only on a billing provider that does this in the app, Stripe; on Polar it happens in the provider's billing portal, and the request is a 409. A business without a live subscription is a 404, and one on a managed plan a 409, as is a change while another change or checkout of the business is pending or processing. The same change asked for again while the person's earlier one is still pending or processing returns that one. Each new change is a call to the provider, and counts toward a checkout's limits: past them it is a 429. With a platform key the change is made in the name of the business's owner. Poll GET /billing/subscription-changes/{change_id} until status is changed or error.", scope: "billing:manage", idempotent: true, response: "SubscriptionChange", status: 202 },
  keepBillingPlan: { method: "DELETE", path: "/billing/scheduled-change", tag: "Billing", summary: "Drop a change waiting for the renewal", description: "Drops a plan change waiting for the renewal, such as a downgrade, so the plan stays as it is; next_change in GET /billing says what waits. A plan with no change waiting is a 409. Only on a billing provider that does this in the app, Stripe; on Polar it happens in the provider's billing portal, and the request is a 409. A business without a live subscription is a 404, and one on a managed plan a 409, as is a change while another change or checkout of the business is pending or processing. The same change asked for again while the person's earlier one is still pending or processing returns that one. Each new change is a call to the provider, and counts toward a checkout's limits: past them it is a 429. With a platform key the change is made in the name of the business's owner. Poll GET /billing/subscription-changes/{change_id} until status is changed or error.", scope: "billing:manage", idempotent: true, response: "SubscriptionChange", status: 202 },
  getSubscriptionChange: { method: "GET", path: "/billing/subscription-changes/{change_id}", tag: "Billing", summary: "Check a subscription change", scope: "billing:manage", params: [idParam("change_id", "subscription change")], response: "SubscriptionChange", status: 200 },
  setManagedPlan: { method: "POST", path: "/billing/managed-plan", tag: "Billing", summary: "Put the business on a managed plan", description: "Operator platform keys only; any other key gets a 403 forbidden. Puts the business on the enterprise plan outside the billing provider, which unlocks what a paid plan unlocks while the operator bills the business directly, and removes a spending cap left from an earlier plan. A business with a live subscription through the provider is a 409. If the business later starts a Starter or Pro subscription through the provider, that subscription takes over.", scope: "billing:manage", request: "ManagedPlanCreate", response: "Billing", status: 200 },
  endManagedPlan: { method: "DELETE", path: "/billing/managed-plan", tag: "Billing", summary: "End the managed plan", description: "Operator platform keys only; any other key gets a 403 forbidden. Moves the business back to the free plan. A business without a managed plan is a 404.", scope: "billing:manage", response: "Billing", status: 200 },
  createTopUp: { method: "POST", path: "/billing/top-ups", tag: "Billing", summary: "Grant a top-up", description: "Operator platform keys only; any other key gets a 403 forbidden. Gives the business extra voice seconds, alert text segments, transfers and website chats on top of its plan, for a promotion, as goodwill or for support, without a payment and without changing the plan: its subscription, prices and allowances stay as they are. A use draws on a top-up only once the plan's own allowance of its kind is used up, so on Free and on a prepaid pack it is a use made where it would be refused, and on Starter and Pro it is usage never billed. It counts from starts_at until ends_at, or for days from starts_at, or for good with neither, and GET /billing lists it under top_ups. A grant to a business on Enterprise, or on a self-hosted deployment, is kept but draws nothing while the plan has no allowances. With an Idempotency-Key, a retry for the same business returns the same top-up, and a different body with that value is a 422.", scope: "billing:manage", idempotent: true, request: "TopUpCreate", response: "TopUp", status: 201 },
  createTopUpCheckout: { method: "POST", path: "/billing/top-ups/checkout", tag: "Billing", summary: "Start a checkout for a top-up", description: "Asks the billing provider for a page where the customer pays once for a top-up the deployment sells: extra voice minutes, and sometimes alert texts, transfers or website chats, on top of the business's plan, which stays as it is, for the top-up's days from the payment. GET /billing/catalog lists those on sale as packs with kind top_up. Poll GET /billing/top-ups/checkout/{checkout_id} until status is ready, then send them checkout_url; once paid, GET /billing lists the top-up under top_ups. Only a free business and one on a prepaid pack can buy one: Starter and Pro go on past their allowance and are billed for it, and the Enterprise plan, a managed plan and a self-hosted deployment are a 409, as is a top-up this deployment doesn't sell. A business makes one purchase at a time, so a new checkout while a plan checkout, a subscription change, or a pack or top-up checkout of the business is pending or processing is a 409. The same top-up and billing_email asked for again while that person's checkout is still pending or processing returns that checkout, which counts nothing. Each new checkout is a call to the provider, and counts toward a checkout's limits: past them it is a 429. With a platform key the checkout is made out to the business's owner, so a business nobody has claimed yet is a 409.", scope: "billing:manage", idempotent: true, request: "TopUpCheckoutCreate", response: "TopUpCheckout", status: 202 },
  getTopUpCheckout: { method: "GET", path: "/billing/top-ups/checkout/{checkout_id}", tag: "Billing", summary: "Check a checkout for a top-up", scope: "billing:manage", params: [idParam("checkout_id", "top-up checkout")], response: "TopUpCheckout", status: 200 },
  revokeTopUp: { method: "DELETE", path: "/billing/top-ups/{top_up_id}", tag: "Billing", summary: "Revoke a top-up", description: "Operator platform keys only; any other key gets a 403 forbidden. What the top-up still holds stops counting at once, and the uses it already paid for stay paid. A grant or a code's top-up alike. Revoking a revoked top-up returns it as it is.", scope: "billing:manage", params: [idParam("top_up_id", "top-up")], response: "TopUp", status: 200 },
  endPromoPlan: { method: "DELETE", path: "/billing/promo-plan", tag: "Billing", summary: "End the promo plan", description: "Operator platform keys only; any other key gets a 403 forbidden. Ends the business's promo plan at its subscription's next renewal, as the plan's months running out would: its owners get an email, and the billing provider moves the subscription to the plan's tier without its discount, or cancels it for a plan that ends that way. A plan that would keep going moves to its tier. Until the renewal the business keeps the plan it paid for; plan_ends and plan_ends_with say what happens. A business without a promo plan in force is a 404.", scope: "billing:manage", response: "Billing", status: 200 },
  getBillingCatalog: { method: "GET", path: "/billing/catalog", tag: "Platform", summary: "Get the billing catalog", description: "Operator platform keys only; any other key gets a 403 forbidden. Every plan this deployment holds, standard or not, with its prices and the provider objects that sell them, the file they came from, whether it matches the deployed code, and the billing provider the deployment runs with (its webhook secret only as a hash): provider, and on a Polar deployment polar as before. Empty until the first apply. Checkout, plan changes, the provider's webhook, the plan screens and usage limits read it.", scope: "billing:manage", business: "none", response: "BillingCatalog", status: 200 },
  applyBillingCatalog: { method: "POST", path: "/billing/catalog/runs", tag: "Platform", summary: "Apply a billing.json", description: "Operator platform keys only. Writes the file's plans and prices in one transaction and records the run. Plans and prices left out of the file are retired, never deleted. Nothing at the billing provider changes. With dry_run true it changes nothing, stores no key and answers 200 with what the apply would change and anything that would stop it. Otherwise Idempotency-Key is required: a retry with the same value returns the same run, and a different body with that value is a 422.", scope: "billing:manage", business: "none", idempotent: true, request: "BillingCatalogApply", response: "BillingCatalogRun", status: 201 },
  linkBillingCatalog: { method: "POST", path: "/billing/catalog/links", aliases: ["/billing/catalog/polar-links"], tag: "Platform", summary: "Link the provider's objects to the catalog", description: "Operator platform keys only. Records the billing provider's object that sells each live price of every sold plan, a Polar product or a Stripe price, and the discount of each plan that has one, then makes every sold plan active. pnpm billing apply calls it once the provider sells what the file says; nothing at the provider changes. The request names every live price of every sold plan, the catalog hash, the provider and its account, which must be the deployment's; anything that doesn't fit is a 409 listing each reason in details. With provider polar, Polar's names (polar_env, polar_org, polar_disc and polar_id) are accepted for the provider's, and the refusals name the fields as the request did. POST /billing/catalog/polar-links is the same operation, kept for clients written before this path. With dry_run true it changes nothing, stores no key and answers 200 with what the link would change and anything that would stop it. Otherwise Idempotency-Key is required: a retry with the same value returns the same run, and a different body with that value is a 422.", scope: "billing:manage", business: "none", idempotent: true, request: "BillingCatalogLink", response: "BillingCatalogRun", status: 201 },
  listBillingCatalogRuns: { method: "GET", path: "/billing/catalog/runs", tag: "Platform", summary: "List billing runs", description: "Operator platform keys only. Every run, newest first, with the rows it changed and, for a verify, what it found.", scope: "billing:manage", business: "none", list: true, params: [...pageParams, { name: "kind", in: "query", description: "catalog, polar, link or verify: polar for Polar's links, link for every link whatever the provider. Every kind when left out.", schema: { type: "string", enum: ["catalog", "polar", "link", "verify"] } }], response: "BillingCatalogRun", status: 200 },
  createBillingCode: { method: "POST", path: "/billing/codes", tag: "Platform", summary: "Issue a promo code", description: "Operator platform keys only. With plan, makes a code that unlocks a plan whose access is code in billing.json; a business that enters it buys that plan through the billing provider with the plan's discount, once: a business that subscribed with a code can't use it again. With top_up, makes a top-up code: whoever enters it in the dashboard adds that top-up to their business at once, without a payment and without changing its plan, once per business and once per person, and it lasts top_up.days from then. A shared code needs max_uses and expires_at; a code bound to one business needs neither. With an Idempotency-Key, a retry returns the same code and a different body with that value is a 422. A code that is taken is a 409.", scope: "billing:manage", business: "none", idempotent: true, request: "BillingCodeCreate", response: "BillingCode", status: 201 },
  listBillingCodes: { method: "GET", path: "/billing/codes", tag: "Platform", summary: "List promo codes", description: "Operator platform keys only. Every code, plans' codes and top-up codes alike, newest first.", scope: "billing:manage", business: "none", list: true, params: [...pageParams, { name: "plan", in: "query", description: "Only the codes of this plan.", schema: { type: "string" } }, { name: "kind", in: "query", description: "plan for plans' codes only, top_up for top-up codes only. Both when left out.", schema: { type: "string", enum: ["plan", "top_up"] } }, { name: "business_id", in: "query", description: "Only the codes bound to this business.", schema: { type: "string", format: "uuid" } }], response: "BillingCode", status: 200 },
  revokeBillingCode: { method: "DELETE", path: "/billing/codes/{code_id}", tag: "Platform", summary: "Revoke a promo code", description: "Operator platform keys only. No new checkout can use it, and no one can add its top-up any more. Businesses already on its plan keep it, and top-ups it added stay. Revoking a revoked code returns it as it is.", scope: "billing:manage", business: "none", params: [idParam("code_id", "promo code")], response: "BillingCode", status: 200 },
  listPhoneNumbers: { method: "GET", path: "/phone-numbers", tag: "Phone numbers", summary: "List phone numbers", description: "Every number the business has or had, newest first, all in one page.", scope: "phone_numbers:manage", list: true, response: "PhoneNumber", status: 200 },
  searchPhoneNumbers: { method: "POST", path: "/phone-numbers/search", tag: "Phone numbers", summary: "Find numbers to claim", description: "Searches the carrier for numbers that take both calls and texts. Each offer expires after 5 minutes. A business's plan must include a number, so a plan without one, like Free, is a 409. The account a key acts as can search 20 times in 10 minutes; searches refused before that don't count. Send replaces to find a replacement for an active number; a business can replace its number once.", scope: "phone_numbers:manage", list: true, request: "PhoneNumberSearch", response: "PhoneNumberOffer", status: 200 },
  createPhoneNumberClaim: { method: "POST", path: "/phone-numbers/claims", tag: "Phone numbers", summary: "Claim a number", description: "Buys the offered number for the business and connects it to the receptionist. It costs money, so Idempotency-Key is required. Returns the claim at once; poll GET /phone-numbers/claims/{claim_id} until its status is claimed or failed. A business that already has a number, including one still being released, or another claim in progress gets a 409. Claims are limited to 3 an hour, 2 a day and 5 in 30 days, past which they are a 429. Platform keys count each business's claims; other keys count the claims of the account they act as.", scope: "phone_numbers:manage", idempotent: "required", request: "PhoneNumberClaimCreate", response: "PhoneNumberClaim", status: 202 },
  getPhoneNumberClaim: { method: "GET", path: "/phone-numbers/claims/{claim_id}", tag: "Phone numbers", summary: "Check a claim", description: "A claim that waited 15 minutes for the carrier to start, or made no progress for 30, reads as failed.", scope: "phone_numbers:manage", params: [idParam("claim_id", "claim")], response: "PhoneNumberClaim", status: 200 },
  updatePhoneNumber: { method: "PATCH", path: "/phone-numbers/{phone_number_id}", tag: "Phone numbers", summary: "Choose who answers a number", description: "Points one of the business's numbers that isn't released at a receptionist that isn't archived: its calls and texts go to it from the next one on. Sending the receptionist it has changes nothing. A 409 for an archived receptionist.", scope: "phone_numbers:manage", params: [idParam("phone_number_id", "phone number")], request: "PhoneNumberUpdate", response: "PhoneNumber", status: 200 },
  releasePhoneNumber: { method: "DELETE", path: "/phone-numbers/{phone_number_id}", tag: "Phone numbers", summary: "Release a number", description: "Gives the number back to the carrier, which can't be undone: calls and texts to it stop reaching the receptionist. Returns the number at once with release_scheduled_at set; its status then moves to releasing and released, after which the business can claim a new number. A replaced number still in its 30-day window is released at once. A number already being released is returned as it is, and one whose replacement is still being set up is a 409.", scope: "phone_numbers:manage", params: [idParam("phone_number_id", "phone number")], response: "PhoneNumber", status: 202 },
  replacePhoneNumber: { method: "POST", path: "/phone-numbers/{phone_number_id}/replace", tag: "Phone numbers", summary: "Replace a number", description: "Claims a replacement offer, from POST /phone-numbers/search with replaces, for this number. The old number keeps working until 30 days after the new one goes live, then is released. A business can replace its number once, so a second replacement is a 409. Idempotency-Key is required, and the limits of POST /phone-numbers/claims apply.", scope: "phone_numbers:manage", idempotent: "required", params: [idParam("phone_number_id", "phone number")], request: "PhoneNumberClaimCreate", response: "PhoneNumberClaim", status: 202 },
  getOnboarding: { method: "GET", path: "/onboarding", tag: "Onboarding", summary: "Get onboarding progress", description: "What the receptionist has and still needs, and which of it POST /onboarding/complete requires. Steps done in the dashboard count too, in any order.", scope: "business:read", response: "Onboarding", status: 200 },
  updateOnboarding: { method: "PATCH", path: "/onboarding", tag: "Onboarding", summary: "Skip setup steps", description: "Skips steps, or brings them back, as the dashboard's setup guide does. A skipped step no longer counts as missing.", scope: "business:write", request: "OnboardingUpdate", response: "Onboarding", status: 200 },
  completeOnboarding: { method: "POST", path: "/onboarding/complete", tag: "Onboarding", summary: "Finish onboarding", description: "Finishes onboarding, so the dashboard opens on the business instead of its onboarding steps. On a plan that includes a number, until the business has a phone number, a skipped phone_number step or skip_number, it's a 409 whose details list what's missing. Finishing a business that is already complete changes nothing. referral_code isn't accepted from a platform key, or for a business a partner onboarded.", scope: "business:write", request: "OnboardingComplete", response: "Onboarding", status: 200 },
  getTeam: { method: "GET", path: "/team", tag: "Team", summary: "Get the team", description: "Everyone on the team and the invitations still open.", scope: "team:manage", response: "Team", status: 200 },
  createTeamInvitation: { method: "POST", path: "/team/invitations", tag: "Team", summary: "Invite someone", description: "Emails an invitation to join the team, which the invitee accepts with a verified account for that email within 7 days. It sends an email, so Idempotency-Key is required, and the account the key acts as can invite 20 people an hour, counted with its dashboard invitations.", scope: "team:manage", idempotent: "required", request: "TeamInvitationCreate", response: "TeamInvitation", status: 201 },
  revokeTeamInvitation: { method: "DELETE", path: "/team/invitations/{invitation_id}", tag: "Team", summary: "Revoke an invitation", description: "An invitation that was accepted or revoked already is a 404.", scope: "team:manage", params: [idParam("invitation_id", "invitation")], response: "Deleted", status: 200 },
  updateTeamMember: { method: "PATCH", path: "/team/members/{membership_id}", tag: "Team", summary: "Change someone's role", description: "A business keeps at least one owner, so demoting the last one is a 409. Someone moved below admin loses the API keys they made for the business.", scope: "team:manage", params: [idParam("membership_id", "membership")], request: "TeamMemberUpdate", response: "TeamMember", status: 200 },
  removeTeamMember: { method: "DELETE", path: "/team/members/{membership_id}", tag: "Team", summary: "Remove someone from the team", description: "Also revokes the invitations they sent or received and the API keys they made for the business. A business keeps at least one owner, so removing the last one is a 409.", scope: "team:manage", params: [idParam("membership_id", "membership")], response: "Deleted", status: 200 },
  createClaimLink: { method: "POST", path: "/team/claim-link", tag: "Team", summary: "Hand the business over", description: "Emails the new owner a link that claims the business, and returns it so you can send it too. Whoever accepts it with a verified account for that email becomes an owner, and the account the key acts as, which must own the business, leaves the team. A new claim link revokes the one before. Idempotency-Key is required, and the invitation limit of POST /team/invitations applies.", scope: "team:manage", idempotent: "required", request: "ClaimLinkCreate", response: "ClaimLink", status: 201 },
  listWidgetKeys: { method: "GET", path: "/widget-keys", tag: "Website chat", summary: "List widget keys", description: "Every key for the website chat widget, newest first, all in one page, with the script tag that adds each one to a website.", scope: "business:read", list: true, response: "WidgetKey", status: 200 },
  createWidgetKey: { method: "POST", path: "/widget-keys", tag: "Website chat", summary: "Add the chat widget to a website", description: "Creates a key for the website chat widget and returns the script tag to paste into the site's HTML. GET /widget-keys shows the tag again. A deployment that doesn't offer website chat yet answers 403.", scope: "business:write", idempotent: true, request: "WidgetKeyCreate", response: "WidgetKeyCreated", status: 201 },
  updateWidgetKey: { method: "PATCH", path: "/widget-keys/{widget_key_id}", tag: "Website chat", summary: "Update a widget key", description: "Changes the fields sent. Values the key already has change nothing.", scope: "business:write", params: [idParam("widget_key_id", "widget key")], request: "WidgetKeyUpdate", response: "WidgetKey", status: 200 },
  getPublicProfile: { method: "GET", path: "/public-profile", tag: "Public profile", summary: "Get the public profile page", description: "The business's page at /profile/{slug} on this deployment: whether it's published and what it shows, as owners and admins set it in Settings > Public profile. A business that never saved these settings gets the defaults the dashboard starts from, and updated_at is null.", scope: "business:read", response: "PublicProfile", status: 200 },
  updatePublicProfile: { method: "PATCH", path: "/public-profile", tag: "Public profile", summary: "Update or publish the public profile page", description: "Changes the fields sent and leaves the rest. The first change also saves the defaults GET showed. published: true publishes the page and false takes it down. Once the settings are saved, values the page already has change nothing.", scope: "business:write", request: "PublicProfileUpdate", response: "PublicProfile", status: 200 },
  createCalendarConnectLink: { method: "POST", path: "/calendars/google/connect", tag: "Calendars", summary: "Get a link that connects Google Calendar", description: "Google asks the calendar's owner to agree in a browser, so the API can't connect a calendar by itself: send the link this returns to whoever owns the calendar. They sign in to the dashboard as an owner or admin of the business, agree on Google's page, and land on the dashboard's integrations page, where they can pick the calendar to use; PATCH /calendars/{connection_id} can pick it too. For a business nobody has claimed yet, hand it over with POST /team/claim-link first, unless the account the key acts as connects its own calendar. The link works until expires_at. Connecting another Google account replaces the business's Google calendar, the connection without a staff member, so to add a staff member's calendar, first move the current one to its staff member with PATCH /calendars/{connection_id}. For an Outlook or Microsoft 365 calendar use POST /calendars/microsoft/connect. A deployment without Google Calendar answers 403.", scope: "business:write", response: "CalendarConnectLink", status: 201 },
  createOutlookCalendarConnectLink: { method: "POST", path: "/calendars/microsoft/connect", tag: "Calendars", summary: "Get a link that connects Outlook Calendar", description: "The same as POST /calendars/google/connect, for an Outlook.com or Microsoft 365 calendar: Microsoft asks the calendar's owner to agree in a browser, so send the link this returns to whoever owns the calendar. They sign in to the dashboard as an owner or admin of the business, agree on Microsoft's page, and land on the dashboard's integrations page, where they can pick the calendar to use; PATCH /calendars/{connection_id} can pick it too. The link works until expires_at. Connecting another Microsoft account replaces the business's Outlook calendar, the connection without a staff member. A business can have a Google calendar and an Outlook calendar at once: the receptionist avoids the busy times of both. A deployment without Outlook Calendar answers 403.", scope: "business:write", response: "CalendarConnectLink", status: 201 },
  listCalendarConnections: { method: "GET", path: "/calendars", tag: "Calendars", summary: "List calendar connections", description: "Every connected calendar account, the business's and its staff's, oldest first, all in one page.", scope: "business:read", list: true, response: "CalendarConnection", status: 200 },
  listAccountCalendars: { method: "GET", path: "/calendars/{connection_id}/calendars", tag: "Calendars", summary: "List a connected account's calendars", description: "Asks the connection's provider, Google or Microsoft, for the account's calendars, all in one page. A connection the provider no longer accepts is a 409: connect it again with POST /calendars/google/connect or POST /calendars/microsoft/connect. A deployment without that provider answers 403.", scope: "business:read", list: true, params: [idParam("connection_id", "calendar connection")], response: "AccountCalendar", status: 200 },
  updateCalendarConnection: { method: "PATCH", path: "/calendars/{connection_id}", tag: "Calendars", summary: "Pick a calendar or a staff member", description: "calendar_id picks the calendar to use, one that GET /calendars/{connection_id}/calendars lists as writable. staff_id makes the connection a staff member's calendar, or with null the business's. Values the connection already has change nothing. A new calendar_id is checked with the connection's provider: a connection it no longer accepts is a 409, and a deployment without that provider answers 403.", scope: "business:write", params: [idParam("connection_id", "calendar connection")], request: "CalendarConnectionUpdate", response: "CalendarConnection", status: 200 },
  deleteCalendarConnection: { method: "DELETE", path: "/calendars/{connection_id}", tag: "Calendars", summary: "Disconnect a calendar", description: "Forgets the account's authorization with Google or Microsoft and its busy times. Appointments already added to the calendar stay there.", scope: "business:write", params: [idParam("connection_id", "calendar connection")], response: "Deleted", status: 200 },
  getNotificationPreferences: { method: "GET", path: "/notification-preferences", tag: "Notifications", summary: "Get alert settings", description: "The alerts the account the key acts as gets about this business, by email and by text. A platform key acts as its owner_email account, which has to be on the business's team, or it's a 409.", scope: "business:read", response: "NotificationPreferences", status: 200 },
  updateNotificationPreferences: { method: "PATCH", path: "/notification-preferences", tag: "Notifications", summary: "Change alert settings", description: "Changes the fields sent and keeps the rest as saved, including texts the person can't get right now. Texts need a verified mobile number and the person's consent to alert texts, which only the dashboard's notification settings collect: while sms.available is false, turning a text on is a 409, and while it's true, texts can be turned on here. Turning texts off always works. Values the settings already have change nothing.", scope: "business:write", request: "NotificationPreferencesUpdate", response: "NotificationPreferences", status: 200 },
  listServices: { method: "GET", path: "/services", tag: "Business", summary: "List services", description: "Lists the active services customers can book. Deleted services never appear.", scope: "business:read", list: true, params: [{ name: "include_inactive", in: "query", description: "true also lists services that are turned off.", schema: { type: "boolean" } }], response: "Service", status: 200 },
  createService: { method: "POST", path: "/services", tag: "Business", summary: "Add a service", description: "Adds a service customers can book and the receptionist can offer.", scope: "business:write", idempotent: true, request: "ServiceCreate", response: "Service", status: 201 },
  updateService: { method: "PATCH", path: "/services/{service_id}", tag: "Business", summary: "Update a service", description: "Changes the fields sent. Values the service already has change nothing.", scope: "business:write", params: [idParam("service_id", "service")], request: "ServiceUpdate", response: "Service", status: 200 },
  deleteService: { method: "DELETE", path: "/services/{service_id}", tag: "Business", summary: "Delete a service", description: "Removes it from the catalog, so it can no longer be booked. Appointments already booked for it stay booked but can't be rescheduled, and its slug can be used again.", scope: "business:write", params: [idParam("service_id", "service")], response: "Deleted", status: 200 },
  listStaff: { method: "GET", path: "/staff", tag: "Business", summary: "List staff", description: "Lists everyone who can take appointments, active or not. Pass an active staff id as staff_id to GET /availability, POST /appointments or reschedule.", scope: "business:read", list: true, response: "Staff", status: 200 },
  listCalls: { method: "GET", path: "/calls", tag: "Calls", summary: "List calls", description: "Newest first. Filter by start time to read one day or one week.", scope: "calls:read", list: true, params: [...pageParams, { name: "started_after", in: "query", description: "Only calls that started at or after this time.", schema: { type: "string", format: "date-time" } }, { name: "started_before", in: "query", description: "Only calls that started before this time.", schema: { type: "string", format: "date-time" } }, { name: "receptionist_id", in: "query", description: "Only the calls this receptionist answered, from GET /receptionists.", schema: { type: "string", format: "uuid" } }], response: "Call", status: 200 },
  getCall: { method: "GET", path: "/calls/{call_id}", tag: "Calls", summary: "Get a call", description: "Includes the transcript.", scope: "calls:read", params: [idParam("call_id", "call")], response: "CallDetail", status: 200 },
  listAiTraces: { method: "GET", path: "/ai-traces", tag: "Calls", summary: "List AI debug traces", description: "What the receptionist's models were given and did on each turn of a call, a website chat or a reply to a text, newest first, to find out why it said something. Traces are kept only while the business's ai_traces_enabled setting is on, and expire after the ai_traces retention period. Each trace leaves out its input, steps, instructions and snapshot: GET /ai-traces/{trace_id} has them. A reply to a text (channel sms) carries the customer's texts, so its trace is listed only when the key also has texts:read.", scope: "calls:read", list: true, params: [...pageParams, { name: "call_id", in: "query", description: "Only the traces of this call.", schema: { type: "string", format: "uuid" } }, { name: "conversation_id", in: "query", description: "Only the traces of this website chat.", schema: { type: "string", format: "uuid" } }], response: "AiTrace", status: 200 },
  getAiTrace: { method: "GET", path: "/ai-traces/{trace_id}", tag: "Calls", summary: "Get an AI debug trace", description: "One turn with everything it was built from: the input, each model step with its tool calls and results, the instructions and the business snapshot. A reply to a text's trace (channel sms) needs texts:read as well; without it, asking for one is a 404.", scope: "calls:read", params: [idParam("trace_id", "AI trace")], response: "AiTraceDetail", status: 200 },
  listContacts: { method: "GET", path: "/contacts", tag: "Contacts", summary: "List contacts", description: "Newest first.", scope: "contacts:read", list: true, params: [...pageParams, { name: "phone", in: "query", description: "Only the contact with this E.164 phone number.", schema: { type: "string" } }, { name: "email", in: "query", description: "Only contacts with this email address.", schema: { type: "string" } }, { name: "name", in: "query", description: "Only contacts whose name contains this text. Case does not matter.", schema: { type: "string", maxLength: 200 } }], response: "Contact", status: 200 },
  createContact: { method: "POST", path: "/contacts", tag: "Contacts", summary: "Create a contact", description: "Returns 409 conflict when a contact with the same phone number exists.", scope: "contacts:write", idempotent: true, request: "ContactCreate", response: "Contact", status: 201 },
  getContact: { method: "GET", path: "/contacts/{contact_id}", tag: "Contacts", summary: "Get a contact", scope: "contacts:read", params: [idParam("contact_id", "contact")], response: "Contact", status: 200 },
  updateContact: { method: "PATCH", path: "/contacts/{contact_id}", tag: "Contacts", summary: "Update a contact", scope: "contacts:write", params: [idParam("contact_id", "contact")], request: "ContactUpdate", response: "Contact", status: 200 },
  // Neither PIN operation is idempotent: the stored record would keep a hash of the body and a copy of the response, from which a short PIN is easy to recover.
  setContactPasscodes: { method: "POST", path: "/contacts/passcodes", tag: "Contacts", summary: "Set or remove keypad PINs", description: `Sets the keypad PIN each contact types to change appointments by phone when verification_mode is passcode_required, or removes it with null. A new PIN also unlocks a locked one. Send up to ${CONTACT_PASSCODES_MAX_PER_REQUEST} contacts, each once: if any isn't this business's, nothing changes. Returns the contacts in the order sent. Only a hash of each PIN is kept, and this endpoint ignores Idempotency-Key so it never stores a copy. As in the dashboard, only owners and admins set PINs: a per-business key whose creator no longer is one gets a 403 key_owner_inactive.`, scope: "contacts:write", list: true, request: "ContactPasscodesUpdate", response: "Contact", status: 200 },
  generateContactPasscodes: { method: "POST", path: "/contacts/passcodes/generate", tag: "Contacts", summary: "Generate keypad PINs", description: `Gives contacts a random keypad PIN and returns each one in new_passcode. Only a hash is kept, so this response is the only time the PINs appear: give each contact theirs. With contact_ids, those contacts get a new PIN, replacing any they have. Without it, contacts that have a phone number and no PIN get one, oldest first, ${CONTACT_PASSCODES_MAX_PER_REQUEST} per request: send it again until remaining is 0. This endpoint ignores Idempotency-Key, so no copy of a PIN is stored. After a network error, look for contacts whose passcode set_at is from that request, and give them new PINs with contact_ids. As in the dashboard, only owners and admins set PINs: a per-business key whose creator no longer is one gets a 403 key_owner_inactive.`, scope: "contacts:write", request: "ContactPasscodesGenerate", response: "GeneratedContactPasscodes", status: 200 },
  listAppointments: { method: "GET", path: "/appointments", tag: "Appointments", summary: "List appointments", description: "Newest booking first.", scope: "appointments:read", list: true, params: [...pageParams, { name: "status", in: "query", description: "confirmed or cancelled.", schema: { type: "string", enum: ["confirmed", "cancelled"] } }, { name: "starts_after", in: "query", description: "Only appointments starting at or after this time.", schema: { type: "string", format: "date-time" } }, { name: "starts_before", in: "query", description: "Only appointments starting before this time.", schema: { type: "string", format: "date-time" } }, { name: "contact_id", in: "query", description: "Only this contact's appointments.", schema: { type: "string", format: "uuid" } }], response: "Appointment", status: 200 },
  getAvailability: { method: "GET", path: "/availability", tag: "Appointments", summary: "List open appointment times", description: `Open start times for one service, in 30-minute steps within opening hours. The range can span up to ${PUBLIC_API_AVAILABILITY_MAX_DAYS} days.`, scope: "appointments:read", list: true, params: [{ name: "service_id", in: "query", required: true, description: "The service to book.", schema: { type: "string", format: "uuid" } }, { name: "start_date", in: "query", required: true, description: "First day, YYYY-MM-DD, in the business time zone.", schema: { type: "string", format: "date" } }, { name: "end_date", in: "query", description: "Last day, YYYY-MM-DD. Defaults to start_date.", schema: { type: "string", format: "date" } }, { name: "staff_id", in: "query", description: "Only times this active staff member is free.", schema: { type: "string", format: "uuid" } }], response: "AvailabilitySlot", status: 200 },
  createAppointment: { method: "POST", path: "/appointments", tag: "Appointments", summary: "Book an appointment", description: "Books only when the business's booking_mode is instant. Returns 409 booking_requires_confirmation in request mode and 409 booking_disabled when booking is off.", scope: "appointments:write", idempotent: true, request: "AppointmentCreate", response: "Appointment", status: 201 },
  getAppointment: { method: "GET", path: "/appointments/{appointment_id}", tag: "Appointments", summary: "Get an appointment", scope: "appointments:read", params: [idParam("appointment_id", "appointment")], response: "Appointment", status: 200 },
  cancelAppointment: { method: "POST", path: "/appointments/{appointment_id}/cancel", tag: "Appointments", summary: "Cancel an appointment", description: "Cancelling an appointment that is already cancelled returns it unchanged.", scope: "appointments:write", params: [idParam("appointment_id", "appointment")], response: "Appointment", status: 200 },
  rescheduleAppointment: { method: "POST", path: "/appointments/{appointment_id}/reschedule", tag: "Appointments", summary: "Reschedule an appointment", description: "Moves the appointment to a new open time, with the same staff member unless you pass staff_id. Requires booking_mode instant.", scope: "appointments:write", params: [idParam("appointment_id", "appointment")], request: "AppointmentReschedule", response: "Appointment", status: 200 },
  listMessages: { method: "GET", path: "/messages", tag: "Messages", summary: "List messages", description: "Messages the receptionist took for the team, newest first.", scope: "messages:read", list: true, params: [...pageParams, { name: "status", in: "query", description: "open or done.", schema: { type: "string", enum: ["open", "done"] } }, { name: "receptionist_id", in: "query", description: "Only the messages, from the calls and chats this receptionist answered, from GET /receptionists.", schema: { type: "string", format: "uuid" } }], response: "Message", status: 200 },
  getText: { method: "GET", path: "/texts/{text_id}", tag: "Texts", summary: "Get a text", description: "One text between a customer and the business, either way, with who wrote it and what became of it: the text the text.received and text.sent webhook events carry. A website chat's messages aren't texts, so asking for one is a 404, as is an unknown id.", scope: "texts:read", params: [idParam("text_id", "text")], response: "Text", status: 200 },
  listKnowledgeEntries: { method: "GET", path: "/knowledge", tag: "Knowledge", summary: "List knowledge entries", description: "Text entries and FAQs, newest first. Websites, their pages and files are listed by GET /knowledge/sources.", scope: "knowledge:read", list: true, params: [...pageParams, { name: "type", in: "query", description: "text or faq.", schema: { type: "string", enum: ["text", "faq"] } }], response: "KnowledgeEntry", status: 200 },
  createKnowledgeEntry: { method: "POST", path: "/knowledge", tag: "Knowledge", summary: "Add a knowledge entry", description: "Adds a text entry or an FAQ that the receptionist can use to answer callers: every receptionist, unless audience chosen names some. An unknown receptionist is a 404, an archived one a 409.", scope: "knowledge:write", idempotent: true, request: "KnowledgeEntryCreate", response: "KnowledgeEntry", status: 201 },
  getKnowledgeEntry: { method: "GET", path: "/knowledge/{entry_id}", tag: "Knowledge", summary: "Get a knowledge entry", scope: "knowledge:read", params: [idParam("entry_id", "knowledge entry")], response: "KnowledgeEntry", status: 200 },
  updateKnowledgeEntry: { method: "PATCH", path: "/knowledge/{entry_id}", tag: "Knowledge", summary: "Update a knowledge entry", description: "Changes an entry's text, labels, priority or who it's for, or turns it off or back on. An FAQ stays an FAQ: its title is the question and its content the answer. Values it already has change nothing.", scope: "knowledge:write", params: [idParam("entry_id", "knowledge entry")], request: "KnowledgeEntryUpdate", response: "KnowledgeEntry", status: 200 },
  deleteKnowledgeEntry: { method: "DELETE", path: "/knowledge/{entry_id}", tag: "Knowledge", summary: "Delete a knowledge entry", scope: "knowledge:write", params: [idParam("entry_id", "knowledge entry")], response: "Deleted", status: 200 },
  listKnowledgeSources: { method: "GET", path: "/knowledge/sources", tag: "Knowledge", summary: "List knowledge sources", description: "Websites, the pages their crawls read, and uploaded files, newest first.", scope: "knowledge:read", list: true, params: [...pageParams, { name: "type", in: "query", description: "website, page or file.", schema: { type: "string", enum: ["website", "page", "file"] } }, { name: "status", in: "query", description: "pending, processing, indexed, error or cancelled.", schema: { type: "string", enum: ["pending", "processing", "indexed", "error", "cancelled"] } }], response: "KnowledgeSource", status: 200 },
  createKnowledgeSource: { method: "POST", path: "/knowledge/sources", tag: "Knowledge", summary: "Add a website", description: "Starts reading a website the receptionist can answer from. The first crawl reads a sample of the site; POST /knowledge/sources/{source_id}/expand reads the rest. A business still on its website step also takes the address as its website. Sending a site that is already a source returns that source, read again at its own page limit if its last crawl failed or was cancelled. Sending a page an earlier crawl read is a 409.", scope: "knowledge:write", request: "KnowledgeSourceCreate", response: "KnowledgeSource", status: 202 },
  getKnowledgeSource: { method: "GET", path: "/knowledge/sources/{source_id}", tag: "Knowledge", summary: "Get a knowledge source", scope: "knowledge:read", params: [idParam("source_id", "knowledge source")], response: "KnowledgeSource", status: 200 },
  updateKnowledgeSource: { method: "PATCH", path: "/knowledge/sources/{source_id}", tag: "Knowledge", summary: "Update a knowledge source", description: "Turns a website, page or file off or back on, or changes who it's for. Turning a website off, or changing who it's for, leaves the pages its crawl read as they are: each page is its own source. Values it already has change nothing.", scope: "knowledge:write", params: [idParam("source_id", "knowledge source")], request: "KnowledgeSourceUpdate", response: "KnowledgeSource", status: 200 },
  deleteKnowledgeSource: { method: "DELETE", path: "/knowledge/sources/{source_id}", tag: "Knowledge", summary: "Delete a knowledge source", description: "Removes a website, page or file from the receptionist's knowledge, with the text read from it. Deleting a website stops its crawl, and the pages it already read stay until you delete them.", scope: "knowledge:write", params: [idParam("source_id", "knowledge source")], response: "Deleted", status: 200 },
  expandKnowledgeSource: { method: "POST", path: "/knowledge/sources/{source_id}/expand", tag: "Knowledge", summary: "Read the rest of a website", description: "Crawls the whole site, up to the full page limit, and replaces the sample the first crawl read. A page or a file is a 400.", scope: "knowledge:write", params: [idParam("source_id", "knowledge source")], response: "KnowledgeSource", status: 202 },
  retryKnowledgeSource: { method: "POST", path: "/knowledge/sources/{source_id}/retry", tag: "Knowledge", summary: "Read a source again", description: "Crawls a website or reads a file again, at the page limit it last used, for example after it failed or the site changed. A source that is still being read is a 409, and a page is a 400: retry its website.", scope: "knowledge:write", params: [idParam("source_id", "knowledge source")], response: "KnowledgeSource", status: 202 },
  createKnowledgeUpload: { method: "POST", path: "/knowledge/uploads", tag: "Knowledge", summary: "Start a file upload", description: "Reserves an upload for a document up to 25 MB and returns where to send it. Send the file's bytes with PUT to upload_url, with exactly upload_headers, within about 15 minutes. Then call POST /knowledge/uploads/{upload_id}/complete. An unfinished upload expires after a day.", scope: "knowledge:write", request: "KnowledgeUploadCreate", response: "KnowledgeUpload", status: 201 },
  completeKnowledgeUpload: { method: "POST", path: "/knowledge/uploads/{upload_id}/complete", tag: "Knowledge", summary: "Finish a file upload", description: "Checks the uploaded file against the upload request and queues it to be read. Returns the new file source. Completing an upload again returns the same source. A file that hasn't arrived yet is a 409 conflict: send it to upload_url, or start a new upload if upload_url has expired. A file that doesn't match the request is a 400. A business whose plan has no room for more knowledge text gets a 409 plan_limit_reached. audience chosen makes the file for the receptionists named. Send {} to keep the file name as its title, for everyone.", scope: "knowledge:write", params: [idParam("upload_id", "upload")], request: "KnowledgeUploadComplete", response: "KnowledgeSource", status: 202 },
  cancelKnowledgeSource: { method: "POST", path: "/knowledge/sources/{source_id}/cancel", tag: "Knowledge", summary: "Stop reading a source", description: "Stops a crawl or read that is still processing. A page is a 400: cancel its website. Anything else is a 409.", scope: "knowledge:write", params: [idParam("source_id", "knowledge source")], response: "KnowledgeSource", status: 200 },
  changeKnowledgeAudience: { method: "POST", path: "/knowledge/audience", tag: "Knowledge", summary: "Change who knowledge is for", description: "Changes who up to 500 entries and sources are for at once, as the Knowledge page's selection does. Those the business doesn't have are skipped, and the answer counts the rest. An unknown receptionist is a 404; choosing an archived one, except to remove it, is a 409.", scope: "knowledge:write", request: "KnowledgeAudienceChange", response: "KnowledgeAudienceChangeResult", status: 200 },
  listUnansweredQuestions: { method: "GET", path: "/knowledge/questions", tag: "Knowledge", summary: "List unanswered questions", description: "The open questions the receptionist found nothing to answer from, most asked first, as the Questions page lists them, up to 50 a page.", scope: "knowledge:read", list: true, params: [{ name: "limit", in: "query", description: "Questions per page, 1 to 50. Defaults to 25.", schema: { type: "integer", minimum: 1, maximum: 50 } }, { name: "cursor", in: "query", description: "The next_cursor value from the previous page.", schema: { type: "string" } }, { name: "receptionist_id", in: "query", description: "Only the questions this receptionist heard, from GET /receptionists.", schema: { type: "string", format: "uuid" } }], response: "UnansweredQuestion", status: 200 },
  answerUnansweredQuestion: { method: "POST", path: "/knowledge/questions/{question_id}/answer", tag: "Knowledge", summary: "Answer a question", description: "Saves the answer as a text entry titled with the question, for every receptionist unless audience says otherwise, and takes the question off the list. Returns the new entry. A question already answered or dismissed is a 409, as is audience asked when every receptionist that heard it is archived.", scope: "knowledge:write", idempotent: true, params: [idParam("question_id", "question")], request: "UnansweredQuestionAnswer", response: "KnowledgeEntry", status: 201 },
  dismissUnansweredQuestion: { method: "POST", path: "/knowledge/questions/{question_id}/dismiss", tag: "Knowledge", summary: "Dismiss a question", description: "Takes the question off the list without an answer. Asked again, it counts there and stays off until it expires with other caller content. One already answered or dismissed is a 409.", scope: "knowledge:write", params: [idParam("question_id", "question")], response: "UnansweredQuestionDismissed", status: 200 },
  listWebsiteRules: { method: "GET", path: "/knowledge/website-rules", tag: "Knowledge", summary: "List website rules", description: "The rules giving a website's pages under a path to one receptionist, by site and path, all in one page, each with the pages it has given.", scope: "knowledge:read", list: true, response: "WebsiteRule", status: 200 },
  createWebsiteRule: { method: "POST", path: "/knowledge/website-rules", tag: "Knowledge", summary: "Add a website rule", description: "Gives a website's pages under a path to a receptionist, the pages already read and every crawl's. A 404 for a source or receptionist the business doesn't have, a 400 for a source that isn't a website with a crawl of its own, and a 409 for a rule the site already has or an archived receptionist.", scope: "knowledge:write", idempotent: true, request: "WebsiteRuleCreate", response: "WebsiteRule", status: 201 },
  deleteWebsiteRule: { method: "DELETE", path: "/knowledge/website-rules/{rule_id}", tag: "Knowledge", summary: "Delete a website rule", description: "Deletes a rule and the choices it made. A page it left chosen for nobody goes back to everyone; receptionists someone chose for a page stay.", scope: "knowledge:write", params: [idParam("rule_id", "website rule")], response: "Deleted", status: 200 },
  searchKnowledge: { method: "POST", path: "/knowledge/search", tag: "Knowledge", summary: "Search knowledge as the receptionist does", description: "Runs the receptionist's knowledge search for a query, with the same code a call or website chat runs, and shows every stage. It searches as the receptionist receptionist_id names, or the default one, with the articles, text entries and FAQs that receptionist may use; a paused, archived or unknown one searches as the default, as its calls would. evidence is what the search returned from the database after ranking: the passages the receptionist's searchKnowledge tool gets. receptionist_result is what its model receives, with the business's text entries and FAQs added, and call_answer what a phone call's voice model hears. trace has the keyword and semantic searches' results with their scores, and every candidate with what became of it. Nothing in the business changes, so the same query can be compared before and after a change to the knowledge.", scope: "knowledge:read", request: "KnowledgeSearch", response: "KnowledgeSearchResult", status: 200 },
  // Industry starter knowledge (docs/features/starter-knowledge.md). Where the deployment doesn't offer it, each answers 403 forbidden.
  listStarterIndustries: { method: "GET", path: "/starter-knowledge/industries", tag: "Knowledge", summary: "List the starter knowledge industries", description: "The industries whose starter knowledge a business can add, in the order onboarding offers them, all in one page. A deployment may offer only some of them, as its brand or its STARTER_KNOWLEDGE_INCLUDE and STARTER_KNOWLEDGE_EXCLUDE variables say, and this lists those. Where the deployment doesn't offer industry starter knowledge, this and every other starter knowledge endpoint answer 403 forbidden.", scope: "knowledge:read", business: "optional", list: true, response: "StarterIndustry", status: 200 },
  getStarterKnowledge: { method: "GET", path: "/starter-knowledge", tag: "Knowledge", summary: "Get the starter knowledge", description: "The industry picked and the starter knowledge added for it: its status, its version and what it added, with what someone has changed since.", scope: "knowledge:read", response: "StarterKnowledge", status: 200 },
  applyStarterKnowledge: { method: "POST", path: "/starter-knowledge", tag: "Knowledge", summary: "Add an industry's starter knowledge", description: "Picks the industry and queues its starter knowledge, in the template's language for the business's calls: guides as file sources, answers as knowledge entries, safety rules, and suggested services switched off, through the same paths as an upload, POST /knowledge, POST /rules and POST /services. The worker adds them within a minute or two, and GET /starter-knowledge follows it. Another industry replaces the items of the current one that nobody changed. The same industry again tries a partial or failed one again from where it stopped, as it does one still queued or loading ten minutes after anything last happened to it, and otherwise changes nothing. Items someone changed stay the business's own. An industry not on offer is a 400, unless it is the one the business already has.", scope: "knowledge:write", request: "StarterKnowledgeApply", response: "StarterKnowledge", status: 202 },
  removeStarterKnowledge: { method: "DELETE", path: "/starter-knowledge", tag: "Knowledge", summary: "Remove the starter knowledge", description: "Deletes the starter items nobody changed. Those someone changed stay as the business's own, and the industry stays picked. A business without starter knowledge is a 404.", scope: "knowledge:write", response: "StarterKnowledgeRemoved", status: 200 },
  upgradeStarterKnowledge: { method: "POST", path: "/starter-knowledge/upgrades", tag: "Platform", summary: "Move businesses to an industry's current starter knowledge", description: "Operator platform keys only; any other key gets a 403 forbidden. Takes the businesses whose starter knowledge for the industry is on an older template version, or in another language than their calls now open in, oldest first, and queues the current template for each, spread over time by per_hour. Until its start time a business's starter knowledge stays as it is, and later runs leave it out; then the upgrade is planned again, and it doesn't run if the starter knowledge was removed, moved to another industry or brought up to date in between. In each business, items nobody changed are rewritten, added or deleted as the template now has them, and items someone changed or deleted stay as they are. A business whose starter knowledge is still being added is left for the next run. With dry_run true it changes nothing and answers 200 with what it would do.", scope: "knowledge:write", business: "none", request: "StarterKnowledgeUpgradeCreate", response: "StarterKnowledgeUpgrade", status: 202 },
  listSurveys: { method: "GET", path: "/surveys", tag: "Surveys", summary: "List surveys", description: "The surveys in use, newest first, all in one page, without their questions: GET /surveys/{survey_id} has them.", scope: "surveys:read", list: true, params: [{ name: "archived", in: "query", description: "true lists the archived surveys instead: the 200 archived most recently.", schema: { type: "boolean" } }], response: "Survey", status: 200 },
  getSurvey: { method: "GET", path: "/surveys/{survey_id}", tag: "Surveys", summary: "Get a survey", description: "With its draft, what keeps the draft from being published, and what conversations ask now.", scope: "surveys:read", params: [idParam("survey_id", "survey")], response: "SurveyDetail", status: 200 },
  createSurvey: { method: "POST", path: "/surveys", tag: "Surveys", summary: "Add a survey", description: "Adds a survey as a draft, with no questions or starting from draft. Nobody is asked it until it is published and given a receptionist. A 409 conflict when the business already keeps the most surveys it may, archived ones aside.", scope: "surveys:write", idempotent: true, request: "SurveyCreate", response: "SurveyDetail", status: 201 },
  updateSurvey: { method: "PATCH", path: "/surveys/{survey_id}", tag: "Surveys", summary: "Update a survey", description: "Changes its name, its repeat window, its draft or the receptionists that run it, and leaves what isn't sent. Values it already has change nothing. Saving a draft changes nothing conversations ask: publishing does. A 404 when a receptionist is unknown or archived. A 409 conflict for an archived survey, for a draft someone else saved since draft_revision, and for a receptionist that runs another survey or is the default one.", scope: "surveys:write", params: [idParam("survey_id", "survey")], request: "SurveyUpdate", response: "SurveyDetail", status: 200 },
  deleteSurvey: { method: "DELETE", path: "/surveys/{survey_id}", tag: "Surveys", summary: "Delete a survey", description: "Deletes a survey that was never published. A published one is a 409 conflict: archive it instead, so its responses are kept.", scope: "surveys:write", params: [idParam("survey_id", "survey")], response: "Deleted", status: 200 },
  publishSurvey: { method: "POST", path: "/surveys/{survey_id}/publish", tag: "Surveys", summary: "Publish a survey's draft", description: "Makes the draft the survey's next version, which new conversations ask from then on. Conversations under way finish the version they started. A first publication starts the survey, and a paused survey stays paused. Publishing a draft that is what conversations already ask changes nothing. A 409 conflict while the draft lacks something, with each thing it lacks in details, when the survey is too long for a call, for a draft changed since draft_revision, and for an archived survey.", scope: "surveys:write", params: [idParam("survey_id", "survey")], request: "SurveyPublish", response: "SurveyDetail", status: 200 },
  pauseSurvey: { method: "POST", path: "/surveys/{survey_id}/pause", tag: "Surveys", summary: "Pause a survey", description: "Its receptionists answer as they would without a survey until it's resumed. Pausing a paused one changes nothing. A 409 conflict for a survey that was never published, and for an archived one.", scope: "surveys:write", params: [idParam("survey_id", "survey")], response: "SurveyDetail", status: 200 },
  resumeSurvey: { method: "POST", path: "/surveys/{survey_id}/resume", tag: "Surveys", summary: "Resume a survey", description: "Its receptionists run it again. Resuming one that runs changes nothing. A 409 conflict for a survey that was never published, and for an archived one.", scope: "surveys:write", params: [idParam("survey_id", "survey")], response: "SurveyDetail", status: 200 },
  archiveSurvey: { method: "POST", path: "/surveys/{survey_id}/archive", tag: "Surveys", summary: "Archive a survey", description: "It stops running and leaves the list, and its receptionists are free for another survey. Its versions and responses are kept. Archiving an archived one changes nothing.", scope: "surveys:write", params: [idParam("survey_id", "survey")], response: "SurveyDetail", status: 200 },
  restoreSurvey: { method: "POST", path: "/surveys/{survey_id}/restore", tag: "Surveys", summary: "Restore a survey", description: "Brings an archived survey back, paused when it was published and as a draft otherwise, with no receptionists: give it its receptionists again, then resume it. Restoring one that isn't archived changes nothing. A 409 conflict when the business already keeps the most surveys it may.", scope: "surveys:write", params: [idParam("survey_id", "survey")], response: "SurveyDetail", status: 200 },
  listSurveyResponses: { method: "GET", path: "/surveys/{survey_id}/responses", tag: "Surveys", summary: "List a survey's responses", description: "Newest first, each with its answers. The team's own test conversations and repeats are left out unless asked for, as on the survey's results page. A response names its respondent only when they agreed to be contacted about their answers. A response is deleted 13 months after it started, with its answers, unless the deployment has turned content retention off.", scope: "surveys:read", list: true, params: [idParam("survey_id", "survey"), ...pageParams, ...surveyResponseFilterParams], response: "SurveyResponse", status: 200 },
  getSurveyResponse: { method: "GET", path: "/surveys/{survey_id}/responses/{response_id}", tag: "Surveys", summary: "Get a survey response", description: "One response with its answers, a test conversation or a repeat included.", scope: "surveys:read", params: [idParam("survey_id", "survey"), idParam("response_id", "response")], response: "SurveyResponse", status: 200 },
  listPackages: { method: "GET", path: "/packages", tag: "Info packages", summary: "List info packages", description: "The packages in use, newest first, all in one page, without their email or files: GET /packages/{package_id} has them. Info packages are off unless the deployment switches them on; while they are off, every package address answers 404.", scope: "packages:read", list: true, params: [{ name: "archived", in: "query", description: "true lists the archived packages instead.", schema: { type: "boolean" } }], response: "InfoPackage", status: 200 },
  getPackage: { method: "GET", path: "/packages/{package_id}", tag: "Info packages", summary: "Get an info package", description: "With its email in each language it has, its files and links, and what keeps it from being switched on.", scope: "packages:read", params: [idParam("package_id", "info package")], response: "InfoPackageDetail", status: 200 },
  sendPackage: { method: "POST", path: "/packages/{package_id}/send", tag: "Info packages", summary: "Email an info package", description: "Emails a package that is on to an address, as the team does from a contact's or a call's page, under the same checks and limits: an address gets 4 package emails a day at most from the business, and 5 from every business on the deployment, a package sent to it before included, and the email counts in the plan's package emails. It is queued: the email's status moves to sent once the provider takes it, and an info_package.sent event goes out then. A 409 conflict for a package that isn't on, sending paused, an address that unsubscribed or bounced, or a blocked contact; a 409 plan_limit_reached when the month's package emails are used up; a 429 rate_limited when a daily limit is reached; and a 400 invalid_request for an address that isn't one. Each refusal's details name its reason in code.", scope: "packages:write", idempotent: true, params: [idParam("package_id", "info package")], request: "InfoPackageSend", response: "InfoPackageEmail", status: 202 },
  listPackageEmails: { method: "GET", path: "/package-emails", tag: "Info packages", summary: "List package emails", description: "Every package email, newest first, as the Sent log shows them: those the receptionist sent, the team's, tests, and the requests that wait for the team. The download links a website chat showed or a text gave in place of an email aren't emails, so they aren't listed. An email leaves the list once the business's plan stops keeping it.", scope: "packages:read", list: true, params: [...pageParams, ...packageEmailFilterParams], response: "InfoPackageEmail", status: 200 },
  getPackageEmail: { method: "GET", path: "/package-emails/{email_id}", tag: "Info packages", summary: "Get a package email", description: "One package email, with what became of it.", scope: "packages:read", params: [idParam("email_id", "package email")], response: "InfoPackageEmail", status: 200 },
  listWebhooks: { method: "GET", path: "/webhooks", tag: "Webhooks", summary: "List webhook endpoints", scope: "webhooks:manage", list: true, response: "WebhookEndpoint", status: 200 },
  // Not idempotent: a stored replay would keep the plain signing secret in idempotency_keys.
  createWebhook: { method: "POST", path: "/webhooks", tag: "Webhooks", summary: "Create a webhook endpoint", description: "Subscribes a URL to events. The key also needs the read scope for each event, such as calls:read for call.completed. The response includes the signing secret once. This endpoint ignores Idempotency-Key, so after a network error, check GET /webhooks before you retry.", scope: "webhooks:manage", request: "WebhookEndpointCreate", response: "WebhookEndpointWithSecret", status: 201 },
  getWebhook: { method: "GET", path: "/webhooks/{webhook_id}", tag: "Webhooks", summary: "Get a webhook endpoint", scope: "webhooks:manage", params: [idParam("webhook_id", "webhook endpoint")], response: "WebhookEndpoint", status: 200 },
  updateWebhook: { method: "PATCH", path: "/webhooks/{webhook_id}", tag: "Webhooks", summary: "Update a webhook endpoint", description: "Setting status to enabled re-enables an endpoint that was disabled after repeated failures. Changing url or events needs the read scope for each of the endpoint's events.", scope: "webhooks:manage", params: [idParam("webhook_id", "webhook endpoint")], request: "WebhookEndpointUpdate", response: "WebhookEndpoint", status: 200 },
  deleteWebhook: { method: "DELETE", path: "/webhooks/{webhook_id}", tag: "Webhooks", summary: "Delete a webhook endpoint", scope: "webhooks:manage", params: [idParam("webhook_id", "webhook endpoint")], response: "Deleted", status: 200 },
  testWebhook: { method: "POST", path: "/webhooks/{webhook_id}/test", tag: "Webhooks", summary: "Send a test event", description: `Queues a ${WEBHOOK_TEST_EVENT_TYPE} event to this endpoint only.`, scope: "webhooks:manage", params: [idParam("webhook_id", "webhook endpoint")], response: "WebhookTestResult", status: 202 },
} as const satisfies Record<string, ApiOperation>;

export type ApiOperationId = keyof typeof apiOperations;

/** Scopes at least one v1 operation requires. */
export const apiScopesInUse: readonly ApiKeyScope[] = apiKeyScopes.filter((scope) => (Object.values(apiOperations) as ApiOperation[]).some((operation) => operation.scope === scope));

/**
 * The scopes Settings > API keys offers: per-business scopes that at least
 * one endpoint uses, so a new scope shows up there with its first endpoint.
 */
export const offeredApiKeyScopes: readonly BusinessApiKeyScope[] = businessApiKeyScopes.filter((scope) => apiScopesInUse.includes(scope));

/**
 * Every operation the Zapier integration in integrations/zapier calls. Add one
 * here when the integration starts calling it, so the key that Settings > API
 * keys sets up for Zapier still allows every trigger, action and search.
 */
export const zapierOperationIds = [
  "getMe",
  "listServices",
  "listStaff",
  "listReceptionists",
  "listCalls",
  "listContacts",
  "createContact",
  "updateContact",
  "listAppointments",
  "getAvailability",
  "createAppointment",
  "cancelAppointment",
  "rescheduleAppointment",
  "listMessages",
  "createKnowledgeEntry",
  "createWebhook",
  "deleteWebhook",
] as const satisfies readonly ApiOperationId[];

/** The scopes those operations need, in the order Settings > API keys lists them. */
export const zapierApiKeyScopes: readonly BusinessApiKeyScope[] = offeredApiKeyScopes.filter((scope) => zapierOperationIds.some((id) => (apiOperations[id] as ApiOperation).scope === scope));

/**
 * Every operation the Make app in integrations/make calls, and the events its
 * instant triggers subscribe to. Add one here when the app starts using it, so
 * the key that Settings > API keys sets up for Make still allows every module.
 */
export const makeOperationIds = [
  "getMe",
  "listServices",
  "listStaff",
  "listReceptionists",
  "listCalls",
  "getCall",
  "listContacts",
  "getContact",
  "createContact",
  "updateContact",
  "listAppointments",
  "getAppointment",
  "getAvailability",
  "createAppointment",
  "cancelAppointment",
  "rescheduleAppointment",
  "createKnowledgeEntry",
  "listWebhooks",
  "createWebhook",
  "deleteWebhook",
] as const satisfies readonly ApiOperationId[];

export const makeWebhookEvents = [
  "call.completed",
  "appointment.booked",
  "appointment.rescheduled",
  "appointment.cancelled",
  "message.taken",
  "contact.created",
] as const satisfies readonly WebhookEventType[];

/**
 * The scopes those operations need, plus the read scope each event needs to
 * subscribe to it, in the order Settings > API keys lists them.
 */
export const makeApiKeyScopes: readonly BusinessApiKeyScope[] = offeredApiKeyScopes.filter((scope) =>
  makeOperationIds.some((id) => (apiOperations[id] as ApiOperation).scope === scope) || makeWebhookEvents.some((event) => webhookEventScope[event] === scope));

/**
 * The schema behind each component name the operations use, each with its own
 * type, so a typed client such as packages/cli sends and reads what the server checks.
 */
export const apiComponentSchemas = {
  Error: apiErrorSchema,
  Me: apiMeSchema,
  Business: apiBusinessSchema,
  BusinessUpdate: apiBusinessUpdateSchema,
  BusinessCreate: apiBusinessCreateSchema,
  BusinessSummary: apiBusinessSummarySchema,
  User: apiUserSchema,
  UserCreate: apiUserCreateSchema,
  Service: apiServiceSchema,
  ServiceCreate: apiServiceCreateSchema,
  ServiceUpdate: apiServiceUpdateSchema,
  Staff: apiStaffSchema,
  Call: apiCallSchema,
  CallDetail: apiCallDetailSchema,
  AiTrace: apiAiTraceSchema,
  AiTraceDetail: apiAiTraceDetailSchema,
  Contact: apiContactSchema,
  ContactCreate: apiContactCreateSchema,
  ContactUpdate: apiContactUpdateSchema,
  ContactPasscodesUpdate: apiContactPasscodesUpdateSchema,
  ContactPasscodesGenerate: apiContactPasscodesGenerateSchema,
  GeneratedContactPasscodes: apiGeneratedContactPasscodesSchema,
  Appointment: apiAppointmentSchema,
  AppointmentCreate: apiAppointmentCreateSchema,
  AppointmentReschedule: apiAppointmentRescheduleSchema,
  AvailabilitySlot: apiAvailabilitySlotSchema,
  Message: apiMessageSchema,
  Billing: apiBillingSchema,
  BillingUpdate: apiBillingUpdateSchema,
  Checkout: apiCheckoutSchema,
  SubscriptionChange: apiSubscriptionChangeSchema,
  CheckoutCreate: apiCheckoutCreateSchema,
  PackCheckout: apiPackCheckoutSchema,
  PackCheckoutCreate: apiPackCheckoutCreateSchema,
  TopUpCheckout: apiTopUpCheckoutSchema,
  TopUpCheckoutCreate: apiTopUpCheckoutCreateSchema,
  ManagedPlanCreate: apiManagedPlanCreateSchema,
  BillingCatalog: apiBillingCatalogSchema,
  BillingCatalogApply: apiBillingCatalogApplySchema,
  BillingCatalogLink: apiBillingCatalogLinkSchema,
  BillingCatalogRun: apiBillingCatalogRunSchema,
  BillingCode: apiBillingCodeSchema,
  BillingCodeCreate: apiBillingCodeCreateSchema,
  TopUp: apiBillingTopUpSchema,
  TopUpCreate: apiBillingTopUpCreateSchema,
  BillingPlans: apiBillingPlansSchema,
  WidgetKey: apiWidgetKeySchema,
  WidgetKeyCreated: apiWidgetKeyCreatedSchema,
  WidgetKeyCreate: apiWidgetKeyCreateSchema,
  WidgetKeyUpdate: apiWidgetKeyUpdateSchema,
  PublicProfile: apiPublicProfileSchema,
  PublicProfileUpdate: apiPublicProfileUpdateSchema,
  NotificationPreferences: apiNotificationPreferencesSchema,
  NotificationPreferencesUpdate: apiNotificationPreferencesUpdateSchema,
  CalendarConnection: apiCalendarConnectionSchema,
  CalendarConnectionUpdate: apiCalendarConnectionUpdateSchema,
  AccountCalendar: apiAccountCalendarSchema,
  CalendarConnectLink: apiCalendarConnectLinkSchema,
  Team: apiTeamSchema,
  TeamMember: apiTeamMemberSchema,
  TeamInvitation: apiTeamInvitationSchema,
  TeamInvitationCreate: apiTeamInvitationCreateSchema,
  TeamMemberUpdate: apiTeamMemberUpdateSchema,
  ClaimLink: apiClaimLinkSchema,
  ClaimLinkCreate: apiClaimLinkCreateSchema,
  Onboarding: apiOnboardingSchema,
  OnboardingUpdate: apiOnboardingUpdateSchema,
  OnboardingComplete: apiOnboardingCompleteSchema,
  PhoneNumber: apiPhoneNumberSchema,
  PhoneNumberSearch: apiPhoneNumberSearchSchema,
  PhoneNumberUpdate: apiPhoneNumberUpdateSchema,
  PhoneNumberOffer: apiPhoneNumberOfferSchema,
  PhoneNumberClaim: apiPhoneNumberClaimSchema,
  PhoneNumberClaimCreate: apiPhoneNumberClaimCreateSchema,
  Receptionist: apiReceptionistSchema,
  ReceptionistUpdate: apiReceptionistUpdateSchema,
  ReceptionistProfile: apiReceptionistProfileSchema,
  ReceptionistCreate: apiReceptionistCreateSchema,
  ReceptionistProfileUpdate: apiReceptionistProfileUpdateSchema,
  ReceptionistReorder: apiReceptionistReorderSchema,
  ReceptionistLocation: apiReceptionistLocationSchema,
  ReceptionistLocationUpdate: apiReceptionistLocationUpdateSchema,
  ReceptionistHours: apiReceptionistHoursSchema,
  ReceptionistHoursUpdate: apiReceptionistHoursUpdateSchema,
  TextReplySettings: apiTextReplySettingsSchema,
  Text: apiTextSchema,
  TextReplySettingsUpdate: apiTextReplySettingsUpdateSchema,
  TextReplySettingsUpdated: apiTextReplySettingsUpdatedSchema,
  QrLink: apiQrLinkSchema,
  QrLinkDetail: apiQrLinkDetailSchema,
  QrLinkCreate: apiQrLinkCreateSchema,
  QrLinkUpdate: apiQrLinkUpdateSchema,
  Rule: apiRuleSchema,
  RuleCreate: apiRuleCreateSchema,
  RuleUpdate: apiRuleUpdateSchema,
  RuleReorder: apiRuleReorderSchema,
  KnowledgeEntry: apiKnowledgeEntrySchema,
  KnowledgeEntryCreate: apiKnowledgeEntryCreateSchema,
  KnowledgeEntryUpdate: apiKnowledgeEntryUpdateSchema,
  KnowledgeSource: apiKnowledgeSourceSchema,
  KnowledgeSourceCreate: apiKnowledgeSourceCreateSchema,
  KnowledgeSourceUpdate: apiKnowledgeSourceUpdateSchema,
  KnowledgeUpload: apiKnowledgeUploadSchema,
  KnowledgeUploadCreate: apiKnowledgeUploadCreateSchema,
  KnowledgeUploadComplete: apiKnowledgeUploadCompleteSchema,
  KnowledgeSearch: apiKnowledgeSearchSchema,
  KnowledgeSearchResult: apiKnowledgeSearchResultSchema,
  KnowledgeAudienceChange: apiKnowledgeAudienceChangeSchema,
  KnowledgeAudienceChangeResult: apiKnowledgeAudienceChangeResultSchema,
  WebsiteRule: apiWebsiteRuleSchema,
  UnansweredQuestion: apiUnansweredQuestionSchema,
  UnansweredQuestionAnswer: apiUnansweredQuestionAnswerSchema,
  UnansweredQuestionDismissed: apiUnansweredQuestionDismissedSchema,
  WebsiteRuleCreate: apiWebsiteRuleCreateSchema,
  StarterIndustry: apiStarterIndustrySchema,
  StarterKnowledge: apiStarterKnowledgeSchema,
  StarterKnowledgeApply: apiStarterKnowledgeApplySchema,
  StarterKnowledgeRemoved: apiStarterKnowledgeRemovedSchema,
  StarterKnowledgeUpgradeCreate: apiStarterKnowledgeUpgradeCreateSchema,
  StarterKnowledgeUpgrade: apiStarterKnowledgeUpgradeSchema,
  Survey: apiSurveySchema,
  SurveyDetail: apiSurveyDetailSchema,
  SurveyCreate: apiSurveyCreateSchema,
  SurveyUpdate: apiSurveyUpdateSchema,
  SurveyPublish: apiSurveyPublishSchema,
  SurveyResponse: apiSurveyResponseSchema,
  InfoPackage: apiInfoPackageSchema,
  InfoPackageDetail: apiInfoPackageDetailSchema,
  InfoPackageEmail: apiInfoPackageEmailSchema,
  InfoPackageSend: apiInfoPackageSendSchema,
  WebhookEndpoint: apiWebhookEndpointSchema,
  WebhookEndpointWithSecret: apiWebhookEndpointWithSecretSchema,
  WebhookEndpointCreate: apiWebhookEndpointCreateSchema,
  WebhookEndpointUpdate: apiWebhookEndpointUpdateSchema,
  WebhookTestResult: apiWebhookTestResultSchema,
  Deleted: apiDeletedSchema,
  WebhookTestEvent: apiWebhookTestEventSchema,
} as const;

const componentSchemas: Record<string, z.ZodType> = {
  ...apiComponentSchemas,
  ...Object.fromEntries(Object.entries(apiWebhookEventSchemas).map(([type, schema]) => [eventComponentName(type), schema])),
};

type ApiComponentName = keyof typeof apiComponentSchemas;
type ApiOperationSpec<Id extends ApiOperationId> = (typeof apiOperations)[Id];

/** The JSON body an operation takes, as a client sends it. */
export type ApiRequestBody<Id extends ApiOperationId> = ApiOperationSpec<Id> extends { request: infer Name extends ApiComponentName } ? z.input<(typeof apiComponentSchemas)[Name]> : never;

/** What an operation answers: { data } with the resource, or with a page of them. */
export type ApiResponseBody<Id extends ApiOperationId> = ApiOperationSpec<Id> extends { response: infer Name extends ApiComponentName }
  ? ApiOperationSpec<Id> extends { list: true }
    ? { data: Array<z.output<(typeof apiComponentSchemas)[Name]>>; next_cursor: string | null; has_more: boolean }
    : { data: z.output<(typeof apiComponentSchemas)[Name]> }
  : never;

function eventComponentName(type: string): string {
  return `${type.split(/[._]/).map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("")}Event`;
}

function ref(name: string) {
  return { $ref: `#/components/schemas/${name}` };
}

/** JSON Schema (draft 2020-12) for a v1 contract schema, as the OpenAPI document and the MCP tools publish it. */
export function apiJsonSchemaFor(schema: z.ZodType, io: "input" | "output"): Record<string, unknown> {
  const generated = z.toJSONSchema(schema, { target: "draft-2020-12", io, unrepresentable: "any" }) as Record<string, unknown>;
  delete generated.$schema;
  return stripFormatPatterns(generated) as Record<string, unknown>;
}

// Formats already say uuid or date-time; the generated regexes only add noise.
function stripFormatPatterns(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripFormatPatterns);
  if (!value || typeof value !== "object") return value;
  const entries = Object.entries(value as Record<string, unknown>).filter(([key]) => !(key === "pattern" && typeof (value as Record<string, unknown>).format === "string"));
  return Object.fromEntries(entries.map(([key, entry]) => [key, stripFormatPatterns(entry)]));
}

// zod defines a schema registered with a meta id, such as PlanDisplayText, in the $defs of each schema that uses it,
// and points at it with #/$defs/<id>. Inside the OpenAPI document that pointer starts at the document's root, which
// has no $defs, so the definitions move to components/schemas and their pointers follow. The MCP tools publish each
// schema whole, where #/$defs resolves, so apiJsonSchemaFor keeps them.
function withDefinitionsAsComponents(schemas: Record<string, Record<string, unknown>>): Record<string, Record<string, unknown>> {
  const components: Record<string, Record<string, unknown>> = {};
  const definitions: Record<string, Record<string, unknown>> = {};
  for (const [name, schema] of Object.entries(schemas)) {
    const { $defs, ...rest } = schema;
    for (const [id, definition] of Object.entries(($defs ?? {}) as Record<string, unknown>)) {
      const moved = pointDefinitionsAtComponents(definition) as Record<string, unknown>;
      const existing = definitions[id] ?? (id in schemas ? pointDefinitionsAtComponents(schemas[id]) : undefined);
      if (existing !== undefined && JSON.stringify(existing) !== JSON.stringify(moved)) throw new Error(`OpenAPI: ${name} defines ${id}, which another schema defines differently.`);
      definitions[id] = moved;
    }
    components[name] = pointDefinitionsAtComponents(rest) as Record<string, unknown>;
  }
  return { ...components, ...definitions };
}

function pointDefinitionsAtComponents(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(pointDefinitionsAtComponents);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
    key,
    key === "$ref" && typeof entry === "string" && entry.startsWith("#/$defs/") ? `#/components/schemas/${entry.slice("#/$defs/".length)}` : pointDefinitionsAtComponents(entry),
  ]));
}

const errorResponse = (description: string) => ({ description, content: { "application/json": { schema: ref("Error") } } });

/** The OpenAPI 3.1 document for /api/v1, generated from the zod schemas above, titled with the deployment's name. */
export function buildOpenApiDocument(input: { serverUrl: string; appName?: string }): Record<string, unknown> {
  const inputs = new Set<string>((Object.values(apiOperations) as ApiOperation[]).flatMap((operation) => ("request" in operation ? [operation.request] : [])));
  const schemas = withDefinitionsAsComponents(Object.fromEntries(Object.entries(componentSchemas).map(([name, schema]) => [name, apiJsonSchemaFor(schema, inputs.has(name) ? "input" : "output")])));
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [operationId, operation] of Object.entries(apiOperations) as Array<[string, ApiOperation]>) {
    const data = operation.list ? { type: "array", items: ref(operation.response) } : ref(operation.response);
    const body = operation.list
      ? { type: "object", required: ["data", "next_cursor", "has_more"], properties: { data, next_cursor: { type: ["string", "null"], description: "Pass as cursor to get the next page. Null on the last page." }, has_more: { type: "boolean" } } }
      : { type: "object", required: ["data"], properties: { data } };
    const platformOnly = operation.business === "none";
    const businessParam: Param = {
      name: BUSINESS_HEADER,
      in: "header",
      description: operation.business !== "optional"
        ? "The business a platform key acts on. Required with a platform key. A per-business key may leave it out; if it sends one, it must be the key's own business."
        : operation.path === "/me"
          ? "The business a platform key acts on. Optional here: without it, business is null. A per-business key never needs it."
          : "The business a platform key acts on. Optional here: the answer is the same for every business. A per-business key never needs it.",
      schema: { type: "string", format: "uuid" },
    };
    const idempotencyParam: Param = operation.idempotent === "required"
      ? { name: "Idempotency-Key", in: "header", required: true, description: "Required. A unique value, up to 255 characters, that makes retries of this request safe.", schema: { type: "string", maxLength: 255 } }
      : { name: "Idempotency-Key", in: "header", description: "A unique value, up to 255 characters, that makes retries of this request safe for 24 hours.", schema: { type: "string", maxLength: 255 } };
    const params = [...(operation.params ?? []), ...(platformOnly ? [] : [businessParam]), ...(operation.idempotent ? [idempotencyParam] : [])];
    const documented: Record<string, unknown> = {
      operationId,
      summary: operation.summary,
      ...(operation.description ? { description: operation.description } : {}),
      tags: [operation.tag],
      security: [{ bearerAuth: [] }],
      ...(operation.scope ? { "x-required-scope": operation.scope } : {}),
      ...(params.length ? { parameters: params } : {}),
      ...(operation.request ? { requestBody: { required: true, content: { "application/json": { schema: ref(operation.request) } } } } : {}),
      responses: {
        [String(operation.status)]: { description: operation.status === 201 ? "Created" : operation.status === 202 ? "Accepted" : "OK", content: { "application/json": { schema: body } } },
        400: errorResponse(operation.idempotent === "required"
          ? "The request is invalid (invalid_request), including a missing Idempotency-Key."
          : operation.business ? "The request is invalid (invalid_request)." : "The request is invalid (invalid_request), or a platform key sent no LobbyStack-Business header (business_required)."),
        401: errorResponse("The API key is missing, invalid, or revoked (unauthorized)."),
        403: errorResponse(["Refused.", ...(operation.scope ? [`insufficient_scope: the key lacks the ${operation.scope} scope.`] : []), platformOnly ? "forbidden: only platform keys can call this endpoint." : `forbidden: a per-business key named another business in ${BUSINESS_HEADER}.`, "key_owner_inactive: the person the key acts for can't any more: a per-business key's creator is no longer an owner or admin, or a platform key's owner_email has no verified account."].join(" ")),
        ...(platformOnly && !operation.path.includes("{") ? {} : { 404: errorResponse(operation.path.includes("{") ? "Not found (not_found), including a business a platform key cannot act on." : "A platform key named a business it cannot act on (not_found).") }),
        ...(operation.method !== "GET" ? { 409: errorResponse("The request conflicts with the current state.") } : {}),
        ...(operation.idempotent ? { 422: errorResponse("The Idempotency-Key was already used with a different request body (idempotency_key_reused).") } : {}),
        429: { ...errorResponse("Too many requests (rate_limited). Wait for the Retry-After header's number of seconds."), headers: { "Retry-After": { schema: { type: "integer" }, description: "Seconds to wait." } } },
      },
    };
    paths[operation.path] ??= {};
    paths[operation.path]![operation.method.toLowerCase()] = documented;
    (operation.aliases ?? []).forEach((alias, index) => {
      paths[alias] ??= {};
      paths[alias]![operation.method.toLowerCase()] = { ...documented, operationId: `${operationId}Alias${index ? index + 1 : ""}`, summary: `${operation.summary} (alias)`, description: `The same as ${operation.method} ${operation.path}, kept for clients written before it.${operation.description ? ` ${operation.description}` : ""}` };
    });
  }
  const webhooks = Object.fromEntries([...webhookEventTypes.map((type) => [type, eventComponentName(type)] as const), [WEBHOOK_TEST_EVENT_TYPE, "WebhookTestEvent"] as const].map(([type, component]) => [type, {
    post: {
      summary: type,
      description: "Signed with the Standard Webhooks scheme: verify webhook-signature against webhook-id, webhook-timestamp and the raw body.",
      parameters: [
        { name: "webhook-id", in: "header", required: true, description: "Event id. The same for every retry of this event.", schema: { type: "string" } },
        { name: "webhook-timestamp", in: "header", required: true, description: "Unix time in seconds when this attempt was signed.", schema: { type: "string" } },
        { name: "webhook-signature", in: "header", required: true, description: "Space-separated signatures, each v1,<base64 HMAC-SHA256>.", schema: { type: "string" } },
      ],
      requestBody: { required: true, content: { "application/json": { schema: ref(component) } } },
      responses: { 200: { description: "Return any 2xx status within 10 seconds to acknowledge the event." } },
    },
  }]));
  return {
    openapi: "3.1.0",
    info: {
      title: `${input.appName ?? DEFAULT_APP_NAME} API`,
      version: PUBLIC_API_VERSION,
      description: `Read calls, contacts, appointments and messages, book appointments, and subscribe to webhooks. Authenticate with an API key in the Authorization header. A platform key also names the business it acts on in the ${BUSINESS_HEADER} header. Each key allows ${PUBLIC_API_DEFAULT_RATE_LIMIT_PER_MINUTE} requests per minute by default.`,
    },
    servers: [{ url: input.serverUrl }],
    security: [{ bearerAuth: [] }],
    tags: ["Business", "Receptionist", "Billing", "Phone numbers", "Onboarding", "Team", "Website chat", "Public profile", "QR links", "Calendars", "Notifications", "Calls", "Contacts", "Appointments", "Messages", "Texts", "Knowledge", "Surveys", "Info packages", "Webhooks", "Platform"].map((name) => ({ name })),
    paths,
    webhooks,
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", description: `An API key from Settings > API keys (lsk_...), which acts on its own business, or a platform key from the PLATFORM_API_KEYS setting (lsp_...), which onboards and manages businesses. Scopes: ${apiKeyScopes.join(", ")}. Only platform keys can hold businesses:create and users:create.` } },
      schemas,
    },
  };
}
