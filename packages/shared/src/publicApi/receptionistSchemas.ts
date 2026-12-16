import { z } from "zod";

import { runtimeLocales } from "../locales";
import { MAX_RECEPTIONISTS_PER_REQUEST, RECEPTIONIST_DESCRIPTION_MAX_LENGTH, RECEPTIONIST_HANDLE_MAX_LENGTH, RECEPTIONIST_HANDLE_PATTERN, RECEPTIONIST_NAME_MAX_LENGTH, receptionistKnowledgeScopes, receptionistStatuses } from "../receptionists";
import { apiReceptionistLocationSchema, apiReceptionistLocationUpdateSchema } from "./locationSchemas";
import { id, nullableTimestamp, timestamp } from "./primitives";
import { apiHoursWindowSchema } from "./schemas";

// The business's receptionists in the v1 API: GET and POST /receptionists,
// one receptionist, and their order. Each shows its own location
// (locationSchemas.ts) and opening hours (receptionistHoursSchemas.ts). GET
// /receptionist, the settings every receptionist shares with the default
// one, stays in schemas.ts.

// A receptionist's caller language is the language its calls open in.
const locale = z.enum(runtimeLocales);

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
  location: apiReceptionistLocationSchema.nullable().describe("Its own address and About this location. null: it gives the business page's address while the page is published, or none where receptionists are listings."),
  hours: z.array(apiHoursWindowSchema).nullable().describe("Its own opening hours, in the business's time zone. null: it keeps the business's (GET /business), as the default receptionist always does."),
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
  location: apiReceptionistLocationUpdateSchema.optional().describe("Its own address and About this location, saved with it in the same change: the fields of PATCH /receptionists/{receptionist_id}/location, and a location without country_code takes the business page's country. A location that can't be saved is a 400 naming the field in details, such as location.postal_code, and adds nothing. Left out, it gives the business page's address while the page is published. Where receptionists are listings, a listing needs its street, city or postal code, so a body without one is that 400."),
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

export type ApiReceptionistProfile = z.infer<typeof apiReceptionistProfileSchema>;
export type ApiReceptionistCreate = z.infer<typeof apiReceptionistCreateSchema>;
export type ApiReceptionistProfileUpdate = z.infer<typeof apiReceptionistProfileUpdateSchema>;
export type ApiReceptionistReorder = z.infer<typeof apiReceptionistReorderSchema>;
