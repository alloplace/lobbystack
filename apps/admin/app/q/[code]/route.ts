import { followEntryLink } from "@lobbystack/domain";

import { loadBranding } from "@/lib/branding";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";
import { localeTag } from "@/lib/locale";
import { localeFromRequestHeaders } from "@/lib/locale-request";
import { serverTranslator } from "@/lib/server-translation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A QR sign's short link, /q/<code> (followEntryLink): it counts the scan and
// opens the page of the receptionist the link names, or the business page
// when the link or that receptionist is paused or archived. While the business
// page isn't published, every page it could open is a 404, so the link
// answers 404 itself and counts nothing. The link can be pointed elsewhere at
// any time, so the redirect is temporary and never cached. Nothing about the
// visitor is kept.
//
// An external link (migration 0184) counts the scan the same way and then
// opens its web address as it was saved, on another website, with nothing
// added to it and no referrer; while it's paused it opens the business page.
// It answers 404 too while the business page isn't published.
//
// A receptionist that runs a survey (docs/features/surveys.md) gets the code
// in its page's address as ?via=<code>, so a response the visitor starts on
// that page, in its chat or on a call from it, can name the sign that brought
// them. Where receptionists are listings, so does the business page a paused
// or archived listing's sign opens, so its chat and calls can say that
// listing isn't taking questions. Any other page's address stays as it was.

type Params = { params: Promise<{ code: string }> };

const escape = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** What a scan of a code that opens nothing shows, in the visitor's language. */
async function notFound(request: Request): Promise<Response> {
  const { locale } = localeFromRequestHeaders(request.headers);
  const branding = await loadBranding().catch(() => null);
  const t = serverTranslator(locale, "profile", branding?.appName);
  const body = `<!doctype html><html lang="${localeTag(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escape(t("entryLink.notFound.title"))}</title></head>`
    + `<body style="margin:0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#fff;color:#000;color-scheme:light">`
    + `<main style="box-sizing:border-box;max-width:720px;min-height:100svh;margin:0 auto;padding:64px 20px;display:flex;flex-direction:column;justify-content:center;gap:16px">`
    + `<h1 style="margin:0;font-size:40px;line-height:1;font-weight:780;letter-spacing:-0.035em">${escape(t("entryLink.notFound.title"))}</h1>`
    + `<p style="margin:0;font-size:17px;line-height:1.55;color:#3D3D3D">${escape(t("entryLink.notFound.body"))}</p>`
    + `</main></body></html>`;
  return new Response(body, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" } });
}

async function follow(request: Request, code: string, count: boolean): Promise<Response> {
  let destination;
  try {
    destination = await followEntryLink(createWorkerDomainContext(), { code, count });
  } catch (error) {
    // The sign can't open its page right now; the visitor can scan again.
    void reportServerError(error, { operation: "entry_link.follow", route: "/q/[code]" });
    return new Response("The page couldn't open. Try again in a moment.", { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "private, no-store", "retry-after": "5" } });
  }
  if (!destination) return await notFound(request);
  if (destination.kind === "external") {
    return new Response(null, { status: 307, headers: { location: destination.url, "cache-control": "private, no-store", "referrer-policy": "no-referrer" } });
  }
  // A relative address keeps the visitor on the domain the sign named. The page's language choice, if any, goes along,
  // and the sign's code for a receptionist that runs a survey.
  // The proxy and next.config.ts send the same referrer policy (entryLinkSecurityHeaders), since their headers replace a route's.
  const language = new URL(request.url).searchParams.get("lng");
  const via = destination.survey || destination.inactiveReceptionistId;
  const query = [language && /^[a-z]{2}$/.test(language) ? `lng=${language}` : "", via ? `via=${destination.code}` : ""].filter(Boolean).join("&");
  const location = query ? `${destination.path}?${query}` : destination.path;
  return new Response(null, { status: 307, headers: { location, "cache-control": "private, no-store", "referrer-policy": "no-referrer" } });
}

export async function GET(request: Request, { params }: Params) {
  return await follow(request, (await params).code, true);
}

// A link preview or a checker only looks: it isn't a scan.
export async function HEAD(request: Request, { params }: Params) {
  return await follow(request, (await params).code, false);
}
