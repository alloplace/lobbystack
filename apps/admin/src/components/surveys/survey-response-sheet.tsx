"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";

import { surveyAnswerText, type SurveyQuestion } from "@lobbystack/shared";

import { MetadataField } from "@/components/detail-fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { getChannelLabel } from "@/lib/contact-display";
import { formatPhoneNumberDisplay } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { surveyReasonWords } from "./survey-cohort-format";
import type { SurveyCohortListData } from "./survey-cohort-queries";
import { formatSurveyDay, formatSurveyMoment, formatSurveyNumber, surveyLanguageName } from "./survey-results-format";
import type { SurveyResponseData, SurveyResponsePageData } from "./survey-results-queries";

// One response, beside the list it was opened from: where it came from, what
// became of each question of the version it was asked, and the respondent's
// own words where they were kept. A phone or browser call links to its page,
// with the recording and the transcript for as long as they are kept. The
// respondent's contact details arrive only when they said yes to a
// follow-up, so the panel shows them when it has them and says so when the
// respondent said no. A response in one of the survey's cohorts names it,
// with the comparison that put it there, and a repeat says which response
// of the same person counts in its place. Answers, words, contact details
// and those comparisons stay out of session replays.

type Version = SurveyResponsePageData["versions"][number];

const panelWidth = "data-[side=right]:w-[calc(100%-2rem)] data-[side=right]:sm:w-2/3 data-[side=right]:sm:max-w-none data-[side=right]:lg:w-1/3 data-[side=right]:lg:min-w-[28rem] data-[side=right]:lg:max-w-[40rem]";

export const surveyResponseBadges: Record<SurveyResponseData["status"], "default" | "secondary" | "outline"> = { completed: "secondary", partial: "outline", declined: "outline", started: "outline" };

type Props = {
  /** The response to show. The panel keeps it while it closes. */
  response: SurveyResponseData | null;
  /** The version the response was asked. */
  version: Version | undefined;
  /** The business's time zone, which the response's times are written in. */
  timezone: string;
  /** The survey's cohorts with their rules, once they are read. */
  cohorts?: SurveyCohortListData | undefined;
  open: boolean;
  onClose: () => void;
};

