"use client";

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { captureBrowserError } from "@/lib/browser-error-reporting";
import { getFallbackI18n } from "@/i18n";

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const { t } = useTranslation("common", { i18n: getFallbackI18n() });
  useEffect(() => { captureBrowserError(error); }, [error]);
  // In the website widget's frame, the loader brings back the bubble this page has no close button for.
  useEffect(() => { if (window.parent !== window) window.parent.postMessage({ type: "widget-error" }, "*"); }, []);
  return <main role="alert" className="p-8"><h1>{t("errors.unexpected")}</h1><button onClick={retry}>{t("loading.retry")}</button></main>;
}
