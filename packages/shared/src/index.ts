import { z } from "zod";

export { isMaintenanceMode } from "./maintenance";
export { fetchWithTimeout, OUTBOUND_FETCH_TIMEOUT_MS } from "./outboundFetch";
export { interfaceLocaleTags, interfaceLocales, intlLocale, isInterfaceLocale, isRuntimeLocale, normalizeInterfaceLocale, normalizeRuntimeLocale, runtimeLocaleEndonyms, runtimeLocaleNames, runtimeLocales } from "./locales";
export type { InterfaceLocale, RuntimeLocale } from "./locales";
import { interfaceLocales, type InterfaceLocale, type RuntimeLocale } from "./locales";
import { appointmentChangeVerificationModes, bookingModes, transferModes } from "./receptionist";
import type { KnowledgeAudience, ReceptionistKnowledgeScope, ReceptionistStatus } from "./receptionists";
import type { SnapshotInfoPackage } from "./infoPackages";
import type { PublicProfileAddress } from "./publicProfile";
import type { SnapshotLocation } from "./receptionistLocations";
import type { SurveyDefinition } from "./surveys";
import { WIDGET_CHAT_MESSAGE_MAX_LENGTH, WIDGET_LEAD_MAX_LENGTHS, widgetPositions, type WidgetPosition } from "./widget";
export * from "./receptionist";
export * from "./receptionists";
export * from "./externalLinks";
export * from "./surveys";
export * from "./infoPackages";
export * from "./textReplies";
export * from "./textMedia";
export { csvCell, csvDocument, type CsvCell } from "./csv";
export * from "./branding";
export * from "./brandLinks";
export * from "./brands/resolve";
export type { BrandBillingPlan, BrandDefinition, BrandEnvironment, BrandImage, BrandIndex, BrandPlanDisplay, BrandSignInIcon, BrandSignInPage, BrandSignInPoint, BrandStarterKnowledge, BrandSurveyTemplates, BrandText } from "./brands/types";
export { isCertificationMode, assertCertificationRecipient, assertCertificationOperationAllowed, assertCertificationCalendar, assertCertificationBillingSandbox, assertCertificationStripeKey } from "./certification";

export type DeploymentMode = "cloud" | "self_hosted_standard" | "development";

export const deploymentModes = [
  "cloud",
  "self_hosted_standard",
  "development",
] as const satisfies ReadonlyArray<DeploymentMode>;

/** The deployment mode a DEPLOYMENT_MODE value names, or undefined when it names none. */
export function parseDeploymentMode(value: string | undefined): DeploymentMode | undefined {
  const trimmed = value?.trim();
  return deploymentModes.find((mode) => mode === trimmed);
}

/** A browser call runs this long at most, unless WEB_CALL_MAX_DURATION_MS on the admin sets less. */
export const DEFAULT_WEB_CALL_MAX_DURATION_MS = 30 * 60 * 1000;
export const MAX_WEB_CALL_MAX_DURATION_MS = 30 * 60 * 1000;
/** The longest a GPT-Live phone call runs, and the most minutes one call reserves. */
export const MAX_PHONE_CALL_MS = 30 * 60 * 1000;
/**
 * A phone call reserves this many seconds at a time and the worker tops it up
 * while the call runs, so one call never holds a small plan's every minute.
 */
export const PHONE_RESERVATION_SLICE_SECONDS = 300;

/** Latency, tokens and cost of one AI model call, as AI generation events record them. */
export type AiUsage = {
  provider: string;
  model: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cachedInputTokens?: number;
  reasoningTokens?: number;
  totalCostUsd?: number;
  pricingVersion?: string;
  pricingSource?: string;
  pricingEffectiveDate?: string;
  ratesUsdPerMillionTokens?: Record<string, number>;
};

export type BusinessType =
  | "clinic"
  | "repair_shop"
  | "salon"
  | "service_company"
  | "other";

export type BusinessRole =
  | "platform_admin"
  | "business_owner"
  | "business_admin"
  | "scheduler"
  | "viewer";

