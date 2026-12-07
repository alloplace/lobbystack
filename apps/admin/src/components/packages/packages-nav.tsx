"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslation } from "react-i18next";

import { useActiveBusiness } from "@/hooks/use-active-business";
import { cn } from "@/lib/utils";
import { fetchWaitingPackageRequests, packageRequestsWaitingQueryKey } from "./package-queries";

// The two views of the Autoresponders page: the library, and the Sent log of
// every package email (docs/features/info-packages.md), which counts the
// requests from calls that wait for the team.

const views = [
  { key: "library", href: "/agent/packages" },
  { key: "sent", href: "/agent/packages/sent" },
] as const;

export function PackagesNav({ current }: { current: (typeof views)[number]["key"] }) {
  const { t } = useTranslation("packages");
  const businessId = useActiveBusiness().business?.businessId;
  const waiting = useQuery({ queryKey: packageRequestsWaitingQueryKey(businessId), queryFn: () => fetchWaitingPackageRequests(businessId!), enabled: Boolean(businessId), retry: false });
  return (
    <nav aria-label={t("page.navLabel")} className="inline-flex w-full rounded-lg bg-muted p-0.5 sm:w-auto">
      {views.map((view) => (
        <Link
          aria-current={view.key === current ? "page" : undefined}
          className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-center text-sm transition-colors sm:flex-none", view.key === current ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          href={view.href}
          key={view.key}
        >
          {t(`page.tabs.${view.key}`)}
          {view.key === "sent" && waiting.data ? (
            <>
              <span aria-hidden className="rounded-full bg-primary px-1.5 text-xs font-medium tabular-nums text-primary-foreground" title={t("page.waiting", { count: waiting.data })}>{waiting.data}</span>
              <span className="sr-only">{t("page.waiting", { count: waiting.data })}</span>
            </>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}
