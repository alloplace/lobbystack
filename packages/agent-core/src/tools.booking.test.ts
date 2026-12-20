import { demoSnapshot, type BusinessContextSnapshot } from "@lobbystack/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lobbystack/domain", async () => ({
  countKnowledgeTokens: (await import("../../domain/src/knowledgeRanking")).countKnowledgeTokens,
  knowledgeToolResult: (await import("../../domain/src/receptionistKnowledge")).knowledgeToolResult,
  matchKnowledgeSnippets: (await import("../../domain/src/receptionistKnowledge")).matchKnowledgeSnippets,
  checkOpening: vi.fn(),
  findCallerBooking: vi.fn(async () => undefined),
  findCallBooking: vi.fn(async () => undefined),
  bookForCaller: vi.fn(async () => ({ ok: true })),
  findOpenings: vi.fn(),
  getSmsConsentOnFile: vi.fn(async () => "not_asked"),
  rescheduleForCaller: vi.fn(),
}));

import { bookForCaller, checkOpening, findCallerBooking, findOpenings, rescheduleForCaller } from "@lobbystack/domain";
import { createReceptionistTools, UNAVAILABLE_TOOL_MESSAGES, type BookingHooks } from "./tools";

type Execute = (input: object, options: object) => Promise<Record<string, unknown>>;

function tools(snapshot: Partial<BusinessContextSnapshot> = {}) {
  const set = createReceptionistTools({ domain: { db: {} as never }, channel: "voice", callerPhone: "+14165550100", snapshot: { ...demoSnapshot, timezone: "America/Toronto", appointmentChangePolicy: { enabled: true, allowCancel: true, allowReschedule: true, verificationMode: "phone_match_and_facts" }, ...snapshot } });
  const run = (name: string, input: object) => (set[name]!.execute! as Execute)(input, { toolCallId: "1", messages: [] });
  return { set, run };
}

const booking = { serviceName: "General Checkup", startsAt: "2026-10-06T10:00", contactName: "Milan" };

// The fixtures use early October 2026: keep those times in the future.
vi.setSystemTime(new Date("2026-10-01T12:00:00Z"));
beforeEach(() => { vi.clearAllMocks(); });