export type HoursWindow = {
  dayOfWeek: number;
  openMinutes: number;
  closeMinutes: number;
};

export type ClosureWindow = {
  startsAt: string;
  endsAt: string;
  reason: string;
};

/** The languages a service can have a name in besides its own: English and French. */
export type ServiceNameLocale = "en" | "fr";

export type ServiceSummary = {
  id: string;
  name: string;
  localizedNames?: Partial<Record<ServiceNameLocale, string>>;
  durationMinutes: number;
  description?: string;
  /** The scheduler the service books in instead of LobbyStack, when it's linked to one. */
  bookedIn?: "calcom" | "calendly";
};

export type TransferPolicy = {
  mode: (typeof transferModes)[number];
  transferNumber?: string;
};

export type AppointmentChangeVerificationMode = (typeof appointmentChangeVerificationModes)[number];

export type AppointmentChangePolicy = {
  enabled: boolean;
  allowCancel: boolean;
  allowReschedule: boolean;
  verificationMode: AppointmentChangeVerificationMode;
};

export const defaultAppointmentChangePolicy: AppointmentChangePolicy = {
  enabled: true,
  allowCancel: true,
  allowReschedule: true,
  verificationMode: "phone_match_and_facts",
};

/** Missing legacy policy uses the original defaults; malformed policies disable automation. */
export function normalizeAppointmentChangePolicy(value: unknown): AppointmentChangePolicy {
  if (value == null) return { ...defaultAppointmentChangePolicy };
  const policy = value as Partial<AppointmentChangePolicy>;
  if (typeof policy.enabled === "boolean" && typeof policy.allowCancel === "boolean" && typeof policy.allowReschedule === "boolean" && (appointmentChangeVerificationModes as readonly string[]).includes(policy.verificationMode ?? "")) {
    return { enabled: policy.enabled, allowCancel: policy.allowCancel, allowReschedule: policy.allowReschedule, verificationMode: policy.verificationMode! };
  }
  return { enabled: false, allowCancel: false, allowReschedule: false, verificationMode: "operator_only" };
}

export type KnowledgeSnippet = {
  id: string;
  title: string;
  content: string;
  tags: Array<string>;
  priority: number;
};

/** A document the knowledge digest lists, as the stored snapshot keeps it. */
export type SnapshotKnowledgeDocument = {
  title: string;
  sourceUrl: string | null;
  tags: Array<string>;
  revision: number;
  /** "chosen" for a document only some receptionists use, with the ones that aren't archived. */
  audience?: KnowledgeAudience;
  receptionistIds?: Array<string>;
};

/** A listing that isn't taking questions now, by its name and where it is: its street and city, its city or its postal code. */
export type InactiveListing = { name: string; place?: string };

/** An archived receptionist as a stored snapshot keeps it: enough to name it. */
export type ArchivedReceptionist = { id: string; name: string; place?: string };

/**
 * A receptionist as the stored snapshot keeps it: its own settings, ready for
 * the prompt. The settings every receptionist shares stay on the snapshot.
 */
export type SnapshotReceptionist = {
  id: string;
  name: string;
  /** What it helps with, which other receptionists' prompts and the visitor dropdown show. */
  description: string;
  /** Its page, /profile/<slug>/<handle>, when it has a handle and the business page is published. */
  pageUrl?: string;
  isDefault: boolean;
  status: ReceptionistStatus;
  /** Whether visitors can pick it on the business page and other receptionists name it. */
  listed: boolean;
  order: number;
  /** The language its calls open in, when it has its own. */
  locale?: RuntimeLocale;
  knowledgeScope: ReceptionistKnowledgeScope;
  greeting: string;
  voiceInstructions: string;
  smsInstructions: string;
  chatInstructions: string;
  bookingPolicy: string;
  bookingMode: BookingMode;
  transferPolicy: TransferPolicy;
  /** Its text entries, best first: ids from knowledgeSnippets and extraKnowledgeSnippets. */
  snippetIds: Array<string>;
  /** The survey its conversations run, when one is running: an id from the snapshot's surveys. Never set on the default receptionist. */
  surveyId?: string;
  /** The info packages it offers, 10 at most: ids from the snapshot's infoPackages. */
  infoPackageIds?: Array<string>;
  /** Its own location, when it has one: where its chats, calls and page say it is. */
  location?: SnapshotLocation;
  /** Its own weekly opening hours, when it has them: its view's hours instead of the business's. Never set on the default receptionist. */
  hours?: Array<HoursWindow>;
};

