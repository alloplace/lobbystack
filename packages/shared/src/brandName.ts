// The deployment's name and logo address as every page shows them. Nothing here
// reads a brand file, so the website widget, which needs only these, never
// downloads the brands' plans and knowledge that branding.ts brings along.

export const DEFAULT_APP_NAME = "LobbyStack";

export const MAX_APP_NAME_LENGTH = 40;

// Control, format and line separator characters, bidirectional overrides among
// them, would let a name rearrange or hide the text around it.
const UNSAFE_NAME_CHARACTERS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/** A name as the deployment shows it, or null when the value can't be one. */
export function normalizeAppName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!name || name.length > MAX_APP_NAME_LENGTH || UNSAFE_NAME_CHARACTERS.test(name)) return null;
  return name;
}

/**
 * A logo address the dashboard's content policy loads: an https URL, or a path
 * on the dashboard's own origin such as /brand/logo.svg. Anything else is null.
 */
export function normalizeLogoUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/")) {
    return trimmed.startsWith("//") || /[\s\\]/.test(trimmed) ? null : trimmed;
  }
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}
