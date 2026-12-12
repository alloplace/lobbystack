import { and, count, eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { billingAccounts, phoneNumbers } from "@lobbystack/db";
import { assignCalendarStaff, discoverCalendars, disconnectCalendar, listCalendarConnections, listCalendarStaff, refreshCalendar, resolveCalendarAccessToken, selectCalendar } from "@lobbystack/domain";
import { SecretBox } from "@lobbystack/providers";
import { billingProviderNames, billingProviderOf } from "@lobbystack/shared";
import { asApiResponse, businessIdFromRequest, jsonError, readJson, requireApiSession, withOperatorTransaction } from "@/lib/api-helpers";
import { createDomainContext, createWorkerDomainContext } from "@/lib/domain-context";
import { isMirrorCalendarProvider, mirrorCalendarClient, mirrorCalendarConfigured, mirrorCalendarUnavailable } from "@/lib/calendar-mirror-providers";

export const dynamic = "force-dynamic";

type CalendarOption = { id: string; summary: string; primary: boolean; accessRole?: string; selected: boolean };

async function calendarDiscovery(userId: string, businessId: string, connectionId: string, providerName: string) {
  const encryptionKey = process.env.ENCRYPTION_KEY;
  if (!encryptionKey) throw new Error("Calendar discovery is not configured.");
  const provider = mirrorCalendarClient(providerName);
  const box = new SecretBox(encryptionKey);
  return await discoverCalendars(createDomainContext(), {
    userId, businessId, connectionId,
    decryptAccessToken: (value) => box.decrypt(value),
    resolveAccessToken: (id) => resolveCalendarAccessToken(createWorkerDomainContext(), { businessId, connectionId: id, decryptToken: (value) => box.decrypt(value), encryptToken: (value) => box.encrypt(value), refreshAccessToken: (input) => provider.refreshAccessToken(input) }),
    listCalendars: (input) => provider.listCalendars(input),
  });
}

/** The provider of one of the business's connections, or null when it has none by that id. */
async function connectionProvider(userId: string, businessId: string, connectionId: string): Promise<string | null> {
  const connections = await listCalendarConnections(createDomainContext(), { userId, businessId });
  return connections.find((connection) => connection.id === connectionId)?.provider ?? null;
}

export async function GET(request: Request) {
  try {
    const session = await requireApiSession(request);
    const { businessId, billing, phones } = await withOperatorTransaction(request, async ({ businessId, tx }) => {
      const billing = await tx.select({ plan: billingAccounts.plan, state: billingAccounts.subscriptionState, updatedAt: billingAccounts.updatedAt }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId)).limit(1);
      const phones = await tx.select({ count: count() }).from(phoneNumbers).where(and(eq(phoneNumbers.businessId, businessId), eq(phoneNumbers.status, "active")));
      return { businessId, billing, phones };
    });
      const [calendar, staffRows] = await Promise.all([
        listCalendarConnections(createDomainContext(), { userId: session.user.id, businessId }),
        listCalendarStaff(createDomainContext(), { userId: session.user.id, businessId }),
      ]);
      // Each mirrored calendar (Google Calendar, Outlook) lists its account's calendars, so its card can offer them.
      // Without a provider's variables there is nothing to ask it with: the page shows a connection made before
      // as not set up, instead of a discovery failure.
      const discovered = new Map<string, { options: CalendarOption[]; error: string | null }>();
      await Promise.all(calendar.filter((connection) => isMirrorCalendarProvider(connection.provider) && mirrorCalendarConfigured(connection.provider)).map(async (connection) => {
        try {
          discovered.set(connection.id, { options: await calendarDiscovery(session.user.id, businessId, connection.id, connection.provider), error: null });
        } catch (error) {
          discovered.set(connection.id, { options: [], error: error instanceof Error ? error.message : "Calendar discovery failed." });
        }
      }));
      // calendarOptions and discoveryError stay Google's, as before Outlook came; each connection carries its own.
      const googleConnection = calendar.find((connection) => connection.provider === "google");
      const google = googleConnection ? discovered.get(googleConnection.id) : undefined;
      return NextResponse.json({
        calendarConnections: calendar.map((connection) => {
          const found = discovered.get(connection.id);
          return {
            ...connection,
            calendarOptions: found?.options ?? [],
            discoveryError: found?.error ?? null,
            selectedCalendarSummary: found?.options.find((option) => option.id === connection.selectedCalendarId)?.summary ?? null,
          };
        }),
        staff: staffRows,
        calendarOptions: google?.options ?? [],
        discoveryError: google?.error ?? null,
        integrations: [
          ...(calendar[0] ? [{ name: calendar[0].provider === "google" ? "Google Calendar" : calendar[0].provider === "microsoft" ? "Outlook Calendar" : calendar[0].provider, account: calendar[0].externalAccountId, status: calendar[0].status, updatedAt: calendar[0].updatedAt, connectionId: calendar[0].id, staffId: calendar[0].staffId, selectedCalendarId: calendar[0].selectedCalendarId, lastSyncError: calendar[0].lastSyncError, calendarOptions: discovered.get(calendar[0].id)?.options ?? [], discoveryError: discovered.get(calendar[0].id)?.error ?? null }] : [{ name: "Google Calendar", account: "Not connected", status: "disconnected", updatedAt: null, connectionId: null, staffId: null, selectedCalendarId: null, lastSyncError: null, calendarOptions: [], discoveryError: null }]),
          { name: "Twilio", account: `${Number(phones[0]?.count ?? 0)} active phone number${Number(phones[0]?.count ?? 0) === 1 ? "" : "s"}`, status: Number(phones[0]?.count ?? 0) > 0 ? "connected" : "disconnected", updatedAt: null },
          { name: `${billingProviderNames[billingProviderOf(process.env)]} billing`, account: billing[0]?.plan ?? "Not configured", status: billing[0]?.state ?? "disconnected", updatedAt: billing[0]?.updatedAt ?? null },
        ],
      });
  } catch (error) {
    return asApiResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireApiSession(request);
    const businessId = businessIdFromRequest(request);
    const body = await readJson(request) as { connectionId?: string; calendarId?: string; staffId?: string | null };
    if (!businessId || !body.connectionId || (!body.calendarId && body.staffId === undefined)) return jsonError("businessId, connectionId, and calendarId or staffId are required.", 400);
    if (body.calendarId) {
      await withOperatorTransaction(request, async () => undefined, { minimumRole: "business_admin" });
      const provider = await connectionProvider(session.user.id, businessId, body.connectionId);
      if (!provider) return jsonError("Calendar connection not found.", 404);
      if (!mirrorCalendarConfigured(provider)) return jsonError(mirrorCalendarUnavailable(provider).message, 403, mirrorCalendarUnavailable(provider).code);
      const options = await calendarDiscovery(session.user.id, businessId, body.connectionId, provider);
      const selected = options.find((option) => option.id === body.calendarId?.trim());
      if (!selected || !["owner", "writer"].includes(selected.accessRole ?? "")) return jsonError("Select a calendar you can write to.", 400);
      await selectCalendar(createDomainContext(), { userId: session.user.id, businessId, connectionId: body.connectionId, calendarId: selected.id });
    }
    if (body.staffId !== undefined) await assignCalendarStaff(createDomainContext(), { userId: session.user.id, businessId, connectionId: body.connectionId, staffId: body.staffId });
    return NextResponse.json({ ok: true });
  } catch (error) { return asApiResponse(error); }
}