/**
 * A running survey as the snapshot keeps it: the published version its
 * conversations ask, never the draft. The version's id and number go on each
 * response, so an answer always names the questions the person was asked.
 */
export type SnapshotSurvey = {
  id: string;
  versionId: string;
  version: number;
  definition: SurveyDefinition;
};

/** Another listed receptionist the agent can send a visitor to, with where it is when it has a location of its own. */
export type OtherReceptionist = { name: string; description: string; pageUrl?: string; place?: string };

export type AgentRuleSummary = {
  id: string;
  title: string;
  content: string;
  order: number;
};

/** How the agent handles appointment requests. */
export type BookingMode = (typeof bookingModes)[number];

/** Unknown or missing values keep today's behavior: book directly. */
export function normalizeBookingMode(value: string | null | undefined): BookingMode {
  return (bookingModes as readonly string[]).includes(value ?? "") ? value as BookingMode : "instant";
}

export type BusinessContextSnapshot = {
  businessId: string;
  version: string;
  generatedAt: string;
  displayName: string;
  legalName?: string;
  timezone: string;
  defaultLocale: RuntimeLocale;
  businessType: BusinessType;
  /** Optional analytics consent captured at call start; absence is not consent. */
  telemetryEnabled?: boolean;
  greeting: string;
  /**
   * Whether calls say, right after the greeting, that the caller is speaking
   * with an AI and the call is recorded and transcribed (callOpening). Absent
   * in snapshots built before the switch, which keep it on.
   */
  recordingNotice?: boolean;
  voiceInstructions: string;
  smsInstructions: string;
  chatInstructions: string;
  summary: string;
  bookingPolicy: string;
  knowledgeDigest: string;
  transferPolicy: TransferPolicy;
  appointmentChangePolicy?: AppointmentChangePolicy;
  /** Absent in snapshots built before booking modes existed; treat as "instant". */
  bookingMode?: BookingMode;
  hours: Array<HoursWindow>;
  closures: Array<ClosureWindow>;
  services: Array<ServiceSummary>;
  rules?: Array<AgentRuleSummary>;
  knowledgeSnippets?: Array<KnowledgeSnippet>;
  contactChannels: {
    phoneNumber?: string;
    /** The number customer texts come from: the business's own number, or the shared sender for a cloud business without one. */
    smsNumber?: string;
    email?: string;
  };
  /**
   * In a stored snapshot: the business's receptionists that aren't archived,
   * the default one first. The fields above are the default receptionist's
   * view; snapshotForReceptionist cuts any other receptionist's. Absent in
   * snapshots built before receptionists, which are the default's view.
   */
  receptionists?: Array<SnapshotReceptionist>;
  /** In a stored snapshot: text entries other receptionists use that knowledgeSnippets, the default's, leaves out. */
  extraKnowledgeSnippets?: Array<KnowledgeSnippet>;
  /** In a stored snapshot: the documents the receptionists' digests list, newest first. */
  knowledgeDocuments?: Array<SnapshotKnowledgeDocument>;
  /** In a stored snapshot: the surveys receptionists run, each once. Absent when none is running. */
  surveys?: Array<SnapshotSurvey>;
  /** The business page, /profile/<slug>, when it is published. */
  publicPageUrl?: string;
  /** In a stored snapshot: the business page's address while the page is published, which receptionists without a location of their own give. */
  businessAddress?: PublicProfileAddress;
  /** In a cut view: where the receptionist is, its own location or the business page's address without a summary, marked `fromBusiness`. Absent when it has neither. Where receptionists are listings, only its own. */
  location?: SnapshotLocation;
  /** In a cut view: true where receptionists are listings (receptionistsAreListings), so its prompts keep to its one property. */
  listing?: boolean;
  /** In a cut view: true when `hours` are its receptionist's own, not the business's, so its prompts say they win over the business's hours that an FAQ or the summary gives. */
  ownHours?: boolean;
  /** In a cut view where receptionists are listings: the paused or archived listing whose sign, page, widget or number brought this person, which this receptionist answers for. */
  inactiveListing?: InactiveListing;
  /** In a stored snapshot where receptionists are listings: the archived ones, newest first, so a view can name the listing an old sign or number brought someone from. */
  archivedReceptionists?: Array<ArchivedReceptionist>;
  /** In a cut view: the receptionist it is for. */
  receptionist?: { id: string; name: string; description: string; isDefault: boolean };
  /** In a cut view: other listed receptionists, at most 12 in the Receptionists page's order. */
  otherReceptionists?: Array<OtherReceptionist>;
  /** In a cut view: listed receptionists beyond otherReceptionists, which the business page lists. */
  moreReceptionists?: number;
  /** In a cut view: the survey this receptionist's conversations run. Such a view always says the recording notice. */
  survey?: SnapshotSurvey;
  /** In a stored snapshot: the info packages receptionists offer, each once. Absent when none is offered. */
  infoPackages?: Array<SnapshotInfoPackage>;
  /** In a cut view: the info packages this receptionist offers, 10 at most. */
  packagesOffered?: Array<SnapshotInfoPackage>;
};

