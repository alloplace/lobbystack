"use client";

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { surfaceClassName } from "@/components/ui/surface";
import { openItemChips, type AccountBusiness } from "@/lib/all-businesses";
import { cn } from "@/lib/utils";

import { ActivityCount, BusinessActions, BusinessIdentity, LastActivity, MinutesUsed, OpenItems, type OpenBusiness } from "./business-cells";

type BusinessCardsProps = {
  businesses: readonly AccountBusiness[];
  onOpen: OpenBusiness;
  /** The business being opened, if any. */
  switchingTo: string | null;
  className?: string;
};

/** The list where a table doesn't fit, such as on a phone: a card for each business, with everything its row would show. */
export function BusinessCards({ businesses, onOpen, switchingTo, className }: BusinessCardsProps) {
  const { t } = useTranslation("dashboard");
  return (
    <ul className={cn("grid gap-4 @2xl/content:grid-cols-2", className)}>
      {businesses.map((business) => (
        <li className={cn(surfaceClassName, "flex min-w-0 flex-col gap-4 p-4")} key={business.businessId}>
          <div className="flex items-start justify-between gap-3">
            <BusinessIdentity business={business} onOpen={onOpen} />
            <LastActivity business={business} className="mt-1 shrink-0" />
          </div>
          {openItemChips(business).length ? <OpenItems business={business} onOpen={onOpen} /> : null}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Figure label={t("allBusinesses.cards.calls")}>
              <ActivityCount counted={business.activityCounted} previous={business.callsPrevious30d} value={business.calls30d} />
            </Figure>
            <Figure label={t("allBusinesses.cards.messages")}>
              <ActivityCount counted={business.activityCounted} value={business.chatMessages30d} />
            </Figure>
            <Figure className="col-span-2" label={t("allBusinesses.cards.minutes")}>
              <MinutesUsed business={business} />
            </Figure>
          </dl>
          <div className="mt-auto">
            <BusinessActions business={business} onOpen={onOpen} switchingTo={switchingTo} wide />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Figure({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}