describe("bookAppointment refusals", () => {
  it.each([
    ["no_hours", "the business hasn't set its opening hours"],
    ["closed_day", "closed that day"],
    ["outside_hours", "outside the business's opening hours"],
    ["closure", "planned closure"],
    ["no_staff", "No staff member takes bookings"],
    ["calendar_not_synced", "calendar hasn't synced"],
    ["taken", "already booked"],
  ])("tells the agent the real reason for %s", async (reason, text) => {
    vi.mocked(checkOpening).mockResolvedValueOnce({ ok: true, serviceName: "General Checkup", available: false, reason } as never);
    const result = await tools().run("bookAppointment", booking);
    expect(result).toEqual({ ok: false, reason: expect.stringContaining(text) });
    expect(bookForCaller).not.toHaveBeenCalled();
  });

  // A receptionist with hours of its own books by them, so a day or a time outside them is its own, not the business's.
  it.each([
    ["closed_day", "You're closed that day. Offer a day you're open; getBusinessHours lists your opening hours."],
    ["outside_hours", "That time is outside your opening hours. Offer a time inside them; getBusinessHours lists your opening hours."],
  ])("words %s by a receptionist's own hours when it has them", async (reason, message) => {
    const own = { ownHours: true, hours: [{ dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 }] };
    vi.mocked(checkOpening).mockResolvedValueOnce({ ok: true, serviceName: "General Checkup", available: false, reason } as never);
    await expect(tools(own).run("bookAppointment", booking)).resolves.toEqual({ ok: false, reason: message });
    vi.mocked(rescheduleForCaller).mockResolvedValueOnce({ ok: false, reason: "Refused.", unavailableReason: reason } as never);
    await expect(tools(own).run("rescheduleAppointment", { appointmentId: "apt_1", verificationId: "ver_1", startsAt: "2026-10-06T22:00:00.000Z", finalConfirmation: true })).resolves.toEqual({ ok: false, reason: message });
    vi.mocked(findOpenings).mockResolvedValueOnce({ ok: true, serviceName: "General Checkup", date: "2026-10-06", timezone: "America/Toronto", openings: [], reason } as never);
    await expect(tools(own).run("findAvailability", { serviceName: "General Checkup", date: "2026-10-06" })).resolves.toMatchObject({
      reason: reason === "outside_hours" ? "The service doesn't fit inside your opening hours that day. Offer another day." : message,
    });
  });

  it("calls a time taken only when it is", () => {
    for (const [reason, message] of Object.entries(UNAVAILABLE_TOOL_MESSAGES)) {
      if (reason !== "taken") expect(message).not.toMatch(/already booked/);
    }
  });

  it("offers to take a message when the business has no opening hours", () => {
    expect(UNAVAILABLE_TOOL_MESSAGES.no_hours).toContain("can't be booked automatically yet");
    expect(UNAVAILABLE_TOOL_MESSAGES.no_hours).toContain("take a message");
    expect(UNAVAILABLE_TOOL_MESSAGES.no_hours).toContain("Don't offer times");
  });

  it("reports the reason when the booking itself is refused after the check", async () => {
    vi.mocked(checkOpening).mockResolvedValueOnce({ ok: true, serviceName: "General Checkup", available: true } as never);
    vi.mocked(bookForCaller).mockResolvedValueOnce({ ok: false, reason: "That time is no longer available.", unavailableReason: "taken" } as never);
    await expect(tools().run("bookAppointment", booking)).resolves.toEqual({ ok: false, reason: UNAVAILABLE_TOOL_MESSAGES.taken });
  });

  it("refuses a time that has already passed", async () => {
    await expect(tools().run("bookAppointment", { ...booking, startsAt: "2026-09-30T10:00" })).resolves.toEqual({ ok: false, reason: expect.stringContaining("already passed") });
    expect(checkOpening).not.toHaveBeenCalled();
    expect(bookForCaller).not.toHaveBeenCalled();
  });

  it("doesn't call an unknown service a taken time", async () => {
    vi.mocked(checkOpening).mockResolvedValueOnce({ ok: false, reason: "Service is not available." } as never);
    const result = await tools().run("bookAppointment", booking);
    expect(result.reason).toContain("Service is not available.");
    expect(result.reason).not.toContain("no longer available");
  });
});

describe("findAvailability", () => {
  it("says the business can't take bookings yet when it has no opening hours", async () => {
    vi.mocked(findOpenings).mockResolvedValueOnce({ ok: true, serviceName: "General Checkup", date: "2026-10-06", timezone: "America/Toronto", openings: [], reason: "no_hours" } as never);
    const result = await tools({ hours: [] }).run("findAvailability", { serviceName: "General Checkup", date: "2026-10-06" });
    expect(result).toMatchObject({ openings: [], reason: UNAVAILABLE_TOOL_MESSAGES.no_hours });
    expect(vi.mocked(findOpenings).mock.lastCall?.[1]).toMatchObject({ hours: [] });
  });

  it("says a day is fully booked only when every time is taken", async () => {
    vi.mocked(findOpenings).mockResolvedValueOnce({ ok: true, serviceName: "General Checkup", date: "2026-10-06", timezone: "America/Toronto", openings: [], reason: "taken" } as never);
    await expect(tools().run("findAvailability", { serviceName: "General Checkup", date: "2026-10-06" })).resolves.toMatchObject({ reason: "No times are free that day. Offer another day." });
  });

  it("passes openings through unchanged, with the caller's answer about texts on a phone call", async () => {
    const found = { ok: true, serviceName: "General Checkup", date: "2026-10-06", timezone: "America/Toronto", openings: [{ startsAt: "2026-10-06T14:00:00.000Z", displayTime: "Tuesday Oct 6, 10:00 AM" }] };
    vi.mocked(findOpenings).mockResolvedValueOnce(found as never);
    await expect(tools().run("findAvailability", { serviceName: "General Checkup", date: "2026-10-06" })).resolves.toEqual({ ...found, smsConsentOnFile: "not_asked" });
  });
});

