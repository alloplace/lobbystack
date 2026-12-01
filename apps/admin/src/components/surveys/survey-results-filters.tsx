"use client";

import { CalendarIcon, X } from "lucide-react";
import { useId, type ReactNode } from "react";
import type { DateRange } from "react-day-picker";
import { useTranslation } from "react-i18next";

import { SURVEY_RESULTS_MAX_DAYS, SURVEY_RESULTS_NONE, type SurveyResponseChannel } from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { getChannelLabel } from "@/lib/contact-display";
import { formatSurveyDayRange, surveyDayFromDate, surveyDayToDate, surveyLanguageName } from "./survey-results-format";
import { shiftSurveyDay, surveyPeriodRange, surveyResultsPeriods, surveyViewIsNarrowed, SURVEY_RESULTS_EVERYTHING, type SurveyResultsData, type SurveyResultsPeriod, type SurveyResultsView } from "./survey-results-queries";

// The row above a survey's results that says which responses are in view:
// the period, then what a response can be told apart by, then one of the
// survey's cohorts, then the responses the results leave out until they are
// asked for: the team's own test conversations, and the repeats of people who
// already count. Everything below the row counts the same responses. A choice
// is offered only where there is something to choose between.

type Props = {
  view: SurveyResultsView;
  onView: (view: SurveyResultsView) => void;
  /** The results on the page, which name today and what the period's responses can be told apart by. */
  results: SurveyResultsData;
  /** What the row ends with, such as the export. */
  children?: ReactNode;
};

type Choice = { value: string; label: string };

export function SurveyResultsFilters({ view, onView, results, children }: Props) {
  const { i18n, t } = useTranslation(["surveys", "common"]);
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const set = (change: Partial<SurveyResultsView>) => onView({ ...view, ...change });
  const range = surveyPeriodRange(view, results.today);

  const channels: Choice[] = results.channels.map(({ channel }) => ({ value: channel, label: getChannelLabel(channel, t) }));
  const receptionists: Choice[] = results.receptionists.map(({ id, name }) => ({ value: id, label: name }));
  const signs: Choice[] = results.signs.map(({ id, label }) => (id ? { value: id, label } : { value: SURVEY_RESULTS_NONE, label: t("results.filters.noSign") }));
  const languages: Choice[] = results.languages.map(({ language }) => (language ? { value: language, label: surveyLanguageName(language, locale) } : { value: SURVEY_RESULTS_NONE, label: t("results.filters.unknownLanguage") }));
  const cohorts: Choice[] = results.cohorts.map(({ id, name }) => ({ value: id, label: name }));

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2">
        <PeriodCalendar onRange={(custom) => set({ period: "custom", custom })} range={range} today={results.today} />
        <NativeSelect aria-label={t("results.filters.period")} className="max-w-64" onChange={(event) => set({ period: event.target.value as SurveyResultsPeriod })} value={view.period}>
          {surveyResultsPeriods.map((period) => <NativeSelectOption key={period} value={period}>{t(`results.periods.${period}`)}</NativeSelectOption>)}
          {view.period === "custom" && view.custom ? <NativeSelectOption value="custom">{formatSurveyDayRange(view.custom, locale)}</NativeSelectOption> : null}
        </NativeSelect>
      </div>
      <Choose all={t("results.filters.allChannels")} choices={channels} label={t("results.filters.channel")} onValue={(value) => set({ channel: value as SurveyResponseChannel | null })} value={view.channel} />
      <Choose all={t("results.filters.allReceptionists")} choices={receptionists} label={t("results.filters.receptionist")} onValue={(receptionistId) => set({ receptionistId })} value={view.receptionistId} />
      {/* Without a sign that brought a response, there are no signs to choose between. */}
      <Choose all={t("results.filters.allSigns")} choices={signs} label={t("results.filters.sign")} offer={results.signs.some((sign) => sign.id)} onValue={(signId) => set({ signId })} value={view.signId} />
      <Choose all={t("results.filters.allLanguages")} choices={languages} label={t("results.filters.language")} onValue={(language) => set({ language })} value={view.language} />
      {/* One cohort is already a choice: its responses, or all of them. */}
      <Choose all={t("cohorts.all")} choices={cohorts} label={t("cohorts.filter")} offer={cohorts.length > 0} onValue={(cohortId) => set({ cohortId })} value={view.cohortId} />
      {results.tests > 0 || view.includeTests ? <CountToo label={t("results.filters.tests", { count: results.tests })} on={view.includeTests} onChange={(includeTests) => set({ includeTests })} /> : null}
      {results.repeats > 0 || view.includeRepeats ? <CountToo label={t("results.filters.repeats", { count: results.repeats })} on={view.includeRepeats} onChange={(includeRepeats) => set({ includeRepeats })} /> : null}
      {surveyViewIsNarrowed(view) ? <Button onClick={() => onView({ ...SURVEY_RESULTS_EVERYTHING, includeTests: view.includeTests, includeRepeats: view.includeRepeats })} size="sm" type="button" variant="ghost"><X data-icon="inline-start" />{t("results.filters.clear")}</Button> : null}
      {children ? <div className="ms-auto flex items-center gap-2">{children}</div> : null}
    </div>
  );
}

