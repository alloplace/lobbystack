"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";

import { BrandMark } from "@/components/brand-mark";
import { ScreenHelpButton } from "@/components/screen-help-button";
import { resolveLocale } from "@/lib/locale";
import { privacyHref, termsHref } from "@/lib/marketing-site-url";
import { cn } from "@/lib/utils";

type OnboardingShellProps = {
  eyebrow?: string;
  title: string;
  description?: React.ReactNode;
  /** The dots: the step shown, the last one the business can open, and the page behind each dot in order (onboardingStepPaths). */
  progress?: { current: number; navigableUntil?: number; paths: ReadonlyArray<string | undefined> } | null;
  width?: "sm" | "md" | "lg" | "xl" | "3xl" | "wide";
  children: React.ReactNode;
  legalFooter?: React.ReactNode;
  onSignOut?: () => void;
  /** Opens the All businesses page, for an account with other businesses to go back to. */
  onAllBusinesses?: (() => void) | undefined;
};

const widths = { sm: "max-w-sm", md: "max-w-md", lg: "max-w-lg", xl: "max-w-xl", "3xl": "max-w-3xl", wide: "max-w-7xl" } as const;
// A step made wider for what it lists keeps its title and description at the width the narrower steps read at.
const headingWidths: Partial<Record<keyof typeof widths, string>> = { "3xl": "max-w-xl" };
const topButton = "rounded-full px-4 py-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function ReplacementOnboardingShell({ eyebrow, title, description, progress, width = "md", children, legalFooter, onSignOut, onAllBusinesses }: OnboardingShellProps) {
  const { t, i18n } = useTranslation("onboarding");
  const marketingLocale = resolveLocale(i18n.resolvedLanguage, i18n.language);
  return (
    <div className="relative flex min-h-svh w-full flex-col bg-background text-foreground">
      {/* The screen's help at the top right, after Sign out where a step has it, and after the way back to the account's other businesses where it has any. */}
      <div className="absolute right-6 top-6 flex h-11 max-w-[calc(100%-3rem)] items-center gap-1">
        {/* Two buttons sit closer on a phone, and on a narrow one in a language of long words this is the one that gives way. */}
        {onAllBusinesses ? <button className={cn(topButton, "min-w-0 truncate px-2 sm:px-4")} onClick={onAllBusinesses} type="button">{t("shell.allBusinesses")}</button> : null}
        {onSignOut ? (
          <button className={cn(topButton, onAllBusinesses && "px-2 sm:px-4")} onClick={onSignOut} type="button">
            {t("shell.signOut")}
          </button>
        ) : null}
        <ScreenHelpButton size="icon" />
      </div>
      {/* On a phone or a tablet, the room above the logo clears the buttons at the top right,
          so a step taller than the screen doesn't run its logo into them. */}
      <main className="flex flex-1 flex-col items-center px-6 pb-12 pt-20 md:pt-12">
        <div className={cn("my-auto flex w-full flex-col items-center", widths[width])}>
          <BrandMark />
          <div className={cn("mt-10 flex w-full flex-col items-center gap-4 text-center", headingWidths[width])}>
            {eyebrow ? <span className="inline-flex items-center rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">{eyebrow}</span> : null}
            <h1 className="font-heading text-3xl leading-tight font-semibold tracking-tight text-foreground">{title}</h1>
            {description ? <p className="text-[15px] leading-7 text-muted-foreground">{description}</p> : null}
          </div>
          <div className="mt-10 w-full">{children}</div>
        </div>
      </main>
      <footer className="flex flex-col items-center gap-4 px-6 pb-12 pt-16">
        {progress ? (
          <nav aria-label={`Onboarding progress: step ${progress.current} of ${progress.paths.length}`}>
            <ol className="flex items-center justify-center gap-1.5">
              {progress.paths
                .map((path, index) => {
                  const step = index + 1;
                  const active = step === progress.current;
                  const completed = step < progress.current;
                  const canNavigate = step <= (progress.navigableUntil ?? progress.current);
                  const href = !active && canNavigate ? path : undefined;
                  const className = cn(
                    "h-1.5 rounded-full transition-all",
                    active ? "w-6 bg-foreground" : "w-1.5",
                    completed ? "bg-foreground/40" : active ? "bg-foreground" : "bg-border",
                  );
                  return <li className="flex" key={step}>{href ? <Link aria-label={`Go to onboarding step ${step}`} className={className} href={href} /> : <span role="img" aria-label={`Onboarding step ${step}${active ? ", current step" : ""}`} aria-current={active ? "step" : undefined} className={className} />}</li>;
                })}
            </ol>
          </nav>
        ) : null}
        {legalFooter ?? <div className="flex items-center gap-4 text-xs text-muted-foreground">
          <a className="hover:text-foreground" href={termsHref(marketingLocale)} rel="noreferrer" target="_blank">{t("shell.terms")}</a>
          <span aria-hidden="true">·</span>
          <a className="hover:text-foreground" href={privacyHref(marketingLocale)} rel="noreferrer" target="_blank">{t("shell.privacy")}</a>
        </div>}
      </footer>
    </div>
  );
}
