"use client";

import { FileDown } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";
import { renderSafeMarkdown } from "@/lib/widget-markdown";
import { splitPackageLinks, type ChatPackageLink } from "@/lib/widget-package-links";

// The base styles make links look like the text around them, so they get an
// underline back. Every link opens in a new tab, which a screen reader hears
// after its text, as on the download cards.
function MessageContent({ content, pending }: { content: string; pending?: boolean | undefined }) {
  const { t } = useTranslation("widget");
  return <span className="widget-message-content [&_a]:underline [&_a]:underline-offset-2" dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(content || (pending ? "…" : ""), { newTabNote: t("chat.opensInNewTab") }) }} />;
}

/** The download page's cards, each opening the package's documents in a new tab: under a chat reply's words, or a call's captions. */
export function PackageLinkCards({ links, className = "mt-2" }: { links: ChatPackageLink[]; className?: string }) {
  const { t } = useTranslation("widget");
  return (
    <ul className={cn("flex flex-col gap-2", className)} aria-label={t("chat.packageLinks")}>
      {links.map((link) => (
        <li key={link.url}>
          <a className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-zinc-900 transition-colors hover:bg-zinc-50" href={link.url} rel="noreferrer noopener" target="_blank">
            <FileDown aria-hidden="true" className="size-5 shrink-0 text-zinc-600" />
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{link.packageName}</span>
              <span className="text-xs text-zinc-500">{t("chat.packageLinkOpen")}<span className="sr-only"> ({t("chat.opensInNewTab")})</span></span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * A message's words, as safe Markdown, with each web address in them a plain
 * link in the text that opens in a new tab, such as one the receptionist gave
 * from the business's knowledge (docs/knowledge/architecture.md#give-links-in-answers).
 * Only a reply that ends with links to this deployment's own download page
 * shows those as cards under its words
 * (docs/features/info-packages.md#share-a-link-in-a-chat); the visitor's own
 * messages never do.
 */
export function WidgetMessageBody({ content, pending, reply }: { content: string; pending?: boolean | undefined; reply: boolean }) {
  const { text, links } = reply ? splitPackageLinks(content, typeof window === "undefined" ? "" : window.location.origin) : { text: content, links: [] };
  if (!links.length) return <p><MessageContent content={content} pending={pending} /></p>;
  return (
    <>
      {text ? <p><MessageContent content={text} /></p> : null}
      <PackageLinkCards links={links} />
    </>
  );
}