/**
 * A switch that counts responses the results otherwise leave out. The row
 * shows it when the period has some, or while it is on, so that it can
 * always be turned off.
 */
function CountToo({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Switch checked={on} id={id} onCheckedChange={onChange} />
      <label className="text-sm" htmlFor={id}>{label}</label>
    </div>
  );
}

/**
 * One thing to tell responses apart by. It shows when the period's responses
 * differ in it, or while one is chosen, so that a choice can always be undone.
 */
function Choose({ label, all, choices, value, onValue, offer }: { label: string; all: string; choices: Choice[]; value: string | null; onValue: (value: string | null) => void; offer?: boolean }) {
  const { t } = useTranslation("surveys");
  if (!value && !(offer ?? choices.length > 1)) return null;
  return (
    <NativeSelect aria-label={label} className="max-w-56" onChange={(event) => onValue(event.target.value || null)} value={value ?? ""}>
      <NativeSelectOption value="">{all}</NativeSelectOption>
      {choices.map((choice) => <NativeSelectOption key={choice.value} value={choice.value}>{choice.label}</NativeSelectOption>)}
      {/* What is chosen stays on the list when another period has no response with it. */}
      {value && !choices.some((choice) => choice.value === value) ? <NativeSelectOption value={value}>{t("results.filters.notInPeriod")}</NativeSelectOption> : null}
    </NativeSelect>
  );
}

/** The calendar that picks a period's first and last day. It goes back as far as a period may reach and stops at today. */
function PeriodCalendar({ range, today, onRange }: { range: { from: string; to: string } | null; today: string; onRange: (range: { from: string; to: string }) => void }) {
  const { t } = useTranslation("surveys");
  const first = surveyDayToDate(shiftSurveyDay(today, 1 - SURVEY_RESULTS_MAX_DAYS));
  const last = surveyDayToDate(today);
  return (
    <Popover>
      <PopoverTrigger render={<Button aria-label={t("results.filters.calendar")} size="icon" type="button" variant="outline" />}><CalendarIcon /></PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0" sideOffset={8}>
        <Calendar
          captionLayout="label"
          defaultMonth={range ? surveyDayToDate(range.to) : last}
          disabled={{ before: first, after: last }}
          endMonth={last}
          mode="range"
          onSelect={(selection: DateRange | undefined) => {
            if (!selection?.from) return;
            onRange({ from: surveyDayFromDate(selection.from), to: surveyDayFromDate(selection.to ?? selection.from) });
          }}
          selected={range ? { from: surveyDayToDate(range.from), to: surveyDayToDate(range.to) } : undefined}
          startMonth={first}
        />
      </PopoverContent>
    </Popover>
  );
}
