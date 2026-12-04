"use client";

import { useTranslation } from "react-i18next";

import { npsGroup, SURVEY_NPS_MIN, SURVEY_RATING_MAX, SURVEY_RATING_MIN, SURVEY_SMALL_GROUP, surveyShare } from "@lobbystack/shared";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SurveyCountRows, SurveyScaleColumns, type SurveyBarTone } from "./survey-results-bars";
import { formatSurveyMoment, formatSurveyMonth, formatSurveyNumber, formatSurveyScore } from "./survey-results-format";
import type { SurveyResultsQuestionData } from "./survey-results-queries";

// What each question's answers come to, one card to a question, in the
// survey's order: a score or an average with how the answers spread, counts
// by choice, or, for an open question, its latest answers. The server works
// out every number (packages/shared/src/surveys/results.ts), and gives none
// computed from fewer answers than SURVEY_SMALL_GROUP, so a card of so few
// shows counts and says why. A respondent's own words are kept out of
// session replays.

type Figures = SurveyResultsQuestionData["figures"];
type Of<Kind extends Figures["kind"]> = Extract<Figures, { kind: Kind }>;

export function SurveyQuestionResults({ questions, timezone }: { questions: SurveyResultsQuestionData[]; timezone: string }) {
  const { t } = useTranslation("surveys");
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="font-heading text-base font-medium">{t("results.questions.title")}</h3>
        <p className="max-w-3xl text-sm text-muted-foreground">{t("results.questions.description", { limit: SURVEY_SMALL_GROUP })}</p>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {questions.map((question) => <QuestionCard key={question.key} question={question} timezone={timezone} />)}
      </div>
    </section>
  );
}

function QuestionCard({ question, timezone }: { question: SurveyResultsQuestionData; timezone: string }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const number = (value: number) => formatSurveyNumber(value, locale);
  // An open question's answers are read and a date's are counted by month, so neither has anything a small group lacks.
  const computed = question.figures.kind !== "text" && question.figures.kind !== "date";
  return (
    <Card data-question={question.key}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <span>{question.label}</span>
          <Badge variant="outline">{t(`types.${question.type}`)}</Badge>
          {question.current ? null : <Badge variant="secondary">{t("results.question.removed")}</Badge>}
        </CardTitle>
        <CardDescription>{question.ask}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <p className="type-meta">{t("results.question.counts", { answered: number(question.answered), unclear: number(question.unclear), declined: number(question.declined) })}</p>
        {question.answered ? <QuestionFigures question={question} timezone={timezone} /> : <p className="text-sm text-muted-foreground">{t("results.question.none")}</p>}
        {question.answered && question.small && computed ? <p className="text-sm text-muted-foreground">{t("results.question.small", { limit: SURVEY_SMALL_GROUP })}</p> : null}
        {question.otherType ? <p className="text-sm text-muted-foreground">{t("results.question.otherType", { count: question.otherType })}</p> : null}
      </CardContent>
    </Card>
  );
}

function QuestionFigures({ question, timezone }: { question: SurveyResultsQuestionData; timezone: string }) {
  const { figures } = question;
  switch (figures.kind) {
    case "nps": return <ScoreFigures figures={figures} />;
    case "rating": return <RatingFigures figures={figures} />;
    case "number": return <NumberFigures figures={figures} />;
    case "yes_no": return <YesNoFigures figures={figures} />;
    case "choices": return <ChoiceFigures answered={question.answered} figures={figures} />;
    case "date": return <DateFigures figures={figures} />;
    case "text": return <OpenAnswers question={question} timezone={timezone} />;
  }
}

/** A figure a card leads with, such as a score. */
function Headline({ label, value, detail }: { label: string; value: string; detail?: string | undefined }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="type-meta">{label}</p>
      <p className="text-4xl font-normal text-foreground">{value}</p>
      {detail ? <p className="text-sm text-muted-foreground">{detail}</p> : null}
    </div>
  );
}

type ModeFigure = { value: string | null; answers: number };

/**
 * A score or an average for spoken and for typed answers apart, where a
 * question has both and at least one has enough answers to compute from.
 */