export function SurveyResponseSheet({ response, version, timezone, cohorts, open, onClose }: Props) {
  return (
    <Sheet onOpenChange={(next) => { if (!next) onClose(); }} open={open}>
      <SheetContent className={cn("gap-0 overflow-y-auto", panelWidth)} side="right">
        {response ? <ResponseBody cohorts={cohorts} response={response} timezone={timezone} version={version} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function ResponseBody({ response, version, timezone, cohorts }: { response: SurveyResponseData; version: Version | undefined; timezone: string; cohorts: SurveyCohortListData | undefined }) {
  const { i18n, t } = useTranslation(["surveys", "common"]);
  const locale = i18n.resolvedLanguage ?? i18n.language;
  return (
    <>
      <SheetHeader className="border-b pe-14">
        <SheetTitle>{t("results.response.title")}</SheetTitle>
        <SheetDescription>{formatSurveyMoment(response.startedAt, locale, timezone)}</SheetDescription>
        <div className="flex flex-wrap gap-2 pt-1">
          <Badge variant={surveyResponseBadges[response.status]}>{t(`results.status.${response.status}`)}</Badge>
          {response.test ? <Badge variant="outline">{t("results.responses.test")}</Badge> : null}
          {response.repeatOf ? <Badge variant="outline">{t("results.responses.repeat")}</Badge> : null}
        </div>
      </SheetHeader>
      <div className="flex flex-col gap-6 p-6">
        {response.repeatOf ? <p className="text-sm text-muted-foreground">{t("results.response.repeatOf", { when: formatSurveyMoment(response.repeatOf.startedAt, locale, timezone) })}</p> : null}
        <div className="grid grid-cols-2 gap-4">
          <MetadataField label={t("results.filters.channel")} value={getChannelLabel(response.channel, t)} />
          {response.receptionist ? <MetadataField label={t("results.filters.receptionist")} value={response.receptionist.name} /> : null}
          {response.sign ? <MetadataField label={t("results.filters.sign")} value={response.sign.label} /> : null}
          {response.language ? <MetadataField label={t("results.filters.language")} value={surveyLanguageName(response.language, locale)} /> : null}
          {response.version === null ? null : <MetadataField label={t("results.response.version")} value={formatSurveyNumber(response.version, locale)} />}
        </div>
        {response.callId ? <Button className="w-fit" nativeButton={false} render={<Link href={`/calls/${encodeURIComponent(response.callId)}`} />} role="link" size="sm" variant="outline">{t("results.response.openCall")}</Button> : null}
        <FollowUp response={response} />
        <Cohorts cohorts={cohorts} response={response} />
        <section className="flex flex-col gap-3">
          <h3 className="font-heading text-base font-medium">{t("results.response.answers")}</h3>
          {version ? (
            <ol className="flex flex-col gap-4">
              {version.definition.questions.map((question) => <AnswerLine answer={response.answers.find((entry) => entry.questionKey === question.key)} key={question.key} question={question} />)}
            </ol>
          ) : <p className="text-sm text-muted-foreground">{t("results.response.noVersion")}</p>}
        </section>
      </div>
    </>
  );
}

/** Whether the respondent agreed to hear from the business, and how to reach them when they did. */
function FollowUp({ response }: { response: SurveyResponseData }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  if (response.followUp === null) return null;
  const { contact } = response;
  if (!response.followUp || !contact) return <p className="text-sm text-muted-foreground">{t(response.followUp ? "results.response.followUpNoContact" : "results.response.followUpNo")}</p>;
  // Each line by what it is: a contact whose name is their email has two lines that read the same.
  const details = ([["name", contact.name], ["phone", contact.phone ? formatPhoneNumberDisplay(contact.phone, locale) : null], ["email", contact.email]] as const).filter((detail): detail is readonly ["name" | "phone" | "email", string] => Boolean(detail[1]));
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-heading text-base font-medium">{t("results.response.followUpYes")}</h3>
      <div className="ph-no-capture flex flex-col text-sm">
        {details.map(([kind, detail]) => <span key={kind}>{detail}</span>)}
      </div>
      <Link className="w-fit text-sm font-medium underline-offset-4 hover:underline" href={`/contacts/${encodeURIComponent(contact.id)}`}>{t("results.response.openContact")}</Link>
    </section>
  );
}

/**
 * The cohorts the response is in, each with the comparison that put it
 * there, in the rule's own words while the rule still has it. Nothing for a
 * response in none.
 */
function Cohorts({ response, cohorts }: { response: SurveyResponseData; cohorts: SurveyCohortListData | undefined }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  if (!response.cohorts.length) return null;
  const words = { t, locale, questions: cohorts?.questions ?? [] };
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-heading text-base font-medium">{t("cohorts.title")}</h3>
      <ul className="flex flex-col gap-2">
        {response.cohorts.map((place) => (
          <li className="flex flex-col" data-cohort={place.id} key={place.id}>
            <span className="text-sm font-medium">{place.name}</span>
            <span className="ph-mask text-sm text-muted-foreground">{surveyReasonWords(place.reason, cohorts?.cohorts.find((cohort) => cohort.id === place.id)?.rule, words)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Answer = SurveyResponseData["answers"][number];

/** What became of one question: the answer as its type writes it, or that it was skipped, unclear or never came up. */
function AnswerLine({ question, answer }: { question: SurveyQuestion; answer: Answer | undefined }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const value = answer?.status === "answered" ? answer.value : null;
  const written = value === null ? null
    : typeof value === "boolean" ? t(value ? "results.yes" : "results.no")
    : typeof value === "number" ? formatSurveyNumber(value, locale)
    : question.type === "date" && typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatSurveyDay(value, locale)
    : surveyAnswerText(question, value);
  const state = !answer || answer.status === "not_asked" ? "notAsked" : answer.status;
  return (
    <li className="flex flex-col gap-1 border-b pb-4 last:border-b-0 last:pb-0" data-question={question.key}>
      <p className="text-sm font-medium">{question.label}</p>
      <p className="text-sm text-muted-foreground">{question.ask}</p>
      {written === null
        ? <p className="text-sm text-muted-foreground">{t(`results.response.states.${state === "answered" ? "notAsked" : state}`)}</p>
        : <p className="ph-mask text-[15px] leading-6 whitespace-pre-wrap text-foreground" dir="auto">{written}</p>}
      {/* The words are shown when they say more than the answer they were read as. */}
      {answer?.quote && answer.quote !== written ? <blockquote className="ph-mask border-s-2 border-border ps-3 text-sm text-muted-foreground" dir="auto">{t("results.response.quote", { quote: answer.quote })}</blockquote> : null}
      {answer && written !== null ? <p className="type-meta">{t(`results.response.sources.${answer.source}`)}</p> : null}
    </li>
  );
}
