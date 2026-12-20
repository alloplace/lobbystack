import { z } from "zod";

export * from "./stripeEvents";

export const traceContextSchema = z.object({
  traceparent: z.string().min(1).max(255).optional(),
  tracestate: z.string().max(4096).optional(),
});

export type TraceContextCarrier = z.infer<typeof traceContextSchema>;

export const twilioSmsInboundSchema = z.object({
  From: z.string().min(3).max(32),
  To: z.string().min(3).max(32),
  Body: z.string().max(10_000),
  MessageSid: z.string().min(1).max(255).optional(),
  SmsSid: z.string().min(1).max(255).optional(),
  NumMedia: z.coerce.number().int().nonnegative().optional(),
  OptOutType: z.string().max(64).optional(),
}).refine((value) => Boolean(value.MessageSid ?? value.SmsSid), { error: "A Twilio message SID is required.", path: ["MessageSid"] });

/** A picture or file a text came with: its SID at Twilio and its type (docs/features/sms.md#see-the-pictures-people-text). */
export type TwilioInboundMedia = { sid: string; contentType: string };

/** As many media files as Twilio puts on one text. */
export const TWILIO_TEXT_MEDIA_MAX = 10;

// Twilio's own address for a media file of a text, the only kind kept: the
// file is fetched again from its SIDs, never from an address a request gave.
const TWILIO_MEDIA_URL = /^https:\/\/api\.twilio\.com\/2010-04-01\/Accounts\/AC[0-9a-f]{32}\/Messages\/((?:MM|SM)[0-9a-f]{32})\/Media\/(ME[0-9a-f]{32})$/;
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/;

/**
 * The pictures and files a text came with, from Twilio's webhook fields
 * (NumMedia, MediaUrl{n}, MediaContentType{n}), in Twilio's order and at most
 * 10: each one whose address is Twilio's for a media file of this text, with
 * its type in lower case, or application/octet-stream when the type is
 * missing or odd.
 */
export function twilioInboundMedia(params: Readonly<Record<string, string | undefined>>): TwilioInboundMedia[] {
  const count = Math.min(Math.max(Number.parseInt(params.NumMedia ?? "", 10) || 0, 0), TWILIO_TEXT_MEDIA_MAX);
  const messageSid = params.MessageSid ?? params.SmsSid;
  const media: TwilioInboundMedia[] = [];
  for (let index = 0; index < count; index++) {
    const match = TWILIO_MEDIA_URL.exec(params[`MediaUrl${index}`] ?? "");
    if (!match || match[1] !== messageSid) continue;
    const type = (params[`MediaContentType${index}`] ?? "").split(";")[0]!.trim().toLowerCase();
    media.push({ sid: match[2]!, contentType: MEDIA_TYPE.test(type) ? type : "application/octet-stream" });
  }
  return media;
}

export const twilioSmsStatusSchema = z.object({
  MessageSid: z.string().min(1).max(255).optional(),
  SmsSid: z.string().min(1).max(255).optional(),
  MessageStatus: z.string().min(1).max(64),
  ErrorCode: z.string().max(64).optional(),
  Price: z.string().max(64).optional(),
  PriceUnit: z.string().max(16).optional(),
  NumSegments: z.coerce.number().int().nonnegative().optional(),
  RawDlrDoneDate: z.string().max(128).optional(),
}).refine((value) => Boolean(value.MessageSid ?? value.SmsSid), { error: "A Twilio message SID is required.", path: ["MessageSid"] });

export const polarWebhookSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  timestamp: z.iso.datetime().optional(),
  data: z.record(z.string(), z.unknown()),
});

export const resendWebhookSchema = z.looseObject({
  type: z.string().min(1).max(160),
  created_at: z.iso.datetime().optional(),
  data: z.record(z.string(), z.unknown()),
});

