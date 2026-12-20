import { normalizeEmailAddress } from "./brandLinks";
import { envFlag } from "./env";
import { normalizeInterfaceLocale, type InterfaceLocale } from "./locales";

// Info packages: files and links a receptionist emails to a caller or website
// visitor who asks for them, or shows a download link for in a website chat
// (docs/features/info-packages.md). The limits the dashboard, the API, the
// receptionist's tools and the database agree on.

export const INFO_PACKAGE_STATUSES = ["draft", "active", "paused", "archived"] as const;
export type InfoPackageStatus = (typeof INFO_PACKAGE_STATUSES)[number];

export const INFO_PACKAGE_AUDIENCES = ["all", "selected"] as const;
export type InfoPackageAudience = (typeof INFO_PACKAGE_AUDIENCES)[number];

/** What keeps a package from being switched on. */
export const INFO_PACKAGE_ISSUES = ["no_subject", "no_items", "no_receptionists", "settings_incomplete"] as const;
export type InfoPackageIssue = (typeof INFO_PACKAGE_ISSUES)[number];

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

/**
 * A first name as it may reach an email: one or two words of letters (with
 * their accents), each 20 at most, with a space, hyphen or apostrophe between
 * them. Two short words carry a name, and no sentence.
 */
const FIRST_NAME = /^\p{L}[\p{L}\p{M}]{0,19}(?:[ '’-]\p{L}[\p{L}\p{M}]{0,19})?$/u;
export const INFO_PACKAGE_FIRST_NAME_MAX_LENGTH = 40;

/** The first name a stranger gave, when it is only letters; anything else is dropped, so no link or sentence of theirs reaches the email. */
export function cleanInfoPackageFirstName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!name || name.length > INFO_PACKAGE_FIRST_NAME_MAX_LENGTH || !FIRST_NAME.test(name)) return null;
  return name;
}

/**
 * A package's subject or text with its variables filled. A variable it
 * doesn't know stays as written, so a typo shows in the test email. An empty
 * value takes the space before it along, unless a letter or a digit follows:
 * "Hi {{first_name}}," reads "Hi,", and "Bonjour {{first_name}} !" reads
 * "Bonjour !". The rest of the text stays as the business wrote it.
 */
export function fillInfoPackageText(template: string, values: Record<InfoPackageTextVariable, string>): string {
  // The spaces before a variable are dropped by hand, not matched: a pattern
  // that starts with them goes back over every long run of spaces, and the
  // worker and the editor's preview fill every text a business saves.
  let filled = "";
  let from = 0;
  for (const match of template.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)) {
    const name = match[1] ?? "";
    const before = template.slice(from, match.index);
    from = match.index + match[0].length;
    if (!Object.hasOwn(values, name)) {
      filled += before + match[0];
      continue;
    }
    const value = values[name as InfoPackageTextVariable];
    const keepSpace = Boolean(value) || /[\p{L}\p{N}]/u.test(template.charAt(from));
    filled += (keepSpace ? before : withoutEndSpaces(before)) + value;
  }
  return filled + template.slice(from);
}

/** A text without the spaces and tabs at its end, found by a loop: a pattern for them goes back over each long run. */
function withoutEndSpaces(text: string): string {
  let end = text.length;
  while (end > 0 && (text[end - 1] === " " || text[end - 1] === "\t")) end -= 1;
  return text.slice(0, end);
}

/** A package email's own words in one language: its subject and its text, with their variables unfilled. */
export type InfoPackageText = { subject: string; body: string };

/**
 * A package's subject and text in other languages
 * (docs/features/info-packages.md#the-text-in-other-languages), keyed by the
 * languages the email's fixed words come in. The main text goes to everyone
 * whose language has none of its own.
 */
export type InfoPackageTranslations = Partial<Record<InterfaceLocale, InfoPackageText>>;

/** The text an email in `locale` gets: its language's own, when it has a subject, else the main one. */
export function infoPackageTextFor(main: InfoPackageText, translations: InfoPackageTranslations | null | undefined, locale: string | null | undefined): InfoPackageText {
  const language = normalizeInterfaceLocale(locale);
  const own = language ? translations?.[language] : undefined;
  return own?.subject.trim() ? own : main;
}

