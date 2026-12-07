"use client";

import { Check, ChevronDown, Copy, MessageCircle, Phone } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { widgetEmbedSnippet, widgetTalkSnippet } from "@lobbystack/shared";

import { Button } from "../ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";

// A widget's code: the chat (a bubble in the corner) or the Talk button
// alone, one script tag each, from the same key. A page takes one or the
// other.

export type CodeMode = "chat" | "talk";

/** The script tag for a widget's chat or its Talk button, served from this dashboard's address. */
export function widgetCode(mode: CodeMode, widgetKey: string): string {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return mode === "chat" ? widgetEmbedSnippet(origin, widgetKey) : widgetTalkSnippet(origin, widgetKey);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Copies a widget's code from the list, saying in a toast whether it worked. */
export function useCopyCode() {
  const { t } = useTranslation("settings");
  return async (mode: CodeMode, widgetKey: string) => {
    if (await copyText(widgetCode(mode, widgetKey))) toast.success(t(mode === "chat" ? "widget.list.copiedChat" : "widget.list.copiedTalk"));
    else toast.error(t("widget.install.copyFailed"));
  };
}

/** The list's Copy code button, with a choice of the chat's code or the Talk button's. */
export function CopyCodeMenu({ widgetKey, name, disabled = false }: { widgetKey: string; name: string; disabled?: boolean }) {
  const { t } = useTranslation("settings");
  const copy = useCopyCode();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button aria-label={t("widget.list.copyCodeFor", { name })} disabled={disabled} size="sm" variant="ghost" />}>
        <Copy data-icon="inline-start" />{t("widget.list.copyCode")}<ChevronDown data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-56">
        <DropdownMenuItem onClick={() => void copy("chat", widgetKey)}><MessageCircle />{t("widget.list.copyChat")}</DropdownMenuItem>
        <DropdownMenuItem onClick={() => void copy("talk", widgetKey)}><Phone />{t("widget.list.copyTalk")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Install: the chat's code and the Talk button's, one under the other, each
 * with its own Copy code, so neither is a click away. `website` is where they
 * go, for the line that says where to paste them.
 */
export function InstallPanel({ widgetKey, website }: { widgetKey: string | null; website: string | null }) {
  const { t } = useTranslation("settings");
  // Only the code copied last says Copied, or that it couldn't be copied.
  const [copied, setCopied] = useState<{ mode: CodeMode; ok: boolean } | null>(null);
  if (!widgetKey) return <p className="text-sm text-muted-foreground">{t("widget.install.noCode")}</p>;
  return (
    <div className="flex flex-col gap-6">
      {(["chat", "talk"] as const).map((mode) => (
        <CodeBlock copied={copied?.mode === mode ? copied.ok : null} key={mode} mode={mode} onCopied={(ok) => setCopied({ mode, ok })} widgetKey={widgetKey} />
      ))}
      <p className="text-sm">{website ? t("widget.install.where", { website }) : t("widget.install.whereAny")}</p>
    </div>
  );
}

/** One code: its name and Copy code on a line, what it puts on the page, then the code. */
function CodeBlock({ mode, widgetKey, copied, onCopied }: { mode: CodeMode; widgetKey: string; copied: boolean | null; onCopied: (ok: boolean) => void }) {
  const { t } = useTranslation("settings");
  const id = useId();
  const code = widgetCode(mode, widgetKey);
  const Icon = mode === "chat" ? MessageCircle : Phone;
  return (
    <div aria-labelledby={`${id}-name`} className="flex flex-col gap-2" role="group">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="flex items-center gap-2 text-sm font-medium" id={`${id}-name`}><Icon aria-hidden="true" className="size-4 text-muted-foreground" />{t(mode === "chat" ? "widget.install.chat" : "widget.install.talk")}</p>
        {/* Named by its words and the code's name, so the two buttons don't sound alike. */}
        <Button aria-labelledby={`${id}-copy ${id}-name`} onClick={async () => onCopied(await copyText(code))} size="sm" type="button" variant="outline">
          {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}<span id={`${id}-copy`}>{copied ? t("widget.install.copied") : t("widget.install.copy")}</span>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{t(mode === "chat" ? "widget.install.chatHint" : "widget.install.talkHint")}</p>
      {/* The figure carries the name: a name on a bare pre isn't allowed (ARIA 1.2), so screen readers skip it. */}
      <figure aria-label={t(mode === "chat" ? "widget.install.chatCode" : "widget.install.talkCode")}>
        <pre className="overflow-x-auto rounded-xl bg-muted p-3 font-mono text-xs whitespace-pre-wrap break-all" dir="ltr">{code}</pre>
      </figure>
      {copied === false ? <p className="text-sm text-destructive" role="alert">{t("widget.install.copyFailed")}</p> : null}
    </div>
  );
}