const uploadContentTypes = {
  knowledge: new Set(["text/plain", "text/markdown", "text/x-markdown", "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/jpeg", "image/png", "image/webp", "image/tiff"]),
  attachment: new Set(["text/plain", "application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif", "audio/mpeg", "audio/ogg", "audio/wav", "audio/webm"]),
  recording: new Set(["audio/mpeg", "audio/ogg", "audio/wav", "audio/webm"]),
  export: new Set(["application/json", "text/csv", "application/zip"]),
  // Info package files, which people download from an emailed link: PDF, Word, PNG and JPEG.
  package: new Set(["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/jpeg", "image/png"]),
} as const;

export type UploadPurpose = keyof typeof uploadContentTypes;

export function isAllowedUploadContentType(purpose: string, contentType: string): boolean {
  const allowed = uploadContentTypes[purpose as UploadPurpose];
  const normalized = contentType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return Boolean(allowed?.has(normalized as never));
}

export const uploadCreateRequestSchema = z.object({
  businessId: z.guid(),
  // Browsers upload knowledge documents and info package files; other purposes are written server side.
  purpose: z.enum(["knowledge", "package"]),
  fileName: z.string().min(1).max(255),
  contentType: z.string().min(1).max(255),
  length: z.number().int().positive().max(500_000_000),
  checksum: z.string().max(255).optional(),
}).superRefine((input, context) => {
  if (!isAllowedUploadContentType(input.purpose, input.contentType)) context.addIssue({ code: "custom", path: ["contentType"], message: `Content type is not allowed for ${input.purpose} uploads.` });
  if (input.purpose === "knowledge" && !input.checksum) context.addIssue({ code: "custom", path: ["checksum"], message: "Knowledge uploads require a SHA-256 checksum." });
});

export const uploadFinalizeRequestSchema = z.object({
  title: z.string().max(1000).optional(),
  tags: z.array(z.string().max(255)).max(100).optional(),
  businessId: z.guid(),
  objectId: z.guid(),
  length: z.number().int().positive(),
  checksum: z.string().max(255).optional(),
  contentType: z.string().min(1).max(255),
});

export const uploadDownloadRequestSchema = z.object({
  businessId: z.guid(),
  objectId: z.guid(),
  range: z.string().regex(/^bytes=(?:\d+-\d*|-\d+)$/).optional(),
});

export const realtimeEventTypes = [
  "call.started",
  "call.updated",
  "call.completed",
  "transcript.upserted",
  "recording.available",
  "message.upserted",
  "message.deliveryUpdated",
  // A call's turns, or a chat's or text conversation's messages, got their translations.
  "transcript.translated",
  "message.translated",
  "conversation.updated",
  "appointment.updated",
  "knowledge.progressed",
  "document.progressed",
  "billing.updated",
] as const;

const realtimePayloadSchema = z.record(z.string(), z.unknown());

export const realtimeEventSchema = z.object({
  id: z.guid(),
  type: z.enum(realtimeEventTypes),
  businessId: z.guid(),
  entityId: z.guid().optional(),
  revision: z.number().int().nonnegative().optional(),
  occurredAt: z.iso.datetime(),
  payload: realtimePayloadSchema,
  trace: traceContextSchema,
});

export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;

const runtimeLocaleSchema = z.enum(["en", "es", "fr", "de", "hi", "ja", "ko", "pt", "zh", "it", "uk", "ru", "ar"]);
const bookingModeSchema = z.enum(["off", "request", "instant"]);
const transferPolicySchema = z.object({
  mode: z.enum(["never", "always", "on_request", "on_urgent", "during_business_hours"]),
  transferNumber: z.string().optional(),
});
// An opening window in local minutes from midnight: the business's, or a receptionist's own.
const hoursWindowSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  openMinutes: z.number().int().min(0).max(1440),
  closeMinutes: z.number().int().min(0).max(1440),
});
// Who may use an entry or document: "chosen" ones name the receptionists, not archived, they are for.
const audienceFields = {
  audience: z.enum(["everyone", "chosen"]).optional(),
  receptionistIds: z.array(z.string()).optional(),
};
const knowledgeSnippetSchema = z.object({
  id: z.string(),
  title: z.string(),
  content: z.string(),
  tags: z.array(z.string()),
  priority: z.number(),
});
// A running survey (SnapshotSurvey in @lobbystack/shared). The definition's own shape lives beside its rules in
// packages/shared/src/surveys/definition.ts and is checked when a survey is published, so it isn't repeated here.
const snapshotSurveySchema = z.object({
  id: z.guid(),
  versionId: z.guid(),
  version: z.number().int().positive(),
  definition: z.record(z.string(), z.unknown()),
});

