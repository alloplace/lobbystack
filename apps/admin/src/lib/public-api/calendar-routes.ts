import {
  createCalendarConnectLinkForApi,
  deleteCalendarConnectionForApi,
  listAccountCalendarsForApi,
  listCalendarConnectionsForApi,
  PublicApiError,
  updateCalendarConnectionForApi,
  type CalendarAccess,
} from "@lobbystack/domain";
import { SecretBox } from "@lobbystack/providers";
import { apiCalendarConnectionUpdateSchema } from "@lobbystack/shared";

import { mirrorCalendarClient, mirrorCalendarConfigured, mirrorCalendarUnavailable, type MirrorCalendarProviderName } from "../calendar-mirror-providers";
import { calendarSigningConfigured, createCalendarConnectLink } from "../google-calendar-oauth";
import { appOrigin, data, handleApiRequest, readApiBody, uuidParam } from "./http";

// The v1 calendar operations, which routes.ts binds into `v1` with every other
// operation. Google and Microsoft ask the calendar's owner to agree in a
// browser, so the API hands out a link to the dashboard's connect page for
// each, then manages the connections they make as the Integrations page does.

type Params<T extends string> = { params: Promise<Record<T, string>> };

const unavailable = (provider: string) => new PublicApiError(403, "forbidden", mirrorCalendarUnavailable(provider).message);

/** Refuses where the provider isn't set up: its OAuth client, and ENCRYPTION_KEY for the tokens the callback stores. Returns that key. */
function requireMirrorCalendar(provider: string): string {
  const encryptionKey = process.env.ENCRYPTION_KEY;
  if (!encryptionKey || !mirrorCalendarConfigured(provider)) throw unavailable(provider);
  return encryptionKey;
}

/** What the domain needs from the connection's provider. A connection that names none is Google's, as every connection was before Outlook. */
function calendarAccess(provider = "google"): CalendarAccess {
  const box = new SecretBox(requireMirrorCalendar(provider));
  const client = mirrorCalendarClient(provider);
  return { decryptToken: (value) => box.decrypt(value), encryptToken: (value) => box.encrypt(value), refreshAccessToken: (input) => client.refreshAccessToken(input), listCalendars: (input) => client.listCalendars(input) };
}

const connectLink = (operation: "createCalendarConnectLink" | "createOutlookCalendarConnectLink", provider: MirrorCalendarProviderName) => (request: Request) => handleApiRequest(request, operation, async ({ context, caller }) => {
  requireMirrorCalendar(provider);
  if (!calendarSigningConfigured()) throw unavailable(provider);
  const origin = appOrigin(request);
  return { body: data(await createCalendarConnectLinkForApi(context, caller, { provider, link: ({ businessId }) => createCalendarConnectLink({ origin, businessId, provider }) })) };
});

export const calendarRoutes = {
  createCalendarConnectLink: connectLink("createCalendarConnectLink", "google"),
  createOutlookCalendarConnectLink: connectLink("createOutlookCalendarConnectLink", "microsoft"),
  listCalendarConnections: (request: Request) => handleApiRequest(request, "listCalendarConnections", async ({ context, caller }) => ({ body: { data: await listCalendarConnectionsForApi(context, caller), next_cursor: null, has_more: false } })),
  listAccountCalendars: (request: Request, { params }: Params<"connection_id">) => handleApiRequest(request, "listAccountCalendars", async ({ context, caller }) => {
    const connectionId = uuidParam((await params).connection_id, "connection_id");
    return { body: { data: await listAccountCalendarsForApi(context, caller, connectionId, calendarAccess), next_cursor: null, has_more: false } };
  }),
  updateCalendarConnection: (request: Request, { params }: Params<"connection_id">) => handleApiRequest(request, "updateCalendarConnection", async ({ context, caller }) => {
    const connectionId = uuidParam((await params).connection_id, "connection_id");
    return { body: data(await updateCalendarConnectionForApi(context, caller, connectionId, await readApiBody(request, apiCalendarConnectionUpdateSchema), calendarAccess)) };
  }),
  deleteCalendarConnection: (request: Request, { params }: Params<"connection_id">) => handleApiRequest(request, "deleteCalendarConnection", async ({ context, caller }) => {
    const connectionId = uuidParam((await params).connection_id, "connection_id");
    await deleteCalendarConnectionForApi(context, caller, connectionId);
    return { body: data({ id: connectionId, deleted: true }) };
  }),
};
