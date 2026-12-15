import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ transaction: vi.fn(), token: vi.fn(), update: vi.fn(), updateTx: vi.fn(), mark: vi.fn(), busy: vi.fn(), backfill: vi.fn(), record: vi.fn(), scheduler: vi.fn(), repair: vi.fn() }));
vi.mock("@lobbystack/db", async (original) => ({ ...await original<typeof import("@lobbystack/db")>(), withBusinessTransaction: mocks.transaction }));
vi.mock("@lobbystack/domain", () => ({ CALENDAR_SYNC_HORIZON_MS: 90 * 86400_000, resolveCalendarAccessToken: mocks.token, updateAppointmentSyncState: mocks.update, updateAppointmentSyncStateInTransaction: mocks.updateTx, markCalendarConnectionSync: mocks.mark, queueUnsyncedAppointmentSyncs: mocks.backfill, upsertBusyBlocks: mocks.busy, recordProductEvent: mocks.record, syncSchedulerAppointment: mocks.scheduler, repairSchedulerConnections: mocks.repair }));
import { calendarConnections } from "@lobbystack/db";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { reconcileBusinessCalendar, syncAppointmentCalendar } from "./calendarJobs";

type Chain = Promise<unknown[]> & { from: () => Chain; innerJoin: (...args: unknown[]) => Chain; leftJoin: () => Chain; where: () => Chain; orderBy: () => Chain; limit: () => Chain };
let batches: unknown[][];
// The tables each query joins, with their conditions, for the checks on which connection takes an appointment.
let joins: unknown[][];
const execute = vi.fn();
function query() {
  const chain = Promise.resolve(batches.shift() ?? []) as Chain;
  for (const method of ["from", "leftJoin", "where", "orderBy", "limit"] as const) chain[method] = () => chain;
  chain.innerJoin = (...args: unknown[]) => { joins.push(args); return chain; };
  return chain;
}
const provider = { getBusyBlocks: vi.fn(), upsertEvent: vi.fn(), deleteEvent: vi.fn(), refreshAccessToken: vi.fn() };
const dependencies = { domain: { db: {} as never }, calendar: { google: provider } };
const appointment = { id: "appointment", status: "confirmed", startsAt: new Date("2026-09-14T10:00:00Z"), endsAt: new Date("2026-09-14T10:30:00Z"), externalEventId: "event", serviceName: "Service", contactName: null, connectionId: "connection", calendarId: "selected", connectionStatus: "connected", provider: "google" };

beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("ENCRYPTION_KEY", "fixture-key");
  batches = [[appointment], [appointment]];
  joins = [];
  mocks.transaction.mockImplementation(async (_db, _scope, callback) => callback({ select: query, execute }));
  mocks.token.mockResolvedValue("access");
  provider.upsertEvent.mockResolvedValue({ externalEventId: "event" });
  provider.deleteEvent.mockResolvedValue(undefined);
  provider.getBusyBlocks.mockResolvedValue([]);
  // Appointments here are LobbyStack's own, not copies of a scheduler's bookings.
  mocks.scheduler.mockResolvedValue(undefined);
  mocks.repair.mockResolvedValue(0);
});
afterEach(() => vi.unstubAllEnvs());

it("leaves a copy of a scheduler's booking to the scheduler and never writes it to the mirrored calendar", async () => {
  mocks.scheduler.mockResolvedValueOnce({ status: "completed", entityId: "appointment" });
  const payload = { appointmentId: "appointment", action: "follow" };
  await expect(syncAppointmentCalendar(dependencies, { businessId: "business", appointmentId: "appointment", payload })).resolves.toEqual({ status: "completed", entityId: "appointment" });
  expect(mocks.scheduler).toHaveBeenCalledWith(dependencies.domain, { businessId: "business", appointmentId: "appointment", payload });
  expect(provider.upsertEvent).not.toHaveBeenCalled();
  expect(provider.deleteEvent).not.toHaveBeenCalled();
  expect(mocks.transaction).not.toHaveBeenCalled();
});

it("follows a scheduler's bookings even where no mirrored calendar provider is configured", async () => {
  mocks.scheduler.mockResolvedValueOnce({ status: "skipped", entityId: "appointment" });
  await expect(syncAppointmentCalendar({ domain: dependencies.domain }, { businessId: "business", appointmentId: "appointment" })).resolves.toEqual({ status: "skipped", entityId: "appointment" });
  expect(mocks.scheduler).toHaveBeenCalledOnce();
});

