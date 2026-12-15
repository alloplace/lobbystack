import { z } from "zod";

import { billingPackStatuses, billingPlanSlugs, billingProviderEnvs, billingProviders, billingSubscriptionActions, cloudBillingPlanSlugs, type BillingProvider, type BillingProviderEnv, type PolarEnv } from "../billing";
import { billingPackKinds, billingPlanAccessLevels, billingPlanEndings, billingPlanTiers, billingProfileSchema, MAX_BILLING_PACKS, MAX_BILLING_TOP_UPS } from "../billingProfile";
import { callTranscriptContentChoices, callTranscriptRecipientChoices } from "../callTranscripts";
import { interfaceLocales, runtimeLocales } from "../locales";
import { PUBLIC_PROFILE_LIMITS, PUBLIC_PROFILE_WIDGET_MODES, publicProfileTextFields } from "../publicProfile";
import { ENTRY_LINK_LABEL_MAX_LENGTH, entryLinkStatuses, knowledgeAudiences, MAX_ARTICLES_PER_AUDIENCE_CHANGE, MAX_RECEPTIONISTS_PER_REQUEST, WEBSITE_RULE_PATH_MAX_LENGTH, RECEPTIONIST_DESCRIPTION_MAX_LENGTH, RECEPTIONIST_HANDLE_MAX_LENGTH, RECEPTIONIST_HANDLE_PATTERN, RECEPTIONIST_NAME_MAX_LENGTH, receptionistKnowledgeScopes, receptionistStatuses } from "../receptionists";
import { appointmentChangeVerificationModes, bookingModes, CONTACT_PASSCODE_DEFAULT_LENGTH, CONTACT_PASSCODE_LOCK_ATTEMPTS, CONTACT_PASSCODE_MAX_LENGTH, CONTACT_PASSCODE_MIN_LENGTH, isContactPasscode, isGuessableContactPasscode, RECEPTIONIST_INSTRUCTIONS_MAX_LENGTH, RECEPTIONIST_TEXT_MAX_LENGTH, RULE_CONTENT_CALL_MAX_LENGTH, RULE_TITLE_MAX_LENGTH, RULES_MAX, transferModes } from "../receptionist";
import { widgetPositions } from "../widget";
import { CONTACT_PASSCODES_MAX_PER_REQUEST, KNOWLEDGE_UPLOAD_MAX_BYTES, PUBLIC_API_VERSION, WEBHOOK_TEST_EVENT_TYPE, apiKeyScopes, webhookEventTypes, weekdays } from "./constants";
import { apiInfoPackageEmailSchema } from "./packageSchemas";
import { id, nullableTimestamp, timestamp } from "./primitives";
import { apiSurveyResponseCohortAssignedSchema, apiSurveyResponseSchema } from "./surveySchemas";
import { apiBillingCodeTopUpCreateSchema, apiBillingCodeTopUpSchema, apiBillingTopUpSchema, requireTopUpGives } from "./topUpSchemas";

// The v1 public contract. Responses built by packages/domain are typed from
// these schemas, and the OpenAPI document is generated from them, so the docs,
// the REST API and webhook payloads cannot drift apart.

// Zod 4 requires seconds once a timestamp has Z or an offset. The v1 API has always
// accepted minute precision too, such as 2026-10-09T14:00-04:00.
const withSeconds = z.iso.datetime({ offset: true });
const withoutSeconds = z.iso.datetime({ offset: true, precision: -1 });
const inputTimestamp = z.stringFormat("datetime", (value) => withSeconds.safeParse(value).success || withoutSeconds.safeParse(value).success).describe("ISO 8601 timestamp with a Z or numeric offset.");
const e164 = z.string().regex(/^\+[1-9]\d{6,14}$/, "Use E.164 format, for example +14165550134.").describe("Phone number in E.164 format.");
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/, "Use 24-hour HH:MM.").describe("Local time as 24-hour HH:MM.");
// A business's caller language is the language calls open in.
const locale = z.enum(runtimeLocales);
const localeChoices = `${runtimeLocales.slice(0, -1).join(", ")} or ${runtimeLocales.at(-1)}`;
// A contact's language picks the copy of the reminders and confirmations they receive.
const contactLocale = z.enum(interfaceLocales).describe("Language for the contact's reminders and confirmations: en, fr, es or sr.");

export const apiErrorCodes = [
  "invalid_request",
  "unauthorized",
  "forbidden",
  "insufficient_scope",
  "not_found",
  "conflict",
  "idempotency_key_reused",
  "idempotency_request_in_progress",
  "booking_disabled",
  "booking_requires_confirmation",
  "slot_unavailable",
  "rate_limited",
  "rate_limit_unavailable",
  "method_not_allowed",
  "internal_error",
  "business_required",
  "key_owner_inactive",
  "plan_limit_reached",
  "phone_numbers_unavailable",
  "scheduler_unavailable",
] as const;
export type ApiErrorCode = (typeof apiErrorCodes)[number];

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum(apiErrorCodes),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string(), code: z.string().optional().describe("Why, where an error has more than one reason, such as each refusal of a billing catalog apply.") })).optional(),
  }),
});

export const apiHoursWindowSchema = z.object({
  day: z.enum(weekdays),
  open: clock,
  close: clock,
}).describe("One opening window on one day. A day with a break, such as lunch, has two windows. Days that are not listed are closed.");

export const apiMeSchema = z.object({
  api_key: z.object({
    id,
    name: z.string(),
    prefix: z.string().describe("The visible start of the key, for example lsk_1a2b3c4d, or lsp_1a2b3c4d for a platform key."),
    scopes: z.array(z.enum(apiKeyScopes)),
    created_at: timestamp,
  }),
  business: z.object({ id, name: z.string() }).nullable().describe("The business the key acts on. Always set for a per-business key. For a platform key, the business in the LobbyStack-Business header, or null when the request has none."),
  platform: z.object({
    partner: z.string().describe("Who the platform key belongs to, as set in PLATFORM_API_KEYS."),
    access: z.enum(["partner", "all"]).describe("all: the key can act on every business. partner: only on businesses its partner onboarded."),
  }).optional().describe("Present only for a platform key."),
}).describe("The API key making the request and the business it acts on.");

const businessHoursSources = ["none", "generated", "operator"] as const;
// In the order the dashboard takes them: the plan right after the name, on a deployment that takes payments.
const onboardingStages = ["create_business", "plan", "website", "knowledge", "greeting", "phone_number", "phone_number_claiming", "attribution", "complete"] as const;

const callTranscriptRecipients = z.enum(callTranscriptRecipientChoices);
const callTranscriptContent = z.enum(callTranscriptContentChoices);

export const apiBusinessSchema = z.object({
  id,
  name: z.string(),
  slug: z.string().describe("A short name no other business uses, set when the business is created. Its public profile page is at /profile/{slug}."),
  timezone: z.string().describe("IANA time zone, for example America/Toronto."),
  locale: z.string().describe(`Default language for callers, which calls open in and call summaries are written in: ${localeChoices}.`),
  website_url: z.string().nullable(),
  business_type: z.string().describe("What kind of business it is. The dashboard uses service_company."),
  onboarding_stage: z.enum(onboardingStages).describe("The step the dashboard's onboarding shows, the same as stage in GET /onboarding. complete: onboarding is finished."),
  booking_mode: z.enum(bookingModes).describe("instant: appointments are booked directly. request: the receptionist takes a request and the team confirms it. off: no booking."),
  hours: z.array(apiHoursWindowSchema),
  hours_source: z.enum(businessHoursSources).describe("Who set the hours. operator: a person, in the dashboard or with PATCH /business, and AI leaves them alone. generated: AI found them in the business's knowledge, and updates them when that knowledge changes. none: not recorded. AI fills in hours it finds only while the business has none."),
  ai_traces_enabled: z.boolean().describe("Whether each AI turn on calls and website chats keeps a debug trace, read with GET /ai-traces. Off by default."),
  call_transcript_recipients: callTranscriptRecipients.describe("Who on the team can get an email after each call the caller spoke on. nobody: no one. owners_and_admins: owners and admins only, the default. team: everyone on the team. Each person also turns it on for themselves: the call_transcript event in GET /notification-preferences."),
  call_transcript_content: callTranscriptContent.describe("What that email holds. summary: the call's summary and a link to it, the default. transcript: the summary and the whole conversation. Card and ID numbers are taken out of it either way."),
  translation_locale: locale.nullable().describe(`The language the team reads conversations in: ${localeChoices}. Each call turn and chat or text message in another language gets a translation into it, shown under it on the dashboard and in the email after each call. null: translation is off. en unless changed.`),
  created_at: timestamp,
  updated_at: timestamp,
});

export const apiBusinessUpdateSchema = z.strictObject({
  name: z.string().trim().min(1).max(200).optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  locale: locale.optional().describe(`Default language for callers, which calls open in and call summaries are written in: ${localeChoices}.`),
  website_url: z.url().max(2_000).nullable().optional(),
  business_type: z.string().trim().min(1).max(64).optional().describe("What kind of business it is."),
  hours: z.array(apiHoursWindowSchema).max(28).optional().describe("Replaces the whole week. Omit a day to close it. Send two windows for a day with a break. Windows on the same day can't overlap. The hours then count as a person's, with hours_source operator, so AI stops changing them."),
  ai_traces_enabled: z.boolean().optional().describe("true keeps a debug trace of each AI turn from now on, for the ai_traces retention period. Traces hold what callers and visitors said. false stops new ones; existing ones expire as usual."),
  call_transcript_recipients: callTranscriptRecipients.optional().describe("Who on the team can get an email after each call. People it leaves out stop getting it from the next call, and their own setting stays as it was."),
  call_transcript_content: callTranscriptContent.optional().describe("transcript sends the whole conversation, and copies stay in people's mailboxes after the call's transcript expires. summary sends the summary and a link."),
  translation_locale: locale.nullable().optional().describe(`The language conversations are translated into: ${localeChoices}. null turns translation off. Conversations already translated keep their translations; new ones use the new language.`),
});

const appointmentChangePolicyFields = {
  enabled: z.boolean().describe("Whether callers can change their own appointments with the receptionist."),
  allow_cancel: z.boolean(),
  allow_reschedule: z.boolean(),
  verification_mode: z.enum(appointmentChangeVerificationModes).describe("How a caller proves an appointment is theirs. phone_match_and_facts: their phone number and details of the booking. otp_required: a code sent by text. passcode_required: a PIN they type on the phone keypad, set on their contact in the dashboard. operator_only: the team makes the change."),
};

const receptionistText = z.string().trim().min(1).max(RECEPTIONIST_TEXT_MAX_LENGTH);
const receptionistInstructions = z.string().trim().min(1).max(RECEPTIONIST_INSTRUCTIONS_MAX_LENGTH).nullable();

export const apiReceptionistSchema = z.object({
  receptionist_id: id.describe("The receptionist these settings are. summary, recording_notice and appointment_change_policy are the business's, the same for every receptionist."),
  greeting: z.string().describe("What the receptionist says when it answers."),
  tone: z.string().describe("How it speaks, such as professional or warm."),
  summary: z.string().describe("What it tells callers the business does. Calls leave it out while summary_source is placeholder."),
  summary_source: z.enum(["placeholder", "generated", "operator"]).describe("placeholder: the default from sign-up. generated: written by AI from the business's knowledge. operator: written by a person or through the API, and AI never replaces it."),
  booking_policy: z.string().describe("Rules it follows when it books."),
  voice_instructions: z.string().nullable().describe("Extra instructions for calls."),
  sms_instructions: z.string().nullable().describe("Extra instructions for text messages."),
  chat_instructions: z.string().nullable().describe("Extra instructions for website chat."),
  transfer_mode: z.enum(transferModes).describe("When it puts a caller through to transfer_number: never, always, on_request, on_urgent or during_business_hours."),
  transfer_number: z.string().nullable().describe("Where it transfers calls, in E.164 format. A number saved before that was required may be in another format. With no number, it never transfers."),
  booking_mode: z.enum(bookingModes).describe("instant: appointments are booked directly. request: the receptionist takes a request and the team confirms it. off: no booking."),
  appointment_change_policy: z.object(appointmentChangePolicyFields).describe("Whether callers can cancel or reschedule their own appointments, and how they prove it's theirs."),
  recording_notice: z.boolean().describe("Whether calls say, right after the greeting and in the language they open in, that the caller is speaking with an AI assistant and the call is recorded and transcribed. On by default."),
  updated_at: timestamp,
}).describe("How the receptionist answers, what it says about the business, and what it may do.");

export const apiReceptionistUpdateSchema = z.strictObject({
  greeting: receptionistText.optional(),
  tone: receptionistText.optional(),
  summary: receptionistText.optional().describe("AI never rewrites a summary set here."),
  regenerate_summary: z.literal(true).optional().describe("Hands the summary back to AI, which rewrites it from the business's knowledge. Can't be sent with summary."),
  booking_policy: receptionistText.optional(),
  voice_instructions: receptionistInstructions.optional().describe("null removes them."),
  sms_instructions: receptionistInstructions.optional().describe("null removes them."),
  chat_instructions: receptionistInstructions.optional().describe("null removes them."),
  transfer_mode: z.enum(transferModes).optional(),
  transfer_number: e164.nullable().optional().describe("null removes it, which stops transfers."),
  booking_mode: z.enum(bookingModes).optional(),
  appointment_change_policy: z.strictObject(appointmentChangePolicyFields).optional().describe("Send all four fields."),
  recording_notice: z.boolean().optional().describe("false stops calls from saying that the caller is speaking with an AI and the call is recorded and transcribed. Tell callers another way where the law asks for it."),
}).refine((value) => value.summary === undefined || value.regenerate_summary === undefined, { message: "Send summary or regenerate_summary, not both.", path: ["regenerate_summary"] });

const receptionistName = z.string().trim().min(1).max(RECEPTIONIST_NAME_MAX_LENGTH);
const receptionistDescription = z.string().trim().max(RECEPTIONIST_DESCRIPTION_MAX_LENGTH).describe("What it helps with, which visitors read when they pick a receptionist.");
const receptionistHandle = z.string().trim().toLowerCase().max(RECEPTIONIST_HANDLE_MAX_LENGTH).regex(RECEPTIONIST_HANDLE_PATTERN, "Use lower-case letters and digits, joined by single dashes.");

export const apiReceptionistProfileSchema = z.object({
  id,
  name: z.string(),
  description: z.string().describe("What it helps with, which visitors read when they pick a receptionist."),
  handle: z.string().nullable().describe("Its page's address, /profile/<business slug>/<handle>. The default receptionist answers the business page itself."),
  is_default: z.boolean().describe("The default receptionist answers the business page, the numbers, widget keys and links that name no receptionist, and those of a paused or archived one."),
  status: z.enum(receptionistStatuses).describe("active answers. paused hands its calls and chats to the default receptionist."),
  listed: z.boolean().describe("Whether visitors can pick it on the business page. The default receptionist is always listed."),
  position: z.number().int().describe("Its place in the business's order, lowest first."),
  locale: locale.nullable().describe("The language its calls open in. null uses the business's language, which the default receptionist always does."),
  knowledge_scope: z.enum(receptionistKnowledgeScopes).describe("all: it answers from every knowledge entry. audience: from those for everyone and those given to it."),
  phone_numbers: z.number().int().describe("Numbers that ring it."),
  widget_keys: z.number().int().describe("Active widget keys that open it."),
  entry_links: z.number().int().describe("QR links that open it, paused ones too."),
  archived_at: nullableTimestamp,
  created_at: timestamp,
  updated_at: timestamp,
}).describe("One of the business's receptionists: who it is, its page and its state. GET /receptionist is the default receptionist's greeting and instructions.");

export const apiReceptionistCreateSchema = z.strictObject({
  name: receptionistName,
  description: receptionistDescription.optional(),
  handle: receptionistHandle.optional().describe("Its page's address. Made from the name when left out."),
  locale: locale.nullable().optional().describe("The language its calls open in. Left out or null, the business's language."),
  knowledge_scope: z.enum(receptionistKnowledgeScopes).optional().describe("Defaults to audience."),
  listed: z.boolean().optional().describe("Defaults to true."),
  copy_from_id: id.optional().describe("The receptionist whose greeting, instructions and booking it starts with. Defaults to the default receptionist."),
});

