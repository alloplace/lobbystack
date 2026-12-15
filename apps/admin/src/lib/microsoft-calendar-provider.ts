import { MicrosoftCalendarProvider } from "@lobbystack/providers";

import { calendarIntegrationConfigured } from "./calendar-integration-config";

/** Outlook Calendar through the deployment's Microsoft Entra app. MICROSOFT_TENANT_ID is optional: "common" takes any account. */
export function microsoftCalendarProvider(): MicrosoftCalendarProvider {
  const clientId = process.env.MICROSOFT_CLIENT_ID;
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET;
  const redirectUri = process.env.MICROSOFT_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri || !calendarIntegrationConfigured("microsoft")) throw new Error("Outlook Calendar OAuth is not configured.");
  return new MicrosoftCalendarProvider({ clientId, clientSecret, redirectUri, ...(process.env.MICROSOFT_TENANT_ID?.trim() ? { tenant: process.env.MICROSOFT_TENANT_ID.trim() } : {}) });
}
