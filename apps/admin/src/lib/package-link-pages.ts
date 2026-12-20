import { infoPackageItemKind, intlLocale, normalizeInterfaceLocale, type InterfaceLocale } from "@lobbystack/shared";
import type { InfoPackageLinkItem, InfoPackageLinkSource } from "@lobbystack/domain";

import { localeTag } from "./locale";
import { serverTranslator } from "./server-translation";

// The pages a package email's links open (docs/features/info-packages.md#links-and-unsubscribing):
// /d/<token>, the documents, and /u/<token>, unsubscribing. Strangers open
// them from an email, or from a website chat that showed the link
// (docs/features/info-packages.md#share-a-link-in-a-chat), so they are plain
// HTML written on the server, in the email's or the chat's language, with no
// script, no cookie and nothing for search engines. The words come from the
// packageLinks namespace; where they'd say to reply to the email, a chat's
// link says to ask in the chat instead (`via`).

export type PackageLinkMessage = "off" | "expired" | "missing" | "unavailable";

const escape = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** The language of a page: the email's, else the visitor's. */
export function packageLinkLocale(emailLocale: string | null | undefined, visitorLocale: InterfaceLocale): InterfaceLocale {
  return normalizeInterfaceLocale(emailLocale) ?? visitorLocale;
}

function translator(locale: InterfaceLocale, appName: string) {
  return serverTranslator(locale, "packageLinks", appName);
}

/** A whole page around its main content, in the plain style of the QR link's page. */
function page(locale: InterfaceLocale, title: string, main: string, footer?: string): string {
  return `<!doctype html><html lang="${localeTag(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><title>${escape(title)}</title></head>`
    + `<body style="margin:0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#fff;color:#000;color-scheme:light">`
    + `<main style="box-sizing:border-box;max-width:720px;min-height:100svh;margin:0 auto;padding:64px 20px;display:flex;flex-direction:column;justify-content:center;gap:16px">`
    + main
    + (footer ? `<p style="margin:24px 0 0;font-size:14px;line-height:1.5;color:#6B6B6B">${escape(footer)}</p>` : "")
    + `</main></body></html>`;
}

const heading = (text: string) => `<h1 style="margin:0;font-size:40px;line-height:1.05;font-weight:780;letter-spacing:-0.035em;overflow-wrap:anywhere">${escape(text)}</h1>`;
const paragraph = (text: string, color = "#3D3D3D") => `<p style="margin:0;font-size:17px;line-height:1.55;color:${color}">${escape(text)}</p>`;
const BUTTON = "display:inline-block;box-sizing:border-box;padding:10px 18px;border-radius:12px;background:#000;color:#fff;font-size:16px;font-weight:600;text-decoration:none;border:0;cursor:pointer;font-family:inherit";

function formatDate(date: Date, locale: InterfaceLocale, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "long", timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: "long", timeZone: "UTC" }).format(date);
  }
}

function formatSize(bytes: number, locale: InterfaceLocale): string {
  const megabytes = bytes >= 1024 * 1024;
  return new Intl.NumberFormat(intlLocale(locale), { style: "unit", unit: megabytes ? "megabyte" : "kilobyte", maximumFractionDigits: megabytes ? 1 : 0 })
    .format(megabytes ? bytes / (1024 * 1024) : Math.max(1, Math.round(bytes / 1024)));
}

/** Where the page asks for the documents again: by replying to the email, in the website chat, or by replying to the text. */
function askAgain(via: InfoPackageLinkSource | undefined): "" | "Chat" | "Text" {
  return via === "chat" ? "Chat" : via === "text" ? "Text" : "";
}

/** The download page: the package's files and links, each behind its own address, and until when they work. */
export function packageDownloadPage(input: {
  locale: InterfaceLocale;
  appName: string;
  token: string;
  packageName: string;
  senderName: string;
  expiresAt: Date;
  timeZone: string;
  items: InfoPackageLinkItem[];
  /** Where the link was given; an email's when left out. */
  via?: InfoPackageLinkSource | undefined;
}): string {
  const t = translator(input.locale, input.appName);
  const rows = input.items.map((item, index) => {
    const kind = infoPackageItemKind(item.contentType, item.kind === "link");
    const details = [t(`download.kinds.${kind}`), item.kind === "file" && item.sizeBytes ? formatSize(item.sizeBytes, input.locale) : ""].filter(Boolean).join(" · ");
    const href = `/d/${encodeURIComponent(input.token)}/${encodeURIComponent(item.id)}`;
    return `<li style="display:flex;align-items:center;justify-content:space-between;gap:16px;padding:16px 0;border-top:1px solid #E5E5E5">`
      + `<div style="min-width:0"><p id="item-${index}" style="margin:0;font-size:17px;font-weight:600;line-height:1.4;overflow-wrap:anywhere">${escape(item.name)}</p>`
      + `<p style="margin:2px 0 0;font-size:14px;color:#6B6B6B">${escape(details)}</p></div>`
      + `<a href="${escape(href)}" rel="noreferrer" aria-describedby="item-${index}" style="${BUTTON};flex-shrink:0">${escape(t(item.kind === "link" ? "download.open" : "download.download"))}</a></li>`;
  }).join("");
  const main = heading(t("download.title", { packageName: input.packageName }))
    + paragraph(t("download.from", { senderName: input.senderName }), "#6B6B6B")
    + (input.items.length
      ? paragraph(t("download.intro")) + `<ul style="list-style:none;margin:8px 0 0;padding:0;border-bottom:1px solid #E5E5E5">${rows}</ul>`
        + paragraph(t("download.expires", { date: formatDate(input.expiresAt, input.locale, input.timeZone) }), "#6B6B6B")
      : paragraph(t(`download.empty${askAgain(input.via)}`)));
  return page(input.locale, input.packageName, main, t("footer", { senderName: input.senderName }));
}

/** Why a link opens no documents: turned off, expired, unknown, or the page failing. A chat's or a text's link that is off or expired says to ask there. */
export function packageLinkMessagePage(input: { locale: InterfaceLocale; appName: string; message: PackageLinkMessage; via?: InfoPackageLinkSource | undefined }): string {
  const t = translator(input.locale, input.appName);
  const where = input.message === "off" || input.message === "expired" ? askAgain(input.via) : "";
  return page(input.locale, t(`${input.message}.title`), heading(t(`${input.message}.title`)) + paragraph(t(`${input.message}.body${where}`)));
}

/** The unsubscribe page: a button that asks before it stops anything, or the word that it has. */
export function packageUnsubscribePage(input: { locale: InterfaceLocale; appName: string; token: string; senderName: string; unsubscribed: boolean }): string {
  const t = translator(input.locale, input.appName);
  const footer = t("footer", { senderName: input.senderName });
  if (input.unsubscribed) {
    return page(input.locale, t("unsubscribe.doneTitle"), heading(t("unsubscribe.doneTitle")) + paragraph(t("unsubscribe.doneBody", { senderName: input.senderName })), footer);
  }
  const form = `<form method="post" action="/u/${escape(encodeURIComponent(input.token))}" style="margin:8px 0 0"><button type="submit" style="${BUTTON}">${escape(t("unsubscribe.button"))}</button></form>`;
  return page(input.locale, t("unsubscribe.title"), heading(t("unsubscribe.title")) + paragraph(t("unsubscribe.body", { senderName: input.senderName })) + form, footer);
}

/** A page of these as a response: never stored, never indexed, and sending no referrer on. */
export function packageLinkResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" },
  });
}