export const apiReceptionistProfileUpdateSchema = z.strictObject({
  name: receptionistName.optional(),
  description: receptionistDescription.optional(),
  handle: receptionistHandle.optional(),
  locale: locale.nullable().optional().describe("null uses the business's language. The default receptionist has no language of its own."),
  knowledge_scope: z.enum(receptionistKnowledgeScopes).optional(),
  listed: z.boolean().optional().describe("The default receptionist stays listed."),
});

export const apiReceptionistReorderSchema = z.strictObject({
  receptionist_ids: z.array(id).min(1).max(MAX_RECEPTIONISTS_PER_REQUEST).describe("Every receptionist that isn't archived, once, in the new order."),
});

export const apiQrLinkSchema = z.object({
  id,
  code: z.string().describe("The code its address ends with."),
  url: z.string().describe("Its address, which the QR code carries: the dashboard's /q/<code>."),
  label: z.string().describe("Where its sign hangs, such as Front door. Empty when none was given."),
  status: z.enum(entryLinkStatuses).describe("active opens its receptionist's page. paused opens the business page. Links are paused, never deleted, so a printed sign always reaches someone."),
  receptionist_id: id.describe("The receptionist it names."),
  opens_receptionist_id: id.describe("The receptionist it opens now: the one it names, or the default receptionist while the link or that receptionist is paused or archived."),
  scans_last_30_days: z.number().int().describe("Scans in the last 30 UTC days, today included."),
  scans_kept: z.number().int().describe("Scans in the 13 months kept."),
  last_scanned_on: z.string().nullable().describe("The last UTC day it was scanned, as YYYY-MM-DD."),
  created_at: timestamp,
  updated_at: timestamp,
}).describe("A QR short link to one receptionist's page, for a printed sign. Scans are counted per link and UTC day, with nothing about the visitor.");

export const apiQrLinkDetailSchema = apiQrLinkSchema.extend({
  scans: z.array(z.object({ day: z.string().describe("A UTC day, YYYY-MM-DD."), scans: z.number().int() })).describe("Its scans per UTC day over the days asked, today included, oldest first. Days without scans are left out."),
}).describe("A QR link with its scans per day.");

const qrLinkLabel = z.string().max(ENTRY_LINK_LABEL_MAX_LENGTH).transform((value) => value.replace(/\s+/g, " ").trim()).describe("Where its sign hangs, such as Front door. Whitespace runs become one space.");

export const apiQrLinkCreateSchema = z.strictObject({
  receptionist_id: id.describe("The receptionist it opens: any that isn't archived."),
  label: qrLinkLabel.optional(),
});

export const apiQrLinkUpdateSchema = z.strictObject({
  receptionist_id: id.optional().describe("Any receptionist that isn't archived. The code stays, so printed signs keep working."),
  label: qrLinkLabel.optional(),
  status: z.enum(entryLinkStatuses).optional().describe("paused opens the business page instead."),
});

export const apiRuleSchema = z.object({
  id,
  title: z.string(),
  content: z.string().describe("What the receptionist must or must not do. Calls read the first 4,000 characters; a rule written in the dashboard can be longer."),
  active: z.boolean().describe("Whether the receptionist follows it."),
  created_at: timestamp,
  updated_at: timestamp,
}).describe("An instruction the receptionist follows on calls and in chats.");

export const apiRuleCreateSchema = z.strictObject({
  title: z.string().trim().min(1).max(RULE_TITLE_MAX_LENGTH),
  content: z.string().trim().min(1).max(RULE_CONTENT_CALL_MAX_LENGTH).describe("Up to 4,000 characters, all of which calls use."),
  active: z.boolean().optional().describe("Defaults to true."),
});

export const apiRuleUpdateSchema = z.strictObject({
  title: z.string().trim().min(1).max(RULE_TITLE_MAX_LENGTH).optional(),
  content: z.string().trim().min(1).max(RULE_CONTENT_CALL_MAX_LENGTH).optional().describe("Up to 4,000 characters, all of which calls use."),
  active: z.boolean().optional().describe("false stops the receptionist following it without deleting it."),
});

export const apiRuleReorderSchema = z.strictObject({
  rule_ids: z.array(id).min(1).max(RULES_MAX).describe("Every rule id once, in the order the receptionist should read them."),
});

const checkoutPlans = ["starter", "pro"] as const;
const billingIntervals = ["monthly", "annual"] as const;

export const apiBillingPackSchema = z.object({
  id,
  pack: z.string().describe("The pack's code, such as pack_500_180."),
  names: z.record(z.string(), z.string()).nullable().describe("Display names by language: en, fr, es and sr."),
  status: z.enum(billingPackStatuses).describe("active; frozen while a dispute holds its payment, when calls can't use it until the dispute is won; expired at its end date; replaced when a subscription started; refunded when its whole payment was refunded or a dispute was lost."),
  seconds_total: z.number().int().describe("Voice seconds it holds after refunds: a partial refund takes its share off."),
  seconds_used: z.number().int().describe("Voice seconds calls drew from it."),
  seconds_left: z.number().int().describe("What it still holds, which a frozen pack gives only once its dispute is won. 0 once it ended or its end date passed."),
  days: z.number().int().nullable().describe("How long it lasts from the payment, in 24-hour days. Null when it never ends."),
  paid_at: timestamp,
  ends_at: nullableTimestamp.describe("paid_at plus days, fixed at the payment. Null when it never ends."),
  ended_at: nullableTimestamp.describe("When it ended. Null while active or frozen."),
  currency: z.string(),
  amount_cents: z.number().int().describe("What was paid, before refunds."),
  refunded_cents: z.number().int(),
}).describe("A prepaid pack the business bought.");

export const apiBillingSchema = z.object({
  plan: z.enum(billingPlanSlugs).describe("The plan in force now. A Starter or Pro subscription that lapsed reads as free_cloud, and a business that would be on free_cloud reads as prepaid while one of its packs has time left."),
  promo_plan: z.string().nullable().describe("The code of the promo plan in force, which behaves as plan with its own allowances, limits and overage rates. Null on a standard plan."),
  plan_ends: nullableTimestamp.describe("When a promo plan that lasts a set number of months ends: it ends at the subscription's first renewal from then on. Null otherwise."),
  plan_ends_with: z.enum(["tier", "cancel"]).nullable().describe("What that renewal does: tier moves the subscription to the plan's tier at its standard price, cancel ends it. Null when plan_ends is."),
  managed: z.boolean().describe("true when the deployment's operator runs the plan outside the billing provider and bills the business directly."),
  subscription_state: z.string().nullable().describe("The subscription's state, such as active, trialing, past_due or canceled. Null without a subscription."),
  billing_interval: z.enum(billingIntervals).nullable().describe("Null unless the plan is Starter or Pro."),
  current_period_end: nullableTimestamp.describe("When the paid period ends. Null unless the plan is Starter or Pro."),
  cancels_at: nullableTimestamp.describe("When a live subscription ends unless it's resumed, as the billing provider last said. Null when it renews."),
  next_change: z.object({
    plan: z.string().describe("The plan's code: a standard plan, or a promo plan's own."),
    interval: z.enum(billingIntervals),
    at: timestamp.describe("When the change takes effect, at the renewal."),
  }).nullable().describe("A plan change waiting for the renewal, such as a downgrade. Null when none waits."),
  payment_action_url: z.string().url().nullable().describe("The page where the customer confirms the payment for an upgrade, when their bank asks them to, as with 3-D Secure. The upgrade applies once it's paid, and expires unpaid within a day. Null when no payment waits."),
  spending_cap_cents: z.number().int().nullable().describe("The most a Starter or Pro plan spends on usage over its allowance each month. Null means no cap, and is always null on other plans."),
  overage_spend_cents: z.number().int().describe("Usage over the allowance this month."),
  spending_cap_reached: z.boolean().describe("true once this month's overage reached the cap, which stops further billable usage."),
  provider: z.enum(billingProviders).describe("The deployment's billing provider, which sells its plans: polar or stripe."),
  provider_name: z.string().describe("How to name the provider to the business, such as Polar."),
  packs: z.array(apiBillingPackSchema).describe("The prepaid packs bought: active and frozen ones first, the one that ends first first, then the latest 20 that ended, newest first. Calls draw on them only while plan is prepaid; a pack bought beside a yearly, past-due or managed plan waits, and its end date still comes. Empty when none was bought."),
  top_ups: z.array(apiBillingTopUpSchema).describe("The top-ups the business has on top of its plan: those that count now or will, the one that ends first first, then the latest 20 that ended or were revoked, newest first. Empty when it never had one."),
}).describe("The business's plan and what it spends.");

export const apiBillingUpdateSchema = z.strictObject({
  spending_cap_cents: z.number().int().min(0).nullable().describe("Cents. null removes the cap. Only Starter and Pro plans have one."),
});

export const apiCheckoutCreateSchema = z.strictObject({
  plan: z.enum([...checkoutPlans, "promo"]).describe("starter or pro, or promo for the plan promo_code unlocks."),
  interval: z.enum(billingIntervals),
  promo_code: z.string().min(1).max(64).optional().describe("A promo code the deployment's operator issued, compared regardless of case and spaces. Required with plan promo, and only allowed with it."),
  billing_email: z.email().max(320).optional().describe("The email the billing provider gives the business's customer on its first checkout and sends receipts to. Left out, it is the payer's own, which can pay for any number of businesses: on Polar it owns each business's customer, and Stripe allows one email on many customers."),
}).superRefine((value, context) => {
  if ((value.plan === "promo") === (value.promo_code !== undefined)) return;
  context.addIssue({ code: "custom", path: ["promo_code"], message: value.plan === "promo" ? "Required when plan is promo." : "Only allowed when plan is promo." });
});

export const apiCheckoutSchema = z.object({
  id,
  plan: z.enum(checkoutPlans),
  interval: z.enum(billingIntervals),
  status: z.enum(["pending", "processing", "ready", "changed", "error"]).describe("pending or processing: the billing provider is making the page. ready: checkout_url is set. changed: the business already paid for a plan, so the provider moved that subscription to this plan with no page, charging any difference to the saved payment method; paid turns true once the provider confirms it. error: the provider made no page or change; error says why, and another checkout can be started."),
  promo_plan: z.string().nullable().describe("The plan a promo code unlocked, whose tier plan names. Null for a standard plan."),
  checkout_url: z.string().nullable().describe("The billing provider's page where the customer pays. Send it to them. Null unless status is ready."),
  error: z.string().nullable(),
  paid: z.boolean().describe("true once the business is on the plan bought here."),
  created_at: timestamp,
  updated_at: timestamp,
}).describe("A checkout for a plan, through the billing provider.");

const packCheckoutStatuses = ["pending", "processing", "ready", "paid", "failed", "expired"] as const;

export const apiPackCheckoutCreateSchema = z.strictObject({
  pack: z.string().trim().min(1).max(48).describe("The pack's code in the deployment's billing catalog, such as pack_250_90."),
  billing_email: z.email().max(320).optional().describe("The email the billing provider gives the business's customer on its first checkout and sends receipts to. Left out, it is the payer's own, which can pay for any number of businesses: on Polar it owns each business's customer, and Stripe allows one email on many customers."),
});

export const apiPackCheckoutSchema = z.object({
  id,
  pack: z.string().describe("The pack's code."),
  status: z.enum(packCheckoutStatuses).describe("pending or processing: the billing provider is making the page. ready: checkout_url is set until expires_at. paid: the payment arrived, and pack_status says what became of the pack. failed: the provider made no page, the business moved to a managed plan, or a plan it bought started first; error says why, and another checkout can be started. expired: the checkout waited too long to run, its page expired unpaid, or a plan the business bought started while the page was open; another can be started."),
  pack_status: z.enum(billingPackStatuses).nullable().describe("What became of the pack the payment added. active, or frozen while a dispute holds its payment: the business has it. expired: its days ran out. replaced: a plan the business subscribed to ended it; when the plan started before the payment arrived, the pack ended at once and the operator refunds the payment. refunded: its payment was refunded or charged back. Null until the payment arrives, and for a checkout paid before the link was kept."),
  checkout_url: z.string().nullable().describe("The billing provider's page where the customer pays once for the pack. Send it to them. Null unless status is ready."),
  error: z.string().nullable(),
  paid: z.boolean().describe("true once the payment arrived; pack_status says whether the business still has the pack."),
  expires_at: timestamp.describe("When the checkout stops being open: 15 minutes after it was asked for while the provider makes the page, then when the page expires."),
  created_at: timestamp,
  updated_at: timestamp,
}).describe("A checkout for a prepaid pack, paid once through the billing provider.");

export const apiSubscriptionChangeSchema = z.object({
  id,
  action: z.enum(billingSubscriptionActions).describe("cancel: the plan ends at its renewal. resume: a plan set to end renews again. keep: a plan change waiting for the renewal, such as a downgrade, is dropped."),
  status: z.enum(["pending", "processing", "changed", "error"]).describe("pending or processing: the billing provider is making the change. changed: it made it, and done turns true once GET /billing shows it. error: nothing changed, and error says why."),
  error: z.string().nullable(),
  done: z.boolean().describe("true once GET /billing shows the change: cancels_at set after cancel, null after resume, and next_change null after keep."),
  created_at: timestamp,
  updated_at: timestamp,
}).describe("A change to the business's subscription through the billing provider: ending it at the renewal, resuming it, or keeping the plan.");

export const apiManagedPlanCreateSchema = z.strictObject({
  plan: z.literal("enterprise"),
});

// The billing catalog: every plan of a brand's billing.json, standard or not,
// as migration 0108's tables hold it, and every prepaid pack, as migration
// 0148's do. The fields carry the columns' own names.

const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/).describe("SHA-256 as 64 lowercase hex characters.");
const nullableCount = z.number().int().nullable();

// The first six stop an apply, catalog_changed and brand_mismatch a link too, and the rest only a link.
// A Polar deployment answers polar_org_mismatch and polar_org_changed; any other provider
// billing_account_mismatch and billing_account_changed.
export const billingCatalogRefusalCodes = ["brand_mismatch", "file_not_deployed", "catalog_changed", "plan_frozen", "currency_locked", "code_taken", "polar_org_mismatch", "polar_org_changed", "links_incomplete", "unknown_price", "terms_changed", "discount_mismatch", "id_taken", "id_changed", "billing_account_mismatch", "billing_account_changed", "billing_provider_changed", "provider_mismatch", "provider_block_missing", "selling_mode_changed"] as const;
export type BillingCatalogRefusalCode = (typeof billingCatalogRefusalCodes)[number];

export const apiBillingCatalogApplySchema = z.strictObject({
  brand: z.string().min(1).max(64).describe("The brand whose file this is. It must be the brand this deployment shows."),
  billing_file: billingProfileSchema.describe("The contents of brands/<brand>/billing.json, as written."),
  replaces_hash: sha256Hex.nullable().optional().describe("Apply only if the latest catalog run has this hash, so an apply by someone else in between stops this one. null: only if nothing was applied yet."),
  allow_undeployed: z.boolean().optional().describe("true applies a file whose hash differs from the one the running code was built with, as on a sandbox. Defaults to false."),
  dry_run: z.boolean().optional().describe("true shows what the apply would change and anything that would stop it, and changes nothing. Defaults to false."),
});

export const billingPolarEnvs = ["sandbox", "production"] as const satisfies ReadonlyArray<PolarEnv>;
const polarObjectId = z.string().min(1).max(100);

const providerObjectId = z.string().min(1).max(255);
const polarNamesOnly = "Polar's names go only with provider polar.";

