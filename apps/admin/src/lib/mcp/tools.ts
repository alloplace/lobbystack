import type { StandardSchemaWithJSON, ToolAnnotations } from "@modelcontextprotocol/server";
import { z } from "zod";

import {
  answerUnansweredQuestionForApi,
  cancelAppointmentForApi,
  createAppointmentForApi,
  createContactForApi,
  createKnowledgeEntryForApi,
  deleteReceptionistHoursForApi,
  getAppointmentForApi,
  getAvailabilityForApi,
  getBusinessForApi,
  getCallForApi,
  getContactForApi,
  getReceptionistHoursForApi,
  getTextReplySettingsForApi,
  listAppointmentsForApi,
  listCallsForApi,
  listContactsForApi,
  listMessagesForApi,
  listReceptionistsForApi,
  listServicesForApi,
  listStaffForApi,
  listUnansweredQuestionsForApi,
  PublicApiError,
  replaceReceptionistHoursForApi,
  rescheduleAppointmentForApi,
  updateBusinessForApi,
  updateContactForApi,
  updateReceptionistLocationForApi,
  updateTextReplySettingsForApi,
  type ApiCaller,
  type DomainContext,
} from "@lobbystack/domain";
import {
  PUBLIC_API_AVAILABILITY_MAX_DAYS,
  PUBLIC_API_DEFAULT_PAGE_SIZE,
  PUBLIC_API_MAX_PAGE_SIZE,
  apiAppointmentCreateSchema,
  apiAppointmentRescheduleSchema,
  apiAppointmentSchema,
  apiAvailabilitySlotSchema,
  apiBusinessSchema,
  apiBusinessUpdateSchema,
  apiCallDetailSchema,
  apiCallSchema,
  apiContactCreateSchema,
  apiContactSchema,
  apiContactUpdateSchema,
  apiKnowledgeEntryCreateSchema,
  apiKnowledgeEntrySchema,
  apiMessageSchema,
  apiPageSchema,
  apiReceptionistHoursSchema,
  apiReceptionistHoursUpdateSchema,
  apiReceptionistLocationSchema,
  apiReceptionistLocationUpdateSchema,
  apiReceptionistProfileSchema,
  apiServiceSchema,
  apiTextReplySettingsSchema,
  apiTextReplySettingsUpdateSchema,
  apiTextReplySettingsUpdatedSchema,
  apiStaffSchema,
  apiUnansweredQuestionAnswerSchema,
  apiUnansweredQuestionSchema,
  LISTING_STANDARD_STATUSES,
  LIVING_AREA_UNITS,
  MAX_RECEPTIONISTS_PER_REQUEST,
  parseApiInput,
  apiOperations,
  isTextRepliesEnabled,
  receptionistsAreListings,
  textReplyModes,
  weekdays,
  type ApiKeyScope,
  type ApiOperation,
  type ApiOperationId,
} from "@lobbystack/shared";

import { SUPPORTED_LOCALES } from "../locale";
import { contractSchema } from "./contract-schema";

// The MCP tools. Each tool maps to one v1 domain operation, the
// same function the REST handler calls, and requires the same scope. Request
// bodies are checked against the v1 contract schemas, so a tool accepts
// exactly what the matching REST endpoint accepts.

/** The v1 domain operations the tools call. Tests replace them to check the mapping. */
export const mcpOperations = {
  getBusinessForApi,
  updateBusinessForApi,
  listServicesForApi,
  listStaffForApi,
  listCallsForApi,
  getCallForApi,
  listContactsForApi,
  getContactForApi,
  createContactForApi,
  updateContactForApi,
  listAppointmentsForApi,
  getAppointmentForApi,
  getAvailabilityForApi,
  createAppointmentForApi,
  cancelAppointmentForApi,
  rescheduleAppointmentForApi,
  listMessagesForApi,
  createKnowledgeEntryForApi,
  listReceptionistsForApi,
  updateReceptionistLocationForApi,
  getReceptionistHoursForApi,
  replaceReceptionistHoursForApi,
  deleteReceptionistHoursForApi,
  listUnansweredQuestionsForApi,
  answerUnansweredQuestionForApi,
  getTextReplySettingsForApi,
  updateTextReplySettingsForApi,
};

export type McpOperations = typeof mcpOperations;

export type McpToolRun = { context: DomainContext; caller: ApiCaller; operations: McpOperations };

type ToolInput = z.ZodObject;