export type AvailabilitySlot = {
  staffId: string;
  serviceId: string;
  startsAt: string;
  endsAt: string;
};

export type AppointmentRequest = {
  serviceId: string;
  startsAt: string;
  timezone: string;
  preferredStaffId?: string;
};

export type SmsConversationInput = {
  businessId: string;
  conversationId: string;
  body: string;
  contactPhone: string;
};

export const demoBusinessId = "demo-clinic";

export const demoSnapshot: BusinessContextSnapshot = {
  businessId: demoBusinessId,
  version: "seed-v1",
  generatedAt: new Date("2026-03-08T00:00:00.000Z").toISOString(),
  displayName: "Maple Family Clinic",
  timezone: "America/Toronto",
  defaultLocale: "en",
  businessType: "clinic",
  greeting: "Thank you for calling Maple Family Clinic.",
  voiceInstructions:
    "Answer politely, keep medical responses administrative only, and transfer urgent issues.",
  smsInstructions:
    "Reply clearly in short SMS messages. Ask one question at a time when booking.",
  chatInstructions:
    "Be friendly and concise in the website chat widget. Answer in short paragraphs, use plain language, and invite callers to book or leave their details for follow-up.",
  summary:
    "A family clinic offering checkups, follow-ups, and vaccine appointments.",
  bookingPolicy: "Do not book same-day appointments after 4pm local time.",
  knowledgeDigest:
    "Front desk handles scheduling, referrals, and administrative questions. Parking is behind the building and urgent medical issues should be transferred.",
  transferPolicy: {
    mode: "on_urgent",
    transferNumber: "+14165551234",
  },
  appointmentChangePolicy: defaultAppointmentChangePolicy,
  hours: [
    { dayOfWeek: 1, openMinutes: 9 * 60, closeMinutes: 17 * 60 },
    { dayOfWeek: 2, openMinutes: 9 * 60, closeMinutes: 17 * 60 },
    { dayOfWeek: 3, openMinutes: 9 * 60, closeMinutes: 17 * 60 },
    { dayOfWeek: 4, openMinutes: 9 * 60, closeMinutes: 17 * 60 },
    { dayOfWeek: 5, openMinutes: 9 * 60, closeMinutes: 16 * 60 },
  ],
  closures: [],
  services: [
    { id: "svc-checkup", name: "General Checkup", durationMinutes: 30 },
    { id: "svc-vaccine", name: "Vaccination Visit", durationMinutes: 15 },
  ],
  rules: [
    {
      id: "rule-1",
      title: "Urgent escalation",
      content: "Transfer urgent medical issues before answering administrative questions.",
      order: 1000,
    },
  ],
  knowledgeSnippets: [
    {
      id: "snippet-1",
      title: "Parking",
      content: "Parking is available behind the building.",
      tags: ["parking"],
      priority: 10,
    },
  ],
  contactChannels: {
    phoneNumber: "+14165550000",
    smsNumber: "+14165550000",
    email: "frontdesk@mapleclinic.example",
  },
};

