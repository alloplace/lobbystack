"use client";

import { useTranslation } from "react-i18next";

import { CONTACT_CHANNEL_ICONS } from "@/components/contact-channel-icons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Surface } from "@/components/ui/surface";
import { getChannelLabel, normalizeChannel } from "@/lib/contact-display";
import { SurveyCountRows, type SurveyCountRow } from "./survey-results-bars";
import { formatSurveyNumber, surveyLanguageName } from "./survey-results-format";
import type { SurveyResultsData } from "./survey-results-queries";

// The top of a survey's results: how many responses are in view and how far
// they got, then where they came from. A share is shown only where the
// results give one, which they don't for a group too small to compute from.

/** How many responses are in view, how many took part, finished and declined. */
export function SurveyResultsSummary({ results }: { results: SurveyResultsData }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const number = (value: number) => formatSurveyNumber(value, locale);
  const { responses } = results;
  const tiles = [
    { key: "responses", value: responses.total, detail: t("results.summary.responsesDetail", { spoken: number(responses.spoken), typed: number(responses.typed) }) },
    { key: "tookPart", value: responses.tookPart, detail: responses.tookPartShare === null ? t("results.summary.tookPartDetail") : t("results.summary.tookPartShare", { share: number(responses.tookPartShare) }) },
    { key: "finished", value: responses.completed, detail: responses.completedShare === null ? t("results.summary.finishedDetail") : t("results.summary.finishedShare", { share: number(responses.completedShare) }) },
    { key: "declined", value: responses.declined, detail: t("results.summary.declinedDetail") },
  ];
  return (
    <div className="flex flex-col gap-3">
      <Surface className="grid sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((tile) => (
          <section className="flex flex-col gap-2 border-b p-5 last:border-b-0 sm:odd:border-r sm:[&:nth-last-child(-n+2)]:border-b-0 lg:border-r lg:border-b-0 lg:last:border-r-0" key={tile.key}>
            <h3 className="type-meta">{t(`results.summary.${tile.key}`)}</h3>
            <p className="text-4xl font-normal text-foreground">{number(tile.value)}</p>
            <p className="text-sm text-muted-foreground">{tile.detail}</p>
          </section>
        ))}
      </Surface>
      {responses.started ? <p className="text-sm text-muted-foreground">{t("results.summary.started", { count: responses.started })}</p> : null}
    </div>
  );
}

/**
 * Where the responses in view came from: by channel, by QR sign, by
 * receptionist and by language, each shown when the period's responses
 * differ in it. Nothing is shown when they differ in none.
 */
export function SurveyResultsSources({ results }: { results: SurveyResultsData }) {
  const { i18n, t } = useTranslation(["surveys", "common"]);
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const lists: Array<{ key: string; rows: SurveyCountRow[] }> = [
    {
      key: "channels",
      rows: results.channels.map(({ channel, responses }) => {
        const shown = normalizeChannel(channel);
        return { key: channel, label: getChannelLabel(channel, t), count: responses, icon: shown && shown !== "dashboard" && shown !== "api" ? CONTACT_CHANNEL_ICONS[shown] : undefined };
      }),
    },
    // A sign shows only once one has brought a response: "no sign" alone says nothing.
    { key: "signs", rows: results.signs.some((sign) => sign.id) ? results.signs.map(({ id, label, responses }) => ({ key: id ?? "none", label: id ? label : t("results.filters.noSign"), count: responses })) : [] },
    { key: "receptionists", rows: results.receptionists.map(({ id, name, responses }) => ({ key: id, label: name, count: responses })) },
    { key: "languages", rows: results.languages.map(({ language, responses }) => ({ key: language ?? "none", label: language ? surveyLanguageName(language, locale) : t("results.filters.unknownLanguage"), count: responses })) },
  ].filter((list) => list.rows.length > 1);
  if (!lists.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("results.sources.title")}</CardTitle>
        <CardDescription>{t("results.sources.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          {lists.map((list) => (
            <section className="flex flex-col gap-3" key={list.key}>
              <h3 className="text-sm font-medium">{t(`results.sources.${list.key}`)}</h3>
              <SurveyCountRows rows={list.rows} tone="muted" whole={results.responses.total} />
            </section>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