type ToolDefinition<Input extends ToolInput> = {
  name: string;
  title: string;
  description: string;
  /** The v1 operation this tool performs. Its scope, and for creating operations its idempotency records, are shared with REST. */
  operation: ApiOperationId;
  annotations: ToolAnnotations;
  inputSchema: Input;
  outputSchema: StandardSchemaWithJSON;
  /** Lists the tool only while this says so, for a feature the deployment switches on, such as AI replies to texts. */
  available?: () => boolean;
  /** For idempotent operations: the JSON body the matching REST request would send, used for the idempotency hash. */
  restBody?: (input: z.output<Input>) => Record<string, unknown>;
  run: (run: McpToolRun, input: z.output<Input>) => Promise<Record<string, unknown>>;
};

export type McpTool<Input extends ToolInput = ToolInput> = ToolDefinition<Input> & {
  scope: ApiKeyScope;
  /** Creating tools accept an optional idempotency_key, shared with the REST Idempotency-Key for the same operation. */
  idempotent: boolean;
};

function tool<Input extends ToolInput>(definition: ToolDefinition<Input>): McpTool {
  const operation: ApiOperation = apiOperations[definition.operation];
  const idempotent = operation.idempotent === true;
  if (idempotent && !definition.restBody) throw new Error(`MCP tool ${definition.name} needs restBody for idempotency.`);
  return { ...definition, scope: operation.scope, idempotent } as unknown as McpTool;
}

/**
 * The path the REST request for an operation would use, as REST hashes it
 * with the body when the path names something: a key used for one question's
 * answer is a new request for another question's.
 */
export function restPathFor(operation: ApiOperationId, input: Record<string, unknown>): string | undefined {
  const { path } = apiOperations[operation];
  if (!path.includes("{")) return undefined;
  return `/api/v1${path.replace(/\{(\w+)\}/g, (_, name: string) => encodeURIComponent(String(input[name])))}`.toLowerCase();
}

/** Validates a request body against a v1 contract schema, exactly as the REST API does. */
function contractBody<T>(schema: Parameters<typeof parseApiInput<T>>[0], value: unknown): T {
  const parsed = parseApiInput(schema, value);
  if (!parsed.ok) throw new PublicApiError(400, "invalid_request", `The input is invalid: ${parsed.details.map((detail) => `${detail.path}: ${detail.message}`).join("; ")}`, parsed.details);
  return parsed.data;
}

/** Drops keys whose value is undefined so strict contract schemas see only what the model sent. */
function defined<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;
}

const readOnly: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const creates: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const updates: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };

const uuid = (what: string) => z.uuid().describe(`The ${what} id (UUID).`);
const pageInput = {
  limit: z.number().int().min(1).max(PUBLIC_API_MAX_PAGE_SIZE).optional().describe(`How many items to return, 1 to ${PUBLIC_API_MAX_PAGE_SIZE}. Defaults to ${PUBLIC_API_DEFAULT_PAGE_SIZE}.`),
  cursor: z.string().optional().describe("The next_cursor value from the previous page. Omit it for the first page."),
};
const timestampInput = (description: string) => z.iso.datetime({ offset: true }).optional().describe(`${description} ISO 8601 with a Z or numeric offset, for example 2026-09-26T00:00:00-04:00.`);
const idempotencyKeyInput = z.string().min(1).max(255).regex(/^[\x21-\x7e]+$/, "Use visible ASCII characters only.").optional().describe("Optional. A unique value you choose, such as a UUID. Retrying with the same value within 24 hours returns the first result instead of creating a duplicate.");

const hoursWindowInput = z.object({
  day: z.enum(weekdays).describe("Day of the week in lowercase English, for example monday."),
  open: z.string().describe("Opening time as 24-hour HH:MM in the business time zone, for example 09:00."),
  close: z.string().describe("Closing time as 24-hour HH:MM, for example 17:30. Use 24:00 for midnight."),
});

const knowledgeTypes = ["faq", "text"] as const;

/** Whether the deployment answers texts (AI_TEXT_REPLIES_ENABLED), so Answer texts' tools are listed. */
const textRepliesOn = () => isTextRepliesEnabled(process.env);