/**
 * The variables a subject or text uses that aren't one of
 * INFO_PACKAGE_TEXT_VARIABLES: what stands between a {{ and the first }
 * after it, when that } starts a }}, trimmed. Found with indexOf, in one pass:
 * the pattern /\{\{\s*([^}]*?)\s*\}\}/ took seconds on a {{ before a few
 * thousand line breaks, and the dashboard reads the text before it knows who
 * sent it.
 */
export function unknownInfoPackageVariables(template: string): string[] {
  const known = new Set<string>(INFO_PACKAGE_TEXT_VARIABLES);
  const unknown = new Set<string>();
  let open = template.indexOf("{{");
  while (open !== -1) {
    const close = template.indexOf("}", open + 2);
    if (close === -1) break;
    if (template[close + 1] === "}") {
      const name = template.slice(open + 2, close).trim();
      if (!known.has(name)) unknown.add(name);
      open = template.indexOf("{{", close + 2);
    } else {
      // No variable starts before this }, as no name holds one.
      open = template.indexOf("{{", close + 1);
    }
  }
  return [...unknown];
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

/** A package email's statuses, which the v1 API lists. `requested`: asked for on a call and not sent, waiting for the team (docs/features/info-packages.md#requests-that-werent-sent). */
export const INFO_PACKAGE_EMAIL_STATUSES = ["requested", "queued", "sent", "delivered", "bounced", "complained", "suppressed", "failed"] as const;
export type InfoPackageEmailStatus = (typeof INFO_PACKAGE_EMAIL_STATUSES)[number];

/** Every delivery's status: an email's, or `shared`, a download link a website chat showed or a text gave, with no email (docs/features/info-packages.md#share-a-link-in-a-chat, #give-a-package-by-text). */
export const INFO_PACKAGE_DELIVERY_STATUSES = [...INFO_PACKAGE_EMAIL_STATUSES, "shared"] as const;
export type InfoPackageDeliveryStatus = (typeof INFO_PACKAGE_DELIVERY_STATUSES)[number];

/** Deliveries that sent no email: no limit and no plan allowance counts them. A link shared in a chat is one. */
export const INFO_PACKAGE_UNSENT_STATUSES = ["requested", "shared", "suppressed", "failed"] as const satisfies readonly InfoPackageDeliveryStatus[];

/** Where a package email or link was asked for: a call, a website chat, a text (migration 0191), or the dashboard (a test, or the team sending it again). */
export const INFO_PACKAGE_DELIVERY_CHANNELS = ["call", "chat", "text", "dashboard"] as const;
export type InfoPackageDeliveryChannel = (typeof INFO_PACKAGE_DELIVERY_CHANNELS)[number];

export const INFO_PACKAGE_DELIVERY_REQUESTS = ["asked", "accepted_offer", "team", "test"] as const;
export type InfoPackageDeliveryRequest = (typeof INFO_PACKAGE_DELIVERY_REQUESTS)[number];

/** Whether a package email's link opens its documents: on, turned off by the team, or past its days. */
export const INFO_PACKAGE_LINK_STATES = ["on", "off", "expired"] as const;
export type InfoPackageLinkState = (typeof INFO_PACKAGE_LINK_STATES)[number];

export const INFO_PACKAGE_REQUEST_EVIDENCE_MAX_LENGTH = 500;

/**
 * The limits on package emails besides the plan's monthly allowance
 * (docs/features/info-packages.md#limits). Every one is counted from the
 * deliveries, unsent ones aside, except the website visitor's, which the chat
 * counts in Redis before it asks.
 */
export const INFO_PACKAGE_SEND_LIMITS = {
  /** Packages one call or chat emails. Each may go again, to the address it went to, never to another. */
  perConversation: 2,
  /**
   * Emails to one address from one business in a day: room for a package and
   * 3 more of it, for a person whose email was deleted, went to spam or never
   * came.
   */
  perRecipientPerDay: 4,
  /** Emails to one address from every business on the deployment in a day. */
  perRecipientPerDayAcrossBusinesses: 5,
  /** Seconds before the receptionist may email the same package to the same address again, so one request never sends two emails. */
  sameEmailWaitSeconds: 30,
  /** Test emails one business sends in a day. */
  testsPerDay: 10,
  /** The share of the plan's monthly allowance one business sends in a day. */
  dailyShareOfMonth: 0.25,
  /** Package emails one website visitor asks for in an hour: a package and 3 more of it, with one to spare for one that can't go. */
  perVisitorPerHour: 5,
  /** Package emails asked for from one IP address in an hour. */
  perIpPerHour: 10,
} as const;

/**
 * When a business's package emails pause on their own
 * (docs/features/info-packages.md#know-when-sending-pauses): more than 5% of
 * its emails from the last 30 days bounced for good, once 20 of them went
 * out, or 2 of its emails from the last 7 days were marked as spam. Test
 * emails don't count, and neither does anything sent before the business last
 * resumed sending.
 */
export const INFO_PACKAGE_PAUSE_RULES = {
  bounceShare: 0.05,
  minimumSent: 20,
  bounceWindowDays: 30,
  complaints: 2,
  complaintWindowDays: 7,
} as const;

/** Why a business's package emails paused on their own. */
export const INFO_PACKAGE_PAUSE_REASONS = ["bounces", "complaints"] as const;
export type InfoPackagePauseReason = (typeof INFO_PACKAGE_PAUSE_REASONS)[number];

/** Whether these counts of a business's package emails pause its sending, and why: complaints first. */
export function infoPackagePauseReason(counts: { sent: number; hardBounces: number; complaints: number }): InfoPackagePauseReason | null {
  if (counts.complaints >= INFO_PACKAGE_PAUSE_RULES.complaints) return "complaints";
  if (counts.sent >= INFO_PACKAGE_PAUSE_RULES.minimumSent && counts.hardBounces > counts.sent * INFO_PACKAGE_PAUSE_RULES.bounceShare) return "bounces";
  return null;
}

/**
 * The website visitor's limits on the download links a chat shares
 * (docs/features/info-packages.md#share-a-link-in-a-chat), which the chat
 * counts in Redis before it asks. A chat shares each package's link once, and
 * gives the same link again when the visitor asks again, so these only stop
 * a script that opens chat after chat.
 */
export const INFO_PACKAGE_LINK_LIMITS = {
  /** Links one website visitor asks for in an hour. */
  perVisitorPerHour: 10,
  /** Links asked for from one IP address in an hour. */
  perIpPerHour: 30,
} as const;

/** Package emails the whole deployment sends in an hour, unless PACKAGE_EMAILS_PER_HOUR says otherwise. */
export const INFO_PACKAGE_EMAILS_PER_HOUR_DEFAULT = 500;

/** PACKAGE_EMAILS_PER_HOUR as a whole number from 1 to 100,000; anything else means the default. */
export function packageEmailsPerHour(env: Readonly<Record<string, string | undefined>> = process.env): number {
  const raw = env.PACKAGE_EMAILS_PER_HOUR?.trim();
  if (!raw || !/^\d+$/.test(raw)) return INFO_PACKAGE_EMAILS_PER_HOUR_DEFAULT;
  const value = Number(raw);
  return value >= 1 && value <= 100_000 ? value : INFO_PACKAGE_EMAILS_PER_HOUR_DEFAULT;
}

/** Why a package email wasn't asked for, as the receptionist's tool and the dashboard's routes name it. */
export const INFO_PACKAGE_SEND_REFUSALS = [
  "packages_off",
  "package_unavailable",
  "not_ready",
  "sending_paused",
  "invalid_email",
  "unsubscribed",
  "blocked",
  "already_sent",
  "just_sent",
  "conversation_limit",
  "recipient_limit",
  "daily_limit",
  "monthly_limit",
  "test_limit",
  "deployment_limit",
] as const;
export type InfoPackageSendRefusal = (typeof INFO_PACKAGE_SEND_REFUSALS)[number];

/**
 * Why a website chat didn't share a package's download link: the reasons an
 * email has that aren't about an address or a count, and two of its own.
 * `email_only`: the package goes by email only. `link_off`: the team turned
 * off the link this chat already shared for the package.
 */
export const INFO_PACKAGE_LINK_REFUSALS = ["packages_off", "package_unavailable", "not_ready", "sending_paused", "blocked", "email_only", "link_off"] as const;
export type InfoPackageLinkRefusal = (typeof INFO_PACKAGE_LINK_REFUSALS)[number];

/** The address in an address or in "Name <address>", or null. */
function bareEmailAddress(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  const named = /<([^<>\s]+)>\s*$/.exec(trimmed);
  return normalizeEmailAddress(named ? named[1] : trimmed);
}

/**
 * Who a package email comes from: "<sender> via <deployment>", at
 * PACKAGE_EMAIL_FROM's address, a sending subdomain of its own in production
 * so recipients' complaints can't hurt sign-in emails, else EMAIL_FROM's.
 */
export function packageEmailSender(input: { senderName: string; appName: string }, env: Readonly<Record<string, string | undefined>> = process.env): { name: string; address: string } {
  const address = bareEmailAddress(env.PACKAGE_EMAIL_FROM) ?? bareEmailAddress(env.EMAIL_FROM) ?? "no-reply@localhost";
  const sender = input.senderName.replace(/\s+/g, " ").trim();
  const app = input.appName.replace(/\s+/g, " ").trim();
  const name = sender && app && sender.toLowerCase() !== app.toLowerCase() ? `${sender} via ${app}` : sender || app;
  return { name: name.slice(0, 160), address };
}

/** Whether PACKAGES_ENABLED is on, the switch the admin and the worker share (docs/features/info-packages.md#switch-info-packages-on). */
export function infoPackagesEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return envFlag(env, "PACKAGES_ENABLED");
}

