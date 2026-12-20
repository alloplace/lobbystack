import { z } from "zod";

import { id, timestamp } from "./primitives";

// Texts in the v1 contract (docs/features/api-cli-integrations.md#read-texts):
// the SMS messages of a business's conversations with its customers, each
// way, with who wrote each one. GET /texts/{text_id} reads one, under
// texts:read, and the text.received and text.sent webhook events carry one.
// Every field is always present: what doesn't apply is null.

/** Who wrote a text: the customer, the AI receptionist, someone on the team, or nobody, for a fixed reply. */
export const TEXT_SENDERS = ["customer", "receptionist", "team", "automatic"] as const;
export type TextSender = (typeof TEXT_SENDERS)[number];

/** Where a text is: received from the customer, or on its way to them and what Twilio said became of it. */
export const TEXT_STATUSES = ["received", "queued", "sending", "sent", "delivered", "undelivered", "failed"] as const;
export type TextStatus = (typeof TEXT_STATUSES)[number];

/** The words of a text the business's plan no longer keeps. */
export const EXPIRED_TEXT_BODY = "[Expired by the retention policy]";

export const apiTextSchema = z.object({
  id,
  conversation_id: id.describe("The conversation it belongs to, the one Messages shows it in."),
  contact_id: id.nullable().describe("The contact who texted or was texted, for GET /contacts/{contact_id}. Null once the contact is deleted."),
  contact_phone: z.string().nullable().describe("The contact's phone number, in E.164 form. Null once the contact is deleted."),
  receptionist_id: id.describe("The receptionist the conversation belongs to: the one whose number was texted, or the default receptionist."),
  direction: z.enum(["inbound", "outbound"]).describe("inbound: the customer texted the business. outbound: the business texted the customer."),
  sent_by: z.enum(TEXT_SENDERS).describe("customer: an inbound text. receptionist: a reply the AI receptionist wrote, where it answers texts. team: a reply someone on the team sent from Messages. automatic: a fixed reply, such as the confirmation of STOP or the answer to HELP."),
  body: z.string().describe(`The words of the text. ${EXPIRED_TEXT_BODY} once the business's plan no longer keeps them. Empty for a text of only a picture.`),
  media: z.array(z.object({
    content_type: z.string().describe("The file's type, such as image/jpeg, as Twilio gave it; application/octet-stream when it gave none."),
  })).describe("The pictures and files the customer's text came with, in order, up to 10: their types only. The team sees them in Messages; the API doesn't serve them. Empty for a text without any, for the business's texts, and once the business's plan no longer keeps the text's content."),
  status: z.enum(TEXT_STATUSES).describe("received for an inbound text. For an outbound one: queued and sending while it waits to go out, sent once Twilio took it, then delivered, or undelivered when the phone never got it; failed when it never went out, such as for a contact who texted STOP."),
  created_at: timestamp,
}).describe("One text between a customer and the business.");

export type ApiText = z.infer<typeof apiTextSchema>;
