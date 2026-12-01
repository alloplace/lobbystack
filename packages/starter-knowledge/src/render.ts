import type { StarterTemplateLocale } from "./types";

// Managed answers are the only starter items written from the business's own
// facts. Their placeholders are a small, logic-less subset of Mustache:
//
//   {{business.name}}                          the fact, as plain text
//   {{#business.phone}}...{{/business.phone}}  only when the fact is known
//   {{^business.phone}}...{{/business.phone}}  only when it isn't
//   {{industry.phrase}}                        "a plumbing business"
//
// Sections don't nest. A value is inserted once and never read again, so a
// business named "{{business.phone}}" or "**Bold**" reads as just that.

/** The facts a managed answer may use. */
export const STARTER_FACTS = ["name", "phone", "email", "website", "city", "hours"] as const;
export type StarterFact = (typeof STARTER_FACTS)[number];

/** The business's facts, as the loader reads them. A missing or blank fact counts as unknown. */
export type StarterFacts = { name: string } & Partial<Record<Exclude<StarterFact, "name">, string | null | undefined>>;

const SECTION = /\{\{([#^])business\.([a-z]+)\}\}([\s\S]*?)\{\{\/business\.\2\}\}/g;
const VARIABLE = /\{\{\s*(business\.[a-z]+|industry\.phrase)\s*\}\}/g;
const ANY_TAG = /\{\{[^}]*\}\}/g;

function factValue(facts: StarterFacts, name: string): string | undefined {
  if (!(STARTER_FACTS as readonly string[]).includes(name)) return undefined;
  const value = facts[name as StarterFact];
  // One line of plain text: a fact never adds a heading or a list to an answer.
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text || undefined;
}

/** Fills a managed answer's placeholders with the business's facts. */
export function renderStarterText(template: string, facts: StarterFacts, industryPhrase: string): string {
  const sections = template.replace(SECTION, (_match, kind: string, name: string, body: string) => {
    const known = factValue(facts, name) !== undefined;
    return (kind === "#") === known ? body : "";
  });
  const filled = sections.replace(VARIABLE, (_match, path: string) => {
    if (path === "industry.phrase") return industryPhrase;
    return factValue(facts, path.slice("business.".length)) ?? "";
  });
  // A section left out can leave two spaces or a space before a full stop behind.
  return filled.replace(/[ \t]{2,}/g, " ").replace(/ +([.,;:!?])/g, "$1").replace(/ +\n/g, "\n").trim();
}

/** Every placeholder a text uses, as written, such as business.phone or #business.city. */
export function starterPlaceholders(text: string): string[] {
  return [...text.matchAll(ANY_TAG)].map((match) => match[0].slice(2, -2).trim());
}

/** Placeholders that aren't facts the renderer knows, or sections that don't close: what the build refuses. */
export function invalidStarterPlaceholders(text: string): string[] {
  const problems: string[] = [];
  const open: string[] = [];
  for (const tag of starterPlaceholders(text)) {
    const name = tag.replace(/^[#^/]/, "");
    if (tag === "industry.phrase") continue;
    if (!name.startsWith("business.") || !(STARTER_FACTS as readonly string[]).includes(name.slice("business.".length))) {
      problems.push(tag);
      continue;
    }
    if (tag.startsWith("#") || tag.startsWith("^")) {
      if (open.length) problems.push(`${tag} inside ${open[open.length - 1]}`);
      open.push(tag);
    } else if (tag.startsWith("/")) {
      const last = open.pop();
      if (!last || last.slice(1) !== name) problems.push(tag);
    }
  }
  return [...problems, ...open];
}

/**
 * A phone number as an answer writes it: a North American number as
 * +1 604-555-0100, any other as stored, in E.164.
 */
export function formatStarterPhone(e164: string): string {
  const northAmerican = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164.trim());
  return northAmerican ? `+1 ${northAmerican[1]}-${northAmerican[2]}-${northAmerican[3]}` : e164.trim();
}

export type StarterHoursWindow = { dayOfWeek: number; openMinutes: number; closeMinutes: number };

const DAY_NAMES: Record<StarterTemplateLocale, readonly string[]> = {
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  fr: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
};
// Monday first, as people say a week.
const WEEK = [1, 2, 3, 4, 5, 6, 0];

function clock(minutes: number, locale: StarterTemplateLocale): string {
  const hour = Math.floor(minutes / 60) % 24;
  const minute = minutes % 60;
  if (locale === "fr") return minute ? `${hour} h ${String(minute).padStart(2, "0")}` : `${hour} h`;
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

function windowText(window: StarterHoursWindow, locale: StarterTemplateLocale): string {
  if (window.openMinutes <= 0 && window.closeMinutes >= 1440) return locale === "fr" ? "24 heures sur 24" : "open 24 hours";
  return locale === "fr"
    ? `de ${clock(window.openMinutes, locale)} à ${clock(window.closeMinutes, locale)}`
    : `${clock(window.openMinutes, locale)} to ${clock(window.closeMinutes, locale)}`;
}

/**
 * Opening hours as a sentence a receptionist can read out, Monday first, with
 * days that keep the same hours run together: "Monday to Friday, 9:00 AM to
 * 5:00 PM; Saturday, 10:00 AM to 2:00 PM. Closed Sunday." Undefined when no
 * hours are set, which is "not set", not "closed every day".
 */
export function formatStarterHours(windows: readonly StarterHoursWindow[], locale: StarterTemplateLocale): string | undefined {
  if (!windows.length) return undefined;
  const names = DAY_NAMES[locale];
  const dayText = WEEK.map((day) => windows.filter((window) => window.dayOfWeek === day).sort((left, right) => left.openMinutes - right.openMinutes).map((window) => windowText(window, locale)).join(locale === "fr" ? " et " : " and "));
  const runs: Array<{ from: number; to: number; text: string }> = [];
  dayText.forEach((text, index) => {
    const last = runs[runs.length - 1];
    if (last && last.text === text && last.to === index - 1) last.to = index;
    else runs.push({ from: index, to: index, text });
  });
  const span = (run: { from: number; to: number }) => {
    const from = names[WEEK[run.from]!]!;
    const to = names[WEEK[run.to]!]!;
    if (run.from === run.to) return from;
    if (run.to === run.from + 1) return locale === "fr" ? `${from} et ${to}` : `${from} and ${to}`;
    return locale === "fr" ? `du ${from} au ${to}` : `${from} to ${to}`;
  };
  const open = runs.filter((run) => run.text).map((run) => `${span(run)}, ${run.text}`);
  const closed = runs.filter((run) => !run.text).map(span);
  const openText = open.join(locale === "fr" ? " ; " : "; ");
  if (!closed.length) return `${openText}.`;
  return locale === "fr" ? `${openText}. Fermé : ${closed.join(", ")}.` : `${openText}. Closed ${closed.join(", ")}.`;
}
