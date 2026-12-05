"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SurveyChatCard } from "@lobbystack/shared";
import { normalizeInterfaceLocale } from "@lobbystack/shared/locales";

// What the chat's thread shows before the visitor's first message: a welcome
// and the receptionist's greeting, or, for a receptionist that runs a survey
// (docs/features/surveys.md), a card that says what the survey is, and the
// survey's opening as the chat's first message.
//
// The opening isn't a saved message. The server tells the chat's agent that
// the visitor read it, in the same words and the same language
// (surveyChatOpening in packages/shared/src/surveys/chat.ts), so what the
// visitor types first is their answer to it.

type WidgetChatStartProps = {
  /** Whether the chat has no message yet. */
  empty: boolean;
  /** The receptionist's greeting, which an ordinary chat shows under its welcome. */
  greeting?: string | undefined;
  /** What the settings say about the survey the chat's receptionist runs, when it runs one. */
  survey?: SurveyChatCard | undefined;
  /** Whether the chat has its call button, so a survey can also be answered by voice. */
  voice: boolean;
  /** Whether the thread shows a call's captions: a call says the survey's opening itself. */
  inCall: boolean;
};

export function WidgetChatStart({ empty, greeting, survey, voice, inCall }: WidgetChatStartProps) {
  const { t, i18n } = useTranslation("widget");
  const starting = Boolean(survey) && empty && !inCall;
  // Whether this page showed the survey's opening before the visitor's first
  // message. It then stays above their answers for as long as the page is
  // open; a chat that loads with messages never had it on screen.
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (starting) setOpened(true);
  }, [starting]);

  if (!survey) {
    return empty ? (
      <div className="flex flex-col gap-1 text-sm text-zinc-600">
        <p className="font-medium text-zinc-800">{t("chat.welcome")}</p>
        {greeting ? <p className="rounded-xl rounded-bl-sm bg-zinc-100 px-3 py-2 whitespace-pre-wrap">{greeting}</p> : null}
      </div>
    ) : null;
  }
  if (!starting && (empty || !opened)) return null;
  // The opening in the language the widget shows, which is also the one the chat's requests name.
  const opening = survey.openings?.[normalizeInterfaceLocale(i18n.language) ?? "en"] ?? survey.openings?.en;
  return (
    <>
      {starting ? (
        <section aria-label={t("survey.label")} className="flex flex-col gap-1 rounded-xl border border-zinc-200 px-3 py-2 text-xs text-zinc-600">
          <p className="font-medium text-zinc-500">{t("survey.label")}</p>
          {survey.purpose ? <p dir="auto" className="line-clamp-3 text-sm font-medium text-zinc-800">{survey.purpose}</p> : null}
          {survey.minutes > 0 ? <p>{t("survey.minutes", { count: survey.minutes })}</p> : null}
          {survey.audience ? <p className="line-clamp-2">{t("survey.audience", { audience: survey.audience })}</p> : null}
          <p className="text-zinc-500">{t("survey.notice")}</p>
          {survey.keptMonths ? <p className="text-zinc-500">{t("survey.kept", { count: survey.keptMonths })}</p> : null}
          {voice ? <p className="text-zinc-500">{t("survey.voiceHint", { button: t("chat.voiceStart") })}</p> : null}
        </section>
      ) : null}
      {opening ? (
        <div className="flex flex-col items-start gap-1">
          <div className="max-w-[85%] rounded-2xl rounded-bl-sm bg-zinc-100 px-3 py-2 text-sm wrap-anywhere"><p dir="auto">{opening}</p></div>
        </div>
      ) : null}
    </>
  );
}
