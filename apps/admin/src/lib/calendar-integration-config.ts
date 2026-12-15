type Environment = Readonly<Record<string, string | undefined>>;

/**
 * The calendar integrations other than Google Calendar, which keeps its own
 * check in google-calendar-config.ts. Each needs an app registered with its
 * provider, and the admin and the worker need that app's variables
 * (docs/features/calendar-integrations.md). Without all of them the provider
 * could only refuse, so the Integrations page offers no way to connect it,
 * the routes that start a connection refuse, and a business that connected
 * before sees its card marked Unavailable, with only Disconnect.
 */
export const CALENDAR_INTEGRATION_VARIABLES = {
  // Outlook and Microsoft 365, through an app registered in Microsoft Entra. MICROSOFT_TENANT_ID is optional.
  microsoft: ["MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET", "MICROSOFT_REDIRECT_URI"],
  // An OAuth client Cal.com approved.
  calcom: ["CALCOM_CLIENT_ID", "CALCOM_CLIENT_SECRET", "CALCOM_REDIRECT_URI"],
  // An OAuth app on Calendly's developer portal. Each connection signs its webhooks with a key of its own.
  calendly: ["CALENDLY_CLIENT_ID", "CALENDLY_CLIENT_SECRET", "CALENDLY_REDIRECT_URI"],
} as const;

export type CalendarIntegration = keyof typeof CALENDAR_INTEGRATION_VARIABLES;

/** How the dashboard and the API name each integration. */
export const CALENDAR_INTEGRATION_LABELS: Record<CalendarIntegration, string> = { microsoft: "Outlook Calendar", calcom: "Cal.com", calendly: "Calendly" };

/** The ones that are missing or blank, in order. */
export function missingCalendarIntegrationVariables(integration: CalendarIntegration, env: Environment = process.env): string[] {
  return CALENDAR_INTEGRATION_VARIABLES[integration].filter((name) => !env[name]?.trim());
}

/** Whether this deployment offers the integration. The variables can't change while the admin runs. */
export function calendarIntegrationConfigured(integration: CalendarIntegration, env: Environment = process.env): boolean {
  return missingCalendarIntegrationVariables(integration, env).length === 0;
}

/** The words a route answers with when it refuses, the same as the API's. */
export function calendarIntegrationUnavailable(integration: CalendarIntegration): string {
  return `${CALENDAR_INTEGRATION_LABELS[integration]} isn't available on this deployment.`;
}

/** The code a refusal carries: outlook_calendar_unavailable, calcom_unavailable or calendly_unavailable. */
export function calendarIntegrationUnavailableCode(integration: CalendarIntegration): string {
  return integration === "microsoft" ? "outlook_calendar_unavailable" : `${integration}_unavailable`;
}

function names(missing: string[]): string {
  return missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}` : missing.join("");
}

/**
 * What the admin says as it starts when an integration is off, naming what is
 * missing. Null when it's on, and in a build, which loads the same startup
 * file but serves no one.
 */
export function calendarIntegrationStartupNotice(integration: CalendarIntegration, env: Environment = process.env): { missing: string[]; detail: string } | null {
  if (env.NEXT_PHASE === "phase-production-build") return null;
  const missing = missingCalendarIntegrationVariables(integration, env);
  if (!missing.length) return null;
  const label = CALENDAR_INTEGRATION_LABELS[integration];
  return {
    missing,
    detail: `${names(missing)} ${missing.length === 1 ? "is" : "are"} missing, so ${label} is off: the Integrations page offers no Connect, the connect routes and links refuse, and a business that connected it before sees it marked Unavailable, with only Disconnect. To offer it, set all three on the admin and the worker, and deploy.`,
  };
}