// The REST request body each creating tool stands for. Both transports hash
// this body for idempotency, so a retry on either replays the first result.
type Args = Record<string, unknown>;
const pick = (input: Args, keys: string[]) => defined(Object.fromEntries(keys.map((key) => [key, input[key]])));
const contactBody = (input: Args) => pick(input, ["name", "phone", "email", "locale", "timezone"]);
const bookingBody = (input: Args) => pick(input, ["service_id", "starts_at", "contact_id", "contact_phone", "contact_name", "contact_email", "staff_id", "sms_consent"]);
// Receptionists chosen for an entry make it theirs alone; none leaves it for every receptionist.
const audienceBody = (input: Args) => (Array.isArray(input.receptionist_ids) && input.receptionist_ids.length ? { audience: "chosen", receptionist_ids: input.receptionist_ids } : {});
const knowledgeBody = (input: Args) => ({ ...(input.type === "faq" ? pick(input, ["type", "question", "answer"]) : pick(input, ["type", "title", "content"])), ...audienceBody(input) });
const answerBody = (input: Args) => pick(input, ["answer", "audience", "receptionist_ids"]);
const locationBody = (input: Args) => pick(input, [
  "unit_number", "street_number", "street_name", "city", "state_or_province", "postal_code", "country_code", "summary",
  "list_price", "list_price_currency", "standard_status", "bedrooms_total", "bathrooms_total_integer", "living_area", "living_area_units", "year_built", "listing_id",
]);
const locationField = (description: string) => z.string().nullable().optional().describe(`${description} null removes it.`);
const detailNumber = (description: string) => z.number().nullable().optional().describe(`${description} null removes it.`);
const detailCount = (description: string) => z.int().nullable().optional().describe(`${description} null removes it.`);

/**
 * update_receptionist_location's words: where receptionists are listings
 * (receptionistsAreListings), each is one property's listing, with About this
 * listing; elsewhere a receptionist's own location, with About this location.
 */
export function receptionistLocationToolText(listings: boolean): { description: string; summary: string } {
  const rules = "Send only the fields to change. A new location without country_code takes the business page's country. It needs a street, a city or a postal code, and a unit or street number only with its street; in Canada and the United States use two-letter province or state codes.";
  if (!listings) {
    return {
      description: `Gives a receptionist its own address, or changes part of it, and About this location (summary), which its calls and chats read before any knowledge. Its calls and chats then give this address instead of the business page's, and its page shows it. ${rules} Read each receptionist's location with list_receptionists first, and confirm the address with the owner before you change it. Returns the location.`,
      summary: "About this location, up to 2,000 characters: facts callers ask about, such as parking, the floor or what the unit has. Write facts, not instructions.",
    };
  }
  return {
    description: `Gives a listing its address, or changes part of it, and About this listing (summary), which its calls and chats read before any knowledge. Each receptionist here is one property's listing: its calls and chats give only this address, never the business page's, and its page shows it. ${rules} A listing's address can be changed but not removed. Its details, such as list_price with list_price_currency, standard_status and bedrooms_total, answer before About this listing; a standard_status other than active or coming_soon makes it say the property isn't for sale now. Read each listing's location with list_receptionists first, and confirm the address and details with the owner before you change them. Returns the location.`,
    summary: "About this listing, up to 2,000 characters: facts buyers ask about, such as the asking price, the rooms, parking or the strata fee. Write facts, not instructions.",
  };
}
const locationTool = receptionistLocationToolText(receptionistsAreListings());
const receptionistFilter = (what: string) => z.uuid().optional().describe(`Only the ${what} this receptionist answered, from list_receptionists. Leave it out for every receptionist's.`);

