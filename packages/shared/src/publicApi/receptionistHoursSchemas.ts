import { z } from "zod";

import { apiHoursWindowSchema } from "./schemas";

// A receptionist's own opening hours in the v1 API
// (docs/features/receptionists.md#give-a-receptionist-its-own-opening-hours):
// GET /receptionists shows each receptionist's, and GET, PATCH and DELETE
// /receptionists/{receptionist_id}/hours read, replace and remove them. They
// take the business's format (GET /business): windows by day, in the
// business's time zone.

/** Four windows a day, every day. */
export const MAX_RECEPTIONIST_HOURS_WINDOWS = 28;

export const apiReceptionistHoursSchema = z.object({
  own: z.boolean().describe("true: it keeps opening hours of its own. false: it keeps the business's (GET /business), as the default receptionist always does."),
  hours: z.array(apiHoursWindowSchema).describe("The week it answers by, in the business's time zone: its own, or the business's. Days not listed are closed."),
}).describe("The opening hours a receptionist's calls and chats give, its page shows and bookings from its calls and chats must fit. Closures are the business's and apply to every receptionist.");

export const apiReceptionistHoursUpdateSchema = z.strictObject({
  hours: z.array(apiHoursWindowSchema).min(1).max(MAX_RECEPTIONIST_HOURS_WINDOWS).describe("Replaces its whole week. Omit a day to close it. Send two windows for a day with a break. Windows on the same day can't overlap, and a day has at most four. To give it the business's hours again, DELETE them."),
}).describe("A receptionist's own week, such as a store open on Saturdays when the office isn't. The default receptionist keeps the business's hours, so it can't have its own.");

export type ApiReceptionistHours = z.infer<typeof apiReceptionistHoursSchema>;
export type ApiReceptionistHoursUpdate = z.infer<typeof apiReceptionistHoursUpdateSchema>;
