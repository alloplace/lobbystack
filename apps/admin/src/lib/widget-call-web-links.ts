// A web address the receptionist showed during a call from the website
// chat's call button, which the chat window shows under the call's captions
// as a link the caller can click
// (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat).
// The worker keeps it under the call once the receptionist shows it, and
// the window reads it with the call's other links (widget-call-links.ts).

/** A web address a call showed: what the page is, and its address. */
export type CallWebLink = { label: string; url: string };

const MAX_LINKS = 10;
const MAX_LABEL_LENGTH = 60;
const MAX_URL_LENGTH = 2_000;

/**
 * The web addresses a call showed, from the call links route's answer: each
 * once, http(s) only, without a user name or password, labelled by its site
 * when it comes without a label. Undefined when the answer gives none, as
 * when the route couldn't read them, so the window keeps those it shows.
 */
export function readCallWebLinks(body: unknown): CallWebLink[] | undefined {
  const entries = body && typeof body === "object" ? (body as { addresses?: unknown }).addresses : undefined;
  if (!Array.isArray(entries)) return undefined;
  const links: CallWebLink[] = [];
  for (const entry of entries) {
    if (links.length >= MAX_LINKS || !entry || typeof entry !== "object") continue;
    const { label, url } = entry as Record<string, unknown>;
    const address = typeof url === "string" ? webAddress(url) : undefined;
    if (!address || links.some((link) => link.url === address.href)) continue;
    const name = typeof label === "string" ? label.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL_LENGTH) : "";
    links.push({ label: name || address.hostname, url: address.href });
  }
  return links;
}

function webAddress(value: string): URL | undefined {
  if (value.length > MAX_URL_LENGTH) return undefined;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? url : undefined;
  } catch {
    return undefined;
  }
}
