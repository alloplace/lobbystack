import { brandFileMatched, brandImage, currentBrand, type ResolvedBrand } from "./brands/resolve";
import type { BrandImage, BrandText } from "./brands/types";
import { DEFAULT_APP_NAME, normalizeAppName } from "./brandName";
import { normalizeInterfaceLocale } from "./locales";

// The name and logo a deployment shows in place of LobbyStack.
//
// A brand file under brands/ sets them when the deployment's domain or
// BRAND_PRESET picks one, or when it's the only brand besides LobbyStack
// (brands/resolve.ts). Otherwise the deployment's first owner picks them in
// onboarding and the database keeps them, and LobbyStack fills in whatever
// nobody chose.

// The name and logo rules themselves are in brandName.ts, which reads no brand file.
export { DEFAULT_APP_NAME, MAX_APP_NAME_LENGTH, normalizeAppName, normalizeLogoUrl } from "./brandName";

export type BrandingField = "appName" | "logoUrl";

export type BrandingSource = "file" | "database" | "default";

/** The largest logo onboarding accepts, in bytes. */
export const MAX_BRAND_LOGO_BYTES = 256 * 1024;

export const brandLogoContentTypes = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"] as const;

export type BrandLogoContentType = (typeof brandLogoContentTypes)[number];

/** Where the admin serves a logo saved in the database. */
export const BRAND_LOGO_PATH = "/api/branding/logo";

export type Branding = {
  appName: string;
  /** The logo's URL, or null for the built-in LobbyStack mark. */
  logoUrl: string | null;
  sources: Record<BrandingField, BrandingSource>;
};

/** The deployment's saved choice. A null field was left to the default. */
export type SavedBranding = {
  appName: string | null;
  /** A digest of the saved logo, so its URL changes whenever the logo does. */
  logoVersion: string | null;
};

/**
 * Who the deployment's emails come from: EMAIL_FROM, with a matched brand
 * file's name in front when it holds only an address. Onboarding's saved name
 * is in the database, so a deployment without a brand file keeps EMAIL_FROM as
 * it is.
 */
export function emailSender(environment: Record<string, string | undefined>, brand: ResolvedBrand = currentBrand()): string {
  const from = environment.EMAIL_FROM?.trim();
  if (!from) return namedSender(brand.appName, "no-reply@localhost");
  return brandFileMatched(brand) && !from.includes("<") ? namedSender(brand.appName, from) : from;
}

// Quoted, so a name such as "AlloPlace (dev)" isn't read as an address comment.
function namedSender(name: string, address: string): string {
  return `"${name.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}" <${address}>`;
}

/**
 * The logo emails show above the deployment's name: the brand file's email
 * logo under the deployment's address. None without one, or without an
 * address to load it from.
 */
export function brandEmailLogo(brand: ResolvedBrand = currentBrand()): BrandImage | null {
  return brandImage(brand, brand.emailLogo);
}

/** The accent of a brand without one: the website widget's default colour. */
export const DEFAULT_BRAND_ACCENT_COLOR = "#0f766e";

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** A colour as #rrggbb in lowercase, or null when the value isn't a #rgb or #rrggbb colour. */
export function normalizeAccentColor(value: unknown): string | null {
  if (typeof value !== "string" || !HEX_COLOR.test(value.trim())) return null;
  const digits = value.trim().slice(1).toLowerCase();
  return `#${digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits}`;
}

/**
 * The colour of the deployment's public pages: the field behind a business's
 * chat on its profile page, today's row in its hours and the logo tile. It is
 * the brand's accent, else the default. Text on it is black or white,
 * whichever reads better.
 */
export function brandAccentColor(brand: Pick<ResolvedBrand, "accentColor"> = currentBrand()): string {
  return brand.accentColor ?? DEFAULT_BRAND_ACCENT_COLOR;
}