// Website chat widget contracts.
export { normalizeWidgetOrigin, typedCallText, WIDGET_APPEARANCE_GLOBAL, WIDGET_CHAT_MESSAGE_MAX_LENGTH, WIDGET_LEAD_MAX_LENGTHS, widgetEmbedSnippet, widgetPositions, widgetTalkSnippet, type WidgetAppearance, type WidgetPosition } from "./widget";

export type WidgetLeadFormConfig = {
  enabled: boolean;
  requirePhone?: boolean;
  requireEmail?: boolean;
  showBeforeChat?: boolean;
};

/**
 * Live chat with the team: during opening hours, a visitor who asks for a
 * person gets someone from the team in the chat, who replies from Messages.
 */
export type WidgetLiveChatConfig = {
  enabled: boolean;
};

export type WidgetConfig = {
  color?: string;
  position?: WidgetPosition;
  title?: string;
  subtitle?: string;
  greeting?: string;
  localeOverride?: InterfaceLocale;
  leadForm?: WidgetLeadFormConfig;
  liveChat?: WidgetLiveChatConfig;
};

export const defaultWidgetConfig: WidgetConfig = {
  position: "bottom-right",
  title: "",
  leadForm: { enabled: false, requirePhone: false, requireEmail: false, showBeforeChat: false },
  liveChat: { enabled: false },
};

export const widgetLeadFormConfigSchema = z.object({
  enabled: z.boolean(),
  requirePhone: z.boolean().optional(),
  requireEmail: z.boolean().optional(),
  showBeforeChat: z.boolean().optional(),
});

/**
 * What a value becomes after a JSON round trip: a Date arrives as its ISO string, and
 * everything else keeps its shape. A browser types a dashboard response as
 * `Jsonified<T>` of the domain's own return type, instead of declaring it again (AUDIT-018).
 */
export type Jsonified<T> = T extends Date ? string
  : T extends readonly (infer Item)[] ? Array<Jsonified<Item>>
  : T extends object ? { [Key in keyof T]: Jsonified<T[Key]> }
  : T;

export const widgetConfigSchema = z.object({
  color: z.string().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
  position: z.enum(widgetPositions).optional(),
  title: z.string().max(160).optional(),
  subtitle: z.string().max(320).optional(),
  greeting: z.string().max(400).optional(),
  localeOverride: z.enum(interfaceLocales).optional(),
  leadForm: widgetLeadFormConfigSchema.optional(),
  liveChat: z.object({ enabled: z.boolean() }).optional(),
});

export const widgetSessionRequestSchema = z.object({
  widgetKey: z.string().min(1),
  visitorId: z.guid(),
  /** The signed token a business or receptionist page gives its chat, naming the receptionist that answers. */
  receptionistToken: z.string().min(1).max(2048).optional(),
});
export type WidgetSessionRequest = z.infer<typeof widgetSessionRequestSchema>;

export const widgetSessionResponseSchema = z.object({
  token: z.string().min(1),
  expiresAt: z.iso.datetime(),
  /** Seconds until expiresAt. A loader times its renewal by this, not by its own clock, which may be wrong. */
  expiresIn: z.number().int().positive().optional(),
  visitorId: z.guid(),
});
export type WidgetSessionResponse = z.infer<typeof widgetSessionResponseSchema>;

