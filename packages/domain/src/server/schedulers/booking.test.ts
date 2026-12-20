import { afterEach, describe, expect, it, vi } from "vitest";
import { SchedulerError } from "@lobbystack/providers/schedulers/types";

const mocks = vi.hoisted(() => ({ listOpenTimes: vi.fn() }));
// The scheduler answers through the mock; tokens and the database aren't part of what's tested here.
vi.mock("./access", async (original) => ({
  ...await original<typeof import("./access")>(),
  withSchedulerToken: async (_context: unknown, _target: unknown, call: (client: unknown, accessToken: string) => Promise<unknown>) => await call({ listOpenTimes: mocks.listOpenTimes }, "access"),
}));

import { BookingUnavailableError } from "../../availability";
import type { SchedulerRoute } from "./access";
import { clearSchedulerOpenTimesCache, forgetSchedulerOpenTimes, isPlainEmailAddress, schedulerOpenTimes } from "./booking";

const route = (connectionId = "connection-1"): SchedulerRoute => ({
  provider: "calcom", connectionId, connectionStatus: "connected", accountId: "account-1", organizationId: null, placeholderStaffId: "stand-in",
  serviceId: "service-1", serviceName: "Consultation", eventTypeId: "event-1", durationMinutes: 30, needsEmail: false, bookingUrl: null, details: {},
});
const day = { businessId: "business-1", startsAt: "2099-01-05T05:00:00.000Z", endsAt: "2099-01-06T05:00:00.000Z" };
const open = ["2099-01-05T15:00:00.000Z", "2099-01-05T16:00:00.000Z"];

afterEach(() => {
  clearSchedulerOpenTimesCache();
  mocks.listOpenTimes.mockReset();
});

describe("a scheduler's open times", () => {
  it("tells every caller sharing a failed read that the scheduler can't take bookings, then asks again", async () => {
    let fail!: (error: Error) => void;
    mocks.listOpenTimes.mockImplementationOnce(async () => await new Promise((_resolve, reject) => { fail = reject; })).mockResolvedValueOnce(open);
    const first = schedulerOpenTimes({ db: {} as never }, route(), day);
    const second = schedulerOpenTimes({ db: {} as never }, route(), day);
    await vi.waitFor(() => expect(fail).toBeTypeOf("function"));
    fail(new SchedulerError("unavailable", "Cal.com didn't answer."));
    const results = await Promise.allSettled([first, second]);
    for (const result of results) {
      expect(result.status).toBe("rejected");
      expect((result as PromiseRejectedResult).reason).toBeInstanceOf(BookingUnavailableError);
      expect((result as PromiseRejectedResult).reason).toMatchObject({ reason: "scheduler_unavailable" });
    }
    expect(mocks.listOpenTimes).toHaveBeenCalledOnce();
    await expect(schedulerOpenTimes({ db: {} as never }, route(), day)).resolves.toEqual(open);
    expect(mocks.listOpenTimes).toHaveBeenCalledTimes(2);
  });

  it("forgets one connection's times when LobbyStack changes a booking there, and keeps the others'", async () => {
    mocks.listOpenTimes.mockResolvedValue(open);
    await schedulerOpenTimes({ db: {} as never }, route("connection-1"), day);
    await schedulerOpenTimes({ db: {} as never }, route("connection-2"), day);
    await schedulerOpenTimes({ db: {} as never }, route("connection-1"), day);
    expect(mocks.listOpenTimes).toHaveBeenCalledTimes(2);
    forgetSchedulerOpenTimes("connection-1");
    await schedulerOpenTimes({ db: {} as never }, route("connection-1"), day);
    await schedulerOpenTimes({ db: {} as never }, route("connection-2"), day);
    expect(mocks.listOpenTimes).toHaveBeenCalledTimes(3);
  });

  it("asks afresh, naming the booking, for the times a move could take", async () => {
    mocks.listOpenTimes.mockResolvedValue(open);
    await schedulerOpenTimes({ db: {} as never }, route(), day);
    await schedulerOpenTimes({ db: {} as never }, route(), { ...day, rescheduleBookingId: "booking-1" });
    await schedulerOpenTimes({ db: {} as never }, route(), { ...day, rescheduleBookingId: "booking-1" });
    expect(mocks.listOpenTimes).toHaveBeenCalledTimes(3);
    expect(mocks.listOpenTimes).toHaveBeenLastCalledWith(expect.objectContaining({ eventTypeId: "event-1", rescheduleBookingId: "booking-1" }));
  });
});

describe("an email address a scheduler can book with", () => {
  it("takes a plain address and refuses what speech or a typo makes of one", () => {
    expect(isPlainEmailAddress("ana.lopez@example.com")).toBe(true);
    for (const wrong of ["ana at example dot com", "ana@example", "ana@", "@example.com", "ana lopez@example.com"]) expect(isPlainEmailAddress(wrong)).toBe(false);
  });
});