// An info package a receptionist can email (SnapshotInfoPackage in @lobbystack/shared).
const snapshotInfoPackageSchema = z.object({
  id: z.guid(),
  name: z.string().min(1).max(80),
  offerWhen: z.string().max(300),
  contents: z.array(z.string().max(120)).max(10),
  /** False: a website chat only emails it. Missing, from a snapshot before migration 0173: it may show the link. */
  chatLink: z.boolean().optional(),
});

// An address in the business page's shape (PublicProfileAddress in @lobbystack/shared).
const snapshotAddressSchema = z.object({
  line1: z.string().nullable(),
  line2: z.string().nullable(),
  city: z.string().nullable(),
  region: z.string().nullable(),
  postalCode: z.string().nullable(),
  countryCode: z.string().nullable(),
});

// A listing's typed details (SnapshotListingDetails in @lobbystack/shared,
// whose LISTING_STANDARD_STATUSES and LIVING_AREA_UNITS these repeat): only
// the ones set, a price with its currency and an area with its units.
const snapshotListingDetailsSchema = z.object({
  listPrice: z.number().positive().optional(),
  listPriceCurrency: z.string().regex(/^[A-Z]{3}$/).optional(),
  standardStatus: z.enum(["coming_soon", "active", "active_under_contract", "pending", "closed", "hold", "withdrawn", "expired", "canceled"]).optional(),
  bedroomsTotal: z.number().int().min(0).optional(),
  bathroomsTotalInteger: z.number().int().min(0).optional(),
  livingArea: z.number().positive().optional(),
  livingAreaUnits: z.enum(["square_feet", "square_meters"]).optional(),
  yearBuilt: z.number().int().optional(),
  listingId: z.string().optional(),
});

// Where a receptionist is (SnapshotLocation in @lobbystack/shared): its own location carries a summary and its listing details;
// a cut view's borrowed business page address is marked fromBusiness.
const snapshotLocationSchema = z.object({
  address: snapshotAddressSchema,
  summary: z.string().max(2_000).optional(),
  listing: snapshotListingDetailsSchema.optional(),
  fromBusiness: z.literal(true).optional(),
});

/** How many archived receptionists a stored snapshot keeps to name, newest first (archivedReceptionists). */
export const MAX_ARCHIVED_RECEPTIONISTS_IN_SNAPSHOT = 100;