export const apiBillingCatalogLinkSchema = z.strictObject({
  brand: z.string().min(1).max(64).describe("The brand whose file the provider was set up from. It must be the brand this deployment shows."),
  hash: sha256Hex.describe("The hash of the file the provider was set up from. It must be the latest catalog run's."),
  provider: z.enum(billingProviders).optional().describe("The billing provider whose objects sell the plans, which must be the deployment's (BILLING_PROVIDER). Defaults to polar."),
  provider_env: z.enum(billingProviderEnvs).optional().describe("sandbox or live: the provider's environment, which must be the deployment's. Required unless polar_env is sent."),
  provider_account: providerObjectId.optional().describe("The provider's account the objects are in: the Polar organization, or the Stripe account. It must be the deployment's, and the one every earlier link named. Required unless polar_org is sent."),
  polar_env: z.enum(billingPolarEnvs).optional().describe("Polar's name for provider_env: the Polar server the products are on, sandbox or production, which must be the one this deployment's POLAR_API_BASE_URL names. Only with provider polar."),
  polar_org: polarObjectId.optional().describe("Polar's name for provider_account: this deployment's POLAR_ORGANIZATION_ID. Only with provider polar."),
  plans: z.array(z.strictObject({
    code: z.string().min(1).max(64).describe("A sold plan that isn't retired."),
    terms_hash: sha256Hex.describe("The plan's terms_hash its provider objects were made from. It must be the row's."),
    provider_disc: providerObjectId.nullable().optional().describe("The provider's discount for a plan with a discount, a Polar discount or a Stripe coupon; null for any other plan. Required unless polar_disc is sent."),
    polar_disc: polarObjectId.nullable().optional().describe("Polar's name for provider_disc. Only with provider polar."),
    prices: z.array(z.strictObject({
      period: z.enum(["monthly", "annual"]),
      currency: z.string().regex(/^[a-z]{3}$/),
      provider_ref: providerObjectId.optional().describe("The provider's object that sells this price: a Polar product or a Stripe price. Required unless polar_id is sent."),
      polar_id: polarObjectId.optional().describe("Polar's name for provider_ref: the Polar product. Only with provider polar."),
    })).min(1).max(2).describe("Every live price of the plan."),
  })).max(60).describe("Every sold plan that isn't retired, each with every live price."),
  packs: z.array(z.strictObject({
    code: z.string().min(1).max(64).describe("A pack that isn't retired."),
    terms_hash: sha256Hex.describe("The pack's terms_hash its provider object was made from. It must be the row's."),
    currency: z.string().regex(/^[a-z]{3}$/).describe("The currency of the pack's live price."),
    provider_ref: providerObjectId.describe("The provider's object that sells the pack's live price: a Polar product or a Stripe price."),
  })).max(MAX_BILLING_PACKS + MAX_BILLING_TOP_UPS).optional().describe("Every pack and top-up on sale that isn't retired, each with the object that sells its live price. Required once the catalog has packs or top-ups; left out, the link names none."),
  objects: z.record(z.string(), z.unknown()).optional().describe("The provider's objects beyond plans and prices, which a Stripe link records: its meters, overage prices, billing portal configuration and webhook endpoint, with the endpoint secret's SHA-256. Not with provider polar."),
  replace_ids: z.boolean().optional().describe("true lets a live price or a plan that already has a provider object take another one: the old price row is retired with its object, and a new live row takes the new one. Defaults to false."),
  dry_run: z.boolean().optional().describe("true shows what the link would change and anything that would stop it, and changes nothing. Defaults to false."),
}).superRefine((value, context) => {
  const issue = (path: Array<string | number>, message: string) => context.addIssue({ code: "custom", path, message });
  // Each value by either name: one of them is required, and both must say the same.
  const either = (path: Array<string | number>, neutral: unknown, polar: unknown, polarName: string, same: boolean) => {
    if (neutral === undefined && polar === undefined) issue(path, `Required, or ${polarName} with provider polar.`);
    else if (neutral !== undefined && polar !== undefined && !same) issue(path, `It and ${polarName} name different values.`);
  };
  if ((value.provider ?? "polar") !== "polar") {
    if (value.polar_env !== undefined) issue(["polar_env"], polarNamesOnly);
    if (value.polar_org !== undefined) issue(["polar_org"], polarNamesOnly);
    value.plans.forEach((plan, index) => {
      if (plan.polar_disc !== undefined) issue(["plans", index, "polar_disc"], polarNamesOnly);
      plan.prices.forEach((price, priceIndex) => { if (price.polar_id !== undefined) issue(["plans", index, "prices", priceIndex, "polar_id"], polarNamesOnly); });
    });
  } else if (value.objects !== undefined) issue(["objects"], "A Polar link records no other objects.");
  either(["provider_env"], value.provider_env, value.polar_env, "polar_env", value.provider_env === (value.polar_env === "production" ? "live" : "sandbox"));
  either(["provider_account"], value.provider_account, value.polar_org, "polar_org", value.provider_account === value.polar_org);
  value.plans.forEach((plan, index) => {
    either(["plans", index, "provider_disc"], plan.provider_disc, plan.polar_disc, "polar_disc", plan.provider_disc === plan.polar_disc);
    plan.prices.forEach((price, priceIndex) => either(["plans", index, "prices", priceIndex, "provider_ref"], price.provider_ref, price.polar_id, "polar_id", price.provider_ref === price.polar_id));
  });
});

/** A link request in the provider's names, whichever names it was sent with. */
export type BillingCatalogLinkRequest = {
  brand: string;
  hash: string;
  provider: BillingProvider;
  provider_env: BillingProviderEnv;
  provider_account: string;
  plans: Array<{ code: string; terms_hash: string; provider_disc: string | null; prices: Array<{ period: "monthly" | "annual"; currency: string; provider_ref: string }> }>;
  /** Empty when the request named no packs. */
  packs: Array<{ code: string; terms_hash: string; currency: string; provider_ref: string }>;
  objects: Record<string, unknown> | null;
  replace_ids: boolean;
  dry_run: boolean;
  /** polar when the request named its fields as Polar does (polar_env, polar_disc, polar_id...), so refusals name them the same way. */
  names: "polar" | "provider";
};

/** Translates a link request on arrival: Polar's names become the provider's. The schema has already checked that one name of each pair was sent. */
export function billingCatalogLinkRequest(body: ApiBillingCatalogLink): BillingCatalogLinkRequest {
  const polarNames = body.polar_env !== undefined || body.polar_org !== undefined || body.plans.some((plan) => plan.polar_disc !== undefined || plan.prices.some((price) => price.polar_id !== undefined));
  return {
    brand: body.brand,
    hash: body.hash,
    provider: body.provider ?? "polar",
    provider_env: body.provider_env ?? (body.polar_env === "production" ? "live" : "sandbox"),
    provider_account: body.provider_account ?? body.polar_org ?? "",
    plans: body.plans.map((plan) => ({
      code: plan.code,
      terms_hash: plan.terms_hash,
      provider_disc: plan.provider_disc !== undefined ? plan.provider_disc : plan.polar_disc ?? null,
      prices: plan.prices.map((price) => ({ period: price.period, currency: price.currency, provider_ref: price.provider_ref ?? price.polar_id ?? "" })),
    })),
    packs: (body.packs ?? []).map((pack) => ({ code: pack.code, terms_hash: pack.terms_hash, currency: pack.currency, provider_ref: pack.provider_ref })),
    objects: body.objects ?? null,
    replace_ids: body.replace_ids === true,
    dry_run: body.dry_run === true,
    names: polarNames ? "polar" : "provider",
  };
}

export const billingCheckCodes = ["catalog_hash", "code_hash", "plan_rows", "not_linked", "org_settings", "meter", "credits", "product", "discount", "webhook", "leftover", "linked_id", "retired_id", "polar_org", "webhook_secret", "product_vars", "unreadable", "account", "price", "overage", "portal", "tax", "mode"] as const;
export type BillingCheckCode = (typeof billingCheckCodes)[number];
// A Polar deployment's checks compare with Polar (file_polar, postgres_polar); any other provider's with file_provider and postgres_provider.
export const billingCheckPairs = ["file_postgres", "file_polar", "postgres_polar", "file_provider", "postgres_provider"] as const;
export type BillingCheckPair = (typeof billingCheckPairs)[number];

export const apiBillingCheckSchema = z.object({
  code: z.enum(billingCheckCodes).describe("Which check found it."),
  pair: z.enum(billingCheckPairs).describe("The two copies it compared: the repository file, the Postgres tables and the billing provider (polar on a Polar deployment)."),
  level: z.enum(["drift", "warn", "info"]).describe("drift fails a verify; warn and info don't."),
  subject: z.string().describe("What it is about, such as a plan, a price or a provider object."),
  message: z.string(),
}).describe("Something a verify found that isn't as the file says.");

export const apiBillingCatalogChangeSchema = z.object({
  table: z.enum(["billing_plans", "billing_prices", "billing_pack_plans", "billing_pack_prices"]),
  key: z.string().describe("A plan's code, or code/period/currency for a price; a pack's code, or code/currency for a pack's price."),
  action: z.enum(["insert", "update", "retire", "restore"]),
  fields: z.record(z.string(), z.object({ from: z.unknown(), to: z.unknown() })).describe("For update and restore, each changed column with its old and new value. Empty otherwise."),
  lowers_allowance: z.boolean().describe("An included amount, the storage limit, the number count or the receptionist count goes down, or a pack's minutes or length do."),
  raises_price: z.boolean().describe("A price or an overage rate goes up."),
}).describe("One row an apply writes.");

export const apiBillingCatalogRefusalSchema = z.object({
  code: z.enum(billingCatalogRefusalCodes),
  message: z.string(),
  path: z.string().describe("The request field it is about, such as billing_file.plans.pro-launch."),
}).describe("Something that stops an apply or a link.");

export const apiBillingCatalogRunSchema = z.object({
  id: id.nullable().describe("Null for a dry run, which stores nothing."),
  kind: z.enum(["catalog", "polar", "link", "verify"]).describe("catalog: an apply. polar: a link of Polar's products. link: a link of another provider's objects. verify: the worker's daily check."),
  status: z.enum(["applied", "unchanged", "failed", "passed", "drift", "preview"]).describe("applied or unchanged for an apply or a link; passed, drift or failed for a verify; preview for a dry run."),
  brand: z.string(),
  ver: z.number().int().describe("The file's version."),
  hash: sha256Hex.describe("SHA-256 of the normalized file."),
  prev_hash: sha256Hex.nullable().describe("The previous run of the same kind's hash. Null on the first."),
  code_hash: sha256Hex.nullable().describe("The file hash the running code was built with. Null when the brand has no billing.json in it."),
  changes: z.array(apiBillingCatalogChangeSchema).describe("Every row written, plans then prices, each by key."),
  problems: z.array(apiBillingCheckSchema).describe("Every check a verify found not ok. Always empty for an apply or a link."),
  blocked_by: z.array(apiBillingCatalogRefusalSchema).describe("For a dry run, everything that would stop the apply; empty means it would go through. Always empty for a stored run."),
  polar_env: z.enum(["sandbox", "production"]).nullable().describe("A Polar link or verify's Polar server; null for any other run."),
  polar_org: z.string().nullable().describe("A Polar link or verify's Polar organization; null for any other run."),
  provider: z.enum(billingProviders).nullable().describe("The billing provider a link or verify ran against. Null for an apply."),
  provider_env: z.enum(billingProviderEnvs).nullable().describe("sandbox or live: the provider's environment. Null for an apply."),
  provider_account: z.string().nullable().describe("The provider's account: the Polar organization or the Stripe account. Null for an apply."),
  key_id: id.nullable().describe("The operator platform key that asked."),
  partner: z.string().nullable().describe("That key's partner."),
  started_at: timestamp,
  ended_at: nullableTimestamp,
}).describe("One apply of a billing.json, one link of the provider's objects, one verify, or the dry run of an apply or a link.");

export const billingCodeStatuses = ["active", "expired", "used_up", "revoked"] as const;

export const apiBillingCodeSchema = z.object({
  id,
  code: z.string().describe("What people type, in upper case. It is compared regardless of case and spaces."),
  plan: z.string().nullable().describe("The plan it unlocks: a billing.json plan whose access is code. Null for a top-up code."),
  top_up: apiBillingCodeTopUpSchema.nullable().describe("What a top-up code adds to the business that enters it, at once and without a payment, once per business and once per person, as a top-up that lasts days from then. Null for a plan's code."),
  business_id: id.nullable().describe("The one business that may use it. Null for a shared code, which anyone may enter."),
  max_uses: z.number().int().nullable().describe("How many businesses may use it: subscribe with a plan's code, or add a top-up code's top-up. Null for no limit, which only a bound code may have."),
  uses: z.number().int().describe("Businesses that subscribed with it, or added its top-up. Checkouts opened at the same time can take a plan's code past max_uses; a top-up code never passes it."),
  expires_at: nullableTimestamp.describe("No new checkout, or top-up added, after this. Null for no end, which only a bound code may have."),
  status: z.enum(billingCodeStatuses).describe("active: it works. expired, used_up or revoked: it doesn't, and whoever enters it reads only that it isn't valid. Businesses already on its plan keep it, and top-ups it added stay."),
  note: z.string().nullable(),
  link: z.string().describe("The sign-up page with the code filled in, to send to whoever will use it. Someone already signed in goes on to Settings > Plan with it."),
  key_id: id.describe("The operator platform key that issued it."),
  partner: z.string().describe("That key's partner."),
  created_at: timestamp,
  revoked_at: nullableTimestamp,
}).describe("A promo code: one that unlocks a plan whose access is code, or a top-up code, which adds a top-up.");

export const apiBillingCodeCreateSchema = z.strictObject({
  plan: z.string().min(3).max(48).optional().describe("The plan it unlocks, by its billing.json code. Its access must be code, and it must not be retired. A plan that isn't on sale yet takes codes, which work once it is. Send plan or top_up."),
  top_up: apiBillingCodeTopUpCreateSchema.optional().describe("Makes a top-up code, which adds this top-up to the business that enters it, at once and without a payment, once per business and once per person. Send plan or top_up."),
  code: z.string().min(4).max(64).optional().describe("The code itself, such as SPRING25: 4 to 32 letters and digits, groups joined by single hyphens, stored in upper case. Left out, one is made up, such as ALLO-7K2Q-PX9M."),
  prefix: z.string().regex(/^[A-Za-z0-9]{2,8}$/).optional().describe("For a made-up code, its first group. Defaults to the first four letters of the brand's name. Not with code."),
  business_id: id.optional().describe("Bind it to one business, which then is the only one that can use it."),
  max_uses: z.number().int().min(1).max(100_000).optional().describe("How many businesses may use it: subscribe with a plan's code, or add a top-up code's top-up. Required for a shared code. A bound code defaults to 1."),
  expires_at: z.iso.datetime({ offset: true }).optional().describe("No new checkout, or top-up added, after this. Required for a shared code, and in the future."),
  note: z.string().trim().max(200).optional().describe("Who it is for or why, for the operator's own records."),
}).superRefine((value, context) => {
  if ((value.plan === undefined) === (value.top_up === undefined)) context.addIssue({ code: "custom", path: ["plan"], message: "Send plan or top_up, not both." });
  if (value.top_up !== undefined) requireTopUpGives(value.top_up, context, ["top_up"]);
  if (value.code !== undefined && value.prefix !== undefined) context.addIssue({ code: "custom", path: ["prefix"], message: "Send code or prefix, not both." });
  if (value.business_id !== undefined) return;
  // A code anyone may enter needs a use limit and an end, so a leaked one can't run forever.
  if (value.max_uses === undefined) context.addIssue({ code: "custom", path: ["max_uses"], message: "Required for a shared code." });
  if (value.expires_at === undefined) context.addIssue({ code: "custom", path: ["expires_at"], message: "Required for a shared code." });
});

export const apiBillingCatalogPriceSchema = z.object({
  id,
  period: z.enum(["monthly", "annual"]),
  currency: z.string(),
  cents: z.number().int().describe("The price for one period."),
  per_month: z.number().int().describe("cents for monthly; for annual, cents / 12 rounded to the nearest whole unit of the currency (a multiple of 100)."),
  polar_id: z.string().nullable().describe("The Polar product that sells it, once linked: provider_ref on a Polar deployment, null on any other."),
  provider_ref: z.string().nullable().describe("The provider's object that sells it, once linked: a Polar product or a Stripe price."),
  retired_at: nullableTimestamp.describe("When it stopped being sold. Null for a live price."),
  created_at: timestamp,
  updated_at: timestamp,
});

