import { WidgetProviders } from "@/app/widget-providers";
import { loadBranding } from "@/lib/branding";
import { resourcesForRoute } from "@/lib/i18n-resources";
import { localeTag, type SupportedLocale } from "@/lib/locale";

/**
 * The website widget's document. Unlike `RootDocument`, it leaves out the saved
 * language preference and product analytics: the chat speaks the business's
 * language, which must neither give way to nor become a language saved on this
 * origin, and visitors on a business's site never download PostHog. Its
 * `widget-document` class writes in the visitor's own system typeface
 * (widget.css), so phones never download the dashboard's web font for it.
 */
export async function WidgetDocument({
  children,
  locale,
  namespaces,
}: {
  children: React.ReactNode;
  locale: SupportedLocale;
  namespaces: readonly string[];
}) {
  const { appName } = await loadBranding();
  return (
    <html lang={localeTag(locale)} className="widget-document" suppressHydrationWarning>
      <body>
        <WidgetProviders appName={appName} initialLocale={locale} initialResources={resourcesForRoute(locale, namespaces)}>
          {children}
        </WidgetProviders>
      </body>
    </html>
  );
}
