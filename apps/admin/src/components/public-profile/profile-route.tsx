import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache, type ReactElement } from "react";

import { followEntryLink, getPublicProfilePage, inactiveReceptionistByHandle } from "@lobbystack/domain";
import { brandAccentColor, brandLinks, currentBrand, isReceptionistHandle, normalizeEntryLinkCode, readableTextOn, receptionistsAreListings } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";

import { getSession } from "@/lib/auth";
import { loadBranding } from "@/lib/branding";
import { brandLogoSrc } from "@/lib/branding-snapshot";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { LOCALE_LABEL_KEYS, SUPPORTED_LOCALES, type SupportedLocale } from "@/lib/locale";
import { localeFromRequestHeaders, NONCE_HEADER } from "@/lib/locale-request";
import { businessPageAddress, profileAlternates, profileDescription, profileTitle, receptionistPageDescription, receptionistPageTitle, receptionistPageUrl, receptionistPicker } from "@/lib/public-profile-page";
import { serverTranslator } from "@/lib/server-translation";
import { createReceptionistPageToken } from "@/lib/widget-keys";

import { ProfilePage } from "./profile-page";

// What the business page, /profile/<slug>, and a receptionist's page,
// /profile/<slug>/<handle>, share: the lookup both the page and its metadata
// read, the metadata, and the page with its chat's signed receptionist token
// and the visitor's dropdown. A handle names the receptionist; null is the
// business page, which the default receptionist answers.
//
// A receptionist's page opened from a QR sign of a receptionist that runs a
// survey has the sign's code in its address, ?via=<code> (app/q/[code]/route.ts).
// The page checks the code and signs the sign's link into the chat's token,
// so the survey's response can name the sign (docs/features/surveys.md).
//
// Where receptionists are listings, the business page a paused or archived
// listing's sign opens has the sign's code too, and the business page a
// paused or archived listing's own address sends visitors to has the
// listing's handle, ?from=<handle>. The page checks either and signs the
// listing into the chat's token, so its chat and calls say that listing isn't
// taking questions.

// Business slugs are at most 120 characters, so a longer one is never a page.
const MAX_SLUG_LENGTH = 120;

/**
 * The page, read once for the page and its metadata. A page that isn't
 * published yet shows only to a signed-in member of its business, as a
 * preview. A handle that can't be one is never looked up.
 */
export const loadProfilePage = cache(async (slug: string, handle: string | null) => {
  if (!slug || slug.length > MAX_SLUG_LENGTH) return null;
  if (handle !== null && !isReceptionistHandle(handle.toLowerCase())) return null;
  const context = createWorkerDomainContext();
  const now = new Date();
  const published = await getPublicProfilePage(context, { slug, handle, now });
  if (published) return { found: published, now };
  const session = await getSession(new Headers(await headers())).catch(() => null);
  if (!session) return null;
  const preview = await getPublicProfilePage(context, { slug, handle, previewUserId: session.user.id, now });
  return preview ? { found: preview, now } : null;
});

async function pageLocale(): Promise<SupportedLocale> {
  return localeFromRequestHeaders(await headers()).locale;
}

export async function profileRouteMetadata(slug: string, handle: string | null): Promise<Metadata> {
  const [loaded, locale, branding] = await Promise.all([loadProfilePage(slug, handle), pageLocale(), loadBranding()]);
  const t = serverTranslator(locale, "profile", branding.appName);
  const logo = brandLogoSrc(branding);
  const icons = logo ? { icons: { icon: logo } } : {};
  // A receptionist that no longer has its own page sends visitors to the business page, which has its own metadata.
  if (!loaded || loaded.found.kind !== "page") return { title: t("notFound.title"), robots: { index: false, follow: false }, ...icons };
  const { profile, access } = loaded.found;
  const receptionistPage = handle !== null;
  const pageUrl = receptionistPageUrl(profile.slug, receptionistPage ? profile.receptionist?.handle ?? null : null);
  const title = receptionistPage ? receptionistPageTitle(profile, t) : profileTitle(profile, t);
  const description = receptionistPage ? receptionistPageDescription(profile, t) : profileDescription(profile, t);
  return {
    title,
    description,
    alternates: profileAlternates(pageUrl, locale),
    // A preview stays out of search results, and so do an unlisted receptionist's page and every page of a dev or test deployment.
    robots: profile.published && access.listed && currentBrand().indexing ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: "website", url: pageUrl, title, description },
    twitter: { card: "summary", title, description },
    ...icons,
  };
}

/** The page's own parts that its chat's, or Talk button's, token is signed from. */
type PageAccess = { businessId: string; widgetKeyId: string | null; receptionistId: string | null };

/**
 * The QR sign a page's address names with ?via=<code>, once the page has
 * checked it: the code as it is stored, its link, and where receptionists are
 * listings the paused or archived listing it was made for.
 */
type PageSign = { code: string; entryLinkId: string; cameFromReceptionistId?: string };

/**
 * The sign that brought the visitor, when the address names one that opens
 * this page's receptionist today. A code that is no link, another business's,
 * or one that opens another receptionist by now is left out, and so is one
 * that can't be looked up: the page and its chat never wait on it. Looking
 * counts no scan.
 */
