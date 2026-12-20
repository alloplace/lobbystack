import { demoSnapshot } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { localDateTime, standInScheduler } from "./scheduler";

// 2030-01-08 is a Tuesday and 2030-01-05 a Saturday. Toronto is 5 hours behind UTC in January.
const now = new Date("2030-01-03T12:00:00Z");
const day = { businessId: demoSnapshot.businessId, serviceName: "general checkup", date: "2030-01-08", timezone: "America/Toronto", hours: demoSnapshot.hours };
const tenAm = "2030-01-08T10:00:00.000-05:00";
const ana = { businessId: demoSnapshot.businessId, serviceName: "General Checkup", startsAt: tenAm, timezone: "America/Toronto", contactPhone: "+14165550134", channel: "sms" as const, contactName: "Ana Lopez" };

describe("the text eval's stand-in scheduler", () => {
  it("offers a weekday's half hours nearest the time asked for, and needs an email address, as Calendly does", async () => {
    const { hooks } = standInScheduler(demoSnapshot, "calendly", () => now);
    await expect(hooks.findOpenings({ ...day, preferredHour24: 10, preferredMinute: 0 })).resolves.toEqual({
      ok: true,
      serviceName: "General Checkup",
      date: "2030-01-08",
      timezone: "America/Toronto",
      openings: [
        { startsAt: "2030-01-08T14:30:00.000Z", displayTime: "Tuesday Jan 8, 9:30 AM" },
        { startsAt: "2030-01-08T15:00:00.000Z", displayTime: "Tuesday Jan 8, 10:00 AM" },
        { startsAt: "2030-01-08T15:30:00.000Z", displayTime: "Tuesday Jan 8, 10:30 AM" },
      ],
      bookedIn: "Calendly",
      needsEmail: true,
    });
    await expect(hooks.findOpenings(day)).resolves.toMatchObject({ openings: [{ displayTime: "Tuesday Jan 8, 9:00 AM" }, { displayTime: "Tuesday Jan 8, 9:30 AM" }, { displayTime: "Tuesday Jan 8, 10:00 AM" }] });
  });

  it("has no times on a weekend, none that have passed, and none for a service the business doesn't offer", async () => {
    const { hooks } = standInScheduler(demoSnapshot, "calcom", () => new Date("2030-01-08T15:10:00Z"));
    await expect(hooks.findOpenings({ ...day, date: "2030-01-05" })).resolves.toMatchObject({ openings: [], reason: "taken", bookedIn: "Cal.com" });
    await expect(hooks.findOpenings(day)).resolves.toMatchObject({ openings: [{ displayTime: "Tuesday Jan 8, 10:30 AM" }, { displayTime: "Tuesday Jan 8, 11:00 AM" }, { displayTime: "Tuesday Jan 8, 11:30 AM" }] });
    await expect(hooks.findOpenings({ ...day, serviceName: "Massage" })).resolves.toEqual({ ok: false, reason: "Service is not available." });
    await expect(hooks.checkOpening({ ...ana, startsAt: "2030-01-08T09:30:00.000-05:00" })).resolves.toEqual({ ok: true, serviceName: "General Checkup", available: false, reason: "taken" });
  });

  it("books a time once, only with a plain email address, in the scheduler's words", async () => {
    const { hooks, bookings } = standInScheduler(demoSnapshot, "calendly", () => now);
    await expect(hooks.checkOpening(ana)).resolves.toEqual({ ok: true, serviceName: "General Checkup", available: true });
    await expect(hooks.bookForCaller(ana)).resolves.toEqual({ ok: false, reason: "Calendly needs the caller's email address to book this service. Ask for it, spell it back to confirm it, then book again with contactEmail." });
    await expect(hooks.bookForCaller({ ...ana, contactEmail: "ana at example dot com" })).resolves.toEqual({ ok: false, reason: expect.stringContaining("That email address isn't complete") });
    expect(bookings).toEqual([]);

    await expect(hooks.bookForCaller({ ...ana, contactEmail: "ana.lopez@example.com" })).resolves.toEqual({ ok: true, appointmentId: "apt_eval_1", serviceName: "General Checkup", startsAt: tenAm, confirmation: "Calendly emails the confirmation and reminders. Don't offer or promise texts for this booking." });
    expect(bookings).toEqual([{ serviceName: "General Checkup", startsAt: tenAm, contactPhone: "+14165550134", contactName: "Ana Lopez", contactEmail: "ana.lopez@example.com" }]);

    // The texter's own booking, asked for again; and the time, gone for everyone else.
    await expect(hooks.findCallerBooking({ ...ana, serviceName: "general checkup" })).resolves.toEqual({ ok: true, appointmentId: "apt_eval_1", serviceName: "General Checkup", startsAt: tenAm, alreadyBooked: true });
    await expect(hooks.findCallerBooking({ ...ana, contactPhone: "+14165550199" })).resolves.toBeUndefined();
    await expect(hooks.checkOpening(ana)).resolves.toMatchObject({ available: false, reason: "taken" });
    await expect(hooks.bookForCaller({ ...ana, contactPhone: "+14165550199", contactEmail: "sam@example.com" })).resolves.toEqual({ ok: false, reason: "That time is no longer available.", unavailableReason: "taken" });
    await expect(hooks.findOpenings({ ...day, preferredHour24: 10 })).resolves.toMatchObject({ openings: [{ displayTime: "Tuesday Jan 8, 9:00 AM" }, { displayTime: "Tuesday Jan 8, 9:30 AM" }, { displayTime: "Tuesday Jan 8, 10:30 AM" }] });
    // A text conversation has no call.
    await expect(hooks.findCallBooking({ businessId: demoSnapshot.businessId, callId: "call_1", serviceName: "General Checkup", startsAt: tenAm })).resolves.toBeUndefined();
  });

  it("books in the business's own calendar without an email address, saying nothing of a scheduler or of its emails", async () => {
    const { hooks, bookings } = standInScheduler(demoSnapshot, "calendar", () => now);
    await expect(hooks.findOpenings({ ...day, preferredHour24: 10, preferredMinute: 0 })).resolves.toEqual({
      ok: true,
      serviceName: "General Checkup",
      date: "2030-01-08",
      timezone: "America/Toronto",
      openings: [
        { startsAt: "2030-01-08T14:30:00.000Z", displayTime: "Tuesday Jan 8, 9:30 AM" },
        { startsAt: "2030-01-08T15:00:00.000Z", displayTime: "Tuesday Jan 8, 10:00 AM" },
        { startsAt: "2030-01-08T15:30:00.000Z", displayTime: "Tuesday Jan 8, 10:30 AM" },
      ],
    });
    await expect(hooks.bookForCaller(ana)).resolves.toEqual({ ok: true, appointmentId: "apt_eval_1", serviceName: "General Checkup", startsAt: tenAm });
    expect(bookings).toEqual([{ serviceName: "General Checkup", startsAt: tenAm, contactPhone: "+14165550134", contactName: "Ana Lopez" }]);
    await expect(hooks.bookForCaller({ ...ana, contactPhone: "+14165550199" })).resolves.toEqual({ ok: false, reason: "That time is no longer available.", unavailableReason: "taken" });
  });

  it("reads a moment's date and time in the business's timezone", () => {
    expect(localDateTime("2030-01-08T15:00:00.000Z", "America/Toronto")).toEqual({ date: "2030-01-08", time: "10:00" });
    expect(localDateTime("2030-01-08T03:30:00.000Z", "America/Toronto")).toEqual({ date: "2030-01-07", time: "22:30" });
    expect(localDateTime("2030-01-08T05:00:00.000Z", "America/Toronto")).toEqual({ date: "2030-01-08", time: "00:00" });
  });
});