export const snapshotSchema = z.object({
  businessId: z.guid(),
  version: z.string().min(1),
  generatedAt: z.iso.datetime(),
  displayName: z.string().min(1),
  legalName: z.string().optional(),
  timezone: z.string().min(1),
  // runtimeLocales in @lobbystack/shared: the languages a call can open in.
  defaultLocale: runtimeLocaleSchema,
  businessType: z.string().min(1),
  telemetryEnabled: z.boolean().optional(),
  greeting: z.string(),
  recordingNotice: z.boolean().optional(),
  voiceInstructions: z.string(),
  smsInstructions: z.string(),
  chatInstructions: z.string(),
  summary: z.string(),
  bookingPolicy: z.string(),
  bookingMode: bookingModeSchema.optional(),
  knowledgeDigest: z.string(),
  knowledgeSnippets: z.array(knowledgeSnippetSchema).optional(),
  rules: z.array(z.object({
    id: z.string(),
    title: z.string(),
    content: z.string(),
    order: z.number(),
  })).optional(),
  appointmentChangePolicy: z.object({
    enabled: z.boolean(),
    allowCancel: z.boolean(),
    allowReschedule: z.boolean(),
    verificationMode: z.enum(["phone_match_and_facts", "otp_required", "passcode_required", "operator_only"]),
  }).optional(),
  transferPolicy: transferPolicySchema,
  hours: z.array(hoursWindowSchema),
  closures: z.array(z.object({
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    reason: z.string(),
  })),
  services: z.array(z.object({
    id: z.guid(),
    name: z.string(),
    localizedNames: z.object({ en: z.string().optional(), fr: z.string().optional() }).optional(),
    durationMinutes: z.number().int().positive(),
    description: z.string().optional(),
    bookedIn: z.enum(["calcom", "calendly"]).optional(),
  })),
  contactChannels: z.object({
    phoneNumber: z.string().optional(),
    smsNumber: z.string().optional(),
    email: z.email().optional(),
  }),
  // Several receptionists (BusinessContextSnapshot in @lobbystack/shared). A
  // stored snapshot carries every receptionist that isn't archived;
  // snapshotForReceptionist cuts one receptionist's view from it.
  receptionists: z.array(z.object({
    id: z.guid(),
    name: z.string(),
    description: z.string(),
    pageUrl: z.string().optional(),
    isDefault: z.boolean(),
    status: z.enum(["active", "paused"]),
    listed: z.boolean(),
    order: z.number().int(),
    locale: runtimeLocaleSchema.optional(),
    knowledgeScope: z.enum(["all", "audience"]),
    greeting: z.string(),
    voiceInstructions: z.string(),
    smsInstructions: z.string(),
    chatInstructions: z.string(),
    bookingPolicy: z.string(),
    bookingMode: bookingModeSchema,
    transferPolicy: transferPolicySchema,
    snippetIds: z.array(z.string()),
    surveyId: z.guid().optional(),
    infoPackageIds: z.array(z.guid()).max(10).optional(),
    location: snapshotLocationSchema.optional(),
    hours: z.array(hoursWindowSchema).optional(),
  })).optional(),
  extraKnowledgeSnippets: z.array(knowledgeSnippetSchema).optional(),
  knowledgeDocuments: z.array(z.object({
    title: z.string(),
    sourceUrl: z.string().nullable(),
    tags: z.array(z.string()),
    revision: z.number().int(),
    ...audienceFields,
  })).optional(),
  publicPageUrl: z.string().optional(),
  // Locations: a stored snapshot carries the business page's address while it is published, and a cut view where its receptionist is.
  businessAddress: snapshotAddressSchema.optional(),
  location: snapshotLocationSchema.optional(),
  // Listings (receptionistsAreListings): a cut view marks itself and names the inactive listing someone came from; a stored snapshot keeps the archived ones to name.
  listing: z.boolean().optional(),
  // Hours per receptionist: a cut view marks hours that are its receptionist's own.
  ownHours: z.boolean().optional(),
  inactiveListing: z.object({ name: z.string(), place: z.string().optional() }).optional(),
  archivedReceptionists: z.array(z.object({ id: z.guid(), name: z.string(), place: z.string().optional() })).max(MAX_ARCHIVED_RECEPTIONISTS_IN_SNAPSHOT).optional(),
  receptionist: z.object({ id: z.guid(), name: z.string(), description: z.string(), isDefault: z.boolean() }).optional(),
  otherReceptionists: z.array(z.object({ name: z.string(), description: z.string(), pageUrl: z.string().optional(), place: z.string().optional() })).optional(),
  moreReceptionists: z.number().int().nonnegative().optional(),
  // Surveys: a stored snapshot carries each running survey once, and a cut view the one its receptionist runs.
  surveys: z.array(snapshotSurveySchema).optional(),
  survey: snapshotSurveySchema.optional(),
  // Info packages: a stored snapshot carries each offered package once, and a cut view the ones its receptionist offers.
  infoPackages: z.array(snapshotInfoPackageSchema).optional(),
  packagesOffered: z.array(snapshotInfoPackageSchema).max(10).optional(),
});

export const outboxMessageSchema = z.object({
  id: z.guid(),
  topic: z.string().min(1).max(160),
  businessId: z.guid().nullable(),
  aggregateType: z.string().min(1).max(120),
  aggregateId: z.guid().nullable(),
  dedupeKey: z.string().min(1).max(255),
  payload: z.record(z.string(), z.unknown()),
  trace: traceContextSchema,
});