export const apiBillingCatalogPlanSchema = z.object({
  code: z.string().describe("The plan's permanent code, its key in billing.json."),
  tier: z.enum(billingPlanTiers).describe("The built-in tier the code treats it as. Equals code for the four standard plans."),
  status: z.enum(["draft", "active", "retired"]).describe("draft until the billing provider can sell it as defined, active, or retired."),
  access: z.enum(billingPlanAccessLevels).describe("public, code (promo code only) or hidden (operator only)."),
  sold: z.boolean(),
  custom: z.boolean(),
  overage: z.boolean(),
  src: z.enum(["file", "api"]),
  names: z.record(z.string(), z.string()).nullable().describe("Display names by language. Null for standard plans."),
  voice_sec: nullableCount.describe("Voice seconds included a month."),
  sms_seg: nullableCount.describe("Alert SMS segments included a month."),
  calls_out: nullableCount.describe("Outbound call attempts included a month."),
  chat_units: nullableCount.describe("Website chat AI units included a month."),
  kb_bytes: nullableCount.describe("Knowledge storage limit in bytes."),
  numbers: nullableCount.describe("Business phone numbers included."),
  receptionists: nullableCount.describe("Receptionists active at once, the default included. Null on a custom plan, which gets the deployment's cap, MAX_RECEPTIONISTS_PER_BUSINESS."),
  voice_rate: nullableCount.describe("Overage cents per voice minute."),
  sms_rate: nullableCount.describe("Overage cents per alert SMS segment."),
  call_rate: nullableCount.describe("Overage cents per outbound call attempt."),
  months: nullableCount.describe("How many months the plan lasts; null means no end."),
  ends: z.enum(billingPlanEndings).nullable(),
  offer_end: nullableTimestamp,
  discount: z.record(z.string(), z.unknown()).nullable(),
  polar_disc: z.string().nullable().describe("The Polar discount for a plan with a discount: provider_disc on a Polar deployment, null on any other."),
  provider_disc: z.string().nullable().describe("The provider's discount for a plan with a discount, once linked: a Polar discount or a Stripe coupon."),
  terms_hash: sha256Hex,
  frozen_at: nullableTimestamp,
  sort: z.number().int(),
  retired_at: nullableTimestamp,
  created_at: timestamp,
  updated_at: timestamp,
  prices: z.array(apiBillingCatalogPriceSchema).describe("Every price of the plan, live ones first."),
});

export const apiBillingCatalogPackPriceSchema = z.object({
  id,
  currency: z.string(),
  cents: z.number().int().describe("What the pack costs, paid once."),
  provider_ref: z.string().nullable().describe("The provider's object that sells it, once linked: a Polar product or a Stripe price."),
  retired_at: nullableTimestamp.describe("When it stopped being sold. Null for the live price. A retired price keeps its object, so packs bought through it are still recognized."),
  created_at: timestamp,
  updated_at: timestamp,
});

export const apiBillingCatalogPackSchema = z.object({
  code: z.string().describe("The pack's permanent code, its key in billing.json's packs, or a top-up's in its topUps."),
  kind: z.enum(billingPackKinds).describe("pack: a plan paid for once that lasts its days. top_up: extra allowances a business on Free or on a pack pays for once on top of its plan, which stays as it is; its limits are 0, since it changes none."),
  status: z.enum(["draft", "active", "retired"]).describe("draft until the billing provider can sell it as defined, active, or retired."),
  names: z.record(z.string(), z.string()).describe("Display names by language."),
  voice_sec: z.number().int().describe("Voice seconds the pack holds for its whole length."),
  days: nullableCount.describe("How many days a bought pack lasts from its payment. Null means it never ends."),
  sms_seg: z.number().int().describe("Alert SMS segments included for the pack's whole length."),
  calls_out: z.number().int().describe("Outbound call attempts included for the pack's whole length."),
  chat_units: z.number().int().describe("Website chat AI units included for the pack's whole length."),
  kb_bytes: z.number().int().describe("Knowledge storage limit in bytes."),
  numbers: z.number().int().describe("Business phone numbers included."),
  receptionists: z.number().int().describe("Receptionists active at once, the default included."),
  terms_hash: sha256Hex,
  frozen_at: nullableTimestamp.describe("When it was first bought. From then its minutes and length can't change."),
  sort: z.number().int(),
  retired_at: nullableTimestamp,
  created_at: timestamp,
  updated_at: timestamp,
  prices: z.array(apiBillingCatalogPackPriceSchema).describe("Every price of the pack, the live one first."),
}).describe("A prepaid pack: a plan paid for once that lasts its days from the payment without renewing, with its voice minutes and every other allowance for that whole length. Or, with kind top_up, a top-up on sale: what it gives for its whole length on top of the plan.");

export const apiBillingCatalogPolarSchema = z.object({
  env: z.enum(billingPolarEnvs).describe("The Polar server this deployment uses: sandbox when POLAR_API_BASE_URL names sandbox-api.polar.sh, else production."),
  org: z.string().nullable().describe("POLAR_ORGANIZATION_ID. Null when unset."),
  secret_sha256: sha256Hex.nullable().describe("SHA-256 of POLAR_WEBHOOK_SECRET, never the secret, so a check can compare it with Polar's. Null when unset."),
  product_vars: z.record(z.string(), z.string().nullable()).describe("The four optional POLAR_<PLAN>_<INTERVAL>_PRODUCT_ID values, by plan/period, such as starter/monthly. Checkout reads one only before its plan's first link; after that they aren't needed. Null when unset."),
  last_link: apiBillingCatalogRunSchema.nullable().describe("The latest link. Null before the first."),
}).describe("The Polar settings this deployment runs with.");

export const apiBillingCatalogProviderSchema = z.object({
  id: z.enum(billingProviders).describe("The deployment's billing provider: BILLING_PROVIDER, polar when unset."),
  env: z.enum(billingProviderEnvs).describe("sandbox or live: the provider's environment the deployment uses."),
  account: z.string().nullable().describe("The provider's account the deployment uses: POLAR_ORGANIZATION_ID on Polar. Null when unset."),
  secret_sha256: sha256Hex.nullable().describe("SHA-256 of the provider's webhook secret, never the secret. Null when unset."),
  objects: z.record(z.string(), z.unknown()).nullable().describe("What the latest link recorded beyond plans and prices; null on Polar."),
  product_vars: z.record(z.string(), z.string().nullable()).nullable().describe("Polar's four optional POLAR_<PLAN>_<INTERVAL>_PRODUCT_ID values, by plan/period; null on any other provider."),
  last_link: apiBillingCatalogRunSchema.nullable().describe("The latest link. Null before the first."),
}).describe("The billing provider this deployment runs with.");

export const apiBillingCatalogSchema = z.object({
  brand: z.string().describe("The brand this deployment shows."),
  code_hash: sha256Hex.nullable().describe("The hash of the brand's billing.json in the running code. Null when it has none."),
  hash: sha256Hex.nullable().describe("The latest catalog run's hash. Null before the first apply."),
  matches_code: z.boolean().describe("Both hashes are set and equal. false after a deploy that changed the file means it's time to apply it."),
  last_run: apiBillingCatalogRunSchema.nullable(),
  profile: z.record(z.string(), z.unknown()).nullable().describe("The latest applied file, normalized, in its own camel case."),
  currency: z.string().nullable().describe("The live prices' currency."),
  plans: z.array(apiBillingCatalogPlanSchema).describe("Every plan, whatever its access or status, by sort then code."),
  packs: z.array(apiBillingCatalogPackSchema).describe("Every prepaid pack, whatever its status, by sort then code. Empty when no applied file had packs."),
  polar: apiBillingCatalogPolarSchema.nullable().describe("Polar's settings, as before provider: on a Polar deployment, the same as provider; null on any other."),
  provider: apiBillingCatalogProviderSchema,
}).describe("The plans and prices this deployment holds. Checkout, plan changes, the provider's webhook, the plan screens and usage limits read them.");

export const apiBillingPlanPriceSchema = z.object({
  interval: z.enum(billingIntervals),
  currency: z.string().describe("Three lowercase letters, such as cad."),
  amount_cents: z.number().int().describe("The price for one period."),
  monthly_amount_cents: z.number().int().describe("amount_cents for monthly; for annual, amount_cents / 12 rounded to the nearest whole unit of the currency (a multiple of 100)."),
  checkout_available: z.boolean().describe("true when POST /billing/checkout can sell it here: Polar is set up and one of its products sells this price."),
});

export const apiBillingPlanSchema = z.object({
  slug: z.enum(cloudBillingPlanSlugs),
  custom: z.boolean().describe("Priced by agreement, with no fixed allowances."),
  overage_billable: z.boolean().describe("Usage past the allowance is billed rather than blocked."),
  included: z.object({
    voice_seconds: nullableCount.describe("Voice seconds included a month."),
    alert_sms_segments: nullableCount.describe("Alert SMS segments included a month."),
    outbound_call_attempts: nullableCount.describe("Outbound call attempts (transfers) included a month."),
    chat_ai_units: nullableCount.describe("Website chat AI units included a month."),
    knowledge_storage_bytes: nullableCount.describe("Knowledge storage limit in bytes."),
    business_numbers: nullableCount.describe("Business phone numbers included."),
    receptionists: nullableCount.describe("Receptionists active at once, the default included. Null means custom: the deployment's cap, MAX_RECEPTIONISTS_PER_BUSINESS."),
  }).describe("What the plan includes. Null means custom."),
  overage_rates: z.object({
    voice_minute_cents: nullableCount,
    alert_sms_segment_cents: nullableCount,
    outbound_call_attempt_cents: nullableCount,
  }).describe("Cents for each unit past the allowance, in the plans' currency. Null where usage past it is blocked or priced by agreement."),
  sort: z.number().int().describe("The order plan cards show them in."),
  prices: z.array(apiBillingPlanPriceSchema).describe("Empty for a plan Polar doesn't sell, such as free_cloud and enterprise."),
});

export const apiBillingPlansSchema = z.object({
  currency: z.string().describe("The prices' currency, three lowercase letters."),
  source: z.enum(["catalog", "built_in"]).describe("catalog once the deployment applied a billing.json; built_in before that: the plans the running code carries, its brand's billing.json, or for a brand without one the code's own plans in US dollars."),
  plans: z.array(apiBillingPlanSchema).describe("Free, Starter, Pro and Enterprise, by sort."),
}).describe("The standard plans this deployment offers, with their allowances and prices.");

const phoneNumberCountries = ["US", "CA", "GB", "AU"] as const;
const phoneNumberKinds = ["local", "toll_free"] as const;

export const apiPhoneNumberSchema = z.object({
  id,
  phone_number: e164,
  receptionist_id: id.nullable().describe("The receptionist that answers its calls and texts; null, the default receptionist. A paused or archived one's go to the default receptionist."),
  status: z.enum(["active", "releasing", "released"]).describe("active: calls and texts to the number reach the receptionist, even while a release is scheduled. releasing: the number is being given back to the carrier. released: the business no longer has it."),
  release_scheduled_at: nullableTimestamp.describe("When an active number is released: when DELETE asked for it, or 30 days after a replacement went live. Null when no release is planned."),
  created_at: timestamp,
  updated_at: timestamp,
}).describe("A phone number the business has or had.");

export const apiPhoneNumberUpdateSchema = z.strictObject({
  receptionist_id: id.describe("The receptionist that answers it from the next call or text on: any that isn't archived. A paused one's calls go to the default receptionist until it resumes."),
});

export const apiPhoneNumberSearchSchema = z.strictObject({
  country: z.enum(phoneNumberCountries).optional().describe("Defaults to the country of the business's time zone, or US."),
  kind: z.enum(phoneNumberKinds).optional().describe("Defaults to local."),
  area_code: z.string().trim().regex(/^\d{1,6}$/, "Use digits only.").optional(),
  city: z.string().trim().min(1).max(100).optional(),
  region: z.string().trim().min(1).max(64).optional().describe("A state or province, such as ON or NY."),
  postal_code: z.string().trim().min(1).max(16).optional(),
  limit: z.number().int().min(1).max(20).optional().describe("How many offers to return. Defaults to 10."),
  replaces: z.uuid().optional().describe("The id of an active number to replace. The offers are then replacements, which only POST /phone-numbers/{phone_number_id}/replace accepts."),
});

export const apiPhoneNumberOfferSchema = z.object({
  phone_number: e164,
  country: z.enum(phoneNumberCountries),
  kind: z.enum(phoneNumberKinds),
  locality: z.string().nullable().describe("The city or area the number belongs to, when the carrier says."),
  region: z.string().nullable(),
  capabilities: z.object({ voice: z.boolean(), sms: z.boolean() }),
  offer_token: z.string().describe("Claim the number with this before expires_at. Only this business, and the account the key acts as, can use it."),
  expires_at: timestamp,
}).describe("A number the business can claim.");

export const apiPhoneNumberClaimCreateSchema = z.strictObject({
  offer_token: z.string().min(1).max(4_000).describe("An offer_token from POST /phone-numbers/search."),
});

export const apiPhoneNumberClaimSchema = z.object({
  id,
  status: z.enum(["pending", "provisioning", "claimed", "failed"]).describe("pending: waiting to be bought. provisioning: the number is being bought and connected to the receptionist. claimed: the number is live and phone_number_id names it. failed: error says why; search again for another number."),
  phone_number: e164.describe("The number being claimed."),
  phone_number_id: z.uuid().nullable().describe("The number's id once the claim is claimed."),
  replaces_phone_number_id: z.uuid().nullable().describe("For a replacement, the number it replaces. That number keeps working until 30 days after the new one goes live."),
  error: z.string().nullable(),
  created_at: timestamp,
  updated_at: timestamp,
}).describe("A request to buy a phone number for the business.");

const widgetKeyStatuses = ["active", "disabled", "revoked"] as const;
const widgetOrigins = z.array(z.url({ protocol: /^https?$/ }).max(2_000)).max(50);

export const apiWidgetConfigSchema = z.strictObject({
  color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/, "Use a hex color such as #0f766e.").optional(),
  position: z.enum(widgetPositions).optional(),
  title: z.string().max(160).optional(),
  subtitle: z.string().max(320).optional(),
  greeting: z.string().max(400).optional(),
  locale: z.enum(interfaceLocales).optional().describe("The widget's language: en, fr, es or sr. Left out, it follows the visitor's browser."),
  lead_form: z.strictObject({
    enabled: z.boolean(),
    require_phone: z.boolean().optional(),
    require_email: z.boolean().optional(),
    show_before_chat: z.boolean().optional(),
  }).optional().describe("Asks visitors for their contact details."),
  live_chat: z.strictObject({
    enabled: z.boolean(),
  }).optional().describe("Live chat with the team. During opening hours, a visitor who asks for a person gets someone from the team in the chat, who replies from Messages. If nobody joins within 3 minutes, the receptionist takes a message."),
}).describe("How the widget looks and behaves.");

export const apiWidgetKeySchema = z.object({
  id,
  label: z.string().nullable(),
  status: z.enum(widgetKeyStatuses).describe("active: the widget works. disabled: it stops until it's turned back on. revoked: it stops for good."),
  allowed_origins: z.array(z.string()).describe("The websites the widget runs on, such as https://example.com."),
  config: apiWidgetConfigSchema,
  receptionist_id: id.nullable().describe("The receptionist that answers its chats; null, the default receptionist. A paused or archived one's go to the default receptionist."),
  key: z.string().nullable().describe("The key itself, which the widget's script tag carries. null for a revoked key, and for a key created before keys were stored, which only its creator saw."),
  embed_snippet: z.string().nullable().describe("The script tag to paste into the website's HTML. null when key is null."),
  last_used_at: nullableTimestamp,
  created_at: timestamp,
}).describe("A key that puts the chat widget on the business's websites.");

