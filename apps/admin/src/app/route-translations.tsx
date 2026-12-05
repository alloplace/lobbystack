"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import type { i18n as I18nextInstance } from "i18next";

import { Button } from "@/components/ui/button";
import { loadRouteNamespaces, missingNamespaces } from "@/i18n";
import { captureBrowserError } from "@/lib/browser-error-reporting";
import { localeTag, resolveLocale, type SupportedLocale } from "@/lib/locale";
import { isTranslationNetworkError } from "@/lib/translation-network-error";
import { routeNamespaces } from "@/lib/route-namespaces";

/**
 * Keeps a page's words loaded in its language: it fetches the namespaces a
 * route or a change of language needs, shows a thin bar while they load and a
 * retry when they couldn't, and keeps `<html lang>` in step with the copy.
 * Every page's providers use it, the website widget's included.
 */
export function RouteTranslations({ i18n, initialLocale }: { i18n: I18nextInstance; initialLocale: SupportedLocale }) {
  const pathname = usePathname() ?? "/";
  const namespaceKey = routeNamespaces(pathname).join(",");
  const [language, setLanguage] = useState(() => i18n.resolvedLanguage ?? initialLocale);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    const handleLanguageChanged = (nextLanguage: string) => setLanguage(nextLanguage);
    i18n.on("languageChanged", handleLanguageChanged);
    // An effect that ran before this one, such as the locale provider's, may
    // already have switched languages. Pick up that change, or its namespaces never load.
    setLanguage(i18n.language);
    return () => { i18n.off("languageChanged", handleLanguageChanged); };
  }, [i18n]);

  // Keeps assistive technologies in sync with the locale used for the visible copy.
  useEffect(() => {
    document.documentElement.lang = localeTag(resolveLocale(language));
  }, [language]);

  useEffect(() => {
    const namespaces = namespaceKey.split(",");
    if (missingNamespaces(i18n, language, namespaces).length === 0) {
      setLoadingKey(null);
      setFailedKey(null);
      return;
    }

    let cancelled = false;
    const requestKey = `${language}:${namespaceKey}`;
    setLoadingKey(requestKey);
    void loadRouteNamespaces(i18n, language, namespaces, { revalidate: retryToken > 0 }).then(() => {
      if (cancelled) return;
      setLoadingKey(null);
      setFailedKey(null);
    }).catch((error: unknown) => {
      // Name the namespace and status so a production failure is diagnosable.
      // A dropped connection is not an app fault; the retry banner covers it.
      if (!isTranslationNetworkError(error)) captureBrowserError(error);
      if (cancelled) return;
      setLoadingKey(null);
      setFailedKey(requestKey);
    });
    return () => { cancelled = true; };
  }, [i18n, language, namespaceKey, retryToken]);

  return (
    <>
      {loadingKey !== null ? (
        <div aria-busy="true" className="fixed inset-x-0 top-0 z-50 h-1 overflow-hidden bg-primary/15" role="status">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
          <span className="sr-only">{i18n.t("common:loading.title")}</span>
        </div>
      ) : null}
      {failedKey !== null ? (
        <div className="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-3 border-b border-border bg-background/95 px-4 py-2 text-sm text-muted-foreground" role="alert">
          <span>{i18n.t("common:loading.failed")}</span>
          <Button onClick={() => setRetryToken(token => token + 1)} size="sm" variant="outline">
            {i18n.t("common:loading.retry")}
          </Button>
        </div>
      ) : null}
    </>
  );
}