/**
 * An info package a receptionist can email, as the business's snapshot keeps
 * it: switched on, with a subject and something to send. A stored snapshot
 * lists each once, and each receptionist names the ones it offers; a
 * receptionist's view holds only its own, 10 at most.
 */
export type SnapshotInfoPackage = {
  id: string;
  name: string;
  /** When to offer it, in the business's words. */
  offerWhen: string;
  /** What it holds: its files' and links' names, in order. */
  contents: string[];
  /** False when a website chat may only email it, never show its download link. A snapshot from before migration 0173 has none, which means it may. */
  chatLink?: boolean;
};

/** Whether a website chat may show the package's download link (docs/features/info-packages.md#share-a-link-in-a-chat). */
export function infoPackageSharesChatLink(entry: Pick<SnapshotInfoPackage, "chatLink">): boolean {
  return entry.chatLink !== false;
}

// A package's download link in the receptionist's reply to a text
// (docs/features/info-packages.md#give-a-package-by-text). The model never
// writes it: the reply job ends the reply with one line for each link the
// receptionist shared, the package's name and then the address, and the
// receptionist reads its earlier replies with a note in each line's place,
// so it never copies a link either.

/** A text reply's line for a package's download link: the package's name, at most 120 characters, then the address. */
export function textPackageLinkLine(packageName: string, url: string): string {
  const name = packageName.replace(/\s+/g, " ").trim().slice(0, 120) || "Documents";
  return `${name}: ${url}`;
}

// A download page's token is base64url, about 70 characters (tokens.ts in the domain).
const TEXT_PACKAGE_LINK_LINE = /^([^\n]{1,120}): (https?:\/\/[^\s/]+\/d\/[A-Za-z0-9_-]{20,200})$/gm;

/** A texted reply as the receptionist reads it later: each package link's line replaced by a note that it was texted there. */
export function withoutTextPackageLinks(body: string): string {
  return body.replace(TEXT_PACKAGE_LINK_LINE, (_line, name: string) => `(The download link for ${name} was texted here.)`);
}

/** What an item of a package is, as the email and the download page name it. */
export type InfoPackageItemKind = "pdf" | "word" | "image" | "file" | "link";

/** What kind of item a file is, by its content type. */
export function infoPackageItemKind(contentType: string | null | undefined, isLink = false): InfoPackageItemKind {
  if (isLink) return "link";
  if (contentType === "application/pdf") return "pdf";
  if (contentType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "word";
  if (contentType?.startsWith("image/")) return "image";
  return "file";
}