export const apiWidgetKeyCreatedSchema = apiWidgetKeySchema.extend({
  key: z.string().describe("The key itself, which the widget's script tag carries."),
  embed_snippet: z.string().describe("The script tag to paste into the website's HTML."),
}).describe("A new widget key, with the script tag that adds the widget to a website.");

export const apiWidgetKeyCreateSchema = z.strictObject({
  label: z.string().trim().min(1).max(120).optional(),
  allowed_origins: widgetOrigins.describe("The websites the widget may run on, as full http or https URLs. Only each one's origin is kept."),
  config: apiWidgetConfigSchema.optional(),
  receptionist_id: id.optional().describe("The receptionist that answers its chats: any that isn't archived. Defaults to the default receptionist."),
});

export const apiWidgetKeyUpdateSchema = z.strictObject({
  label: z.string().trim().min(1).max(120).nullable().optional().describe("null removes the label."),
  allowed_origins: widgetOrigins.optional().describe("Replaces the list."),
  config: apiWidgetConfigSchema.optional().describe("Replaces the whole configuration."),
  status: z.enum(widgetKeyStatuses).optional().describe("A revoked key can't be turned back on."),
  receptionist_id: id.optional().describe("The receptionist that answers its chats from the next one on: any that isn't archived."),
});

// The public profile page checks its text as the dashboard does: whitespace
// runs become one space, and an empty value is stored as null.
const profileText = publicProfileTextFields;

export const apiPublicProfileSchema = z.object({
  slug: z.string().describe("The business's slug, the last part of the page's address."),
  url: z.string().describe("The page's address. It answers 404 until the page is published."),
  published: z.boolean().describe("Whether anyone can open the page. Until it's published, only the business's team can preview it, from the dashboard."),
  published_at: nullableTimestamp.describe("When the page was last published. Unpublishing keeps it."),
  category: z.string().nullable().describe("What kind of business it is, shown under its name, such as Dental clinic."),
  description: z.string().nullable().describe("About the business, as plain text with paragraphs."),
  address: z.object({
    line1: z.string().nullable(),
    line2: z.string().nullable(),
    city: z.string().nullable(),
    region: z.string().nullable().describe("Province or state."),
    postal_code: z.string().nullable(),
    country_code: z.string().nullable().describe("Two-letter country code, such as CA."),
  }).describe("The address the page shows. Parts that are null are left out."),
  public_email: z.string().nullable().describe("The email address the page shows."),
  show_phone: z.boolean().describe("Whether the page shows the number callers reach the receptionist on."),
  show_hours: z.boolean().describe("Whether the page shows the opening hours and closures in the next 30 days."),
  show_services: z.boolean().describe("Whether the page lists the active services."),
  show_map: z.boolean().describe("Whether the page shows a map of the address. It needs a street or a city."),
  widget_key_id: z.uuid().nullable().describe("The widget key of the website chat, or of the Talk button, that the page shows (widget_mode). null: the page shows neither. While that key is disabled or revoked, the page shows neither."),
  widget_mode: z.enum(PUBLIC_PROFILE_WIDGET_MODES).describe("What the page offers with that widget key, one or the other. chat: the website chat, with its button for a call in the browser. talk: only the Talk button, which starts a call with the receptionist in the visitor's browser, without the chat."),
  updated_at: nullableTimestamp.describe("When the settings were last saved. null: they never were, so these are the defaults the dashboard starts from: the receptionist's summary as the description, unless it's still the sign-up placeholder, and the most recently used widget."),
}).describe("The business's public profile page on this deployment, at /profile/{slug}: whether it's published and what it shows.");

export const apiPublicProfileUpdateSchema = z.strictObject({
  published: z.boolean().optional().describe("true publishes the page. false takes it down, and its address answers 404."),
  category: profileText.category.optional().describe(`Up to ${PUBLIC_PROFILE_LIMITS.category} characters. An empty string or null removes it.`),
  description: profileText.description.optional().describe(`Up to ${PUBLIC_PROFILE_LIMITS.description} characters. Paragraphs are kept, with at most one blank line between them. An empty string or null removes it.`),
  address: z.strictObject({
    line1: profileText.address.line1.optional(),
    line2: profileText.address.line2.optional(),
    city: profileText.address.city.optional(),
    region: profileText.address.region.optional(),
    postal_code: profileText.address.postalCode.optional(),
    country_code: profileText.address.countryCode.optional().describe("Two-letter country code, such as CA."),
  }).optional().describe("Changes the parts sent and keeps the rest. An empty string or null removes a part."),
  public_email: profileText.publicEmail.optional().describe("An empty string or null removes it."),
  show_phone: z.boolean().optional(),
  show_hours: z.boolean().optional(),
  show_services: z.boolean().optional(),
  show_map: z.boolean().optional(),
  widget_key_id: z.uuid().nullable().optional().describe("One of the business's active widget keys, which GET /widget-keys lists. null takes the chat, or the Talk button, off the page."),
  widget_mode: z.enum(PUBLIC_PROFILE_WIDGET_MODES).optional().describe("chat shows the website chat; talk shows only the Talk button. Both use widget_key_id."),
});

const calendarStatuses = ["connected", "syncing", "error"] as const;

export const apiCalendarConnectionSchema = z.object({
  id,
  provider: z.string().describe("google: Google Calendar. microsoft: Outlook Calendar, an Outlook.com or Microsoft 365 account."),
  account_id: z.string().describe("The provider's id for the connected account."),
  calendar_id: z.string().nullable().describe("The calendar the receptionist reads busy times from and adds appointments to. null until one is picked with PATCH /calendars/{connection_id}; until then the connection changes nothing."),
  staff_id: id.nullable().describe("The staff member whose calendar this is: its busy times block only them, and their appointments go to it. null: the business's calendar, whose busy times block everyone and which takes the appointments of staff without a calendar of their own."),
  status: z.enum(calendarStatuses).describe("connected: the busy times are up to date. syncing: reading the calendar after a change. error: the last sync failed, and sync_error says why. While a picked calendar is syncing or failing, the staff it covers can't be booked."),
  sync_error: z.string().nullable(),
  last_synced_at: nullableTimestamp,
  created_at: timestamp,
  updated_at: timestamp,
}).describe("A calendar account connected to the business.");

export const apiCalendarConnectionUpdateSchema = z.strictObject({
  calendar_id: z.string().trim().min(1).max(255).optional().describe("A writable calendar from GET /calendars/{connection_id}/calendars. Picking another one reads it again, so the staff it covers can't be booked until that finishes."),
  staff_id: id.nullable().optional().describe("An active staff member from GET /staff, or null for the business's calendar."),
});

export const apiAccountCalendarSchema = z.object({
  id: z.string().describe("The provider's id for the calendar. Send it as calendar_id."),
  name: z.string(),
  primary: z.boolean().describe("true for the account's main calendar."),
  writable: z.boolean().describe("true when appointments can be added to it. Only a writable calendar can be picked."),
  selected: z.boolean().describe("true for the calendar the connection uses."),
}).describe("A calendar in a connected account.");

export const apiCalendarConnectLinkSchema = z.object({
  url: z.string().describe("The link to open in a browser. Whoever opens it signs in to the dashboard as an owner or admin of the business, then agrees on the provider's page."),
  expires_at: timestamp.describe("The link works until then."),
}).describe("A link that connects a calendar to the business.");

// The alerts the dashboard's notification settings show, by their API names.
const notificationEventDescriptions = {
  voice_message: "A caller left a message during a call.",
  text_message: "A customer texted the business number.",
  customer_sms_failed: "A confirmation or reminder text to a customer failed or wasn't delivered.",
  calendar_sync: "An appointment couldn't sync to the connected calendar.",
  transfer_failed: "The receptionist tried to transfer a caller to a person, and the transfer didn't complete.",
  website_chat: "A visitor wrote through the website chat widget. At most one alert per chat a day.",
  website_live_chat: "A visitor in the website chat asked to talk with a person. Someone on the team has 3 minutes to reply from Messages before the receptionist offers to take a message.",
  survey_cohort: "A new response to a survey joined a cohort whose alert is on. One alert for each such cohort the response joins.",
  survey_burst: "One QR sign brought 10 responses to a survey within an hour, which is many for one sign. At most one alert a day for a sign and a survey.",
  webhook_disabled: "Events stopped going to a webhook endpoint after its deliveries failed for about a day.",
  call_transcript: "After each call the caller spoke on, an email with the call's summary, and the whole conversation when the business's call_transcript_content is transcript. It starts off, goes by email only, so sms is always false, and goes out only while call_transcript.available is true.",
} as const;
export type ApiNotificationEvent = keyof typeof notificationEventDescriptions;
export const apiNotificationEvents = Object.keys(notificationEventDescriptions) as ApiNotificationEvent[];

function notificationEventShape<T extends z.ZodType>(channels: T) {
  return Object.fromEntries(apiNotificationEvents.map((event) => [event, channels.describe(notificationEventDescriptions[event])])) as Record<ApiNotificationEvent, T>;
}

const summaryTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM.").describe("Local time in the business's time zone, as 24-hour HH:MM.");

export const apiNotificationPreferencesSchema = z.object({
  email_enabled: z.boolean().describe("false: no alert emails at all, whatever events says."),
  sms_enabled: z.boolean().describe("false: no alert texts at all, whatever events says."),
  events: z.object(notificationEventShape(z.object({ email: z.boolean(), sms: z.boolean() }))).describe("Which alerts go out by email and which by text."),
  daily_summary: z.object({
    enabled: z.boolean(),
    send_time: summaryTime.nullable().describe("When the summary of the day before goes out."),
  }).describe("A daily summary of the alerts."),
  sms: z.object({
    available: z.boolean().describe("true when texts can be turned on."),
    unavailable_reason: z.enum(["sender_missing", "phone_unverified", "consent_required"]).nullable().describe("sender_missing: the deployment has no number to send alerts from. phone_unverified: the account has no verified mobile number. consent_required: the account hasn't agreed to alert texts. The account's owner fixes the last two in the dashboard's notification settings."),
  }),
  call_transcript: z.object({
    available: z.boolean().describe("true when the business sends the email after each call to this account."),
    unavailable_reason: z.enum(["turned_off", "owners_and_admins_only"]).nullable().describe("turned_off: the business's call_transcript_recipients is nobody. owners_and_admins_only: the account is on the team with another role. events.call_transcript keeps what the account chose meanwhile."),
    content: callTranscriptContent.describe("What the email holds, the business's call_transcript_content."),
  }).describe("Whether the email after each call reaches this account."),
}).describe("The alerts the account the key acts as gets about this business. Each person on the team has their own.");

export const apiNotificationPreferencesUpdateSchema = z.strictObject({
  email_enabled: z.boolean().optional(),
  sms_enabled: z.boolean().optional().describe("Texts can be turned on only while sms.available is true."),
  events: z.strictObject(notificationEventShape(z.strictObject({ email: z.boolean().optional(), sms: z.boolean().optional() }).optional())).optional().describe("Only the events and switches sent change."),
  daily_summary: z.strictObject({
    enabled: z.boolean().optional(),
    send_time: summaryTime.nullable().optional(),
  }).optional().describe("A summary that is on needs a send_time."),
});

const memberRoles = ["business_owner", "business_admin", "scheduler", "viewer"] as const;
const invitableRoles = ["business_admin", "scheduler", "viewer"] as const;
const teamEmail = z.string().trim().min(3).max(320);

export const apiTeamMemberSchema = z.object({
  id: id.describe("The membership id."),
  user_id: id,
  name: z.string().nullable(),
  email: z.string(),
  role: z.enum(memberRoles),
  joined_at: timestamp,
}).describe("Someone on the business's team.");

export const apiTeamInvitationSchema = z.object({
  id,
  email: z.string(),
  role: z.enum(memberRoles),
  status: z.enum(["pending", "expired"]).describe("pending: waiting to be accepted. expired: can no longer be accepted; send a new one."),
  transfers_ownership: z.boolean().describe("true for a claim link: accepting it makes the invitee an owner and takes the account that sent it off the team."),
  expires_at: timestamp,
  created_at: timestamp,
}).describe("An invitation nobody has accepted yet.");

export const apiTeamSchema = z.object({
  members: z.array(apiTeamMemberSchema).describe("Everyone on the team, earliest first."),
  invitations: z.array(apiTeamInvitationSchema).describe("Invitations nobody has accepted or revoked, newest first."),
}).describe("The business's team and its open invitations.");

export const apiTeamInvitationCreateSchema = z.strictObject({
  email: teamEmail.describe("One address. Only an account with this verified email can accept."),
  role: z.enum(invitableRoles),
});

export const apiTeamMemberUpdateSchema = z.strictObject({
  role: z.enum(invitableRoles).describe("Ownership changes hands through POST /team/claim-link instead."),
});

export const apiClaimLinkCreateSchema = z.strictObject({
  email: teamEmail.describe("The new owner's email. Only an account with this verified email can claim the business."),
});

export const apiClaimLinkSchema = z.object({
  invitation: apiTeamInvitationSchema,
  url: z.string().describe("The link that claims the business. It is emailed to the new owner; you can also send it yourself."),
}).describe("A link that hands the business over to its owner.");

const onboardingItems = ["business_details", "knowledge", "greeting", "plan", "phone_number", "full_site_read", "test_call"] as const;
const onboardingSkippableSteps = ["knowledge", "phone_number", "full_site_read", "test_call"] as const;

export const apiOnboardingSchema = z.object({
  stage: z.enum(onboardingStages).describe("The step the dashboard's onboarding shows. phone_number_claiming: a number is being set up. The API doesn't follow these steps in order."),
  complete: z.boolean().describe("true once onboarding is finished, so the dashboard opens on the business itself."),
  checklist: z.array(z.object({
    id: z.enum(onboardingItems).describe("business_details: a name and time zone. knowledge: a website or knowledge the receptionist answers from. greeting: a greeting, the default one included; change it with PATCH /receptionist. plan: a paid plan. phone_number: a live number. full_site_read: the whole website read, beyond the first sample, and done when there is no website. test_call: a call the receptionist answered."),
    status: z.enum(["done", "missing", "skipped"]).describe("skipped: left out through PATCH /onboarding or the dashboard's setup guide. A business on the free plan, or self-hosted, shows plan as skipped."),
    required: z.boolean().describe("true when POST /onboarding/complete needs this done or skipped: the business details, and a phone number on a paid plan."),
  })),
  missing: z.array(z.enum(onboardingItems)).describe("Required items neither done nor skipped, and empty once onboarding is complete. POST /onboarding/complete refuses while any is missing; skip_number covers phone_number."),
}).describe("How far the business is in setting up its receptionist.");

export const apiOnboardingUpdateSchema = z.strictObject({
  skip_steps: z.array(z.enum(onboardingSkippableSteps)).max(onboardingSkippableSteps.length).describe("The steps to skip, out of knowledge, phone_number, full_site_read and test_call. The list replaces the one before, so a step left out is no longer skipped."),
});

export const apiOnboardingCompleteSchema = z.strictObject({
  source: z.string().trim().max(120).optional().describe("How the business heard about the service."),
  referral_code: z.string().trim().min(1).max(64).optional().describe("An affiliate's referral code. Not accepted from a platform key, or for a business a partner onboarded."),
  skip_number: z.boolean().optional().describe("true finishes a paid plan's onboarding without a phone number."),
});

export const apiBusinessCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  timezone: z.string().trim().min(1).max(80).describe("IANA time zone, for example America/Toronto."),
  business_type: z.string().trim().min(1).max(64).optional().describe("Defaults to service_company, the type the dashboard uses."),
  slug: z.string().trim().min(2).max(120).optional().describe("Lowercase letters, digits and hyphens. Made from the name when left out. Another business already using it is a 409."),
  locale: locale.optional().describe(`Default language for callers, which calls open in: ${localeChoices}. Defaults to en.`),
  website_url: z.url().max(2_000).optional(),
});

export const apiBusinessSummarySchema = z.object({
  id,
  name: z.string(),
  timezone: z.string().describe("IANA time zone, for example America/Toronto."),
  locale: z.string().describe(`Default language for callers, which calls open in: ${localeChoices}.`),
  website_url: z.string().nullable(),
  onboarding_stage: z.enum(onboardingStages).describe("The step the dashboard's onboarding shows, the same as stage in GET /onboarding. complete: onboarding is finished."),
  created_at: timestamp,
}).describe("A business the platform key's partner onboarded.");