export async function POST(request: Request) {
  try {
    const session = await requireApiSession(request);
    const businessId = businessIdFromRequest(request);
    const body = await readJson(request) as { connectionId?: string };
    if (!businessId || !body.connectionId) return jsonError("businessId and connectionId are required.", 400);
    // A sync needs the provider's variables too; disconnecting (DELETE) doesn't, so it works either way.
    const provider = await connectionProvider(session.user.id, businessId, body.connectionId);
    if (!provider) return jsonError("Calendar connection not found.", 404);
    if (!mirrorCalendarConfigured(provider)) return jsonError(mirrorCalendarUnavailable(provider).message, 403, mirrorCalendarUnavailable(provider).code);
    await refreshCalendar(createDomainContext(), { userId: session.user.id, businessId, connectionId: body.connectionId });
    return NextResponse.json({ ok: true });
  } catch (error) { return asApiResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    const session = await requireApiSession(request);
    const businessId = businessIdFromRequest(request);
    const connectionId = new URL(request.url).searchParams.get("connectionId");
    if (!businessId || !connectionId) return jsonError("businessId and connectionId are required.", 400);
    await disconnectCalendar(createDomainContext(), { userId: session.user.id, businessId, connectionId });
    return NextResponse.json({ ok: true });
  } catch (error) { return asApiResponse(error); }
}