// Webhook deliveries get their own queue: a tenant's slow endpoint holds a slot
// for up to 10 s per attempt and must not hold up other tenants' bookings.
export const jobQueues = ["critical", "default", "bulk", "maintenance", "webhooks"] as const;
export type JobQueue = (typeof jobQueues)[number];

export const queueForJobType = {
  "email.send": "default",
  "email.reconcileDelivery": "default",
  "sms.send": "critical",
  "appointment.sendChangeOtp": "critical",
  "sms.syncPrice": "critical",
  // The receptionist's reply to a text: a model run of up to 45 seconds, beside the other AI jobs.
  "sms.answer": "default",
  // Deletes Twilio's copy of a text's pictures once its content expires, which nothing waits on.
  "sms.deleteMedia": "maintenance",
  "call.syncPrice": "critical",
  "call.saveRecording": "default",
  "live.recoverOrphans": "critical",
  "live.recordGreetings": "maintenance",
  "billing.syncUsage": "critical",
  "billing.reconcile": "default",
  "billing.refreshUnitEconomics": "maintenance",
  "billing.createCheckout": "critical",
  "billing.createPackCheckout": "critical",
  "billing.closePackCheckout": "critical",
  "billing.endPromoPlan": "default",
  "billing.expirePacks": "default",
  "billing.revokeSubscription": "critical",
  "billing.endPlanForPack": "critical",
  "billing.ensureOverage": "critical",
  "billing.changeSubscription": "critical",
  "billing.checkUsageTotals": "maintenance",
  "calendar.syncAppointment": "default",
  "calendar.reconcileBusiness": "default",
  "knowledge.extractDocument": "bulk",
  "knowledge.crawlWebsite": "bulk",
  "knowledge.reembedBusiness": "bulk",
  "knowledge.loadStarter": "bulk",
  "knowledge.refreshStarterFacts": "default",
  "knowledge.upgradeStarter": "bulk",
  "business.generateSummary": "bulk",
  "business.extractHours": "bulk",
  "snapshot.refresh": "default",
  "receptionists.enforceAllowance": "default",
  "notification.dispatch": "default",
  "notification.dailySummary": "maintenance",
  "conversation.finalizeSession": "default",
  "conversation.translate": "default",
  "conversation.expireTeamRequest": "default",
  "survey.fill": "default",
  "survey.sortCohorts": "default",
  "package.send": "default",
  "privacy.scrubMessage": "maintenance",
  "privacy.deleteRecording": "maintenance",
  "privacy.cleanupPendingUpload": "maintenance",
  "privacy.deleteStoredObjects": "maintenance",
  "phoneVerification.send": "critical",
  "phoneVerification.sendCode": "critical",
  "phoneNumber.provision": "critical",
  "phoneNumber.reclaim": "maintenance",
  "phoneNumber.releaseDeleted": "maintenance",
  "prospectDemo.expire": "maintenance",
  "onboarding.sendFollowup": "default",
  "affiliate.generatePayoutRun": "maintenance",
  "billing.verifyCatalog": "maintenance",
  "billing.sweep": "maintenance",
  "activity.refresh": "maintenance",
  "telemetry.flush": "maintenance",
  "outbox.backlogSample": "maintenance",
  "realtime.publish": "default",
  "webhook.deliver": "webhooks",
  "api.retention": "maintenance",
} as const satisfies Record<string, JobQueue>;
export type JobType = keyof typeof queueForJobType;
export const jobTypes = Object.keys(queueForJobType) as [JobType, ...JobType[]];

export const jobEnvelopeSchema = z.object({
  jobId: z.guid(),
  type: z.enum(jobTypes),
  queue: z.enum(jobQueues),
  businessId: z.guid().nullable(),
  payload: z.record(z.string(), z.unknown()),
  trace: traceContextSchema,
  idempotencyKey: z.string().min(1).max(255),
  scheduled: z.boolean().default(false),
  recurring: z.boolean().optional(),
});

export type JobEnvelope = z.infer<typeof jobEnvelopeSchema>;

export const authzRoleSchema = z.enum([
  "platform_admin",
  "business_owner",
  "business_admin",
  "scheduler",
  "viewer",
]);

export type AuthzRole = z.infer<typeof authzRoleSchema>;
