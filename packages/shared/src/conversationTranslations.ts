import { isRuntimeLocale, type RuntimeLocale } from "./locales";

// Translated transcripts (docs/features/translations.md): each call turn and
// chat or text message can carry a translation into the business's
// translation language, beside the language it was in.

/** The business's translation language: one of the languages calls open in, or null for Off. */
export type TranslationLocale = RuntimeLocale | null;

/** A message's translation is done within seconds; one still waiting after this needs Translate. */
export const MESSAGE_TRANSLATION_WAIT_MS = 2 * 60_000;

/** True for a translation language a business can choose, null (Off) included. */
export function isTranslationLocale(value: unknown): value is TranslationLocale {
  return value === null || isRuntimeLocale(value);
}

// "und" is ISO 639's code for a language that can't be told, "zxx" for no
// language at all and "mul" for several: none of them names one.
const NOT_A_LANGUAGE = new Set(["und", "zxx", "mul", "mis"]);

/**
 * The language a turn or message was in as its primary ISO 639 code, such as
 * "es" for "es-MX", or null when the value names none. Callers can speak
 * languages calls don't open in, so any two- or three-letter code passes.
 */
export function normalizeSpokenLanguage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const primary = value.trim().toLowerCase().split(/[-_]/)[0] ?? "";
  return /^[a-z]{2,3}$/.test(primary) && !NOT_A_LANGUAGE.has(primary) ? primary : null;
}
