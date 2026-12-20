import type { KnowledgeToolResult } from "@lobbystack/domain";
import type { BusinessContextSnapshot } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";
import { tool, type ToolSet } from "ai";
import { z } from "zod";

import type { AgentToolContext } from "./tools";

// A call from the website chat's call button shows a web address in the chat
// window, under the call's captions, so the caller can click it
// (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat).
// Before this, nothing could put one there, yet on a 12-19 call GPT-Live said
// it had added a sign-up link to the window: it knew only that a package's
// link can show there.
//
// showWebAddress shows only an address the business gave: one in its facts
// (its view of the snapshot), or one findWebAddress found in its knowledge on
// this call, written in a passage or the page of the business's website a
// passage comes from. The home page of a site those name counts too. So the
// model can't show an address it made up or misspelled, and a caller can't
// get one of their own shown by asking for it. findWebAddress is a search of
// its own because searchKnowledge's passages go straight to GPT-Live
// (live/directAnswer.ts): the model never sees them, so it couldn't show one.

/** Where a call's addresses go, for its chat window to show: the worker keeps them (its callWindow.ts). */
export type WebAddressHooks = {
  /** Shows the address in the call's chat window. Resolves false when it can't. */
  show: (address: { label: string; url: string }) => Promise<boolean>;
};

/** What the result of a shown address tells GPT-Live, which hears it as it is (live/directAnswer.ts). */
export function webAddressShownText(label: string, site: string): string {
  return `The link to ${label} now shows in the chat window on the caller's screen, under the call's captions. It's on ${site}. Tell the caller in a few words that it's there. Never read out or spell the link.`;
}

const MAX_ADDRESS_LENGTH = 2_000;
const MAX_LABEL_LENGTH = 60;
// The fields of the snapshot that aren't the business's words: a package's
// items go out only through the package's own link or email (infoPackages.ts).
const SKIPPED_FIELDS = new Set(["infoPackages", "packagesOffered"]);

