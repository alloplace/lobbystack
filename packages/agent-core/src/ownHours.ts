import type { BusinessContextSnapshot } from "@lobbystack/shared";

import { weeklyHours } from "./businessFacts";

// A receptionist with opening hours of its own, such as a store open on
// Saturdays that the office isn't (receptionist_hours). Its view's `hours` are
// its own, marked `ownHours` (domain's snapshotForReceptionist), while the
// business's hours still reach its prompts in the managed starter FAQ "When is
// <business> open?", the business summary or a knowledge passage. Like the
// Location line (location.ts), its own hours win, and the prompts say so.

type HoursView = Pick<BusinessContextSnapshot, "hours" | "ownHours" | "timezone">;

/** Whether the view's hours are the receptionist's own: marked so, with at least one window. */
export function hasOwnHours(snapshot: HoursView): boolean {
  return snapshot.ownHours === true && snapshot.hours.length > 0;
}

/**
 * The chat and call backend prompts' Opening hours, only for a receptionist
 * with hours of its own: they otherwise read hours with getBusinessHours, but
 * an FAQ with the business's hours sits in their facts. GPT-Live's facts
 * always give the view's hours.
 */
export function ownHoursFacts(snapshot: HoursView): string[] {
  return hasOwnHours(snapshot) ? [`Opening hours (${snapshot.timezone}):\n${weeklyHours(snapshot).join("\n")}`] : [];
}

/**
 * The precedence rule for a receptionist's own opening hours, beside the
 * location's: its weekly hours win over the business's weekly hours, while a
 * note about a holiday that names it still holds. Empty for the business's hours.
 */
export function ownHoursRule(snapshot: HoursView): string {
  return hasOwnHours(snapshot)
    ? "Your opening hours: the Opening hours in the business facts below are your own weekly hours, not the business's. When someone asks when you're open, or whether you're open on a day, answer by them. When the business summary, an FAQ, a text entry or a knowledge passage gives other weekly opening hours, those are the business's, not yours: never give them as yours. A note about a holiday or another special day that names you or your location still applies to you."
    : "";
}