export const apiUserCreateSchema = z.strictObject({
  email: teamEmail.describe("The person's email. An address that already has an account is a 409."),
  name: z.string().trim().min(1).max(200).optional(),
  locale: z.enum(interfaceLocales).optional().describe("The language of the account's emails and dashboard: en, fr, es or sr. Defaults to en."),
});

export const apiUserSchema = z.object({
  id,
  email: z.string(),
  name: z.string().nullable(),
  locale: z.string().describe("The language of the account's emails and dashboard."),
  email_verified: z.boolean().describe("false until the person sets a password with the code the setup email leads to, which proves the address is theirs. Only a verified account can claim a business."),
  created_at: timestamp,
}).describe("A dashboard account.");

export const apiServiceSchema = z.object({
  id,
  name: z.string(),
  slug: z.string().describe("A short name no other service of the business uses."),
  description: z.string().nullable(),
  duration_minutes: z.number().int(),
  active: z.boolean().describe("Only active services can be booked. GET /services lists the others only with include_inactive=true."),
  staff_ids: z.array(id).describe("The staff members who take this service. Empty means every active staff member does."),
  created_at: timestamp,
  updated_at: timestamp,
});

const serviceSlug = z.string().trim().toLowerCase().min(1).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, digits and single hyphens, such as color-touch-up.");
const serviceStaffIds = z.array(id).max(100);

export const apiServiceCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(160),
  slug: serviceSlug.optional().describe("Made from the name when left out, keeping only its Latin letters and digits, so a name without any needs a slug. One another service already uses is a 409."),
  description: z.string().trim().min(1).max(2_000).optional(),
  duration_minutes: z.number().int().min(1).max(1_440).describe("How long an appointment for it lasts, from 1 minute to 24 hours."),
  active: z.boolean().optional().describe("Defaults to true."),
  staff_ids: serviceStaffIds.optional().describe("The staff members who take it. Leave it out, or send [], to let every active staff member take it. Inactive staff don't take bookings, so a service whose staff are all inactive can't be booked."),
});

export const apiServiceUpdateSchema = z.strictObject({
  name: z.string().trim().min(1).max(160).optional(),
  slug: serviceSlug.optional().describe("One another service already uses is a 409."),
  description: z.string().trim().min(1).max(2_000).nullable().optional().describe("null removes it."),
  duration_minutes: z.number().int().min(1).max(1_440).optional(),
  active: z.boolean().optional().describe("false stops new bookings for it without deleting it."),
  staff_ids: serviceStaffIds.optional().describe("Replaces who takes it. [] lets every active staff member take it. Inactive staff don't take bookings, so a service whose staff are all inactive can't be booked."),
});

export const apiStaffSchema = z.object({
  id,
  name: z.string(),
  active: z.boolean().describe("Only active staff members take bookings."),
  timezone: z.string(),
  service_ids: z.array(id).describe("Active services this person can be booked for. A service with no staff assigned is open to every active staff member."),
  created_at: timestamp,
  updated_at: timestamp,
}).describe("A person who takes appointments. A business that never set up staff has one active staff member named after the business.");

export const apiCallSchema = z.object({
  id,
  receptionist_id: id.describe("The receptionist that answered."),
  channel: z.enum(["phone", "web"]).describe("phone: a phone call. web: a browser call from the website or dashboard."),
  status: z.enum(["in_progress", "completed"]),
  outcome: z.enum(["appointment_booked", "booking_incomplete", "message_taken", "conversation", "none"]),
  summary: z.string().nullable().describe("Short summary of the call, when one is available."),
  end_reason: z.string().nullable().describe("Why the call ended, as reported by the call provider or receptionist."),
  contact_id: id.nullable(),
  caller_name: z.string().nullable(),
  caller_phone: z.string().nullable(),
  duration_seconds: z.number().int().nullable(),
  recording_available: z.boolean(),
  started_at: timestamp,
  ended_at: nullableTimestamp,
  created_at: timestamp,
});

export const apiTranscriptEntrySchema = z.object({
  speaker: z.enum(["caller", "receptionist", "other"]),
  text: z.string(),
  at: timestamp,
  language: z.string().nullable().describe("The language the turn was spoken in, as an ISO 639 code such as es, once it has been through translation. null before that, or when it couldn't be told."),
  translation: z.string().nullable().describe("The turn translated into the business's translation_locale. null when it was already in that language, isn't translated yet, or translation is off."),
});

export const apiCallDetailSchema = apiCallSchema.extend({
  transcript: z.array(apiTranscriptEntrySchema),
});

// AI debug traces (ADR 0009): what the receptionist's models were given and did.
export const apiAiTraceSchema = z.object({
  id,
  kind: z.enum(["chat_reply", "voice_session", "voice_delegation"]).describe("chat_reply: one website chat reply. voice_session: the instructions a call's voice model started with. voice_delegation: one request the voice model handed to the backend."),
  channel: z.string().describe("web_chat, web_voice or voice."),
  call_id: id.nullable(),
  conversation_id: id.nullable(),
  message_id: id.nullable().describe("The reply message, for a website chat reply."),
  delegation_id: z.string().nullable(),
  model: z.string().nullable(),
  snapshot_version: z.string().nullable().describe("The business snapshot the turn used."),
  tools: z.array(z.string()).describe("Tools the model called, in order."),
  output: z.string().nullable().describe("The reply sent, or what the voice model was handed."),
  direct_answer: z.boolean().describe("The answer came straight from a tool result, with no model step to phrase it."),
  failed: z.boolean(),
  duration_ms: z.number().int().nullable(),
  input_tokens: z.number().int().nullable(),
  output_tokens: z.number().int().nullable(),
  created_at: timestamp,
  expires_at: timestamp.describe("When the privacy sweep deletes it."),
});

export const apiAiTraceStepSchema = z.object({
  text: z.string().nullable(),
  tool_calls: z.array(z.object({ tool: z.string(), input: z.unknown() })),
  tool_results: z.array(z.object({ tool: z.string(), output: z.unknown() })),
});

export const apiAiTraceDetailSchema = apiAiTraceSchema.extend({
  input: z.string().nullable().describe("What the model was given for this turn: the chat history or the delegation prompt."),
  steps: z.array(apiAiTraceStepSchema).describe("Each model step: its text, the tools it called with their input, and what they returned. Long values are cut."),
  instructions: z.string().nullable().describe("The instructions the model had."),
  snapshot: z.string().nullable().describe("The business snapshot the turn used, as JSON."),
});

const smsConsentStatuses = ["subscribed", "declined", "opted_out"] as const;

export const apiContactSchema = z.object({
  id,
  name: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  locale: z.string().nullable().describe("Language for the contact's reminders and confirmations: en, fr, es or sr. null: the business's default language when it's one of these, else en."),
  timezone: z.string().nullable(),
  passcode: z.object({
    set_at: timestamp,
    locked: z.boolean().describe(`true after ${CONTACT_PASSCODE_LOCK_ATTEMPTS} wrong PINs in a row, even across calls. A locked PIN works again only once a new one is set.`),
  }).nullable().describe("The contact's keypad PIN, which callers type to change appointments when verification_mode is passcode_required: whether there is one, never the PIN itself. null: the contact has no PIN."),
  sms_consent: z.object({
    status: z.enum(smsConsentStatuses).describe("subscribed: agreed to appointment texts. declined: was asked and said no. opted_out: texted STOP."),
    updated_at: nullableTimestamp.describe("When the answer was last recorded."),
  }).nullable().describe("The contact's answer about appointment texts. Only a subscribed contact gets the texts the business starts, such as reminders. null: never asked."),
  blocked_at: nullableTimestamp.describe("When the contact was blocked, from the dashboard or by the receptionist after an abusive call. Calls from a blocked contact are hung up at once, and it gets no texts, whatever sms_consent says. null: not blocked."),
  created_at: timestamp,
  updated_at: timestamp,
});

export const apiContactCreateSchema = z.strictObject({
  name: z.string().trim().min(1).max(200).optional(),
  phone: e164.optional(),
  email: z.email().max(320).optional(),
  locale: contactLocale.optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
}).refine((value) => Boolean(value.phone || value.email), { error: "Provide a phone or an email.", path: ["phone"] });

export const apiContactUpdateSchema = z.strictObject({
  name: z.string().trim().min(1).max(200).nullable().optional(),
  phone: e164.optional(),
  email: z.email().max(320).nullable().optional(),
  locale: contactLocale.nullable().optional(),
  timezone: z.string().trim().min(1).max(80).nullable().optional(),
});

const contactPasscode = z.string()
  .regex(new RegExp(`^\\d{${CONTACT_PASSCODE_MIN_LENGTH},${CONTACT_PASSCODE_MAX_LENGTH}}$`), `Use ${CONTACT_PASSCODE_MIN_LENGTH} to ${CONTACT_PASSCODE_MAX_LENGTH} digits.`)
  .refine((value) => !isContactPasscode(value) || !isGuessableContactPasscode(value), "Too easy to guess: avoid one digit repeated or digits in a row, such as 1111 or 1234.");

export const apiContactPasscodesUpdateSchema = z.strictObject({
  passcodes: z.array(z.strictObject({
    contact_id: id,
    passcode: contactPasscode.nullable().describe(`The new PIN: ${CONTACT_PASSCODE_MIN_LENGTH} to ${CONTACT_PASSCODE_MAX_LENGTH} digits, not one digit repeated or digits in a row such as 1111 or 1234. null removes the contact's PIN.`),
  })).min(1).max(CONTACT_PASSCODES_MAX_PER_REQUEST).describe(`Each item has a contact_id and its passcode: the new PIN, or null to remove the PIN. 1 to ${CONTACT_PASSCODES_MAX_PER_REQUEST} contacts, each once.`),
});

export const apiContactPasscodesGenerateSchema = z.strictObject({
  contact_ids: z.array(id).min(1).max(CONTACT_PASSCODES_MAX_PER_REQUEST).optional().describe(`1 to ${CONTACT_PASSCODES_MAX_PER_REQUEST} contacts to give a new PIN, each once, replacing any PIN they have. Leave it out to give one to contacts that have a phone number and no PIN.`),
  length: z.number().int().min(CONTACT_PASSCODE_MIN_LENGTH).max(CONTACT_PASSCODE_MAX_LENGTH).optional().describe(`Digits in each PIN, ${CONTACT_PASSCODE_MIN_LENGTH} to ${CONTACT_PASSCODE_MAX_LENGTH}. Defaults to ${CONTACT_PASSCODE_DEFAULT_LENGTH}.`),
});

export const apiGeneratedContactPasscodesSchema = z.object({
  contacts: z.array(apiContactSchema.extend({
    new_passcode: z.string().describe("The PIN just set. Only a hash of it is kept, so this is the only time it's shown: give it to the contact."),
  })).describe("The contacts that got a new PIN."),
  remaining: z.number().int().describe("Contacts that have a phone number and still no PIN. Without contact_ids, send the request again until this is 0."),
});

export const apiAppointmentSchema = z.object({
  id,
  status: z.enum(["confirmed", "cancelled"]),
  starts_at: timestamp,
  ends_at: timestamp,
  timezone: z.string(),
  service_id: id,
  service_name: z.string(),
  staff_id: id,
  staff_name: z.string(),
  contact_id: id,
  contact_name: z.string().nullable(),
  contact_phone: z.string().nullable(),
  source: z.string().describe("Where the booking came from: voice (a phone call), web_voice (a call from the website), web_chat (the website chat), sms (a text) or api. A booking made before this field existed may show another value."),
  calendar_sync_status: z.enum(["pending", "synced", "failed", "not_required"]),
  created_at: timestamp,
  updated_at: timestamp,
});

export const apiAppointmentCreateSchema = z.strictObject({
  service_id: id,
  starts_at: inputTimestamp.describe("Start time. Use a starts_at value from GET /availability."),
  contact_id: id.optional().describe("An existing contact with a phone number. Provide contact_id or contact_phone."),
  contact_phone: e164.optional(),
  contact_name: z.string().trim().min(1).max(200).optional(),
  contact_email: z.email().max(254).optional().describe("The customer's email address. Required for a service that books in a connected scheduler that needs one, such as Calendly; that scheduler emails the confirmation."),
  staff_id: id.optional().describe("Book with this active staff member. Without it, one who is free is picked. Not for a service that books in a connected scheduler, which picks the host."),
  sms_consent: z.boolean().optional().describe("True only if the customer agreed to receive confirmation and reminder texts. Used only when the business texts from its own number: a cloud-mode business without one texts from the deployment's shared number, and only the receptionist can collect that consent, on a call."),
}).refine((value) => Boolean(value.contact_id || value.contact_phone), { error: "Provide contact_id or contact_phone.", path: ["contact_phone"] });

export const apiAppointmentRescheduleSchema = z.strictObject({
  starts_at: inputTimestamp,
  staff_id: id.optional().describe("Move the appointment to this active staff member. Defaults to the current one."),
});

export const apiAvailabilitySlotSchema = z.object({
  starts_at: timestamp,
  ends_at: timestamp,
});

const messageRequests = ["appointment_cancellation"] as const;

export const apiMessageSchema = z.object({
  id,
  receptionist_id: id.describe("The receptionist whose call or chat took the message."),
  status: z.enum(["open", "done"]),
  title: z.string(),
  body: z.string().describe("The full message as the team sees it."),
  caller_name: z.string().nullable(),
  callback_phone: z.string().nullable(),
  urgency: z.enum(["low", "normal", "urgent"]).nullable(),
  callback_window: z.string().nullable(),
  channel: z.enum(["voice", "web_voice", "web_chat", "sms"]).nullable(),
  call_id: id.nullable(),
  request: z.enum(messageRequests).nullable().describe("appointment_cancellation: the caller asked to cancel an appointment. null: an ordinary message."),
  appointment_id: id.nullable().describe("For a cancellation request, the appointment the receptionist matched. The message closes by itself once that appointment is cancelled. null when it couldn't tell which one."),
  created_at: timestamp,
  updated_at: timestamp,
});

const knowledgeAudience = z.enum(knowledgeAudiences).describe("Who may use it. everyone: every receptionist, the default. chosen: the receptionists in receptionist_ids, and any whose knowledge_scope is all, as the default receptionist's is. One chosen only for archived receptionists is left to the default receptionist.");
const knowledgeReceptionistIds = z.array(id).describe("The receptionists chosen for it, archived ones included. Empty when audience is everyone.");

/** Who a new or changed entry or source is for. The operation checks that receptionist_ids goes with chosen. */
const knowledgeAudienceInput = {
  audience: z.enum(knowledgeAudiences).optional().describe("Who may use it: everyone, or the receptionists in receptionist_ids. Leave it out to keep who it's for, or everyone for a new one."),
  receptionist_ids: z.array(id).min(1).max(MAX_RECEPTIONISTS_PER_REQUEST).optional().describe("With audience chosen: the receptionists that may use it, from GET /receptionists, none archived. They replace those chosen before."),
};

export const apiKnowledgeEntrySchema = z.object({
  id,
  type: z.enum(["text", "faq"]),
  title: z.string().describe("The entry's title, or an FAQ's question."),
  content: z.string().describe("The entry's text, or an FAQ's answer."),
  tags: z.array(z.string()).describe("Your own labels for the entry."),
  priority: z.number().int().describe("Entries with higher numbers come first when the receptionist picks the entries it keeps ready on every call. Defaults to 0."),
  active: z.boolean().describe("Whether the receptionist answers from it."),
  audience: knowledgeAudience,
  receptionist_ids: knowledgeReceptionistIds,
  created_at: timestamp,
  updated_at: timestamp,
}).describe("A text entry or FAQ the receptionist answers from.");