// An http(s) address written in text ends at a space, a quote, an angle
// bracket or a bracket, as Markdown's [text](address) ends one. One class of
// characters, so a long run of text takes no longer than a short one.
const WRITTEN_ADDRESS = /https?:\/\/[^\s"'<>()[\]{}`|\\^]+/gi;
// Words that may be an address written without https://, such as example.com
// or www.example.com/book.
const WORD = /[^\s"'<>()[\]{}`|\\^,;!?*]+/g;
// A file's name, such as menu.pdf, is written as a site's name is, but isn't one.
const FILE_ENDINGS = new Set(["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "rtf", "odt", "ods", "jpg", "jpeg", "png", "gif", "svg", "webp", "heic", "mp3", "mp4", "m4a", "wav", "avi", "mov", "zip", "rar", "gz", "htm", "html", "php", "aspx", "json", "js", "css", "xml", "md", "exe", "dmg", "apk", "msi", "ics", "vcf", "eml"]);

/** A web address as the window shows it: http(s) only, without a user name or password, and not too long. */
function readAddress(value: string): URL | undefined {
  const written = value.trim();
  if (!written || written.length > MAX_ADDRESS_LENGTH) return undefined;
  try {
    const url = new URL(/^https?:\/\//i.test(written) ? written : `https://${written}`);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || !url.hostname.includes(".")) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

/** The punctuation that ends a sentence, not the address before it. */
function withoutTrailingPunctuation(value: string): string {
  let end = value.length;
  while (end > 0 && ".,:;!?".includes(value[end - 1]!)) end -= 1;
  return value.slice(0, end);
}

const site = (url: URL) => url.hostname.replace(/^www\./, "");

// Two writings of one address match: with or without www., a slash at the
// end of the path, and http or https.
function addressKey(url: URL): string {
  const path = url.pathname.replace(/\/$/, "");
  return `${site(url)}${url.port ? `:${url.port}` : ""}${path}${url.search}${url.hash}`;
}

/** A site's name on its own, such as example.com: letters, digits and hyphens between dots, and a top-level domain of letters that doesn't end a file's name. */
function siteName(word: string): URL | undefined {
  if (word.includes("@") || word.includes("/") || !word.includes(".")) return undefined;
  const url = readAddress(word);
  const labels = url?.hostname.split(".") ?? [];
  const top = labels.at(-1) ?? "";
  return url && labels.length >= 2 && top.length >= 2 && /^[a-z]+$/.test(top) && !FILE_ENDINGS.has(top) && labels.every((label) => /^[a-z0-9-]+$/.test(label) && label.length <= 63) ? url : undefined;
}

/** An address written without https://, such as example.com or www.example.com/book: a site's name, then the page on it, if any. */
function writtenWithoutScheme(word: string): URL | undefined {
  const slash = word.indexOf("/");
  return siteName(slash < 0 ? word : word.slice(0, slash)) ? readAddress(word) : undefined;
}

const isHomePage = (url: URL) => url.pathname === "/" && !url.search && !url.hash;

/** A web address written in a text: where it starts and ends, and how it is written, without the punctuation after it. */
export type WrittenAddress = { start: number; end: number; written: string };

/**
 * The web addresses a text holds, in order: those written with https:// or
 * http://, and those written without, such as example.com/book or
 * www.example.com. A site's name alone counts only when `bareSite` says its
 * top-level domain is one, so words such as "Mr.Smith" don't.
 */
export function writtenAddresses(text: string, bareSite: (topLevelDomain: string) => boolean = () => true): WrittenAddress[] {
  const found: WrittenAddress[] = [];
  for (const match of text.matchAll(WRITTEN_ADDRESS)) {
    const written = withoutTrailingPunctuation(match[0]);
    if (readAddress(written)) found.push({ start: match.index, end: match.index + written.length, written });
  }
  if (!text.includes(".")) return found;
  for (const match of text.matchAll(WORD)) {
    const written = withoutTrailingPunctuation(match[0]);
    const end = match.index + written.length;
    if (found.some((address) => match.index < address.end && end > address.start)) continue;
    const url = writtenWithoutScheme(written);
    if (url && (url.hostname.startsWith("www.") || url.pathname !== "/" || bareSite(url.hostname.split(".").at(-1) ?? ""))) found.push({ start: match.index, end, written });
  }
  return found.sort((left, right) => left.start - right.start);
}

/** Every piece of text in the snapshot, but its packages' items. */
function snapshotTexts(value: unknown, texts: string[], depth = 0): string[] {
  if (depth > 10) return texts;
  if (typeof value === "string") texts.push(value);
  else if (Array.isArray(value)) for (const entry of value) snapshotTexts(entry, texts, depth + 1);
  else if (value && typeof value === "object") {
    for (const [field, entry] of Object.entries(value)) if (!SKIPPED_FIELDS.has(field)) snapshotTexts(entry, texts, depth + 1);
  }
  return texts;
}

/** The addresses the business gave on this call so far, and the sites they name. */
export class KnownWebAddresses {
  private readonly addresses = new Map<string, string>();
  private readonly sites = new Map<string, string>();

  constructor(snapshot: BusinessContextSnapshot) {
    for (const text of snapshotTexts(snapshot, [])) this.addText(text);
  }

  /** The passages a knowledge search found, which the model may show an address from. */
  addKnowledge(result: KnowledgeToolResult): KnowledgeToolResult {
    for (const match of result.matches) {
      if (match.url) this.addAddress(match.url);
      this.addText(`${match.title}\n${match.text}`);
    }
    return result;
  }

  /** What any other tool returned, which the model may give an address from, as a text's rules say. */
  addToolResult(output: unknown): void {
    for (const text of snapshotTexts(output, [])) this.addText(text);
  }

  /** The address to show for one the model gives, as the business wrote it, or undefined when the business gave none like it. */
  find(value: string): string | undefined {
    const url = readAddress(withoutTrailingPunctuation(value));
    if (!url) return undefined;
    const known = this.addresses.get(addressKey(url));
    if (known) return known;
    return isHomePage(url) ? this.sites.get(site(url)) : undefined;
  }

  /** Up to five addresses the business gave on the site of one the model gave, so it can pick the right one. */
  onSite(value: string): string[] {
    const url = readAddress(withoutTrailingPunctuation(value));
    if (!url) return [];
    return [...this.addresses.values()].filter((known) => readAddress(known) && site(new URL(known)) === site(url)).slice(0, 5);
  }

  private addText(text: string): void {
    for (const written of text.match(WRITTEN_ADDRESS) ?? []) this.addAddress(withoutTrailingPunctuation(written));
    if (!text.includes(".")) return;
    for (const [word] of text.matchAll(WORD)) {
      const url = writtenWithoutScheme(withoutTrailingPunctuation(word));
      if (!url) continue;
      if (!isHomePage(url)) this.addAddress(url.href);
      else if (!this.sites.has(site(url))) this.sites.set(site(url), url.origin);
    }
  }

  private addAddress(value: string): void {
    const url = readAddress(value);
    if (!url) return;
    const key = addressKey(url);
    if (!this.addresses.has(key)) this.addresses.set(key, url.href);
    if (!this.sites.has(site(url))) this.sites.set(site(url), url.origin);
  }
}

/** An address a knowledge search found, with what it is: the page a passage comes from, or the words around it in a passage. */
export type FoundWebAddress = { url: string; what: string };

const MAX_FOUND = 8;
const AROUND = 80;

/** The words around an address in a passage, on one line. */
function around(text: string, start: number, length: number): string {
  const from = Math.max(0, start - AROUND);
  const to = Math.min(text.length, start + length + AROUND);
  return `${from > 0 ? "…" : ""}${text.slice(from, to).replace(/\s+/g, " ").trim()}${to < text.length ? "…" : ""}`;
}

/**
 * The addresses in a knowledge search's passages: those written in them with
 * https:// first, then those written without it, then the pages they come
 * from, each once.
 */
export function foundWebAddresses(result: KnowledgeToolResult): FoundWebAddress[] {
  const found: FoundWebAddress[] = [];
  const seen = new Set<string>();
  const add = (url: URL | undefined, what: string) => {
    if (!url || seen.has(addressKey(url)) || found.length >= MAX_FOUND) return;
    seen.add(addressKey(url));
    found.push({ url: url.href, what });
  };
  const written = (title: string, text: string, at: number, length: number) => `Written in "${title}": ${around(text, at, length)}`;
  for (const match of result.matches) {
    for (const address of match.text.matchAll(WRITTEN_ADDRESS)) add(readAddress(withoutTrailingPunctuation(address[0])), written(match.title, match.text, address.index, address[0].length));
  }
  for (const match of result.matches) {
    if (!match.text.includes(".")) continue;
    for (const word of match.text.matchAll(WORD)) add(writtenWithoutScheme(withoutTrailingPunctuation(word[0])), written(match.title, match.text, word.index, word[0].length));
  }
  for (const match of result.matches) if (match.url) add(readAddress(withoutTrailingPunctuation(match.url)), `The web page "${match.title}" comes from`);
  return found;
}

/**
 * On a call whose chat window shows web addresses (`webAddresses`),
 * findWebAddress and showWebAddress. Each address it shows logs
 * live.web_address_shown with its site, and each it refuses,
 * live.web_address_refused with why.
 */
export function createWebAddressTools(context: Pick<AgentToolContext, "snapshot" | "channel" | "callId" | "webAddresses">, search: (query: string) => Promise<KnowledgeToolResult>): ToolSet {
  const hooks = context.webAddresses;
  if (!hooks || context.channel !== "web_voice") return {};
  const known = new KnownWebAddresses(context.snapshot);
  const log = (event: "live.web_address_shown" | "live.web_address_refused", fields: Record<string, string>) => logEvent("info", event, { businessId: context.snapshot.businessId, ...(context.callId ? { callId: context.callId } : {}), ...fields });
  return {
    findWebAddress: tool({
      description: "Find the web address of a page the caller asks for, such as a sign-up page, the documentation or a form, in the business's documents and website, to show it with showWebAddress. Make the query self-contained, such as sign-up page. It lists the addresses it found, each with what it is.",
      inputSchema: z.object({ query: z.string() }),
      execute: async ({ query }) => {
        const addresses = foundWebAddresses(known.addKnowledge(await search(query)));
        return addresses.length
          ? { found: true, addresses }
          : { found: false, reason: "The business's documents and website give no web address for that. Show one the business facts give, if they do; otherwise tell the caller you don't have a link for that." };
      },
    }),
    showWebAddress: tool({
      description: "Show the caller a web address in the chat window on their screen, under the call's captions, as a link they can click. Only an address findWebAddress found or the business facts give, copied exactly, or the home page of a site they name. It says whether the link shows, or why it can't. Never read out or spell the address.",
      inputSchema: z.object({
        url: z.string().describe("The full web address, starting with https:// or http://, exactly as findWebAddress or the business facts give it."),
        label: z.string().describe("What the page is, in a few words, such as Sign-up page or Parking map, in the language of the conversation."),
      }),
      execute: async ({ url, label }) => {
        const address = known.find(url);
        if (!address) {
          const onSite = known.onSite(url);
          log("live.web_address_refused", { reason: "unknown_address" });
          return {
            ok: false,
            reason: "That address isn't one the business's documents, website or facts give, so it can't be shown. Look it up with findWebAddress, then show the address exactly as it was found. If there's none, say you don't have a link for that.",
            ...(onSite.length ? { addressesOnThatSite: onSite } : {}),
          };
        }
        const where = new URL(address);
        const shownLabel = label.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_LENGTH) || site(where);
        if (!(await hooks.show({ label: shownLabel, url: address }).catch(() => false))) {
          log("live.web_address_refused", { reason: "not_shown", site: site(where) });
          return { ok: false, reason: `The link can't be shown in the chat window right now. Tell the caller the site's name, ${site(where)}, instead.` };
        }
        log("live.web_address_shown", { site: site(where) });
        return { ok: true, label: shownLabel, site: site(where), status: webAddressShownText(shownLabel, site(where)) };
      },
    }),
  };
}
