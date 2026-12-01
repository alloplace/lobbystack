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
// business named "{{business.phone}}" or "**Bold**" reads as just that, and the
// tidying of the template's own spaces leaves a value's alone.

/** The facts a managed answer may use. */
export const STARTER_FACTS = ["name", "phone", "email", "website", "city", "hours"] as const;
export type StarterFact = (typeof STARTER_FACTS)[number];

/** The business's facts, as the loader reads them. A missing or blank fact counts as unknown. */
export type StarterFacts = { name: string } & Partial<Record<Exclude<StarterFact, "name">, string | null | undefined>>;

const OPEN = /^([#^])business\.([a-z]+)$/;
const CLOSE = /^\/business\.([a-z]+)$/;
const VARIABLE = /^\s*(business\.[a-z]+|industry\.phrase)\s*$/;

type Piece = { text: string } | { tag: string; raw: string };

/**
 * The text cut at its tags in one pass: a tag runs from "{{" to the next
 * "}}". Regular expressions that looked for a section's end from each tag
 * that opens one took time growing with the square of the text's length on
 * text full of tags that never close.
 */
function pieces(text: string): Piece[] {
  const parts: Piece[] = [];
  let from = 0;
  while (from < text.length) {
    const start = text.indexOf("{{", from);
    const end = start < 0 ? -1 : text.indexOf("}}", start + 2);
    if (end < 0) {
      parts.push({ text: text.slice(from) });
      break;
    }
    if (start > from) parts.push({ text: text.slice(from, start) });
    parts.push({ tag: text.slice(start + 2, end), raw: text.slice(start, end + 2) });
    from = end + 2;
  }
  return parts;
}

function factValue(facts: StarterFacts, name: string): string | undefined {
  if (!(STARTER_FACTS as readonly string[]).includes(name)) return undefined;
  const value = facts[name as StarterFact];
  // One line of plain text: a fact never adds a heading or a list to an answer.
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text || undefined;
}

// The punctuation a space left by a dropped section goes before. French sets a
// space before : ; ! and ?, as its templates write them, so only the space
// before a full stop or a comma goes there.
const SPACE_BEFORE: Record<StarterTemplateLocale, RegExp> = { en: / ([.,;:!?])/g, fr: / ([.,])/g };

/**
 * Fills a managed answer's placeholders with the business's facts. A tag may
 * have spaces inside its braces, as the build's check reads it.
 */
export function renderStarterText(template: string, facts: StarterFacts, industryPhrase: string, locale: StarterTemplateLocale = "en"): string {
  const parts = pieces(template);
  // Whether a section's end comes later, found from the back: a tag that opens
  // a section that never ends is left as written.
  const ends = new Set<string>();
  const ended = parts.map(() => false);
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index]!;
    if (!("tag" in part)) continue;
    const open = OPEN.exec(part.tag.trim());
    if (open) ended[index] = ends.has(open[2]!);
    const close = CLOSE.exec(part.tag.trim());
    if (close) ends.add(close[1]!);
  }
  // The answer in runs: the template's own text, and each fact as the business has it.
  const runs: Array<{ text: string; fact: boolean }> = [];
  const add = (text: string, fact = false) => {
    if (!text) return;
    const last = runs[runs.length - 1];
    // The template's text on both sides of a section left out reads as one run.
    if (last && !last.fact && !fact) last.text += text;
    else runs.push({ text, fact });
  };
  // The open section, if any. Sections don't nest: until its end, every other tag in it is text.
  let section: { name: string; keep: boolean } | undefined;
  parts.forEach((part, index) => {
    if (!("tag" in part)) {
      if (section?.keep !== false) add(part.text);
      return;
    }
    if (section) {
      if (CLOSE.exec(part.tag.trim())?.[1] === section.name) {
        section = undefined;
        return;
      }
      if (!section.keep) return;
    } else {
      const open = OPEN.exec(part.tag.trim());
      if (open && ended[index]) {
        const known = factValue(facts, open[2]!) !== undefined;
        section = { name: open[2]!, keep: (open[1] === "#") === known };
        return;
      }
    }
    const path = VARIABLE.exec(part.tag)?.[1];
    if (!path) add(part.raw);
    else if (path === "industry.phrase") add(industryPhrase);
    else add(factValue(facts, path.slice("business.".length)) ?? "", true);
  });
  // A section left out can leave two spaces or a space before a full stop behind
  // in the template's text. Each run of spaces and tabs becomes one space first,
  // so the next two need only look for a single space, which takes no
  // backtracking. A fact keeps the spaces it has: a business named
  // "Salon : Spa" is called that.
  const tidy = (text: string) => text.replace(/[ \t]{2,}/g, " ").replace(SPACE_BEFORE[locale], "$1").replace(/ \n/g, "\n");
  return runs.map((run) => run.fact ? run.text : tidy(run.text)).join("").trim();
}

/** Every placeholder a text uses, as written, such as business.phone or #business.city. */
export function starterPlaceholders(text: string): string[] {
  return pieces(text).flatMap((part) => ("tag" in part ? [part.tag.trim()] : []));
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
