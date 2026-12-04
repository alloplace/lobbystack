"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { useMutation } from "@tanstack/react-query";
import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { intlLocale, MESSAGE_TRANSLATION_WAIT_MS } from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

// Translated transcripts (docs/features/translations.md). A call turn or a
// chat or text message that isn't in the business's translation language
// shows its translation right under it, in a lighter bubble on the same side.
// A line above the conversation says what it was in and what it's translated
// into, beside a Show translations switch each person's browser remembers.

const SHOWN_KEY = "lobbystack:show-translations";
const shownListeners = new Set<() => void>();
/** The choice, for a browser that refuses to store it: it then lasts until the page reloads. */
let unstoredShown: boolean | undefined;

function readShown(): boolean {
  if (unstoredShown !== undefined) return unstoredShown;
  try {
    return window.localStorage.getItem(SHOWN_KEY) !== "false";
  } catch {
    return true;
  }
}

function subscribeShown(listener: () => void): () => void {
  shownListeners.add(listener);
  // A choice made in another tab.
  const onStorage = (event: StorageEvent) => { if (event.key === SHOWN_KEY) listener(); };
  window.addEventListener("storage", onStorage);
  return () => {
    shownListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function setShown(shown: boolean): void {
  try {
    window.localStorage.setItem(SHOWN_KEY, String(shown));
    unstoredShown = undefined;
  } catch {
    unstoredShown = shown;
  }
  for (const listener of shownListeners) listener();
}

/** Whether this person shows translations: yes, unless they turned them off in this browser. */
export function useShowTranslations(): [boolean, (shown: boolean) => void] {
  return [useSyncExternalStore(subscribeShown, readShown, () => true), setShown];
}

/** A language's name in the dashboard's language, such as "Spanish" for "es"; the code when the browser can't name it. */
export function languageName(code: string, uiLanguage: string): string {
  try {
    return new Intl.DisplayNames([intlLocale(uiLanguage)], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function languageList(codes: string[], uiLanguage: string): string {
  const names = codes.map((code) => languageName(code, uiLanguage));
  try {
    return new Intl.ListFormat(intlLocale(uiLanguage), { type: "conjunction" }).format(names);
  } catch {
    return names.join(", ");
  }
}

/** Who may press Translate, as the server checks: anyone on the team who can reply to customers. */
const TRANSLATE_ROLES = new Set(["scheduler", "business_admin", "business_owner"]);

export function canRequestTranslation(role: string | null | undefined): boolean {
  return Boolean(role && TRANSLATE_ROLES.has(role));
}

/** A turn or message as its translation comes with it. */
export type TranslatedRow = { translation?: string | null; translationLocale?: string | null; sourceLocale?: string | null };

/** What a conversation's translations are: the language they're in, and the languages the translated turns were in. */
export type TranslationSummary = { target: string | null; sources: string[] };

/**
 * Sums up a conversation's translations. They're into the business's
 * language, or, for one translated before the business changed it, the
 * language they were made in.
 */
export function summarizeTranslations(rows: TranslatedRow[], locale: string | null): TranslationSummary {
  const translated = rows.filter((row) => row.translation && row.translationLocale);
  const target = translated.some((row) => row.translationLocale === locale) ? locale : translated[0]?.translationLocale ?? null;
  const sources = new Set(translated.flatMap((row) => row.translationLocale === target && row.sourceLocale && row.sourceLocale !== target ? [row.sourceLocale] : []));
  return { target, sources: [...sources] };
}

type TranslationBarProps = {
  summary: TranslationSummary;
  /** The business's translation language, which Translate translates into; null while translation is off. */
  locale: string | null;
  /** Translate is offered: turns wait for a translation, and this person may ask for one. */
  canTranslate: boolean;
  translating: boolean;
  onTranslate: () => void;
  className?: string;
};

/**
 * The line above a conversation: what it was in and what it's translated
 * into, the Show translations switch, and Translate while turns wait. A
 * conversation without translations or anything to translate has none.
 */
export function TranslationBar({ summary, locale, canTranslate, translating, onTranslate, className }: TranslationBarProps) {
  const { i18n, t } = useTranslation("common");
  const [shown, changeShown] = useShowTranslations();
  const switchId = useId();
  // The language Translate translates into, when it's offered.
  const offered = canTranslate ? locale : null;
  if (!summary.target && !offered) return null;
  const language = i18n.language;
  // Each sentence is whole in every language, so each goes on its own line.
  const lines = [
    summary.target
      ? summary.sources.length
        ? t("translations.translatedFrom", { sources: languageList(summary.sources, language), target: languageName(summary.target, language) })
        : t("translations.translatedInto", { target: languageName(summary.target, language) })
      : null,
    offered ? t(summary.target ? "translations.partly" : "translations.notTranslated", { target: languageName(offered, language) }) : null,
  ].filter((line) => line !== null);
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground", className)}>
      <div className="flex min-w-0 flex-1 basis-56 items-start gap-1.5">
        <Languages aria-hidden className="mt-px size-3.5 shrink-0" />
        <div className="flex flex-col gap-0.5">{lines.map((line) => <p key={line}>{line}</p>)}</div>
      </div>
      <div className="flex items-center gap-3">
        {offered ? (
          <Button disabled={translating} onClick={onTranslate} size="xs" type="button" variant="outline">
            {translating ? t("translations.translating") : t("translations.translate")}
          </Button>
        ) : null}
        {summary.target ? (
          <div className="flex items-center gap-2">
            <Switch aria-label={t("translations.show")} checked={shown} id={switchId} onCheckedChange={changeShown} size="sm" />
            <Label className="text-xs font-normal text-muted-foreground" htmlFor={switchId}>{t("translations.show")}</Label>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const bubbleTones = {
  muted: "border-border bg-muted/40",
  primary: "border-primary/20 bg-primary/5 dark:bg-primary/10",
};

/** A turn's or message's translation, right under it on the same side, lighter than the original, and saying it's by AI. */
export function TranslationBubble({ text, language, tone, className }: { text: string; language: string | null | undefined; tone: keyof typeof bubbleTones; className?: string }) {
  const { t } = useTranslation("common");
  return (
    <div className={cn("max-w-[80%] rounded-2xl border px-3.5 py-2", bubbleTones[tone], className)}>
      <p className="mb-0.5 flex items-center gap-1 text-[11px] text-muted-foreground"><Languages aria-hidden className="size-3" />{t("translations.byAi")}</p>
      <p className="ph-mask text-sm whitespace-pre-wrap text-foreground/90" dir="auto" lang={language ?? undefined}>{text}</p>
    </div>
  );
}

/** Where a message's translation goes while it's on its way, for the few seconds it takes. */
export function TranslationPending({ className }: { className?: string }) {
  const { t } = useTranslation("common");
  return <p className={cn("flex items-center gap-1 px-1 text-[11px] text-muted-foreground", className)}><Languages aria-hidden className="size-3" />{t("translations.translating")}</p>;
}

/**
 * Translate for one call or conversation. It says "Translating…" from the
 * press until the translation arrives, which takes Translate away, or for two
 * minutes when it doesn't, as when the translation failed, so it can be
 * pressed again. onSent refreshes the conversation, which shows it as it is
 * now when nothing was left to translate.
 */
export function useTranslateRequest(subject: string | undefined, send: (subject: string) => Promise<{ queued: boolean }>, onSent: () => Promise<unknown>) {
  const { t } = useTranslation("common");
  const [requested, setRequested] = useState<string | null>(null);
  useEffect(() => {
    if (!requested) return;
    const timer = window.setTimeout(() => setRequested(null), MESSAGE_TRANSLATION_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [requested]);
  const request = useMutation({
    mutationFn: send,
    onSuccess: async ({ queued }, sent) => {
      if (queued) setRequested(sent);
      await onSent();
    },
    onError: () => { toast.error(t("translations.failed")); },
  });
  return {
    translating: subject !== undefined && ((request.isPending && request.variables === subject) || requested === subject),
    translate: () => { if (subject) request.mutate(subject); },
  };
}