it("checks the business's schedulers on every reconcile, with or without mirrored calendars", async () => {
  mocks.repair.mockResolvedValueOnce(3);
  await expect(reconcileBusinessCalendar({ domain: dependencies.domain }, "business")).resolves.toEqual({ status: "completed", entityId: "business" });
  expect(mocks.repair).toHaveBeenCalledWith(dependencies.domain, { businessId: "business" });
  await expect(reconcileBusinessCalendar({ domain: dependencies.domain }, "business")).resolves.toEqual({ status: "skipped", entityId: "business" });
});

it("syncs the calendars' busy times when the schedulers' repair fails, and fails the job after them", async () => {
  batches = [[{ id: "first", calendarId: "one", staffId: null, status: "connected", provider: "google", timezone: "America/Toronto" }]];
  mocks.repair.mockRejectedValueOnce(new Error("The scheduler repair failed."));
  await expect(reconcileBusinessCalendar(dependencies, "business")).rejects.toThrow("The scheduler repair failed.");
  expect(mocks.busy).toHaveBeenCalledWith(dependencies.domain, expect.objectContaining({ connectionId: "first", calendarId: "one", markSynced: true }));
  expect(mocks.backfill).toHaveBeenCalledWith(dependencies.domain, { businessId: "business", connectionId: "first" });
  // Without mirrored calendars, the repair's error is the job's.
  mocks.repair.mockRejectedValueOnce(new Error("The scheduler repair failed."));
  await expect(reconcileBusinessCalendar({ domain: dependencies.domain }, "business")).rejects.toThrow("The scheduler repair failed.");
});

it("rereads durable cancellation state and deletes instead of rewriting the event", async () => {
  batches = [[appointment], [{ ...appointment, status: "canceled" }]];
  await expect(syncAppointmentCalendar(dependencies, { businessId: "business", appointmentId: "appointment" })).resolves.toMatchObject({ status: "completed" });
  expect(provider.deleteEvent).toHaveBeenCalledWith({ accessToken: "access", calendarId: "selected", eventId: "event" });
  expect(provider.upsertEvent).not.toHaveBeenCalled();
  expect(execute).toHaveBeenCalledOnce();
  expect(mocks.updateTx).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ state: "synced" }));
});

it("gives an appointment only to a connection with a calendar picked, so one waiting for its pick never takes it", async () => {
  await syncAppointmentCalendar(dependencies, { businessId: "business", appointmentId: "appointment" });
  const join = joins.find(([table]) => table === calendarConnections);
  expect(join).toBeDefined();
  expect(new PgDialect().sqlToQuery(join![1] as SQL).sql).toContain('"calendar_connections"."selected_calendar_id" is not null');
});

it("uses deterministic event identity for creates and reschedules", async () => {
  batches = [[{ ...appointment, externalEventId: null }], [{ ...appointment, externalEventId: null }]];
  await syncAppointmentCalendar(dependencies, { businessId: "business", appointmentId: "appointment" });
  expect(provider.upsertEvent).toHaveBeenCalledWith(expect.objectContaining({ clientEventId: expect.stringMatching(/^a[a-f0-9]{31}$/), calendarId: "selected" }));
});

it("preserves busy data on one calendar failure and still reconciles other connections", async () => {
  batches = [[{ id: "first", calendarId: "one", staffId: null, status: "connected", provider: "google", timezone: "America/Toronto" }, { id: "second", calendarId: "two", staffId: "staff", status: "connected", provider: "google", timezone: "America/Toronto" }]];
  provider.getBusyBlocks.mockRejectedValueOnce(new Error("permission denied")).mockResolvedValueOnce([]);
  await expect(reconcileBusinessCalendar(dependencies, "business")).rejects.toThrow("1 connection");
  expect(mocks.busy).toHaveBeenCalledOnce();
  expect(mocks.busy).toHaveBeenCalledWith(dependencies.domain, expect.objectContaining({ connectionId: "second", calendarId: "two", markSynced: true }));
  expect(mocks.mark).toHaveBeenCalledWith(dependencies.domain, expect.objectContaining({ connectionId: "first", error: "permission denied" }));
});

it("queues missed bookings only for connections that synced", async () => {
  batches = [[{ id: "first", calendarId: "one", staffId: null, status: "connected", provider: "google", timezone: "America/Toronto" }, { id: "second", calendarId: "two", staffId: "staff", status: "connected", provider: "google", timezone: "America/Toronto" }, { id: "unselected", calendarId: null, staffId: null, status: "connected", provider: "google", timezone: "America/Toronto" }]];
  provider.getBusyBlocks.mockRejectedValueOnce(new Error("permission denied")).mockResolvedValueOnce([]);
  await expect(reconcileBusinessCalendar(dependencies, "business")).rejects.toThrow("1 connection");
  expect(mocks.backfill).toHaveBeenCalledOnce();
  expect(mocks.backfill).toHaveBeenCalledWith(dependencies.domain, { businessId: "business", connectionId: "second" });
  expect(mocks.backfill.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.busy.mock.invocationCallOrder[0]!);
});