export const apiKnowledgeEntryUpdateSchema = z.strictObject({
  title: z.string().trim().min(1).max(300).optional().describe("The entry's title, or an FAQ's question."),
  content: z.string().trim().min(1).max(20_000).optional().describe("The entry's text, or an FAQ's answer."),
  tags: z.array(z.string().trim().min(1).max(255)).max(100).optional().describe("Replaces the entry's labels. faq is reserved, because it marks an FAQ, so it is ignored here: an entry keeps its type."),
  priority: z.number().int().min(-100).max(100).optional(),
  active: z.boolean().optional().describe("false stops the receptionist answering from the entry without deleting it."),
  ...knowledgeAudienceInput,
});

// Zod 4 reports an unknown type as "Invalid discriminator value. ..."; keep the v1 detail message "Invalid input".
export const apiKnowledgeEntryCreateSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), title: z.string().trim().min(1).max(300), content: z.string().trim().min(1).max(20_000), ...knowledgeAudienceInput }),
  z.strictObject({ type: z.literal("faq"), question: z.string().trim().min(1).max(300), answer: z.string().trim().min(1).max(20_000), ...knowledgeAudienceInput }),
], { error: (issue) => (issue.code === "invalid_union" ? "Invalid input" : undefined) });

export const apiKnowledgeSourceSchema = z.object({
  id,
  type: z.enum(["website", "page", "file"]).describe("website: a site added as a source, whose crawl reads its pages. page: one page a crawl read, or a site that has no crawl of its own. file: an uploaded document."),
  title: z.string(),
  url: z.string().nullable().describe("The website's or page's address. Null for a file."),
  status: z.enum(["pending", "processing", "indexed", "error", "cancelled"]).describe("pending: a file waits its turn. processing: it is being read. indexed: the receptionist can use it. error or cancelled: reading stopped."),
  error: z.string().nullable().describe("Why reading failed, when status is error."),
  active: z.boolean().describe("Whether the receptionist answers from it. An inactive source stays indexed but unused."),
  audience: knowledgeAudience.describe("Who may use it, as for an entry. A website's is its own; each page its crawl read has its own, which website rules can give to a receptionist."),
  receptionist_ids: knowledgeReceptionistIds,
  page_limit: z.number().int().nullable().describe("How many pages a website's crawl reads: a sample at first, the full site after POST /knowledge/sources/{source_id}/expand. Null for a page or a file."),
  content_type: z.string().nullable().describe("A file's type, such as application/pdf. Null for a website or a page, and for a file whose type wasn't recorded."),
  tags: z.array(z.string()).describe("The tags given when a file's upload was completed. Empty for a website or a page."),
  created_at: timestamp,
  updated_at: timestamp,
}).describe("A website, page or file the receptionist learns from.");

export const apiKnowledgeSourceUpdateSchema = z.strictObject({
  active: z.boolean().optional().describe("false stops the receptionist answering from the source without deleting it."),
  ...knowledgeAudienceInput,
});

export const apiKnowledgeSourceCreateSchema = z.strictObject({
  type: z.literal("website"),
  url: z.string().trim().min(1).max(2_000).describe("The site to read, such as https://example.com. A site that is already a source returns that source."),
});

export const knowledgeUploadContentTypes = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/markdown",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/tiff",
] as const;

export const apiKnowledgeUploadCreateSchema = z.strictObject({
  file_name: z.string().trim().min(1).max(255).regex(/[^.]/, "Use the file's name, such as prices.pdf.").describe("The file's name, such as prices.pdf."),
  content_type: z.enum(knowledgeUploadContentTypes).describe("PDF, Word (DOCX), plain text, Markdown, or a JPEG, PNG, WebP or TIFF image."),
  length: z.number().int().positive().max(KNOWLEDGE_UPLOAD_MAX_BYTES).describe("The file's size in bytes, up to 25 MB."),
  checksum_sha256: z.string().regex(/^[A-Za-z0-9+/]{43}=$/, "Use the base64 SHA-256 of the file.").describe("The base64-encoded SHA-256 of the file's bytes."),
});

export const apiKnowledgeUploadSchema = z.object({
  upload_id: id,
  upload_url: z.string().describe("Send the file's bytes here with PUT."),
  upload_headers: z.record(z.string(), z.string()).describe("Send exactly these headers with the PUT."),
  expires_at: nullableTimestamp.describe("When upload_url stops working, about 15 minutes after it was made."),
}).describe("Where to send a file before completing its upload.");

export const apiKnowledgeUploadCompleteSchema = z.strictObject({
  title: z.string().trim().min(1).max(1_000).optional().describe("Defaults to the file name."),
  tags: z.array(z.string().trim().min(1).max(255)).max(100).optional(),
  ...knowledgeAudienceInput,
});

export const apiKnowledgeAudienceChangeSchema = z.strictObject({
  entry_ids: z.array(id).max(MAX_ARTICLES_PER_AUDIENCE_CHANGE).optional().describe("Text entries and FAQs to change."),
  source_ids: z.array(id).max(MAX_ARTICLES_PER_AUDIENCE_CHANGE).optional().describe("Websites, pages and files to change."),
  audience: z.enum(knowledgeAudiences).describe("everyone opens them to every receptionist. chosen changes the receptionists chosen for them, as mode says."),
  mode: z.enum(["add", "remove", "replace"]).optional().describe("With audience chosen. replace, the default, makes them for exactly receptionist_ids. add gives receptionist_ids the ones already chosen for some receptionists; those for everyone stay for everyone. remove takes receptionist_ids off them; one for everyone becomes chosen for every other receptionist that isn't archived."),
  receptionist_ids: z.array(id).min(1).max(MAX_RECEPTIONISTS_PER_REQUEST).optional().describe("With audience chosen: the receptionists, none archived unless mode is remove."),
}).describe(`Up to ${MAX_ARTICLES_PER_AUDIENCE_CHANGE} entries and sources together, and who they're for.`);

export const apiKnowledgeAudienceChangeResultSchema = z.object({
  entries: z.number().int().describe("The entries it covered: those named that the business has."),
  sources: z.number().int().describe("The sources it covered: those named that the business has."),
}).describe("How many entries and sources the change covered.");

export const apiUnansweredQuestionSchema = z.object({
  id,
  question: z.string().describe("What a caller or visitor asked that the receptionist found nothing to answer from, as first asked, up to 300 characters."),
  times_asked: z.number().int().describe("How many times it was asked: case, punctuation and spacing don't make it another question."),
  first_asked_at: timestamp,
  last_asked_at: timestamp,
  last_channel: z.enum(["voice", "web_voice", "web_chat"]).describe("Where it was last asked. voice: a phone call. web_voice: a call from the website. web_chat: the website chat."),
  last_call_id: id.nullable().describe("The call it was last asked on, for GET /calls/{call_id}, while the business keeps it."),
  last_conversation_id: id.nullable().describe("The chat it was last asked in, while the business keeps it."),
  asked_of: z.array(z.object({
    receptionist_id: id,
    name: z.string().describe("The receptionist's name."),
    archived: z.boolean().describe("Archived since it heard the question."),
    times_asked: z.number().int(),
    last_asked_at: timestamp,
  })).describe("The receptionists that heard it, most often first. A chain hears one question at many stores; it stays one question."),
}).describe("A question the receptionist couldn't answer from what it knows, still open. Answering it adds a text entry; dismissing it takes it off the list.");

export const apiUnansweredQuestionAnswerSchema = z.strictObject({
  answer: z.string().trim().min(1).max(5_000).describe("The answer, saved as a text entry titled with the question."),
  audience: z.enum(["everyone", "asked", "chosen"]).optional().describe("Who uses the answer. everyone, the default: every receptionist. asked: only the receptionists that heard the question and aren't archived, so a chain's other stores don't give one store's answer. chosen: the receptionists in receptionist_ids."),
  receptionist_ids: z.array(id).min(1).max(MAX_RECEPTIONISTS_PER_REQUEST).optional().describe("With audience chosen: the receptionists, none archived."),
});

export const apiUnansweredQuestionDismissedSchema = z.object({
  id,
  dismissed: z.literal(true),
}).describe("A question taken off the list. Asked again, it stays off.");

export const apiWebsiteRuleSchema = z.object({
  id,
  source_id: id.describe("The website it applies to, from GET /knowledge/sources."),
  site_url: z.string().describe("The website's address."),
  path_prefix: z.string().describe("The path its pages are under, such as /stores/kitsilano/, encoded, with a slash at each end."),
  receptionist_id: id.describe("The receptionist its pages go to."),
  pages: z.number().int().describe("The pages it has given to its receptionist."),
  created_at: timestamp,
}).describe("A rule giving a website's pages under a path to one receptionist, on every crawl. Each page under it becomes chosen for that receptionist, keeping any chosen for it before.");

export const apiWebsiteRuleCreateSchema = z.strictObject({
  source_id: id.describe("A website the business added, with a crawl of its own: type website in GET /knowledge/sources."),
  path_prefix: z.string().trim().min(1).max(2_000).describe(`A path on the site, such as /stores/kitsilano/, or a full address on it. It's saved encoded, with a slash at each end, in up to ${WEBSITE_RULE_PATH_MAX_LENGTH} characters.`),
  receptionist_id: id.describe("A receptionist that isn't archived."),
});

// POST /knowledge/search: the receptionist's knowledge search, stage by stage, for
// troubleshooting answers. A chunk is a piece of a source's text, up to about 1,800
// characters, and the unit the search ranks.
export const apiKnowledgeSearchSchema = z.strictObject({
  query: z.string().trim().min(1).max(2_000).describe("What to search for, as the receptionist's model would write it: it searches with a self-contained query of its own, such as parking fees, which a call's or chat's AI trace shows in its searchKnowledge tool call."),
  receptionist_id: id.optional().describe("Search as this receptionist, with the knowledge it may use, as its calls and chats do. One that's paused, archived or unknown searches as the default receptionist, as its calls would. Defaults to the default receptionist.")
});

const knowledgeSearchStageError = z.enum(["embedding_unavailable", "embedding_timeout", "invalid_embedding", "embedding_failed", "statement_timeout", "failed"]).nullable()
  .describe("Why the stage failed. embedding_unavailable: the deployment has no embedding model. embedding_timeout: the query's embedding took longer than 1.8 seconds. invalid_embedding: the model returned no usable vector. embedding_failed: the model's provider failed. statement_timeout: the database query took longer than 2 seconds. failed: the database query failed. Null when the stage worked or was skipped.");

const knowledgeSearchPassageFields = {
  rank: z.number().int().describe("Its place after the two searches' results were fused, 1 first."),
  chunk_id: id,
  document_id: id.describe("The knowledge source the chunk belongs to, as GET /knowledge/sources/{source_id} reads it."),
  title: z.string().describe("The source's title."),
  source_url: z.string().nullable().describe("The page's address, for a website page. Null for a file."),
  source_revision: z.number().int().describe("The source's revision the search read."),
  sequence: z.number().int().describe("The chunk's place in its source, 0 first."),
  rrf_score: z.number().describe("The reciprocal rank fusion score, 1/(60 + rank) summed over the two searches. Higher ranks first."),
  lexical_rank: z.number().int().nullable().describe("Its place in the keyword search's results. Null when that search didn't return it."),
  semantic_rank: z.number().int().nullable().describe("Its place in the semantic search's results. Null when that search didn't return it."),
  tokens: z.number().int().describe("Its size as the token budget counts it, which estimates high."),
};

export const apiKnowledgeSearchEvidenceSchema = z.object({
  ...knowledgeSearchPassageFields,
  content: z.string().describe("The text the receptionist reads: the chunk that ranked, joined with the chunks before and after it in the same source when they fit the token budget."),
  supporting_chunk_ids: z.array(id).nullable().describe("The chunks content joins, in source order, the ranked one among them. Null when its neighbors didn't fit the budget, so content is the ranked chunk alone."),
  focus_start: z.number().int().nullable().describe("Where the chunk that ranked starts in content, as a character offset. A call that has little room starts reading here. Null with supporting_chunk_ids."),
  focus_end: z.number().int().nullable().describe("Where the chunk that ranked ends in content. Null with supporting_chunk_ids."),
}).describe("A passage the search handed the receptionist.");

export const apiKnowledgeSearchCandidateSchema = z.object({
  ...knowledgeSearchPassageFields,
  content: z.string().describe("The chunk's text exactly as stored, without its neighbors."),
  fate: z.enum(["evidence", "below_limit", "stale", "unverified", "over_budget"]).describe("What became of it. evidence: the receptionist got it. below_limit: it ranked below the 6 the search keeps. stale: its source changed or was turned off while the search ran. unverified: the revision check failed, so the search kept nothing. over_budget: it didn't fit what the passages ranked above it left of the token budget."),
}).describe("A result of the keyword or semantic search, or both.");

export const apiKnowledgeSearchTraceSchema = z.object({
  terms: z.array(z.string()).describe("The words the keyword search looked for: the query's words in lowercase, without common words such as the or what, at most 16."),
  lexical_query: z.object({
    any: z.string().describe("Finds the chunks with any term, in their text or their source's title."),
    all: z.string().describe("Ranks the chunks with every term first."),
  }).nullable().describe("The PostgreSQL text search queries built from terms. Null when the query has no terms."),
  lexical: z.object({
    status: z.enum(["ok", "skipped", "failed"]).describe("skipped: the query has no terms to look for."),
    error: knowledgeSearchStageError,
    candidates: z.array(z.object({
      rank: z.number().int(),
      chunk_id: id,
      score_all_terms: z.number().nullable().describe("ts_rank_cd for every term, the results' first sort key."),
      score_any_term: z.number().nullable().describe("ts_rank_cd for any term, the second key. Both are null when the read that fills them failed."),
    })).describe("The keyword search's results in order, at most 12."),
  }),
  semantic: z.object({
    status: z.enum(["ok", "failed"]),
    error: knowledgeSearchStageError,
    embedding_fingerprint: z.string().nullable().describe("Identifies the deployment's embedding model. The search only reaches chunks embedded with the same one. Null when the deployment has none."),
    embedding_dimensions: z.number().int().nullable().describe("The length of the query's embedding. Null when there was none."),
    candidates: z.array(z.object({
      rank: z.number().int(),
      chunk_id: id,
      distance: z.number().nullable().describe("The cosine distance between the query's embedding and the chunk's, the results' sort key: 0 for the same direction, 2 for the opposite. Null when the read that fills it failed."),
    })).describe("The semantic search's results in order, at most 12."),
  }),
  revision_check: z.enum(["ok", "failed"]).nullable().describe("The read that checks each kept candidate's source is still active and at the revision the search read, and finds its neighbors. Null when there were no candidates."),
  candidates: z.array(apiKnowledgeSearchCandidateSchema).describe("Every result of both searches, fused best first."),
  index: z.object({
    sources: z.number().int().describe("Active, indexed sources with text."),
    chunks: z.number().int().describe("Their chunks: what the keyword search can reach."),
    embedded_chunks: z.number().int().describe("Those embedded with the deployment's embedding model: what the semantic search can reach."),
  }).nullable().describe("What the search can reach in the business's knowledge. Null when the count failed."),
});

