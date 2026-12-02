"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { csvDocument } from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { getChannelLabel } from "@/lib/contact-display";
import { saveFile } from "@/lib/qr-code-files";
import { readSurveyExport, SURVEY_EXPORT_MAX_RESPONSES, surveyExportFileName, surveyExportRows, type SurveyExportWords } from "./survey-results-export";
import { formatSurveyMoment, formatSurveyNumber, surveyLanguageName } from "./survey-results-format";
import type { SurveyResultsData } from "./survey-results-queries";

const columns = ["response", "started", "startedUtc", "status", "channel", "language", "version", "receptionist", "sign", "test", "repeat", "cohorts", "followUp", "contactName", "contactPhone", "contactEmail"] as const;

type Props = {
  businessId: string;
  surveyId: string;
  /** The responses in view, as the results' query names them. */
  query: URLSearchParams;
  results: SurveyResultsData;
  /** Whether `results` is still an earlier view's, shown while this one loads. The file's columns come from the results, so it waits for them. */
  stale?: boolean | undefined;
};

/**
 * Saves the responses in view as a CSV file, in the dashboard's language. The
 * file is made in the browser from the list the page reads, so nothing is in
 * it that the page wouldn't show.
 */
export function SurveyExportButton({ businessId, surveyId, query, results, stale = false }: Props) {
  const { i18n, t } = useTranslation(["surveys", "common"]);
  const locale = i18n.resolvedLanguage ?? i18n.language;
  // How many responses have been read, while an export is under way.
  const [read, setRead] = useState<number | null>(null);

  async function save() {
    setRead(0);
    try {
      const { responses, versions, complete } = await readSurveyExport(businessId, surveyId, query, setRead);
      const words: SurveyExportWords = {
        columns: Object.fromEntries(columns.map((column) => [column, t(`results.export.columns.${column}`, { zone: results.timezone })])) as SurveyExportWords["columns"],
        yes: t("results.yes"),
        no: t("results.no"),
        status: (status) => t(`results.status.${status}`),
        channel: (channel) => getChannelLabel(channel, t),
        language: (code) => surveyLanguageName(code, locale),
        started: (moment) => formatSurveyMoment(moment, locale, results.timezone),
      };
      const rows = surveyExportRows({ questions: results.questions, versions, responses, words, cohorts: results.cohorts.length > 0 });
      saveFile(new Blob([csvDocument(rows)], { type: "text/csv;charset=utf-8" }), surveyExportFileName(results.survey.name, results.today));
      if (!complete) toast.warning(t("results.export.cut", { limit: formatSurveyNumber(SURVEY_EXPORT_MAX_RESPONSES, locale) }));
    } catch {
      toast.error(t("results.export.failed"));
    } finally {
      setRead(null);
    }
  }

  return (
    <Button disabled={stale || !results.responses.total} loading={read !== null} loadingLabel={t("results.export.reading", { count: read ?? 0 })} onClick={() => void save()} type="button" variant="outline">
      <Download data-icon="inline-start" />{t("results.export.button")}
    </Button>
  );
}
