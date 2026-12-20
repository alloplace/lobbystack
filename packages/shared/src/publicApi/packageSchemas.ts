import { z } from "zod";

import {
  INFO_PACKAGE_AUDIENCES,
  INFO_PACKAGE_DELIVERY_CHANNELS,
  INFO_PACKAGE_DELIVERY_REQUESTS,
  INFO_PACKAGE_EMAIL_STATUSES,
  INFO_PACKAGE_FIRST_NAME_MAX_LENGTH,
  INFO_PACKAGE_ISSUES,
  INFO_PACKAGE_LINK_STATES,
  INFO_PACKAGE_STATUSES,
} from "../infoPackages";
import { interfaceLocales } from "../locales";
import { id, nullableTimestamp, timestamp } from "./primitives";

// Info packages in the v1 contract (docs/features/info-packages.md#the-api):
// the packages of files and links a business's receptionists email to people
// who ask, and the package emails, each one email to one address. Every field
// is named in the API's snake_case and always present: what doesn't apply is
// null, never left out.

export const apiInfoPackageSchema = z.object({
  id,
  name: z.string().describe("What callers and visitors hear and read."),
  offer_when: z.string().describe("The line the receptionist goes by to offer it, in the team's words."),
  status: z.enum(INFO_PACKAGE_STATUSES).describe("draft until it is switched on. active while receptionists offer it. paused: switched off for now. archived: kept for its emails' history."),
  audience: z.enum(INFO_PACKAGE_AUDIENCES).describe("all: every receptionist offers it. selected: only the receptionists in receptionist_ids."),
  receptionist_ids: z.array(id).describe("The receptionists that offer it when audience is selected, from GET /receptionists. Empty for all."),
  item_count: z.number().int().describe("Its files and links."),
  emails_this_month: z.number().int().describe("Its emails sent this calendar month (UTC), tests aside."),
  created_at: timestamp,
  updated_at: timestamp,
  archived_at: nullableTimestamp,
}).describe("A package of files and links the receptionist emails to people who ask for it.");

export const apiInfoPackageItemSchema = z.object({
  id,
  position: z.number().int().describe("Its place in the email, from 0."),
  name: z.string().describe("The name the email and the download page show."),
  kind: z.enum(["file", "link"]),
  url: z.string().nullable().describe("A link's https address. Null for a file."),
  file: z.object({
    name: z.string().describe("The uploaded file's name."),
    content_type: z.string(),
    size_bytes: z.number().int().nullable(),
  }).nullable().describe("An uploaded file. Null for a link."),
});

export const apiInfoPackageTextSchema = z.object({
  language: z.enum(interfaceLocales).describe("en, fr, es or sr."),
  subject: z.string(),
  body: z.string(),
});

export const apiInfoPackageDetailSchema = apiInfoPackageSchema.extend({
  email_subject: z.string().describe("The email's subject. It may hold {{first_name}}, {{business_name}} and {{package_name}}, filled when it goes out."),
  email_body: z.string().describe("The email's text, plain, with the same three variables."),
  email_translations: z.array(apiInfoPackageTextSchema).describe("The subject and text in other languages. An email in one of them takes its subject and text; any other takes email_subject and email_body."),
  link_days: z.number().int().describe("How many days an email's download link works."),
  attach_files: z.boolean().describe("true attaches the files as well as linking them, when they add up to 10 MB or less."),
  chat_link: z.boolean().describe("true lets a website chat show the package's download link right in the chat when a visitor asks for it, with no email, and a reply to a text end with it where the receptionist answers texts. false: the package only goes by email."),
  revision: z.number().int().describe("Goes up with each change saved."),
  items: z.array(apiInfoPackageItemSchema).describe("The files and links, in the order the email lists them."),
  ever_sent: z.boolean().describe("true once it was ever sent, tests aside: such a package is archived, never deleted."),
  issues: z.array(z.enum(INFO_PACKAGE_ISSUES)).describe("What keeps it from being switched on: no_subject, no_items, no_receptionists, or settings_incomplete for the business's sending settings. Empty when nothing does."),
}).describe("A package with its email and its files and links.");

export const apiInfoPackageEmailSchema = z.object({
  id,
  package_id: id,
  package_name: z.string().describe("The package's name when the email was asked for."),
  email: z.string().nullable().describe("The address it went to. Null only for a request that wasn't sent and has no address yet."),
  first_name: z.string().nullable().describe("The first name the email greets."),
  status: z.enum(INFO_PACKAGE_EMAIL_STATUSES).describe("requested: asked for on a call and not sent, waiting for the team. queued, then sent once the email provider took it. delivered, bounced or complained: what the provider said became of it. suppressed: not sent, as the address is on a suppression list. failed: not sent."),
  status_reason: z.string().nullable().describe("Why it bounced or failed, in a short code, when the provider said."),
  channel: z.enum(INFO_PACKAGE_DELIVERY_CHANNELS).describe("Where it was asked for: call, chat, text for a text conversation the receptionist answers, or dashboard for the team's own sends, the API's included."),
  request: z.enum(INFO_PACKAGE_DELIVERY_REQUESTS).describe("asked: the person asked for it. accepted_offer: the receptionist offered it and the person said yes. team: the team sent it. test: a test the team sent itself."),
  language: z.enum(interfaceLocales).describe("The language of the email's own words: en, fr, es or sr."),
  call_id: id.nullable().describe("The call it was asked for on, for GET /calls/{call_id}, while the call is kept."),
  conversation_id: id.nullable().describe("The call's, website chat's or texts' conversation, while it is kept."),
  contact_id: id.nullable().describe("The contact it went to, for GET /contacts/{contact_id}."),
  receptionist_id: id.nullable().describe("The receptionist that took the request, from GET /receptionists."),
  downloads: z.number().int().describe("How many times its documents were downloaded."),
  link: z.enum(INFO_PACKAGE_LINK_STATES).describe("on while the download link works, off once the team turned it off, expired after its days."),
  link_expires_at: timestamp,
  created_at: timestamp,
  sent_at: nullableTimestamp.describe("When the provider took it. Null until then, and for one that wasn't sent."),
}).describe("One package email to one address, or a request for one that waits for the team.");

export const apiInfoPackageSendSchema = z.strictObject({
  email: z.string().max(320).describe("The address the person gave for the package. Send a package only to someone who asked for it: the email says it came at their request."),
  first_name: z.string().max(INFO_PACKAGE_FIRST_NAME_MAX_LENGTH).nullable().optional().describe("The first name the email greets: one or two words of letters. Left out or null, it greets nobody by name."),
  contact_id: id.optional().describe("The contact the email is for, from GET /contacts. Its email goes in the contact's empty email."),
  call_id: id.optional().describe("The call the person asked on, from GET /calls. The email keeps the call, its contact and its receptionist."),
});

export type ApiInfoPackage = z.infer<typeof apiInfoPackageSchema>;
export type ApiInfoPackageItem = z.infer<typeof apiInfoPackageItemSchema>;
export type ApiInfoPackageDetail = z.infer<typeof apiInfoPackageDetailSchema>;
export type ApiInfoPackageEmail = z.infer<typeof apiInfoPackageEmailSchema>;
export type ApiInfoPackageSend = z.infer<typeof apiInfoPackageSendSchema>;
