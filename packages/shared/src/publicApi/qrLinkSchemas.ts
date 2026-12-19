import { z } from "zod";

import { ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH } from "../externalLinks";
import { ENTRY_LINK_LABEL_MAX_LENGTH, entryLinkStatuses } from "../receptionists";
import { id, timestamp } from "./primitives";

// QR links in the v1 API: GET and POST /qr-links, and one link. A link opens a
// receptionist's page, or as an external link a web address on another
// website; either way its sign carries the dashboard's /q/<code>, which counts
// each scan.

export const apiQrLinkSchema = z.object({
  id,
  code: z.string().describe("The code its address ends with."),
  url: z.string().describe("Its address, which the QR code carries: the dashboard's /q/<code>."),
  label: z.string().describe("Where its sign hangs, such as Front door. Empty when none was given."),
  status: z.enum(entryLinkStatuses).describe("active opens its receptionist's page, or an external link's web address. paused opens the business page. Links are paused, never deleted, so a printed sign always reaches someone."),
  receptionist_id: id.nullable().describe("The receptionist it names. Null for an external link."),
  external_url: z.string().nullable().describe("The web address an external link opens, as it was saved, https only. Null for a link to a receptionist's page."),
  opens_receptionist_id: id.nullable().describe("The receptionist it opens now: the one it names, or the default receptionist while the link or that receptionist is paused or archived, or while an external link is paused. Null while an external link is active, since it opens its web address."),
  scans_last_30_days: z.number().int().describe("Scans in the last 30 UTC days, today included."),
  scans_kept: z.number().int().describe("Scans in the 13 months kept."),
  last_scanned_on: z.string().nullable().describe("The last UTC day it was scanned, as YYYY-MM-DD."),
  created_at: timestamp,
  updated_at: timestamp,
}).describe("A QR short link, for a printed sign, to one receptionist's page or to a web address on another website. Scans are counted per link and UTC day, with nothing about the visitor.");

export const apiQrLinkDetailSchema = apiQrLinkSchema.extend({
  scans: z.array(z.object({ day: z.string().describe("A UTC day, YYYY-MM-DD."), scans: z.number().int() })).describe("Its scans per UTC day over the days asked, today included, oldest first. Days without scans are left out."),
}).describe("A QR link with its scans per day.");

const qrLinkLabel = z.string().max(ENTRY_LINK_LABEL_MAX_LENGTH).transform((value) => value.replace(/\s+/g, " ").trim()).describe("Where its sign hangs, such as Front door. Whitespace runs become one space.");

const externalUrl = z.string().max(ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH);
const externalUrlRules = "https only, up to 2,000 characters; https:// is added when no scheme is given. Not an IP address, a private name such as localhost, an address with a user name or password, or this dashboard's own domain.";

export const apiQrLinkCreateSchema = z.strictObject({
  receptionist_id: id.optional().describe("The receptionist it opens: any that isn't archived. Send this or external_url."),
  external_url: externalUrl.optional().describe(`A web address on another website, which makes the link an external link: each scan is counted, then opens it. Send this or receptionist_id. ${externalUrlRules}`),
  label: qrLinkLabel.optional(),
}).refine((value) => (value.receptionist_id === undefined) !== (value.external_url === undefined), { message: "Send receptionist_id or external_url, one of them.", path: ["receptionist_id"] });

export const apiQrLinkUpdateSchema = z.strictObject({
  receptionist_id: id.optional().describe("Any receptionist that isn't archived, for a link to a receptionist's page. The code stays, so printed signs keep working."),
  external_url: externalUrl.optional().describe(`An external link's new web address. The code stays, so printed signs open the new address. ${externalUrlRules}`),
  label: qrLinkLabel.optional(),
  status: z.enum(entryLinkStatuses).optional().describe("paused opens the business page instead."),
}).refine((value) => value.receptionist_id === undefined || value.external_url === undefined, { message: "Send receptionist_id or external_url, not both.", path: ["external_url"] });

export type ApiQrLink = z.infer<typeof apiQrLinkSchema>;
export type ApiQrLinkDetail = z.infer<typeof apiQrLinkDetailSchema>;
export type ApiQrLinkCreate = z.infer<typeof apiQrLinkCreateSchema>;
export type ApiQrLinkUpdate = z.infer<typeof apiQrLinkUpdateSchema>;
