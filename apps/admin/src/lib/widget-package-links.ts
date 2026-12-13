// A package's download link in the website chat
// (docs/features/info-packages.md#share-a-link-in-a-chat), and on a call from
// its call button (#show-a-link-during-a-website-call), whose chat window
// reads the call's links from the server and shows them under its captions. The receptionist's
// shareInfoPackageLink tool never sees the link: the chat route builds it from
// the token the domain gives and puts it under the reply, one line each, as a
// Markdown link to the deployment's own /d/<token> page. The widget shows such
// lines at the end of a reply as download cards, and any other widget or page
// reads them as plain links. The model's history gets a note in their place,
// so it knows the link was shown and can't copy it.

/** A link the chat showed: the package's name and the download page's address. */
export type ChatPackageLink = { packageName: string; url: string };

// A download page's token is base64url, about 70 characters.
const TOKEN = "[A-Za-z0-9_-]{20,200}";
const LINE = new RegExp(`^\\[([^\\[\\]\\n]{1,120})\\]\\((https?://[^\\s()]+/d/${TOKEN})\\)$`);
const ANY_LINE = new RegExp(`^\\[([^\\[\\]\\n]{1,120})\\]\\((https?://[^\\s()]+/d/${TOKEN})\\)$`, "gm");

/** The download page's address on the deployment's own origin. */
export function packageLinkUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/d/${encodeURIComponent(token)}`;
}

/** A package's name as a link's text: one line, with no square bracket to end the text early. */
function linkText(name: string): string {
  return name.replace(/\s+/g, " ").replace(/\[/g, "(").replace(/\]/g, ")").trim().slice(0, 120) || "Documents";
}

/**
 * What goes under the reply: a line for each link the reply doesn't already
 * hold, each once, after a blank line. Empty when there is none to add.
 */
export function packageLinkLines(reply: string, links: readonly ChatPackageLink[]): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const link of links) {
    if (seen.has(link.url) || reply.includes(link.url)) continue;
    seen.add(link.url);
    lines.push(`[${linkText(link.packageName)}](${link.url})`);
  }
  if (!lines.length) return "";
  return `${reply.trim() ? "\n\n" : ""}${lines.join("\n")}`;
}

/** A saved reply as the model reads it in the chat's history: each link line replaced by a note that the chat showed it. */
export function withoutPackageLinks(body: string): string {
  return body.replace(ANY_LINE, (_line, name: string) => `(The chat showed the download link for ${name} here.)`);
}

/**
 * A reply split for the widget: its text, and the download links at its end
 * that lead to this deployment's own download page (`origin`), which show as
 * cards. A link to anywhere else stays in the text, a plain link.
 */
export function splitPackageLinks(text: string, origin: string): { text: string; links: ChatPackageLink[] } {
  const lines = text.split("\n");
  const links: ChatPackageLink[] = [];
  let end = lines.length;
  while (end > 0) {
    const line = lines[end - 1]!.trim();
    if (!line) { end -= 1; continue; }
    const match = LINE.exec(line);
    if (!match || !ownDownloadPage(match[2]!, origin)) break;
    links.unshift({ packageName: match[1]!, url: match[2]! });
    end -= 1;
  }
  if (!links.length) return { text, links };
  return { text: lines.slice(0, end).join("\n").trimEnd(), links };
}

/**
 * The links a website call showed, from the call links route's answer, for
 * the chat window to show as cards under the call's captions
 * (docs/features/info-packages.md#show-a-link-during-a-website-call): each
 * once, and only those that lead to this deployment's own download page
 * (`origin`). Undefined when the answer isn't the route's.
 */
export function readCallPackageLinks(body: unknown, origin: string): ChatPackageLink[] | undefined {
  const entries = body && typeof body === "object" ? (body as { links?: unknown }).links : undefined;
  if (!Array.isArray(entries)) return undefined;
  const links: ChatPackageLink[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const { packageName, url } = entry as Record<string, unknown>;
    if (typeof packageName !== "string" || typeof url !== "string" || !ownDownloadPage(url, origin) || links.some((link) => link.url === url)) continue;
    links.push({ packageName: linkText(packageName), url });
  }
  return links;
}

function ownDownloadPage(url: string, origin: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.origin === origin && new RegExp(`^/d/${TOKEN}$`).test(parsed.pathname) && !parsed.search && !parsed.hash;
  } catch {
    return false;
  }
}
