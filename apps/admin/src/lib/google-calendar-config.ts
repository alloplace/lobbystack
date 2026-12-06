type Environment = Readonly<Record<string, string | undefined>>;

/**
 * The three variables Google Calendar needs on the admin: the OAuth client's
 * ID and secret, and the address Google sends an owner back to
 * (docs/features/timezone-and-calendar.md#connect-google-calendar).
 */
export const GOOGLE_CALENDAR_VARIABLES = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI"] as const;

/** The ones that are missing or blank, in that order. */
export function missingGoogleCalendarVariables(env: Environment = process.env): string[] {
  return GOOGLE_CALENDAR_VARIABLES.filter((name) => !env[name]?.trim());
}

/**
 * Whether this deployment offers Google Calendar: only when the admin has all
 * three. Without one, a connection could only fail at Google, so the
 * Integrations page offers no way to connect, and the routes that start one
 * refuse. The variables can't change while the admin runs, so this is the
 * answer the admin gave as it started.
 */
export function googleCalendarConfigured(env: Environment = process.env): boolean {
  return missingGoogleCalendarVariables(env).length === 0;
}

/** The words a route answers with when it refuses, the same as the API's. */
export const GOOGLE_CALENDAR_UNAVAILABLE = "Google Calendar isn't available on this deployment.";

function names(missing: string[]): string {
  return missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}` : missing.join("");
}

/**
 * What the admin says as it starts when Google Calendar is off, naming what is
 * missing. Null when it's on, and in a build, which loads the same startup
 * file but serves no one.
 */
export function googleCalendarStartupNotice(env: Environment = process.env): { missing: string[]; detail: string } | null {
  if (env.NEXT_PHASE === "phase-production-build") return null;
  const missing = missingGoogleCalendarVariables(env);
  if (!missing.length) return null;
  return {
    missing,
    detail: `${names(missing)} ${missing.length === 1 ? "is" : "are"} missing, so Google Calendar is off: the Integrations page offers no Connect, the connect routes and links refuse, and a business that connected a calendar before sees it marked Unavailable, with only Disconnect. To offer it, set all three on the admin and the worker, and deploy.`,
  };
}
