"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

// The two views of the Info packages page: the library, and the Sent log of
// every package email (docs/features/info-packages.md).

const views = [
  { key: "library", href: "/agent/packages" },
  { key: "sent", href: "/agent/packages/sent" },
] as const;

export function PackagesNav({ current }: { current: (typeof views)[number]["key"] }) {
  const { t } = useTranslation("packages");
  return (
    <nav aria-label={t("page.navLabel")} className="inline-flex w-full rounded-lg bg-muted p-0.5 sm:w-auto">
      {views.map((view) => (
        <Link
          aria-current={view.key === current ? "page" : undefined}
          className={cn("flex-1 rounded-md px-3 py-1.5 text-center text-sm transition-colors sm:flex-none", view.key === current ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          href={view.href}
          key={view.key}
        >
          {t(`page.tabs.${view.key}`)}
        </Link>
      ))}
    </nav>
  );
}
