"use client";

import { useState } from "react";
import { I18nextProvider } from "react-i18next";

import { createI18nInstance, type I18nNamespaceResources } from "@/i18n";
import type { SupportedLocale } from "@/lib/locale";

import { RouteTranslations } from "./route-translations";

export type WidgetProvidersProps = {
  appName: string;
  children: React.ReactNode;
  initialLocale: SupportedLocale;
  initialResources: I18nNamespaceResources;
};

/**
 * The website widget's providers: its words, and nothing else a visitor's
 * phone would download for no use. The chat brings its own query client
 * (widget-chat-frame.tsx), the widget shows no toasts, and it has no theme: it
 * is drawn in light colours, as the chat is designed and the website around
 * it most likely is, even when the phone is in dark mode.
 */
export function WidgetProviders({ appName, children, initialLocale, initialResources }: WidgetProvidersProps) {
  const [i18n] = useState(() => createI18nInstance({ locale: initialLocale, resources: initialResources, appName }));

  return (
    <I18nextProvider i18n={i18n}>
      <RouteTranslations i18n={i18n} initialLocale={initialLocale} />
      {children}
    </I18nextProvider>
  );
}