it("records integration.calendar_sync_failed with the appointment and provider", async () => {
  provider.upsertEvent.mockRejectedValue(new Error("permission denied"));

  await expect(syncAppointmentCalendar(dependencies, { businessId: "business", appointmentId: "appointment" })).rejects.toThrow("permission denied");

  expect(mocks.update).toHaveBeenCalledWith(dependencies.domain, expect.objectContaining({ appointmentId: "appointment", state: "failed" }));
  expect(mocks.record).toHaveBeenCalledWith(dependencies.domain, expect.objectContaining({
    name: "integration.calendar_sync_failed",
    businessId: "business",
    properties: { appointmentId: "appointment", provider: "google" },
  }));
  // One failed event write must not mark the whole connection stale and block every booking.
  expect(mocks.mark).not.toHaveBeenCalled();
});

it("marks the connection when its credentials cannot be resolved", async () => {
  mocks.token.mockRejectedValue(new Error("Google Calendar authorization requires reconnection."));

  await expect(syncAppointmentCalendar(dependencies, { businessId: "business", appointmentId: "appointment" })).rejects.toThrow("requires reconnection");

  expect(provider.upsertEvent).not.toHaveBeenCalled();
  expect(mocks.update).toHaveBeenCalledWith(dependencies.domain, expect.objectContaining({ appointmentId: "appointment", state: "failed" }));
  expect(mocks.mark).toHaveBeenCalledWith(dependencies.domain, { businessId: "business", connectionId: "connection", error: "Google Calendar authorization requires reconnection." });
});

it("does not record a sync failure when the calendar selection changed mid-sync", async () => {
  batches = [[appointment], [{ ...appointment, connectionId: "other" }]];

  await expect(syncAppointmentCalendar(dependencies, { businessId: "business", appointmentId: "appointment" })).rejects.toThrow("Calendar selection changed during synchronization.");

  expect(mocks.mark).not.toHaveBeenCalled();
  expect(mocks.record).not.toHaveBeenCalled();
});

it("reads each connection through its own provider, with the business's time zone for all-day events", async () => {
  const microsoft = { getBusyBlocks: vi.fn().mockResolvedValue([]), upsertEvent: vi.fn(), deleteEvent: vi.fn(), refreshAccessToken: vi.fn() };
  batches = [[{ id: "first", calendarId: "one", staffId: null, status: "connected", provider: "google", timezone: "America/Toronto" }, { id: "second", calendarId: "two", staffId: "staff", status: "connected", provider: "microsoft", timezone: "America/Toronto" }]];
  await expect(reconcileBusinessCalendar({ ...dependencies, calendar: { google: provider, microsoft } }, "business")).resolves.toMatchObject({ status: "completed" });
  expect(provider.getBusyBlocks).toHaveBeenCalledWith(expect.objectContaining({ calendarId: "one", timezone: "America/Toronto" }));
  expect(microsoft.getBusyBlocks).toHaveBeenCalledWith(expect.objectContaining({ calendarId: "two", timezone: "America/Toronto" }));
  expect(provider.getBusyBlocks).toHaveBeenCalledOnce();
});

it("leaves a connection alone when the worker has no keys for its provider", async () => {
  batches = [[{ id: "outlook", calendarId: "one", staffId: null, status: "connected", provider: "microsoft", timezone: "UTC" }]];
  await expect(reconcileBusinessCalendar(dependencies, "business")).resolves.toMatchObject({ status: "skipped" });
  expect(mocks.token).not.toHaveBeenCalled();
  expect(mocks.mark).not.toHaveBeenCalled();
  batches = [[{ ...appointment, provider: "microsoft" }]];
  await expect(syncAppointmentCalendar(dependencies, { businessId: "business", appointmentId: "appointment" })).resolves.toMatchObject({ status: "skipped" });
  expect(mocks.update).not.toHaveBeenCalled();
});

it("names the event by the appointment's client id when cancelling one whose id was never stored", async () => {
  batches = [[{ ...appointment, externalEventId: null }], [{ ...appointment, externalEventId: null, status: "canceled" }]];
  await syncAppointmentCalendar(dependencies, { businessId: "business", appointmentId: "appointment" });
  const call = provider.deleteEvent.mock.calls[0]?.[0] as { eventId: string; clientEventId?: string };
  expect(call.clientEventId).toMatch(/^a[a-f0-9]{31}$/);
  expect(call.eventId).toBe(call.clientEventId);
});
