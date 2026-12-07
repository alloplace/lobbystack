"use client";

import { MessageCircle, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { loadRouteNamespaces } from "@/i18n";
import { cn } from "@/lib/utils";
import { readableOn } from "../widget/widget-voice";
import { DEFAULT_COLOR, longColor, parseColor, type WidgetDraft } from "./widget-model";

// A drawing of the website chat as a widget's settings would show it, beside
// its Look tab, so a change shows before it's saved. It's drawn here rather
// than loaded in the widget's own frame, which would start a session: the
// colour, the corner, the title and greeting, the contact form, and the
// chat's own words in the language the widget is set to, from the widget's
// translations, as the chat shows them.

/** The chat's own words in `language`, loading them the first time that language is shown. */
function useWidgetWords(language: string) {
  const { i18n } = useTranslation("settings");
  const [, setLoaded] = useState(0);
  useEffect(() => {
    let current = true;
    loadRouteNamespaces(i18n, language, ["widget"]).then(() => { if (current) setLoaded((count) => count + 1); }, () => undefined);
    return () => { current = false; };
  }, [i18n, language]);
  return i18n.getFixedT(language, "widget");
}

export function WidgetPreview({ draft, businessName }: { draft: WidgetDraft; businessName: string }) {
  const { t, i18n } = useTranslation("settings");
  const language = draft.language || (i18n.resolvedLanguage ?? i18n.language);
  const words = useWidgetWords(language);
  const color = longColor(parseColor(draft.color) ?? DEFAULT_COLOR);
  const onColor = readableOn(color);
  const title = draft.title.trim() || businessName || words("chat.titlePlaceholder");
  const subtitle = draft.subtitle.trim();
  const greeting = draft.greeting.trim();
  const askFirst = draft.lead.showBeforeChat;
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="text-sm font-medium">{t("widget.preview.title")}</figcaption>
      <div aria-hidden="true" className="flex flex-col gap-3 rounded-xl bg-muted p-3" data-testid="widget-preview" lang={language}>
        {/* White by its code: the dashboard's dark mode repaints bg-white (globals.css), and the chat is always light. */}
        <div className="overflow-hidden rounded-xl bg-[#fff] text-zinc-900 shadow-sm ring-1 ring-black/5">
          <div className="flex items-center gap-2 border-b border-zinc-200 px-3 py-2.5">
            <span className="flex size-7 flex-none items-center justify-center rounded-full text-xs font-bold" style={{ backgroundColor: color, color: onColor }}>{title[0]?.toUpperCase() ?? "?"}</span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-xs font-semibold" data-preview="title">{title}</span>
              {subtitle ? <span className="truncate text-[11px] text-zinc-500" data-preview="subtitle">{subtitle}</span> : null}
            </span>
            <X className="ms-auto size-3.5 flex-none text-zinc-400" />
          </div>
          {askFirst ? (
            <div className="flex flex-col gap-1.5 px-3 py-3 text-xs" data-preview="lead">
              <span className="font-semibold">{words("lead.beforeChatHeading")}</span>
              <span className="text-[11px] text-zinc-500">{words("lead.description")}</span>
              {[0, 1, 2].map((line) => <span className="h-6 rounded-md border border-zinc-200" key={line} />)}
              <span className="mt-1 rounded-md py-1 text-center font-medium" style={{ backgroundColor: color, color: onColor }}>{words("lead.submit")}</span>
            </div>
          ) : (
            <div className="flex flex-col gap-2 px-3 py-3 text-xs">
              <span className="font-medium text-zinc-800">{words("chat.welcome")}</span>
              {greeting ? <span className="max-w-[85%] self-start rounded-xl rounded-bl-sm bg-zinc-100 px-2.5 py-1.5 whitespace-pre-wrap wrap-anywhere" data-preview="greeting">{greeting}</span> : null}
              <span className="max-w-[85%] self-end rounded-xl rounded-br-sm px-2.5 py-1.5" data-preview="visitor" style={{ backgroundColor: color, color: onColor }}>{words("preview.sampleQuestion")}</span>
            </div>
          )}
          <div className="flex flex-col gap-1.5 border-t border-zinc-200 px-3 py-2">
            <span className="truncate rounded-full border border-zinc-200 px-3 py-1.5 text-[11px] text-zinc-400">{words("chat.composerPlaceholder")}</span>
            {draft.lead.enabled && !askFirst ? <span className="w-fit rounded-full border border-zinc-200 px-2 py-0.5 text-[10px] font-medium" data-preview="leave-details">{words("chat.leaveDetails")}</span> : null}
          </div>
        </div>
        <div className={cn("flex", draft.position === "bottom-left" ? "justify-start" : draft.position === "bottom-center" ? "justify-center" : "justify-end")} data-position={draft.position} data-preview="bubble">
          <span className="flex size-10 items-center justify-center rounded-full shadow-md" style={{ backgroundColor: color, color: onColor }}><MessageCircle className="size-5" /></span>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t(draft.language ? "widget.preview.hint" : "widget.preview.visitorLanguage")}</p>
    </figure>
  );
}