describe("rescheduleAppointment", () => {
  it("says why the new time can't be booked", async () => {
    vi.mocked(rescheduleForCaller).mockResolvedValueOnce({ ok: false, reason: "That time is outside the business's opening hours.", unavailableReason: "outside_hours" } as never);
    await expect(tools().run("rescheduleAppointment", { appointmentId: "apt_1", verificationId: "ver_1", startsAt: "2026-10-06T22:00:00.000Z", finalConfirmation: true }))
      .resolves.toEqual({ ok: false, reason: UNAVAILABLE_TOOL_MESSAGES.outside_hours });
  });

  it("reads a time without an offset in the business's timezone", async () => {
    vi.mocked(rescheduleForCaller).mockResolvedValueOnce({ ok: true } as never);
    await tools().run("rescheduleAppointment", { appointmentId: "apt_1", verificationId: "ver_1", startsAt: "2026-10-06T10:00", finalConfirmation: true });
    expect(vi.mocked(rescheduleForCaller).mock.lastCall?.[1]).toMatchObject({ startsAt: "2026-10-06T10:00:00.000-04:00" });
  });

  it("refuses a time that has already passed, keeping the verification", async () => {
    await expect(tools().run("rescheduleAppointment", { appointmentId: "apt_1", verificationId: "ver_1", startsAt: "2026-09-30T10:00", finalConfirmation: true }))
      .resolves.toEqual({ ok: false, reason: expect.stringContaining("already passed") });
    expect(rescheduleForCaller).not.toHaveBeenCalled();
  });
});

describe("a receptionist with opening hours of its own", () => {
  const storeHours = [{ dayOfWeek: 6, openMinutes: 600, closeMinutes: 840 }];
  const store = { receptionist: { id: "00000000-0000-4000-8000-0000000000f2", name: "Gastown store", description: "", isDefault: false }, hours: storeHours };

  // The view's hours pick the times to offer; the backend checks each against the hours of the receptionist it names.
  it("finds, checks, books and moves times as the receptionist answering, so the backend reads its own hours", async () => {
    vi.mocked(findOpenings).mockResolvedValueOnce({ ok: true, serviceName: "General Checkup", date: "2026-10-10", timezone: "America/Toronto", openings: [], reason: "taken" } as never);
    vi.mocked(checkOpening).mockResolvedValueOnce({ ok: true, serviceName: "General Checkup", available: true } as never);
    vi.mocked(rescheduleForCaller).mockResolvedValueOnce({ ok: true } as never);
    const { run } = tools(store);
    await run("findAvailability", { serviceName: "General Checkup", date: "2026-10-10" });
    await run("bookAppointment", { ...booking, startsAt: "2026-10-10T11:00" });
    await run("rescheduleAppointment", { appointmentId: "apt_1", verificationId: "ver_1", startsAt: "2026-10-10T12:00", finalConfirmation: true });
    const receptionistId = store.receptionist.id;
    expect(vi.mocked(findOpenings).mock.lastCall?.[1]).toMatchObject({ hours: storeHours, receptionistId });
    expect(vi.mocked(checkOpening).mock.lastCall?.[1]).toMatchObject({ receptionistId });
    expect(vi.mocked(bookForCaller).mock.lastCall?.[1]).toMatchObject({ receptionistId });
    expect(vi.mocked(rescheduleForCaller).mock.lastCall?.[1]).toMatchObject({ receptionistId });
  });

  it("names no receptionist on a snapshot from before receptionists, whose hours are the business's", async () => {
    vi.mocked(checkOpening).mockResolvedValueOnce({ ok: true, serviceName: "General Checkup", available: true } as never);
    await tools().run("bookAppointment", booking);
    expect(vi.mocked(checkOpening).mock.lastCall?.[1]).not.toHaveProperty("receptionistId");
    expect(vi.mocked(bookForCaller).mock.lastCall?.[1]).not.toHaveProperty("receptionistId");
  });
});

