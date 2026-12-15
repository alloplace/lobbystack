// A Markdown link, whose address may hold balanced parentheses one level deep,
// as in .../Mercury_(planet); an address in angle brackets, as Markdown writes
// one on its own; or a plain http(s) address. Quotes and angle brackets are
// escaped by the time this runs, so they end a plain address.
const LINK = /\[([^\]]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)|&lt;(https?:\/\/(?:[^\s&<]|&amp;)+)&gt;|https?:\/\/(?:[^\s&<]|&amp;)+/g;

/** What renderSafeMarkdown can add to the links it makes. */
export type SafeMarkdownOptions = {
  /**
   * Words a screen reader hears after each link's text, such as "opens in a
   * new tab", since every link opens in one. Shown to nobody else.
   */
  newTabNote?: string | undefined;
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function link(href: string, text: string, note: string): string {
  return `<a href="${href}" target="_blank" rel="noreferrer noopener">${text}${note}</a>`;
}

/**
 * Where a plain address ends: before the punctuation after it, such as a full
 * stop, and before a closing parenthesis it didn't open, as when the address
 * is itself in parentheses. One it did open stays, as in .../Mercury_(planet).
 * The parentheses are counted once, so a long run of them takes no longer
 * than other text.
 */
function plainAddressEnd(match: string): number {
  let opened = 0;
  let closed = 0;
  for (const char of match) {
    if (char === "(") opened += 1;
    else if (char === ")") closed += 1;
  }
  let end = match.length;
  for (;;) {
    // An escaped & can end a query string.
    if (match.endsWith("&amp;", end)) return end;
    const last = match.charAt(end - 1);
    const unopened = last === ")" && closed > opened;
    if (!unopened && !/^[.,:;!?\]]$/.test(last)) return end;
    if (last === ")") closed -= 1;
    end -= 1;
  }
}

/**
 * A chat message as safe HTML: every character of it escaped first, then
 * `code`, **bold**, and http(s) addresses as links that open in a new tab,
 * whether the address stands alone, in angle brackets or in a Markdown link.
 * No other scheme becomes a link, and no HTML in the message survives. The
 * receptionist gives the web addresses its knowledge holds this way
 * (docs/knowledge/architecture.md#give-links-in-answers).
 */
export function renderSafeMarkdown(value: string, options: SafeMarkdownOptions = {}): string {
  const note = options.newTabNote?.trim() ? `<span class="sr-only"> (${escapeHtml(options.newTabNote.trim())})</span>` : "";
  return escapeHtml(value)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(LINK, (match: string, text?: string, href?: string, bracketed?: string) => {
      if (text !== undefined && href !== undefined) return link(href, text, note);
      if (bracketed !== undefined) return link(bracketed, bracketed, note);
      const end = plainAddressEnd(match);
      const address = match.slice(0, end);
      // Only punctuation after the scheme, as in "https://.", is no address.
      return /^https?:\/\/$/.test(address) ? match : link(address, address, note) + match.slice(end);
    })
    .replace(/\n/g, "<br />");
}