export const mcpTools: McpTool[] = [
  tool({
    name: "get_business",
    title: "Get business profile",
    description: "Returns the business name, time zone, default caller language, website, opening hours and booking_mode. Call this first: other tools return times in UTC, and booking_mode decides whether book_appointment and reschedule_appointment can work (they need instant).",
    operation: "getBusiness",
    annotations: readOnly,
    inputSchema: z.object({}),
    outputSchema: contractSchema(apiBusinessSchema),
    run: async ({ context, caller, operations }) => await operations.getBusinessForApi(context, caller),
  }),
  tool({
    name: "list_receptionists",
    title: "List receptionists",
    description: "Lists the business's AI receptionists that aren't archived, the default first: each one's id, name, description, status (active or paused), language, its own location if it has one, its own opening hours (hours, null when it keeps the business's), and how many phone numbers, website widgets and QR links open it. A business with one receptionist lists just the default. Pass an id as receptionist_id to list_calls, list_messages or list_questions, or in receptionist_ids to add_knowledge or answer_question.",
    operation: "listReceptionists",
    annotations: readOnly,
    inputSchema: z.object({}),
    outputSchema: contractSchema(apiPageSchema(apiReceptionistProfileSchema)),
    run: async ({ context, caller, operations }) => ({ data: await operations.listReceptionistsForApi(context, caller), next_cursor: null, has_more: false }),
  }),
  tool({
    name: "update_receptionist_location",
    title: "Set a receptionist's location",
    description: locationTool.description,
    operation: "updateReceptionistLocation",
    annotations: updates,
    inputSchema: z.object({
      receptionist_id: uuid("receptionist").describe("The receptionist, from list_receptionists."),
      unit_number: locationField("The unit, such as 1504 or Suite 200."),
      street_number: locationField("The number on the street, such as 100."),
      street_name: locationField("The street with its direction and suffix, such as West Pender Street."),
      city: locationField("The city."),
      state_or_province: locationField("The province or state: a two-letter code in Canada and the United States, such as BC."),
      postal_code: locationField("The postal or ZIP code."),
      country_code: z.string().optional().describe("Two-letter country code, such as CA."),
      summary: locationField(locationTool.summary),
      list_price: detailNumber("A property listing's asking price, such as 1250000, with list_price_currency."),
      list_price_currency: locationField("The asking price's three-letter currency code, such as CAD."),
      standard_status: z.enum(LISTING_STANDARD_STATUSES).nullable().optional().describe("The listing's status, as RESO's StandardStatus. null removes it."),
      bedrooms_total: detailCount("How many bedrooms."),
      bathrooms_total_integer: detailCount("How many bathrooms, full and partial."),
      living_area: detailNumber("The living area, with living_area_units."),
      living_area_units: z.enum(LIVING_AREA_UNITS).nullable().optional().describe("The living area's units. null removes it."),
      year_built: detailCount("The year it was built."),
      listing_id: locationField("The listing's MLS® number, or another number people know it by."),
    }),
    outputSchema: contractSchema(apiReceptionistLocationSchema),
    run: async ({ context, caller, operations }, input) => await operations.updateReceptionistLocationForApi(context, caller, input.receptionist_id, contractBody(apiReceptionistLocationUpdateSchema, locationBody(input))),
  }),
  tool({
    name: "update_receptionist_hours",
    title: "Replace a receptionist's opening hours",
    description: "Gives a receptionist opening hours of its own, replacing its whole week, such as a store open on Saturdays that the office isn't. Its calls and chats then say it is open by these hours, and the appointments they book must fit them. Send every window it should be open; a day you leave out is closed for it. An empty list never closes it every day: it takes its own hours away, so it keeps the business's again. A receptionist that shouldn't answer at all is paused on the AI agents page. The default receptionist always keeps the business's hours: change those with update_business_hours. Times are in the business time zone. Read each receptionist's hours with list_receptionists first, and confirm the week with the owner before you change it. Returns the hours it answers by, with own false when they are the business's.",
    operation: "replaceReceptionistHours",
    annotations: updates,
    inputSchema: z.object({
      receptionist_id: uuid("receptionist").describe("The receptionist, from list_receptionists."),
      hours: z.array(hoursWindowInput).max(28).describe("One entry per opening window. A day with a break, such as lunch, has two entries. An empty list gives it the business's hours again."),
    }),
    outputSchema: contractSchema(apiReceptionistHoursSchema),
    run: async ({ context, caller, operations }, input) => {
      if (!input.hours.length) {
        await operations.deleteReceptionistHoursForApi(context, caller, input.receptionist_id);
        return await operations.getReceptionistHoursForApi(context, caller, input.receptionist_id);
      }
      return await operations.replaceReceptionistHoursForApi(context, caller, input.receptionist_id, contractBody(apiReceptionistHoursUpdateSchema, { hours: input.hours }));
    },
  }),
  tool({
    name: "get_text_reply_settings",
    title: "Get the Answer texts setting",
    description: "Says whether the receptionists answer the texts people send the business's number (mode always) or leave them to the team (off), whether the business texts from a Canadian local number of its own (canadian_number), the only kind replies go out from, and, for each receptionist, whether it answers its own texts while mode is always (receptionists, answers).",
    operation: "getTextReplySettings",
    annotations: readOnly,
    available: textRepliesOn,
    inputSchema: z.object({}),
    outputSchema: contractSchema(apiTextReplySettingsSchema),
    run: async ({ context, caller, operations }) => await operations.getTextReplySettingsForApi(context, caller),
  }),
  tool({
    name: "update_text_reply_settings",
    title: "Turn Answer texts on or off",
    description: "Turns on (always) or off whether the receptionists answer the texts people send the business's number, and switches one receptionist's own texts on or off (receptionists, with ids from get_text_reply_settings or list_receptionists). With always each receptionist that answers its texts does so for texts from Canadian phones at any hour until the business's AI replies are used up, and the team still sees every conversation in Messages and can take one over. Turning the business's on needs a Canadian local number of its own (canadian_number from get_text_reply_settings). Turning it, or a receptionist, on leaves with the team the text conversations it wrote in during the last 12 hours. Send mode, receptionists or both. Confirm the change with the owner first. Returns the settings, with kept_with_team.",
    operation: "updateTextReplySettings",
    annotations: updates,
    available: textRepliesOn,
    inputSchema: z.object({
      mode: z.enum(textReplyModes).optional().describe("always to have the receptionists answer texts, off to leave every text to the team."),
      receptionists: z.array(z.object({
        receptionist_id: uuid("receptionist").describe("The receptionist, from get_text_reply_settings or list_receptionists."),
        answers: z.boolean().describe("true to have it answer its texts while mode is always, false to leave them to the team."),
      })).min(1).max(MAX_RECEPTIONISTS_PER_REQUEST).optional().describe("Receptionists to switch on or off, each named once; the others stay as they are."),
    }),
    outputSchema: contractSchema(apiTextReplySettingsUpdatedSchema),
    run: async ({ context, caller, operations }, input) => await operations.updateTextReplySettingsForApi(context, caller, contractBody(apiTextReplySettingsUpdateSchema, defined({ mode: input.mode, receptionists: input.receptionists }))),
  }),
  tool({
    name: "list_services",
    title: "List services",
    description: "Lists the active services customers can book, with each service's id and duration in minutes. Use a service id with check_availability and book_appointment.",
    operation: "listServices",
    annotations: readOnly,
    inputSchema: z.object({}),
    outputSchema: contractSchema(apiPageSchema(apiServiceSchema)),
    run: async ({ context, caller, operations }) => ({ data: await operations.listServicesForApi(context, caller), next_cursor: null, has_more: false }),
  }),
  tool({
    name: "list_staff",
    title: "List staff",
    description: "Lists the people who take appointments, with the services each one can be booked for. Only active staff take bookings. Pass a staff id as staff_id to check_availability, book_appointment or reschedule_appointment when the customer asks for someone.",
    operation: "listStaff",
    annotations: readOnly,
    inputSchema: z.object({}),
    outputSchema: contractSchema(apiPageSchema(apiStaffSchema)),
    run: async ({ context, caller, operations }) => ({ data: await operations.listStaffForApi(context, caller), next_cursor: null, has_more: false }),
  }),
  tool({
    name: "update_business_hours",
    title: "Replace opening hours",
    description: "Replaces the whole week of opening hours. Send every day that should be open; any day you leave out becomes closed. Read the current hours with get_business first and change only what the owner asked for. Times are in the business time zone. Returns the updated business.",
    operation: "updateBusiness",
    annotations: updates,
    inputSchema: z.object({
      hours: z.array(hoursWindowInput).max(28).describe("One entry per opening window. A day with a break, such as lunch, has two entries. An empty list closes the business every day."),
    }),
    outputSchema: contractSchema(apiBusinessSchema),
    run: async ({ context, caller, operations }, input) => await operations.updateBusinessForApi(context, caller, contractBody(apiBusinessUpdateSchema, { hours: input.hours })),
  }),
  tool({
    name: "list_calls",
    title: "List calls",
    description: "Lists calls the receptionist handled, newest first, with outcome, summary and caller details. Filter by start time to read a given day: take the business time zone from get_business and pass that day's local midnight bounds with their offset. outcome is appointment_booked, booking_incomplete, message_taken, conversation or none. Use get_call for the transcript.",
    operation: "listCalls",
    annotations: readOnly,
    inputSchema: z.object({
      started_after: timestampInput("Only calls that started at or after this time."),
      started_before: timestampInput("Only calls that started before this time."),
      receptionist_id: receptionistFilter("calls"),
      ...pageInput,
    }),
    outputSchema: contractSchema(apiPageSchema(apiCallSchema)),
    run: async ({ context, caller, operations }, input) => await operations.listCallsForApi(context, caller, defined({
      limit: input.limit,
      cursor: input.cursor,
      startedAfter: input.started_after ? new Date(input.started_after) : undefined,
      startedBefore: input.started_before ? new Date(input.started_before) : undefined,
      receptionistId: input.receptionist_id,
    })),
  }),
  tool({
    name: "get_call",
    title: "Get a call with transcript",
    description: "Returns one call with its full transcript, in order. Transcripts removed by the retention policy come back empty.",
    operation: "getCall",
    annotations: readOnly,
    inputSchema: z.object({ call_id: uuid("call") }),
    outputSchema: contractSchema(apiCallDetailSchema),
    run: async ({ context, caller, operations }, input) => await operations.getCallForApi(context, caller, input.call_id),
  }),
  tool({
    name: "search_contacts",
    title: "Search contacts",
    description: "Finds contacts, newest first. Filter by exact phone number (E.164, for example +14165550134), exact email, or part of the name. With no filter it lists every contact. Use it to find a caller before booking or updating their details.",
    operation: "listContacts",
    annotations: readOnly,
    inputSchema: z.object({
      phone: z.string().optional().describe("Exact phone number in E.164 format, for example +14165550134."),
      email: z.string().optional().describe("Exact email address. Case does not matter."),
      name: z.string().max(200).optional().describe("Part of the contact's name. Case does not matter."),
      ...pageInput,
    }),
    outputSchema: contractSchema(apiPageSchema(apiContactSchema)),
    run: async ({ context, caller, operations }, input) => await operations.listContactsForApi(context, caller, defined({ limit: input.limit, cursor: input.cursor, phone: input.phone, email: input.email, name: input.name })),
  }),
  tool({
    name: "get_contact",
    title: "Get a contact",
    description: "Returns one contact by id.",
    operation: "getContact",
    annotations: readOnly,
    inputSchema: z.object({ contact_id: uuid("contact") }),
    outputSchema: contractSchema(apiContactSchema),
    run: async ({ context, caller, operations }, input) => await operations.getContactForApi(context, caller, input.contact_id),
  }),
  tool({
    name: "create_contact",
    title: "Create a contact",
    description: "Adds a contact. Give a phone number or an email, or both. Fails with conflict when a contact already has that phone number; the message includes the existing contact's id.",
    operation: "createContact",
    annotations: creates,
    inputSchema: z.object({
      name: z.string().optional().describe("Full name."),
      phone: z.string().optional().describe("Phone number in E.164 format, for example +14165550134."),
      email: z.string().optional().describe("Email address."),
      locale: z.enum(SUPPORTED_LOCALES).optional().describe("Language for the contact's reminders and confirmations: en, fr, es or sr."),
      timezone: z.string().optional().describe("IANA time zone, for example America/Toronto."),
      idempotency_key: idempotencyKeyInput,
    }),
    outputSchema: contractSchema(apiContactSchema),
    restBody: contactBody,
    run: async ({ context, caller, operations }, input) => await operations.createContactForApi(context, caller, contractBody(apiContactCreateSchema, contactBody(input))),
  }),
  tool({
    name: "update_contact",
    title: "Update a contact",
    description: "Changes a contact's details. Send only the fields to change. Set name, email, locale or timezone to null to clear them. The phone number can be changed but not cleared.",
    operation: "updateContact",
    annotations: updates,
    inputSchema: z.object({
      contact_id: uuid("contact"),
      name: z.string().nullable().optional().describe("Full name, or null to clear it."),
      phone: z.string().optional().describe("New phone number in E.164 format."),
      email: z.string().nullable().optional().describe("Email address, or null to clear it."),
      locale: z.enum(SUPPORTED_LOCALES).nullable().optional().describe("Language for the contact's reminders and confirmations (en, fr, es or sr), or null to clear it."),
      timezone: z.string().nullable().optional().describe("IANA time zone, or null to clear it."),
    }),
    outputSchema: contractSchema(apiContactSchema),
    run: async ({ context, caller, operations }, input) => {
      const { contact_id: contactId, ...fields } = input;
      return await operations.updateContactForApi(context, caller, contactId, contractBody(apiContactUpdateSchema, defined(fields)));
    },
  }),
  tool({
    name: "list_appointments",
    title: "List appointments",
    description: "Lists appointments, most recently booked first. Filter by status (confirmed or cancelled) and by start time to see a day or a week. Times are UTC; convert them to the business time zone before showing them.",
    operation: "listAppointments",
    annotations: readOnly,
    inputSchema: z.object({
      status: z.enum(["confirmed", "cancelled"]).optional().describe("Only appointments with this status."),
      starts_after: timestampInput("Only appointments starting at or after this time."),
      starts_before: timestampInput("Only appointments starting before this time."),
      contact_id: z.uuid().optional().describe("Only this contact's appointments, from search_contacts."),
      ...pageInput,
    }),
    outputSchema: contractSchema(apiPageSchema(apiAppointmentSchema)),
    run: async ({ context, caller, operations }, input) => await operations.listAppointmentsForApi(context, caller, defined({
      limit: input.limit,
      cursor: input.cursor,
      status: input.status,
      startsAfter: input.starts_after ? new Date(input.starts_after) : undefined,
      startsBefore: input.starts_before ? new Date(input.starts_before) : undefined,
      contactId: input.contact_id,
    })),
  }),
  tool({
    name: "get_appointment",
    title: "Get an appointment",
    description: "Returns one appointment by id.",
    operation: "getAppointment",
    annotations: readOnly,
    inputSchema: z.object({ appointment_id: uuid("appointment") }),
    outputSchema: contractSchema(apiAppointmentSchema),
    run: async ({ context, caller, operations }, input) => await operations.getAppointmentForApi(context, caller, input.appointment_id),
  }),
  tool({
    name: "check_availability",
    title: "Check open times",
    description: `Lists open start times for one service, in 30-minute steps within opening hours, checked against staff calendars and existing bookings. Dates are YYYY-MM-DD in the business time zone; the range can span up to ${PUBLIC_API_AVAILABILITY_MAX_DAYS} days. Returned times are UTC. Pass a starts_at value unchanged to book_appointment or reschedule_appointment.`,
    operation: "getAvailability",
    annotations: readOnly,
    inputSchema: z.object({
      service_id: uuid("service").describe("The service to book, from list_services."),
      start_date: z.string().describe("First day, YYYY-MM-DD, in the business time zone."),
      end_date: z.string().optional().describe(`Last day, YYYY-MM-DD. Defaults to start_date. At most ${PUBLIC_API_AVAILABILITY_MAX_DAYS} days after start_date, counting both.`),
      staff_id: z.uuid().optional().describe("Only times when this staff member is free, from list_staff."),
    }),
    outputSchema: contractSchema(apiPageSchema(apiAvailabilitySlotSchema)),
    run: async ({ context, caller, operations }, input) => ({ data: await operations.getAvailabilityForApi(context, caller, { serviceId: input.service_id, startDate: input.start_date, endDate: input.end_date, staffId: input.staff_id }), next_cursor: null, has_more: false }),
  }),
  tool({
    name: "book_appointment",
    title: "Book an appointment",
    description: "Books an appointment at an open time from check_availability. Works only when booking_mode is instant; otherwise it fails with booking_requires_confirmation or booking_disabled, and you should tell the owner instead of retrying. Identify the customer with contact_id (a contact that has a phone number) or contact_phone. Fails with slot_unavailable if the time was taken; check availability again and offer another time. Confirm the service, time and customer with the owner before calling.",
    operation: "createAppointment",
    annotations: creates,
    inputSchema: z.object({
      service_id: uuid("service"),
      starts_at: z.string().describe("A starts_at value from check_availability, unchanged."),
      contact_id: z.uuid().optional().describe("An existing contact that has a phone number. Give contact_id or contact_phone."),
      contact_phone: z.string().optional().describe("Customer phone in E.164 format. A new contact is created if none has this number."),
      contact_name: z.string().optional().describe("Customer name, used when a new contact is created."),
      contact_email: z.string().optional().describe("Customer email. A service that books in Cal.com or Calendly may need it; with contact_id, the contact's saved email is used when this is left out."),
      staff_id: z.uuid().optional().describe("Preferred staff member, if the customer asked for one."),
      sms_consent: z.boolean().optional().describe("True only if the customer agreed to confirmation and reminder texts. Never assume it. Has no effect in cloud mode, where only the receptionist collects text consent, on a call."),
      idempotency_key: idempotencyKeyInput,
    }),
    outputSchema: contractSchema(apiAppointmentSchema),
    restBody: bookingBody,
    run: async ({ context, caller, operations }, input) => await operations.createAppointmentForApi(context, caller, contractBody(apiAppointmentCreateSchema, bookingBody(input))),
  }),
  tool({
    name: "cancel_appointment",
    title: "Cancel an appointment",
    description: "Cancels an appointment, removes it from the staff calendar and stops its reminders. When the customer agreed to texts, they get a text that it's cancelled. Cancelling an appointment that is already cancelled returns it unchanged. Confirm with the owner before calling.",
    operation: "cancelAppointment",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    inputSchema: z.object({ appointment_id: uuid("appointment") }),
    outputSchema: contractSchema(apiAppointmentSchema),
    run: async ({ context, caller, operations }, input) => await operations.cancelAppointmentForApi(context, caller, input.appointment_id),
  }),
  tool({
    name: "reschedule_appointment",
    title: "Reschedule an appointment",
    description: "Moves an appointment to a new open time for the same service, with the same staff member unless you pass staff_id. Works only when booking_mode is instant. Find the new time with check_availability for the appointment's service_id. Fails with slot_unavailable if the time is taken.",
    operation: "rescheduleAppointment",
    annotations: updates,
    inputSchema: z.object({
      appointment_id: uuid("appointment"),
      starts_at: z.string().describe("A starts_at value from check_availability, unchanged."),
      staff_id: z.uuid().optional().describe("Move the appointment to this active staff member. Defaults to the current one. Check availability with the same staff_id first."),
    }),
    outputSchema: contractSchema(apiAppointmentSchema),
    run: async ({ context, caller, operations }, input) => await operations.rescheduleAppointmentForApi(context, caller, input.appointment_id, contractBody(apiAppointmentRescheduleSchema, defined({ starts_at: input.starts_at, staff_id: input.staff_id }))),
  }),
  tool({
    name: "list_messages",
    title: "List messages",
    description: "Lists messages the receptionist took for the team, newest first: who called, the callback number, urgency, the best time to call back and the message itself. status open means nobody has handled it yet.",
    operation: "listMessages",
    annotations: readOnly,
    inputSchema: z.object({
      status: z.enum(["open", "done"]).optional().describe("Only messages with this status."),
      receptionist_id: receptionistFilter("calls and chats behind the messages"),
      ...pageInput,
    }),
    outputSchema: contractSchema(apiPageSchema(apiMessageSchema)),
    run: async ({ context, caller, operations }, input) => await operations.listMessagesForApi(context, caller, defined({ limit: input.limit, cursor: input.cursor, status: input.status, receptionistId: input.receptionist_id })),
  }),
  tool({
    name: "add_knowledge",
    title: "Add knowledge",
    description: "Teaches the receptionist something it can use to answer callers. For type faq, send question and answer. For type text, send title and content, for example a policy or a price list. Write it as a fact about the business, not as an instruction to the receptionist. Every receptionist uses it unless receptionist_ids names some, such as one store's receptionist for that store's hours.",
    operation: "createKnowledgeEntry",
    annotations: creates,
    inputSchema: z.object({
      type: z.enum(knowledgeTypes).describe("faq for a question and answer, text for anything else."),
      question: z.string().optional().describe("For faq: the question callers ask."),
      answer: z.string().optional().describe("For faq: the answer."),
      title: z.string().optional().describe("For text: a short title."),
      content: z.string().optional().describe("For text: the information itself."),
      receptionist_ids: z.array(z.uuid()).min(1).max(MAX_RECEPTIONISTS_PER_REQUEST).optional().describe("Only these receptionists use it, from list_receptionists. Leave it out so every receptionist does."),
      idempotency_key: idempotencyKeyInput,
    }),
    outputSchema: contractSchema(apiKnowledgeEntrySchema),
    restBody: knowledgeBody,
    run: async ({ context, caller, operations }, input) => await operations.createKnowledgeEntryForApi(context, caller, contractBody(apiKnowledgeEntryCreateSchema, knowledgeBody(input))),
  }),
  tool({
    name: "list_questions",
    title: "List unanswered questions",
    description: "Lists the questions callers and website visitors asked that the receptionist couldn't answer from what it knows, still open, most asked first, with how often and which receptionists heard each. Answer one with answer_question so the receptionist knows next time.",
    operation: "listUnansweredQuestions",
    annotations: readOnly,
    inputSchema: z.object({
      receptionist_id: z.uuid().optional().describe("Only the questions this receptionist heard, from list_receptionists."),
      limit: z.number().int().min(1).max(50).optional().describe("How many questions to return, 1 to 50. Defaults to 25."),
      cursor: pageInput.cursor,
    }),
    outputSchema: contractSchema(apiPageSchema(apiUnansweredQuestionSchema)),
    run: async ({ context, caller, operations }, input) => await operations.listUnansweredQuestionsForApi(context, caller, defined({ limit: input.limit, cursor: input.cursor, receptionistId: input.receptionist_id })),
  }),
  tool({
    name: "answer_question",
    title: "Answer a question",
    description: "Answers a question from list_questions: the answer becomes a text entry titled with the question, which the receptionist uses from then on, and the question leaves the list. audience asked keeps the answer to the receptionists that heard the question, so one store's answer doesn't reach the others; chosen with receptionist_ids picks them; everyone is the default. Write the answer as a fact about the business, use only what the owner told you, and confirm it with them before calling. Returns the new entry.",
    operation: "answerUnansweredQuestion",
    annotations: creates,
    inputSchema: z.object({
      question_id: uuid("question").describe("The question to answer, from list_questions."),
      answer: z.string().describe("The answer, as a fact about the business. Up to 5,000 characters."),
      audience: z.enum(["everyone", "asked", "chosen"]).optional().describe("Who uses the answer: everyone (the default), asked (only the receptionists that heard the question) or chosen (the receptionists in receptionist_ids)."),
      receptionist_ids: z.array(z.uuid()).optional().describe("With audience chosen: the receptionists, from list_receptionists."),
      idempotency_key: idempotencyKeyInput,
    }),
    outputSchema: contractSchema(apiKnowledgeEntrySchema),
    restBody: answerBody,
    run: async ({ context, caller, operations }, input) => await operations.answerUnansweredQuestionForApi(context, caller, input.question_id, contractBody(apiUnansweredQuestionAnswerSchema, answerBody(input))),
  }),
];

export function toolsForScopes(scopes: readonly ApiKeyScope[]): McpTool[] {
  return mcpTools.filter((entry) => scopes.includes(entry.scope) && (entry.available?.() ?? true));
}