export const apiKnowledgeSearchResultSchema = z.object({
  receptionist_id: id.nullable().describe("The receptionist the search ran as: receptionist_id when it answers, else the default receptionist. null before the business's snapshot names its receptionists."),
  query: z.string().describe("The query as searched: trimmed, and cut to 2,000 characters."),
  outcome: z.enum(["found", "empty", "unavailable"]).describe("found: evidence has passages. empty: the search worked and found nothing. unavailable: both searches failed, or the revision check did."),
  mode: z.enum(["hybrid", "keyword"]).describe("hybrid: the semantic search worked and its results were fused with the keyword search's. keyword: the keyword search's alone."),
  failure: z.enum(["embedding_unavailable", "search_unavailable"]).nullable().describe("embedding_unavailable: the semantic search failed, so mode is keyword. search_unavailable: outcome is unavailable. trace says which stage failed and why."),
  duration_ms: z.number().int().describe("How long the search took, as the receptionist would wait for it. The reads that fill the trace's scores come after it."),
  token_budget: z.number().int().describe("The tokens one search may hand the receptionist, evidence and the business's entries together."),
  evidence: z.array(apiKnowledgeSearchEvidenceSchema).describe("What the search returned from the database after fusing, checking and fitting the budget, best first: the passages the receptionist's searchKnowledge tool gets."),
  receptionist_result: z.object({
    outcome: z.string().describe("found when matches has any; otherwise the search's outcome."),
    matches: z.array(z.object({
      title: z.string(),
      url: z.string().optional().describe("The address of the business's website page the passage comes from, which a website chat can give as a link. Absent for a document and a text entry."),
      text: z.string(),
      focusStart: z.number().int().optional(),
      focusEnd: z.number().int().optional(),
    })).describe("The evidence first, then the business's text entries and FAQs that share the query's words and fit the budget, at most 6."),
  }).describe("What the receptionist's model receives from its searchKnowledge tool on a call or website chat, exactly as the tool returns it, so its keys are camelCase."),
  call_answer: z.string().nullable().describe("What the voice model hears on a phone call when the agent's step only searched knowledge: receptionist_result as facts, cut to about 380 tokens. Null when receptionist_result's outcome is unavailable, so the agent answers in its own words."),
  snapshot: z.object({
    version: z.string(),
    generated_at: z.string(),
  }).nullable().describe("The business snapshot whose text entries and FAQs receptionist_result matched: the one a new call or chat uses. Null when the business has none yet."),
  trace: apiKnowledgeSearchTraceSchema.describe("Each stage of the search, from the query's terms to every candidate's fate."),
}).describe("One knowledge search, the way a call or chat runs it.");

export const apiWebhookEventTypeSchema = z.enum(webhookEventTypes);

export const apiWebhookEndpointSchema = z.object({
  id,
  url: z.string(),
  description: z.string().nullable(),
  events: z.array(apiWebhookEventTypeSchema),
  status: z.enum(["enabled", "disabled"]),
  disabled_reason: z.enum(["manual", "failing"]).nullable(),
  created_at: timestamp,
  updated_at: timestamp,
});

export const apiWebhookEndpointWithSecretSchema = apiWebhookEndpointSchema.extend({
  secret: z.string().describe("Signing secret (whsec_...). Returned only when the endpoint is created."),
});

const webhookUrl = z.url().max(2_000).describe("HTTPS URL that receives events.");

export const apiWebhookEndpointCreateSchema = z.strictObject({
  url: webhookUrl,
  events: z.array(apiWebhookEventTypeSchema).min(1),
  description: z.string().trim().max(200).optional(),
});

export const apiWebhookEndpointUpdateSchema = z.strictObject({
  url: webhookUrl.optional(),
  events: z.array(apiWebhookEventTypeSchema).min(1).optional(),
  description: z.string().trim().max(200).nullable().optional(),
  status: z.enum(["enabled", "disabled"]).optional(),
});

export const apiWebhookTestResultSchema = z.object({
  event_id: id,
  delivery_id: id,
});

export const apiDeletedSchema = z.object({ id, deleted: z.literal(true) });

function eventEnvelope<T extends z.ZodType>(type: string, data: T) {
  return z.object({
    id: id.describe("Event id. Also sent as the webhook-id header; use it to ignore duplicates."),
    type: z.literal(type),
    api_version: z.literal(PUBLIC_API_VERSION),
    created_at: timestamp,
    business_id: id,
    data,
  });
}

export const apiWebhookEventSchemas = {
  "call.completed": eventEnvelope("call.completed", apiCallSchema),
  "appointment.booked": eventEnvelope("appointment.booked", apiAppointmentSchema),
  "appointment.rescheduled": eventEnvelope("appointment.rescheduled", apiAppointmentSchema),
  "appointment.cancelled": eventEnvelope("appointment.cancelled", apiAppointmentSchema),
  "message.taken": eventEnvelope("message.taken", apiMessageSchema),
  "contact.created": eventEnvelope("contact.created", apiContactSchema),
  "survey_response.completed": eventEnvelope("survey_response.completed", apiSurveyResponseSchema),
  "survey_response.cohort_assigned": eventEnvelope("survey_response.cohort_assigned", apiSurveyResponseCohortAssignedSchema),
  "info_package.sent": eventEnvelope("info_package.sent", apiInfoPackageEmailSchema),
} as const;

export const apiWebhookTestEventSchema = eventEnvelope(WEBHOOK_TEST_EVENT_TYPE, z.object({ endpoint_id: id, message: z.string() }));

export type ApiMe = z.infer<typeof apiMeSchema>;
export type ApiBusiness = z.infer<typeof apiBusinessSchema>;
export type ApiBusinessUpdate = z.infer<typeof apiBusinessUpdateSchema>;
export type ApiBusinessCreate = z.infer<typeof apiBusinessCreateSchema>;
export type ApiBusinessSummary = z.infer<typeof apiBusinessSummarySchema>;
export type ApiUserCreate = z.infer<typeof apiUserCreateSchema>;
export type ApiUser = z.infer<typeof apiUserSchema>;
export type ApiHoursWindow = z.infer<typeof apiHoursWindowSchema>;
export type ApiReceptionist = z.infer<typeof apiReceptionistSchema>;
export type ApiReceptionistProfile = z.infer<typeof apiReceptionistProfileSchema>;
export type ApiQrLink = z.infer<typeof apiQrLinkSchema>;
export type ApiQrLinkDetail = z.infer<typeof apiQrLinkDetailSchema>;
export type ApiQrLinkCreate = z.infer<typeof apiQrLinkCreateSchema>;
export type ApiQrLinkUpdate = z.infer<typeof apiQrLinkUpdateSchema>;
export type ApiReceptionistCreate = z.infer<typeof apiReceptionistCreateSchema>;
export type ApiReceptionistProfileUpdate = z.infer<typeof apiReceptionistProfileUpdateSchema>;
export type ApiReceptionistReorder = z.infer<typeof apiReceptionistReorderSchema>;
export type ApiReceptionistUpdate = z.infer<typeof apiReceptionistUpdateSchema>;
export type ApiRule = z.infer<typeof apiRuleSchema>;
export type ApiRuleCreate = z.infer<typeof apiRuleCreateSchema>;
export type ApiRuleUpdate = z.infer<typeof apiRuleUpdateSchema>;
export type ApiRuleReorder = z.infer<typeof apiRuleReorderSchema>;
export type ApiBilling = z.infer<typeof apiBillingSchema>;
export type ApiBillingPack = z.infer<typeof apiBillingPackSchema>;
export type ApiBillingCatalog = z.infer<typeof apiBillingCatalogSchema>;
export type ApiBillingCatalogApply = z.infer<typeof apiBillingCatalogApplySchema>;
export type ApiBillingCatalogLink = z.infer<typeof apiBillingCatalogLinkSchema>;
export type ApiBillingCatalogPolar = z.infer<typeof apiBillingCatalogPolarSchema>;
export type ApiBillingCatalogProvider = z.infer<typeof apiBillingCatalogProviderSchema>;
export type ApiBillingCheck = z.infer<typeof apiBillingCheckSchema>;
export type ApiBillingCatalogChange = z.infer<typeof apiBillingCatalogChangeSchema>;
export type ApiBillingCatalogPack = z.infer<typeof apiBillingCatalogPackSchema>;
export type ApiBillingCatalogPackPrice = z.infer<typeof apiBillingCatalogPackPriceSchema>;
export type ApiBillingCatalogPlan = z.infer<typeof apiBillingCatalogPlanSchema>;
export type ApiBillingCatalogPrice = z.infer<typeof apiBillingCatalogPriceSchema>;
export type ApiBillingCatalogRefusal = z.infer<typeof apiBillingCatalogRefusalSchema>;
export type ApiBillingCatalogRun = z.infer<typeof apiBillingCatalogRunSchema>;
export type ApiBillingPlans = z.infer<typeof apiBillingPlansSchema>;
export type ApiBillingUpdate = z.infer<typeof apiBillingUpdateSchema>;
export type ApiBillingCode = z.infer<typeof apiBillingCodeSchema>;
export type ApiBillingCodeCreate = z.infer<typeof apiBillingCodeCreateSchema>;
export type ApiCheckout = z.infer<typeof apiCheckoutSchema>;
export type ApiSubscriptionChange = z.infer<typeof apiSubscriptionChangeSchema>;
export type ApiCheckoutCreate = z.infer<typeof apiCheckoutCreateSchema>;
export type ApiPackCheckout = z.infer<typeof apiPackCheckoutSchema>;
export type ApiPackCheckoutCreate = z.infer<typeof apiPackCheckoutCreateSchema>;
export type ApiWidgetConfig = z.infer<typeof apiWidgetConfigSchema>;
export type ApiWidgetKey = z.infer<typeof apiWidgetKeySchema>;
export type ApiWidgetKeyCreated = z.infer<typeof apiWidgetKeyCreatedSchema>;
export type ApiWidgetKeyCreate = z.infer<typeof apiWidgetKeyCreateSchema>;
export type ApiWidgetKeyUpdate = z.infer<typeof apiWidgetKeyUpdateSchema>;
export type ApiPublicProfile = z.infer<typeof apiPublicProfileSchema>;
export type ApiPublicProfileUpdate = z.infer<typeof apiPublicProfileUpdateSchema>;
export type ApiCalendarConnection = z.infer<typeof apiCalendarConnectionSchema>;
export type ApiCalendarConnectionUpdate = z.infer<typeof apiCalendarConnectionUpdateSchema>;
export type ApiAccountCalendar = z.infer<typeof apiAccountCalendarSchema>;
export type ApiCalendarConnectLink = z.infer<typeof apiCalendarConnectLinkSchema>;
export type ApiNotificationPreferences = z.infer<typeof apiNotificationPreferencesSchema>;
export type ApiNotificationPreferencesUpdate = z.infer<typeof apiNotificationPreferencesUpdateSchema>;
export type ApiTeam = z.infer<typeof apiTeamSchema>;
export type ApiTeamMember = z.infer<typeof apiTeamMemberSchema>;
export type ApiTeamInvitation = z.infer<typeof apiTeamInvitationSchema>;
export type ApiTeamInvitationCreate = z.infer<typeof apiTeamInvitationCreateSchema>;
export type ApiTeamMemberUpdate = z.infer<typeof apiTeamMemberUpdateSchema>;
export type ApiClaimLinkCreate = z.infer<typeof apiClaimLinkCreateSchema>;
export type ApiClaimLink = z.infer<typeof apiClaimLinkSchema>;
export type ApiOnboarding = z.infer<typeof apiOnboardingSchema>;
export type ApiOnboardingItem = ApiOnboarding["missing"][number];
export type ApiOnboardingUpdate = z.infer<typeof apiOnboardingUpdateSchema>;
export type ApiOnboardingComplete = z.infer<typeof apiOnboardingCompleteSchema>;
export type ApiPhoneNumber = z.infer<typeof apiPhoneNumberSchema>;
export type ApiPhoneNumberUpdate = z.infer<typeof apiPhoneNumberUpdateSchema>;
export type ApiPhoneNumberSearch = z.infer<typeof apiPhoneNumberSearchSchema>;
export type ApiPhoneNumberOffer = z.infer<typeof apiPhoneNumberOfferSchema>;
export type ApiPhoneNumberClaimCreate = z.infer<typeof apiPhoneNumberClaimCreateSchema>;
export type ApiPhoneNumberClaim = z.infer<typeof apiPhoneNumberClaimSchema>;
export type ApiService = z.infer<typeof apiServiceSchema>;
export type ApiServiceCreate = z.infer<typeof apiServiceCreateSchema>;
export type ApiServiceUpdate = z.infer<typeof apiServiceUpdateSchema>;
export type ApiStaff = z.infer<typeof apiStaffSchema>;
export type ApiCall = z.infer<typeof apiCallSchema>;
export type ApiCallDetail = z.infer<typeof apiCallDetailSchema>;
export type ApiAiTrace = z.infer<typeof apiAiTraceSchema>;
export type ApiAiTraceStep = z.infer<typeof apiAiTraceStepSchema>;
export type ApiAiTraceDetail = z.infer<typeof apiAiTraceDetailSchema>;
export type ApiContact = z.infer<typeof apiContactSchema>;
export type ApiContactCreate = z.infer<typeof apiContactCreateSchema>;
export type ApiContactUpdate = z.infer<typeof apiContactUpdateSchema>;
export type ApiContactPasscodesUpdate = z.infer<typeof apiContactPasscodesUpdateSchema>;
export type ApiContactPasscodesGenerate = z.infer<typeof apiContactPasscodesGenerateSchema>;
export type ApiGeneratedContactPasscodes = z.infer<typeof apiGeneratedContactPasscodesSchema>;
export type ApiAppointment = z.infer<typeof apiAppointmentSchema>;
export type ApiAppointmentCreate = z.infer<typeof apiAppointmentCreateSchema>;
export type ApiAvailabilitySlot = z.infer<typeof apiAvailabilitySlotSchema>;
export type ApiMessage = z.infer<typeof apiMessageSchema>;
export type ApiKnowledgeEntry = z.infer<typeof apiKnowledgeEntrySchema>;
export type ApiKnowledgeEntryCreate = z.infer<typeof apiKnowledgeEntryCreateSchema>;
export type ApiKnowledgeEntryUpdate = z.infer<typeof apiKnowledgeEntryUpdateSchema>;
export type ApiKnowledgeSource = z.infer<typeof apiKnowledgeSourceSchema>;
export type ApiKnowledgeSourceCreate = z.infer<typeof apiKnowledgeSourceCreateSchema>;
export type ApiKnowledgeSourceUpdate = z.infer<typeof apiKnowledgeSourceUpdateSchema>;
export type ApiKnowledgeUpload = z.infer<typeof apiKnowledgeUploadSchema>;
export type ApiKnowledgeUploadCreate = z.infer<typeof apiKnowledgeUploadCreateSchema>;
export type ApiKnowledgeUploadComplete = z.infer<typeof apiKnowledgeUploadCompleteSchema>;
export type ApiKnowledgeAudienceChange = z.infer<typeof apiKnowledgeAudienceChangeSchema>;
export type ApiKnowledgeAudienceChangeResult = z.infer<typeof apiKnowledgeAudienceChangeResultSchema>;
export type ApiWebsiteRule = z.infer<typeof apiWebsiteRuleSchema>;
export type ApiUnansweredQuestion = z.infer<typeof apiUnansweredQuestionSchema>;
export type ApiUnansweredQuestionAnswer = z.infer<typeof apiUnansweredQuestionAnswerSchema>;
export type ApiUnansweredQuestionDismissed = z.infer<typeof apiUnansweredQuestionDismissedSchema>;
export type ApiWebsiteRuleCreate = z.infer<typeof apiWebsiteRuleCreateSchema>;
export type ApiKnowledgeSearch = z.infer<typeof apiKnowledgeSearchSchema>;
export type ApiKnowledgeSearchResult = z.infer<typeof apiKnowledgeSearchResultSchema>;
export type ApiWebhookEndpoint = z.infer<typeof apiWebhookEndpointSchema>;
export type ApiWebhookEndpointCreate = z.infer<typeof apiWebhookEndpointCreateSchema>;
export type ApiWebhookEndpointUpdate = z.infer<typeof apiWebhookEndpointUpdateSchema>;
export type ApiWebhookEventPayload = {
  id: string;
  type: string;
  api_version: typeof PUBLIC_API_VERSION;
  created_at: string;
  business_id: string;
  data: Record<string, unknown>;
};

/** The v1 list envelope around one resource schema: `{ data, next_cursor, has_more }`. */
export function apiPageSchema<T extends z.ZodType>(item: T) {
  return z.object({
    data: z.array(item),
    next_cursor: z.string().nullable().describe("Pass as cursor to get the next page. Null on the last page."),
    has_more: z.boolean(),
  });
}

/** Parses a request body; returns field-level problems instead of throwing. */
export function parseApiInput<T>(schema: z.ZodType<T>, value: unknown): { ok: true; data: T } | { ok: false; details: Array<{ path: string; message: string }> } {
  const result = schema.safeParse(value);
  if (result.success) return { ok: true, data: result.data };
  return { ok: false, details: result.error.issues.map((issue) => ({ path: issue.path.map(String).join(".") || "(body)", message: issue.message })) };
}
