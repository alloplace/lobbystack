import { SecretBox } from "../crypto/secretBox";
import { CalcomSchedulerClient } from "./calcom";
import { CalendlySchedulerClient } from "./calendly";
import type { SchedulerClient, SchedulerProviderName } from "./types";

type Environment = Readonly<Record<string, string | undefined>>;

export type SchedulerClients = Partial<Record<SchedulerProviderName, SchedulerClient>>;

/**
 * What the dashboard, the API and the worker need to book in a scheduler:
 * the clients of the ones this deployment has variables for, the box that
 * seals tokens and webhook keys at rest (ENCRYPTION_KEY), and the public
 * address webhooks are sent to (APP_BASE_URL).
 */
export type SchedulerAccess = {
  clients: SchedulerClients;
  seal(value: string): string;
  open(value: string): string;
  appUrl?: string;
};

function configured(env: Environment, prefix: "CALCOM" | "CALENDLY") {
  const clientId = env[`${prefix}_CLIENT_ID`]?.trim();
  const clientSecret = env[`${prefix}_CLIENT_SECRET`]?.trim();
  const redirectUri = env[`${prefix}_REDIRECT_URI`]?.trim();
  return clientId && clientSecret && redirectUri ? { clientId, clientSecret, redirectUri } : undefined;
}

/** The scheduler clients this deployment has every variable for. */
export function createSchedulerClients(env: Environment = process.env): SchedulerClients {
  const calcom = configured(env, "CALCOM");
  const calendly = configured(env, "CALENDLY");
  return {
    ...(calcom ? { calcom: new CalcomSchedulerClient(calcom) } : {}),
    ...(calendly ? { calendly: new CalendlySchedulerClient(calendly) } : {}),
  };
}

/**
 * Undefined without ENCRYPTION_KEY, which every deployment that serves
 * anyone has: tokens are never kept in the clear. A business whose linked
 * scheduler has no client here gets its requests taken as messages.
 */
export function createSchedulerAccess(env: Environment = process.env): SchedulerAccess | undefined {
  const key = env.ENCRYPTION_KEY?.trim();
  if (!key) return undefined;
  const box = new SecretBox(key);
  const appUrl = env.APP_BASE_URL?.trim().replace(/\/$/, "");
  return { clients: createSchedulerClients(env), seal: (value) => box.encrypt(value), open: (value) => box.decrypt(value), ...(appUrl ? { appUrl } : {}) };
}