/** What the chat's frame sends /api/widget/session/verify: the token Turnstile gave it, which Cloudflare caps at 2,048 characters. */
export const widgetSessionVerifyRequestSchema = z.object({
  turnstileToken: z.string().min(1).max(2048),
});
export type WidgetSessionVerifyRequest = z.infer<typeof widgetSessionVerifyRequestSchema>;

export const widgetChatRequestSchema = z.object({
  visitorId: z.guid(),
  messageId: z.guid(),
  /** What the visitor wrote, which the chat's box already keeps to the most a message holds. */
  content: z.string().min(1).max(WIDGET_CHAT_MESSAGE_MAX_LENGTH),
  /** The widget's language, which the receptionist's replies start in. */
  locale: z.enum(interfaceLocales).optional(),
});

export type WidgetChatRequest = z.infer<typeof widgetChatRequestSchema>;

export const widgetLeadRequestSchema = z.object({
  visitorId: z.guid(),
  name: z.string().max(WIDGET_LEAD_MAX_LENGTHS.name).optional(),
  email: z.email().max(WIDGET_LEAD_MAX_LENGTHS.email).optional(),
  phone: z.string().max(WIDGET_LEAD_MAX_LENGTHS.phone).optional(),
});

export type WidgetLeadRequest = z.infer<typeof widgetLeadRequestSchema>;

export const widgetKeyConfigSchema = z.object({
  id: z.guid(),
  label: z.string().nullable(),
  status: z.enum(["active", "disabled", "revoked"]),
  allowedOrigins: z.array(z.string()),
  config: widgetConfigSchema,
  lastUsedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export type WidgetKeyConfig = z.infer<typeof widgetKeyConfigSchema>;

export {
  isTerminalTwilioMessageStatus,
  mapTwilioStatusToMessageStatus,
  mapTwilioStatusToNotificationStatus,
  normalizeTwilioMessageStatus,
  shouldApplyMessageStatusTransition,
  shouldApplyNotificationStatusTransition,
} from "./twilioMessageStatus";
export type {
  NotificationDeliveryStatus,
  SmsMessageStatus,
} from "./twilioMessageStatus";
export { trimEndWhere, trimTrailingSlashes } from "./text";

export * from "./billing";
export * from "./billingProfile";
export * from "./billingDisplay";
export * from "./billingCodes";
export * from "./billingTopUps";
export * from "./product-capabilities";
export { normalizeAuthEmail } from "./auth";
export { booleanSettingErrors, booleanSettings, envFlag, BOOLEAN_SETTING_VALUES, type BooleanSetting } from "./env";
export { DEFAULT_LIVE_MODEL, isLiveModel, LIVE_FALLBACK_MODEL, LIVE_MODELS, liveModelRefusal, liveModelSetting, liveModelSettingErrors, withLiveModelFallback, type LiveModel, type LiveRefusal } from "./liveModel";
export { assertProductionSecrets } from "./productionSecrets";

export { isBusinessOpen, isTransferPermitted, normalizeTransferMode } from "./transferPolicy";
export { openStatus, type OpenStatus } from "./openStatus";
export * from "./publicProfile";
export * from "./receptionistLocations";
export * from "./businessDetails";

export { OPERATOR_SMS_ACCEPTED_DISCLOSURE_VERSIONS, OPERATOR_SMS_DISCLOSURE_TEMPLATE, OPERATOR_SMS_DISCLOSURE_VERSION, operatorSmsDisclosureText } from "./operatorSmsConsent";
export { CARRIER_FILTERED_ERROR_CODE, canTextNumber, deliveryProviderStatus, failedSmsProviderStatus, permanentSmsErrorCode, smsErrorCode, smsFailureReason, type SmsFailure, type SmsFailureReason, type SmsHoldReason } from "./smsReach";

export { DASHBOARD_TEST_CALL_WIDGET_ID, PROSPECT_DEMO_WIDGET_ID } from "./testCall";
export { withoutSoundTags } from "./transcript";
export * from "./callTranscripts";
export * from "./conversationTranslations";

export * from "./publicApi";