// A stand-in finds openings and books instead of the database, as the text
// eval's scheduler does (scripts/text/scheduler.ts).
describe("booking hooks", () => {
  const startsAt = "2026-10-06T10:00:00.000-04:00";
  const found = { ok: true as const, serviceName: "General Checkup", date: "2026-10-06", timezone: "America/Toronto", openings: [{ startsAt: "2026-10-06T14:00:00.000Z", displayTime: "Tuesday Oct 6, 10:00 AM" }], bookedIn: "Calendly", needsEmail: true as const };
  const booked = { ok: true as const, appointmentId: "apt_1", serviceName: "General Checkup", startsAt, confirmation: "Calendly emails the confirmation and reminders. Don't offer or promise texts for this booking." };

  function hooked() {
    const hooks = {
      findOpenings: vi.fn<BookingHooks["findOpenings"]>(async () => found),
      findCallerBooking: vi.fn<BookingHooks["findCallerBooking"]>(async () => undefined),
      findCallBooking: vi.fn<BookingHooks["findCallBooking"]>(async () => undefined),
      checkOpening: vi.fn<BookingHooks["checkOpening"]>(async () => ({ ok: true as const, serviceName: "General Checkup", available: true as const })),
      bookForCaller: vi.fn<BookingHooks["bookForCaller"]>(async () => booked),
    };
    const set = createReceptionistTools({ domain: { db: {} as never }, channel: "sms", callerPhone: "+14165550134", snapshot: demoSnapshot, booking: hooks });
    const run = (name: string, input: object) => (set[name]!.execute! as Execute)(input, { toolCallId: "1", messages: [] });
    return { hooks, run };
  }

  it("finds openings, checks and books with the hooks, never the database", async () => {
    const { hooks, run } = hooked();
    await expect(run("findAvailability", { serviceName: "General Checkup", date: "2026-10-06", preferredTime: "10:00" }))
      .resolves.toMatchObject({ openings: found.openings, email: expect.stringContaining("Calendly needs the caller's email address") });
    expect(hooks.findOpenings).toHaveBeenCalledWith({ businessId: demoSnapshot.businessId, serviceName: "General Checkup", date: "2026-10-06", timezone: "America/Toronto", hours: demoSnapshot.hours, preferredHour24: 10, preferredMinute: 0 });

    await expect(run("bookAppointment", { ...booking, contactEmail: " ana@example.com " })).resolves.toEqual(booked);
    expect(hooks.findCallerBooking).toHaveBeenCalledWith({ businessId: demoSnapshot.businessId, serviceName: "General Checkup", startsAt, contactPhone: "+14165550134" });
    expect(hooks.checkOpening).toHaveBeenCalledWith({ businessId: demoSnapshot.businessId, serviceName: "General Checkup", startsAt, timezone: "America/Toronto" });
    expect(hooks.bookForCaller).toHaveBeenCalledWith({ businessId: demoSnapshot.businessId, serviceName: "General Checkup", startsAt, timezone: "America/Toronto", contactPhone: "+14165550134", channel: "sms", contactName: "Milan", contactEmail: "ana@example.com" });
    for (const database of [findOpenings, findCallerBooking, checkOpening, bookForCaller]) expect(database).not.toHaveBeenCalled();
  });

  it("reports a booking the hooks already hold instead of booking it again", async () => {
    const { hooks, run } = hooked();
    hooks.findCallerBooking.mockResolvedValueOnce({ ok: true, appointmentId: "apt_1", serviceName: "General Checkup", startsAt, alreadyBooked: true });
    await expect(run("bookAppointment", booking)).resolves.toMatchObject({ appointmentId: "apt_1", alreadyBooked: true });
    expect(hooks.checkOpening).not.toHaveBeenCalled();
    expect(hooks.bookForCaller).not.toHaveBeenCalled();
  });

  it("says why the hooks can't book a time, as it says the database's reasons", async () => {
    const { hooks, run } = hooked();
    hooks.checkOpening.mockResolvedValueOnce({ ok: true, serviceName: "General Checkup", available: false, reason: "taken" });
    await expect(run("bookAppointment", booking)).resolves.toEqual({ ok: false, reason: UNAVAILABLE_TOOL_MESSAGES.taken });
    expect(hooks.bookForCaller).not.toHaveBeenCalled();
  });
});
