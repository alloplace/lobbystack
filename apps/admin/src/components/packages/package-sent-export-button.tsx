"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { csvDocument, intlLocale } from "@lobbystack/shared";

import { Button } from "@/components/ui/button";
import { saveFile } from "@/lib/qr-code-files";
import type { PackageSentFilter } from "./package-queries";
import { formatPackageMoment, PACKAGE_SENT_EXPORT_MAX_ROWS, packageExportToday, packageSentExportColumns, packageSentExportFileName, packageSentExportRows, readPackageSentExport, type PackageSentExportWords } from "./package-sent-export";

type Props = {
  businessId: string;
  /** The filter the tab shows: the file holds the same rows. */
  filter: PackageSentFilter;
  /** The business's time zone, which the file's dates are in. */
  timeZone: string | undefined;
  disabled?: boolean | undefined;
  className?: string | undefined;
};

/**
 * Export CSV on the Sent tab (docs/features/info-packages.md#the-sent-log):
 * saves the log under the tab's filter as a CSV file, in the dashboard's
 * language. Everyone who reads the tab can save it.
 */
export function PackageSentExportButton({ businessId, filter, timeZone, disabled = false, className }: Props) {
  const { i18n, t } = useTranslation("packages");
  const locale = i18n.resolvedLanguage ?? i18n.language;
  // How many rows have been read, while an export is under way.
  const [read, setRead] = useState<number | null>(null);

  async function save() {
    setRead(0);
    try {
      const { deliveries, complete } = await readPackageSentExport(businessId, filter, setRead);
      const zone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
      const words: PackageSentExportWords = {
        columns: Object.fromEntries(packageSentExportColumns.map((column) => [column, t(`sent.export.columns.${column}`, { zone })])) as PackageSentExportWords["columns"],
        word: (key) => t(key),
        moment: (value) => formatPackageMoment(value, locale, timeZone),
      };
      saveFile(new Blob([csvDocument(packageSentExportRows(deliveries, words))], { type: "text/csv;charset=utf-8" }), packageSentExportFileName(filter, packageExportToday(timeZone)));
      if (!complete) toast.warning(t("sent.export.cut", { limit: new Intl.NumberFormat(intlLocale(locale)).format(PACKAGE_SENT_EXPORT_MAX_ROWS) }));
    } catch {
      toast.error(t("sent.export.failed"));
    } finally {
      setRead(null);
    }
  }

  return (
    <Button className={className} disabled={disabled} loading={read !== null} loadingLabel={t("sent.export.reading", { count: read ?? 0 })} onClick={() => void save()} type="button" variant="outline">
      <Download data-icon="inline-start" />{t("sent.export.button")}
    </Button>
  );
}
