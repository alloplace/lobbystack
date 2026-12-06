// Info packages: files and links a receptionist emails to a caller or website
// visitor who asks for them (docs/features/info-packages.md). The limits the
// dashboard, the API, the receptionist's tool and the database agree on.

export const INFO_PACKAGE_STATUSES = ["draft", "active", "paused", "archived"] as const;
export type InfoPackageStatus = (typeof INFO_PACKAGE_STATUSES)[number];

export const INFO_PACKAGE_AUDIENCES = ["all", "selected"] as const;
export type InfoPackageAudience = (typeof INFO_PACKAGE_AUDIENCES)[number];

export const INFO_PACKAGE_NAME_MAX_LENGTH = 80;
export const INFO_PACKAGE_OFFER_WHEN_MAX_LENGTH = 300;
export const INFO_PACKAGE_SUBJECT_MAX_LENGTH = 150;
export const INFO_PACKAGE_BODY_MAX_LENGTH = 4000;
export const INFO_PACKAGE_ITEM_NAME_MAX_LENGTH = 120;
export const INFO_PACKAGE_URL_MAX_LENGTH = 2000;
export const INFO_PACKAGE_LINK_DAYS_DEFAULT = 30;
export const INFO_PACKAGE_LINK_DAYS_MAX = 90;
/** Files and links in one package. */
export const INFO_PACKAGE_MAX_ITEMS = 10;
/** Packages one business keeps, archived ones aside, whatever its plan allows. */
export const MAX_INFO_PACKAGES_PER_BUSINESS = 100;
/** Packages one receptionist offers: each adds a line to its instructions. */
export const INFO_PACKAGES_PER_RECEPTIONIST_MAX = 10;
/** Files are attached as well as linked only when they total this or less. */
export const INFO_PACKAGE_ATTACH_MAX_BYTES = 10 * 1024 * 1024;

export const INFO_PACKAGE_SENDER_NAME_MAX_LENGTH = 80;
export const INFO_PACKAGE_MAILING_ADDRESS_MAX_LENGTH = 300;
export const INFO_PACKAGE_CONTACT_LINE_MAX_LENGTH = 200;

/** The words a package's subject and text may hold, each filled when the email is built. */
export const INFO_PACKAGE_TEXT_VARIABLES = ["first_name", "business_name", "package_name"] as const;
export type InfoPackageTextVariable = (typeof INFO_PACKAGE_TEXT_VARIABLES)[number];

/** A first name as it may reach an email: letters, with spaces, hyphens and apostrophes between them, 40 at most. */
const FIRST_NAME = /^\p{L}+(?:[ '’-]\p{L}+)*$/u;
export const INFO_PACKAGE_FIRST_NAME_MAX_LENGTH = 40;

/** The first name a stranger gave, when it is only letters; anything else is dropped, so no link or sentence of theirs reaches the email. */
export function cleanInfoPackageFirstName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim();
  if (!name || name.length > INFO_PACKAGE_FIRST_NAME_MAX_LENGTH || !FIRST_NAME.test(name)) return null;
  return name;
}

/**
 * A package's subject or text with its variables filled. A variable it
 * doesn't know stays as written, so a typo shows in the test email. An empty
 * first name leaves no gap before a comma: "Hi {{first_name}}," reads "Hi,".
 */
export function fillInfoPackageText(template: string, values: Record<InfoPackageTextVariable, string>): string {
  return template
    .replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (whole, name: string) => (name in values ? values[name as InfoPackageTextVariable] : whole))
    .replace(/[ \t]+([,.!?;:])/g, "$1")
    .replace(/[ \t]{2,}/g, " ");
}

/** The variables a subject or text uses that aren't one of INFO_PACKAGE_TEXT_VARIABLES. */
export function unknownInfoPackageVariables(template: string): string[] {
  const known = new Set<string>(INFO_PACKAGE_TEXT_VARIABLES);
  return [...new Set([...template.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].map((match) => match[1] ?? "").filter((name) => !known.has(name)))];
}

/** An address as the receptionist reads it back in a result: the first letter, dots, and the domain, so a misheard address is never spelled out to the wrong person. */
export function maskEmailAddress(address: string): string {
  const at = address.lastIndexOf("@");
  if (at < 1) return "•••";
  return `${address[0]}•••@${address.slice(at + 1)}`;
}

/** What a plan allows of info packages. Null means no limit. */
export type InfoPackagePlanLimits = {
  /** Packages kept, archived ones aside. */
  packages: number | null;
  /** Bytes of package files. */
  storageBytes: number | null;
  /** Package emails sent in a calendar month (UTC), test emails aside. */
  emailsPerMonth: number | null;
};

const MB = 1024 * 1024;

/**
 * Each plan's info package limits, for a brand whose billing.json sets none
 * (the design's recommendation 7): none on Free, the first feature that
 * writes to strangers' inboxes being the one Free accounts would abuse; a pack
 * gets Starter's. Nothing here is a price or reaches Polar or Stripe.
 */
export const builtInInfoPackageLimits = {
  self_host: { packages: null, storageBytes: null, emailsPerMonth: null },
  free_cloud: { packages: 0, storageBytes: 0, emailsPerMonth: 0 },
  starter: { packages: 5, storageBytes: 100 * MB, emailsPerMonth: 200 },
  pro: { packages: 25, storageBytes: 500 * MB, emailsPerMonth: 1_000 },
  enterprise: { packages: null, storageBytes: null, emailsPerMonth: null },
  prepaid: { packages: 5, storageBytes: 100 * MB, emailsPerMonth: 200 },
} as const satisfies Record<string, InfoPackagePlanLimits>;

/** The limits of a plan slug; a slug this code doesn't know gets Free's. */
export function infoPackageLimitsForPlan(plan: string): InfoPackagePlanLimits {
  return (builtInInfoPackageLimits as Record<string, InfoPackagePlanLimits>)[plan] ?? builtInInfoPackageLimits.free_cloud;
}

/** Days a send stays in the Sent log: 30 on Free, 365 on every other plan. */
export function infoPackageRetentionDays(plan: string): number {
  return plan === "free_cloud" ? 30 : 365;
}