function ApartByMode({ spoken, typed }: { spoken: ModeFigure | undefined; typed: ModeFigure | undefined }) {
  const { t } = useTranslation("surveys");
  if (!spoken || !typed || (spoken.value === null && typed.value === null)) return null;
  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <dl className="grid grid-cols-2 gap-4">
        {([["spoken", spoken], ["typed", typed]] as const).map(([mode, figure]) => (
          <div className="flex flex-col gap-0.5" key={mode}>
            <dt className="type-meta">{t(`results.${mode}`)}</dt>
            {figure.value === null ? null : <dd className="text-lg font-medium text-foreground">{figure.value}</dd>}
            <dd className="text-sm text-muted-foreground">{t(figure.value === null ? "results.byMode.tooFew" : "results.byMode.answers", { count: figure.answers })}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted-foreground">{t("results.byMode.note")}</p>
    </div>
  );
}

const scoreTones: Record<ReturnType<typeof npsGroup>, SurveyBarTone> = { promoter: "data", passive: "middle", detractor: "low" };

function ScoreFigures({ figures }: { figures: Of<"nps"> }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const { score, byMode } = figures;
  const shown = (summary: typeof score | undefined): ModeFigure | undefined => (summary ? { value: summary.score === null ? null : formatSurveyScore(summary.score, locale), answers: summary.responses } : undefined);
  return (
    <>
      {score.score === null ? null : (
        <Headline
          detail={score.marginOfError === null ? undefined : t("results.score.margin", { points: formatSurveyNumber(score.marginOfError, locale, { maximumFractionDigits: 0 }) })}
          label={t("results.score.title")}
          value={formatSurveyScore(score.score, locale)}
        />
      )}
      <SurveyCountRows
        rows={[
          { key: "promoters", label: t("results.score.promoters"), count: score.promoters, share: surveyShare(score.promoters, score.responses), tone: "data" },
          { key: "passives", label: t("results.score.passives"), count: score.passives, share: surveyShare(score.passives, score.responses), tone: "middle" },
          { key: "detractors", label: t("results.score.detractors"), count: score.detractors, share: surveyShare(score.detractors, score.responses), tone: "low" },
        ]}
        whole={score.responses}
      />
      <SurveyScaleColumns counts={figures.distribution} first={SURVEY_NPS_MIN} label={t("results.score.scale")} tone={(value) => scoreTones[npsGroup(value)]} />
      <ApartByMode spoken={shown(byMode.spoken)} typed={shown(byMode.typed)} />
    </>
  );
}

function RatingFigures({ figures }: { figures: Of<"rating"> }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const { average, byMode } = figures;
  const oneDecimal = (value: number) => formatSurveyNumber(value, locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const shown = (summary: typeof average | undefined): ModeFigure | undefined => (summary ? { value: summary.mean === null ? null : oneDecimal(summary.mean), answers: summary.responses } : undefined);
  return (
    <>
      {average.mean === null ? null : (
        <Headline
          detail={average.marginOfError === null ? undefined : t("results.rating.margin", { points: formatSurveyNumber(average.marginOfError, locale, { minimumFractionDigits: 1, maximumFractionDigits: 2 }) })}
          label={t("results.rating.title", { max: SURVEY_RATING_MAX })}
          value={oneDecimal(average.mean)}
        />
      )}
      <SurveyScaleColumns counts={figures.distribution} first={SURVEY_RATING_MIN} label={t("results.rating.scale", { min: SURVEY_RATING_MIN, max: SURVEY_RATING_MAX })} />
      <ApartByMode spoken={shown(byMode.spoken)} typed={shown(byMode.typed)} />
    </>
  );
}

function NumberFigures({ figures }: { figures: Of<"number"> }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const { average, lowest, middle, highest } = figures;
  if (average.mean === null) return null;
  const written = (value: number | null) => (value === null ? "" : formatSurveyNumber(value, locale, { maximumFractionDigits: 2 }));
  const facts = [["average", average.mean], ["middle", middle], ["lowest", lowest], ["highest", highest]] as const;
  return (
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {facts.map(([key, value]) => (
        <div className="flex flex-col gap-1" key={key}>
          <dt className="type-meta">{t(`results.number.${key}`)}</dt>
          <dd className="text-2xl font-normal text-foreground">{written(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function YesNoFigures({ figures }: { figures: Of<"yes_no"> }) {
  const { t } = useTranslation("surveys");
  const { yes, no, yesShare } = figures;
  return (
    <SurveyCountRows
      rows={[
        { key: "yes", label: t("results.yes"), count: yes, share: yesShare },
        { key: "no", label: t("results.no"), count: no, share: yesShare === null ? null : 100 - yesShare },
      ]}
      whole={yes + no}
    />
  );
}

function ChoiceFigures({ figures, answered }: { figures: Of<"choices">; answered: number }) {
  const { t } = useTranslation("surveys");
  return (
    <>
      <SurveyCountRows
        rows={figures.choices.map((choice) => ({ key: choice.key, label: choice.offered ? choice.label : t("results.choices.removed", { label: choice.label }), count: choice.count, share: choice.share }))}
        whole={answered}
      />
      {figures.several ? <p className="text-sm text-muted-foreground">{t("results.choices.several")}</p> : null}
    </>
  );
}

function DateFigures({ figures }: { figures: Of<"date"> }) {
  const { i18n } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  return <SurveyCountRows rows={figures.months.map(({ month, count }) => ({ key: month, label: formatSurveyMonth(month, locale), count }))} />;
}

/** An open question's latest answers, in the respondents' own words. */
function OpenAnswers({ question, timezone }: { question: SurveyResultsQuestionData; timezone: string }) {
  const { i18n, t } = useTranslation("surveys");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  if (!question.latest.length) return null;
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {question.latest.map((answer) => (
          <li className="flex flex-col gap-1 border-s-2 border-border ps-3" key={answer.responseId}>
            <p className="ph-mask text-sm whitespace-pre-wrap text-foreground" dir="auto">{answer.text}</p>
            <p className="type-meta">{formatSurveyMoment(answer.startedAt, locale, timezone)}</p>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">{t("results.text.latest")}</p>
    </div>
  );
}