/** The WCAG relative luminance of a #rgb or #rrggbb colour, from 0 (black) to 1 (white). Anything else counts as black. */
function relativeLuminance(color: string): number {
  const digits = normalizeAccentColor(color)?.slice(1) ?? "000000";
  const [red, green, blue] = [0, 2, 4].map((start) => {
    const channel = Number.parseInt(digits.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

/** The WCAG contrast ratio of two colours, from 1 (the same) to 21 (black on white). */
export function contrastRatio(first: string, second: string): number {
  const [lighter, darker] = [relativeLuminance(first), relativeLuminance(second)].sort((a, b) => b - a);
  return (lighter! + 0.05) / (darker! + 0.05);
}

/** Black or white, whichever contrasts more with a #rrggbb colour (a yellow gets black). */
export function readableTextOn(color: string): "#000000" | "#ffffff" {
  const luminance = relativeLuminance(color);
  // Contrast ratios against black (luminance 0) and against white (luminance 1).
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? "#000000" : "#ffffff";
}

/** The page backgrounds of the admin's light and dark themes (`--background` in theme.css). */
export const PAGE_BACKGROUNDS = { light: "#ffffff", dark: "#0a0a0a" } as const;

/**
 * The colours a page draws from the brand's accent. The accent fills buttons
 * and panels with black or white text on it. It colours text, lines and focus
 * rings on the page itself only where it contrasts enough with that theme's
 * background (4.5:1 for text, 3:1 for lines); elsewhere those take the
 * page's own text colour, so a pale yellow never becomes yellow text on
 * white and a dark navy never disappears in dark mode.
 */
export type BrandPalette = {
  accent: string;
  onAccent: "#000000" | "#ffffff";
  /** The accent as text on each theme's page, or null where the page's own text colour stands in. */
  text: Record<keyof typeof PAGE_BACKGROUNDS, string | null>;
  /** The accent as a line, outline or focus ring on each theme's page, or null where the page's own text colour stands in. */
  line: Record<keyof typeof PAGE_BACKGROUNDS, string | null>;
};

export function brandPalette(accent: string = brandAccentColor()): BrandPalette {
  const color = normalizeAccentColor(accent) ?? DEFAULT_BRAND_ACCENT_COLOR;
  const passes = (minimum: number) => (theme: keyof typeof PAGE_BACKGROUNDS) => (contrastRatio(color, PAGE_BACKGROUNDS[theme]) >= minimum ? color : null);
  const text = passes(4.5);
  const line = passes(3);
  return {
    accent: color,
    onAccent: readableTextOn(color),
    text: { light: text("light"), dark: text("dark") },
    line: { light: line("light"), dark: line("dark") },
  };
}

/** Words from a brand file in the reader's language, or in English for a language it has none in. */
export function localizedBrandText(value: BrandText, locale: string | null | undefined): string {
  return value[normalizeInterfaceLocale(locale) ?? "en"];
}

/** The URL of a logo saved in the database, versioned so browsers may cache it for good. */
export function savedBrandLogoUrl(logoVersion: string): string {
  return `${BRAND_LOGO_PATH}?v=${encodeURIComponent(logoVersion)}`;
}

type BrandForBranding = Pick<ResolvedBrand, "source" | "appName" | "logoUrl">;

/**
 * Each field from a matched brand file, else the saved choice, else the
 * default brand. Without a brand, the default is LobbyStack.
 */
export function resolveBranding(input: { saved: SavedBranding | null; brand?: BrandForBranding }): Branding {
  const file = input.brand && brandFileMatched(input.brand) ? input.brand : null;
  const savedName = file ? null : normalizeAppName(input.saved?.appName);
  const savedLogo = !file && input.saved?.logoVersion ? savedBrandLogoUrl(input.saved.logoVersion) : null;
  const fallbackName = input.brand?.appName ?? DEFAULT_APP_NAME;
  const fallbackLogo = input.brand?.logoUrl ?? null;
  return {
    appName: file?.appName ?? savedName ?? fallbackName,
    logoUrl: file ? file.logoUrl : savedLogo ?? fallbackLogo,
    sources: {
      appName: file ? "file" : savedName ? "database" : "default",
      logoUrl: file ? "file" : savedLogo ? "database" : "default",
    },
  };
}

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  return bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte);
}

// Markup that can run script or pull in other documents when an SVG is opened
// on its own, plus entity declarations, which can expand without bound. The
// logo route also serves every SVG under a sandboxed content policy.
const UNSAFE_SVG_PATTERNS = [
  /<\s*script\b/i,
  /<\s*foreignObject\b/i,
  /<\s*(?:iframe|embed|object)\b/i,
  /<!ENTITY/i,
  /<!DOCTYPE[^>]*\[/i,
  /\son[a-z]+\s*=/i,
  /javascript\s*:/i,
  /data\s*:\s*text\/html/i,
];

function svgMarkup(bytes: Uint8Array): string | null {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  // Skip the byte order mark, XML declaration, comments and doctype before the root element.
  const prologue = /^\uFEFF?\s*(?:<\?xml[^>]*\?>\s*)?(?:(?:<!--[\s\S]*?-->|<!DOCTYPE[^>[]*>)\s*)*/i.exec(text)?.[0] ?? "";
  const root = text.slice(prologue.length);
  if (!/^<svg[\s>]/.test(root) || !/xmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/.test(root)) return null;
  return text;
}

/**
 * The image type of an uploaded logo, read from its bytes rather than the name
 * or type the browser sent, or null when it isn't a PNG, JPEG, WebP or a plain
 * SVG with no script in it.
 */
export function brandLogoContentType(bytes: Uint8Array): BrandLogoContentType | null {
  if (bytes.length === 0 || bytes.length > MAX_BRAND_LOGO_BYTES) return null;
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  const svg = svgMarkup(bytes);
  if (svg !== null && !UNSAFE_SVG_PATTERNS.some((pattern) => pattern.test(svg))) return "image/svg+xml";
  return null;
}
