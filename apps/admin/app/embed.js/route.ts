import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { WIDGET_APPEARANCE_GLOBAL, type WidgetAppearance } from "@lobbystack/shared";

import { loadWidgetAppearance } from "@/lib/widget-keys";

export const runtime = "nodejs";

const STUB = "/* LobbyStack widget loader is unavailable. Run `pnpm --filter @lobbystack/embed build`. */";
const EMBED_FILE = path.join(process.cwd(), "public", "embed", "embed.js");
// Widget keys are base64url after their prefix; anything else is not a key.
const WIDGET_KEY_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

// The loader changes only with a deploy, so a production server reads it once. A
// development server reads it on each request, to serve a loader just rebuilt.
let embedFile: Promise<string> | null = null;
function readLoader(): Promise<string> {
  if (process.env.NODE_ENV !== "production") return readFile(EMBED_FILE, "utf8");
  embedFile ??= readFile(EMBED_FILE, "utf8").catch((error: unknown) => {
    embedFile = null;
    throw error;
  });
  return embedFile;
}

/**
 * With `?key=`, the loader starts by recording the bubble look the dashboard
 * saved for that key, so a change there reaches the website without a new
 * snippet. A failed lookup serves the plain loader, which falls back to the
 * script tag's attributes.
 */
async function appearancePrelude(key: string | null): Promise<string> {
  if (!key || !WIDGET_KEY_PATTERN.test(key)) return "";
  let appearance: WidgetAppearance | null = null;
  try {
    appearance = await loadWidgetAppearance(key);
  } catch {
    return "";
  }
  if (!appearance) return "";
  const global = `window[${JSON.stringify(WIDGET_APPEARANCE_GLOBAL)}]`;
  return `${global}=${global}||{};${global}[${JSON.stringify(key)}]=${JSON.stringify(appearance)};\n`;
}

/** Whether the browser's copy, named by `If-None-Match`, is this one (compared weakly, as RFC 9110 asks). */
function browserHas(request: Request, tag: string): boolean {
  const held = request.headers.get("if-none-match");
  return held !== null && held.split(",").some((entry) => entry.trim().replace(/^W\//, "") === tag);
}

export async function GET(request: Request) {
  const key = new URL(request.url).searchParams.get("key");
  try {
    const script = `${await appearancePrelude(key)}${await readLoader()}`;
    const tag = `"${createHash("sha256").update(script).digest("base64url").slice(0, 27)}"`;
    const headers = {
      "content-type": "application/javascript; charset=utf-8",
      // A keyed loader carries the saved look, so it may only be cached briefly; a browser asking
      // again after that minute gets 304 and no loader when nothing changed. next.config.ts sends
      // the same Cache-Control, and on a production server its value is the one that counts.
      "cache-control": key ? "public, max-age=60, s-maxage=60" : "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400",
      // Weak, because the server may send the same loader compressed or not.
      etag: `W/${tag}`,
      "x-content-type-options": "nosniff",
    };
    if (browserHas(request, tag)) return new Response(null, { status: 304, headers });
    return new Response(script, { headers });
  } catch {
    // The generated asset is copied into public/embed during the build.
  }

  return new Response(STUB, {
    headers: {
      "content-type": "application/javascript; charset=utf-8",
      "cache-control": "public, max-age=60",
      "x-content-type-options": "nosniff",
    },
  });
}