async function pageSign(via: string | undefined, access: PageAccess): Promise<PageSign | null> {
  const code = normalizeEntryLinkCode(via);
  if (!code || !access.receptionistId) return null;
  try {
    const link = await followEntryLink(createWorkerDomainContext(), { code, count: false });
    // An external link opens a web address, never this page, while it's active.
    if (!link || link.kind !== "page" || link.businessId !== access.businessId || link.receptionistId !== access.receptionistId) return null;
    return { code: link.code, entryLinkId: link.entryLinkId, ...(link.inactiveReceptionistId ? { cameFromReceptionistId: link.inactiveReceptionistId } : {}) };
  } catch (error) {
    logEvent("error", "public_profile.entry_link_failed", { businessId: access.businessId, error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

/**
 * Where receptionists are listings, the paused or archived listing whose old
 * address, ?from=<handle>, sent the visitor to the business page. A handle
 * that names a live receptionist, the default one, or none, is left out, and
 * so is one that can't be looked up: the page and its chat never wait on it.
 */
async function pageCameFrom(from: string | undefined, access: PageAccess): Promise<string | undefined> {
  if (!from || !receptionistsAreListings()) return undefined;
  try {
    return await inactiveReceptionistByHandle(createWorkerDomainContext(), { businessId: access.businessId, handle: from }) ?? undefined;
  } catch (error) {
    logEvent("error", "public_profile.listing_lookup_failed", { businessId: access.businessId, error: error instanceof Error ? error.message : String(error) });
    return undefined;
  }
}

/**
 * The token the page's chat, or its Talk button, sends, naming the
 * receptionist that answers the page, the QR sign that brought the visitor
 * when the page has one, and a paused or archived listing the visitor came
 * for; only a published page with a widget signs one. A token that can't be
 * signed leaves the chat or the call to the widget key's receptionist rather
 * than the page without one.
 */
function pageToken(access: PageAccess, widget: boolean, sign: PageSign | null, cameFromReceptionistId: string | undefined): string | null {
  if (!widget || !access.widgetKeyId || !access.receptionistId) return null;
  try {
    return createReceptionistPageToken({ businessId: access.businessId, widgetKeyId: access.widgetKeyId, receptionistId: access.receptionistId, entryLinkId: sign?.entryLinkId, cameFromReceptionistId });
  } catch (error) {
    logEvent("error", "public_profile.receptionist_token_failed", { businessId: access.businessId, error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

/**
 * The page for the route: the business page with handle null, else the
 * receptionist's. `via` is the address's ?via=, the code of the QR sign that
 * opened the page; `from` the business page's ?from=, the handle of a paused
 * or archived listing whose address sent the visitor there.
 */
export async function renderProfileRoute(slug: string, handle: string | null, query: { via?: string | undefined; from?: string | undefined } = {}): Promise<ReactElement> {
  const [loaded, locale, branding] = await Promise.all([loadProfilePage(slug, handle), pageLocale(), loadBranding()]);
  if (!loaded) notFound();
  const { found, now } = loaded;
  // A paused or archived receptionist's page, or the default one's, is the business page.
  if (found.kind === "businessPage") redirect(businessPageAddress(found));
  const { profile, access } = found;
  const receptionistPage = handle !== null;
  const languageName = serverTranslator(locale, "common", branding.appName);
  const accent = brandAccentColor();
  // Only a page whose chat or Talk button gets a token has a use for the sign.
  const widget = profile.published && Boolean(profile.widgetKey);
  const sign = widget ? await pageSign(query.via, access) : null;
  // The listing the sign was made for, else the one whose old address the visitor followed: only the business page answers for one.
  const cameFromReceptionistId = sign?.cameFromReceptionistId ?? (widget && !receptionistPage ? await pageCameFrom(query.from, access) : undefined);
  return (
    <ProfilePage
      profile={profile}
      locale={locale}
      t={serverTranslator(locale, "profile", branding.appName)}
      now={now}
      pageUrl={receptionistPageUrl(profile.slug, receptionistPage ? profile.receptionist?.handle ?? null : null)}
      accent={accent}
      onAccent={readableTextOn(accent)}
      brand={{ appName: branding.appName, logoSrc: brandLogoSrc(branding), invertLogo: !branding.logoUrl, siteUrl: brandLinks().siteUrl }}
      mapsEmbedKey={process.env.GOOGLE_MAPS_EMBED_API_KEY?.trim() || null}
      languageNames={Object.fromEntries(SUPPORTED_LOCALES.map((language) => [language, languageName(LOCALE_LABEL_KEYS[language])])) as Record<SupportedLocale, string>}
      nonce={(await headers()).get(NONCE_HEADER) ?? undefined}
      receptionistToken={pageToken(access, widget, sign, cameFromReceptionistId)}
      picker={receptionistPicker(profile)}
      receptionistPage={receptionistPage}
      via={sign?.code}
      from={!sign?.cameFromReceptionistId && cameFromReceptionistId ? query.from : undefined}
    />
  );
}
