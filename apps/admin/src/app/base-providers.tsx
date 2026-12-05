"use client";

import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { I18nextProvider } from "react-i18next";
import { toast } from "sonner";

import { AppearanceProvider } from "@/components/appearance-provider";
import { BrandingProvider } from "@/components/branding-provider";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { createI18nInstance, type I18nNamespaceResources } from "@/i18n";
import { DEFAULT_BRANDING_SNAPSHOT, type BrandingSnapshot } from "@/lib/branding-snapshot";
import type { SupportedLocale } from "@/lib/locale";

import { RouteTranslations } from "./route-translations";

export type BaseProvidersProps = {
  branding?: BrandingSnapshot;
  children: React.ReactNode;
  initialLocale: SupportedLocale;
  initialResources: I18nNamespaceResources;
};

/**
 * What every dashboard and public page needs: queries, translations,
 * branding, theme and toasts. `Providers` adds the saved language preference
 * and product analytics; the website widget has its own, smaller
 * `WidgetProviders`.
 */
export function BaseProviders({ branding = DEFAULT_BRANDING_SNAPSHOT, children, initialLocale, initialResources }: BaseProvidersProps) {
  const [i18n] = useState(() => createI18nInstance({ locale: initialLocale, resources: initialResources, appName: branding.appName }));
  const [queryClient] = useState(() => new QueryClient({
    // A failed action must never end silently. Mutations that report their own
    // failure set onError or meta.inlineError and skip this generic toast.
    mutationCache: new MutationCache({ onError: (_error, _variables, _context, mutation) => { if (!mutation.options.onError && !mutation.meta?.inlineError) toast.error(i18n.t("common:errors.unexpected")); } }),
    defaultOptions: { queries: { staleTime: 10_000, refetchOnWindowFocus: false } },
  }));

  return (
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <BrandingProvider i18n={i18n} initial={branding}>
          <ThemeProvider>
            <AppearanceProvider>
              {/* Mount before children so toasts fired from their mount effects reach a subscribed Toaster. */}
              <Toaster richColors />
              <RouteTranslations i18n={i18n} initialLocale={initialLocale} />
              {children}
            </AppearanceProvider>
          </ThemeProvider>
        </BrandingProvider>
      </I18nextProvider>
    </QueryClientProvider>
  );
}
