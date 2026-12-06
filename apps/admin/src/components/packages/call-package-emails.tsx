"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslation } from "react-i18next";

import { SectionBlock } from "@/components/section-block";
import { Badge } from "@/components/ui/badge";
import { Surface } from "@/components/ui/surface";
import { requestJson } from "@/lib/request-json";

import { callPackageDeliveriesQueryKey, callPackageDeliveriesUrl, deliveryBounceKey, deliveryStatusKey, deliveryStatusVariants, PACKAGES_SENT_PATH, type PackageDeliveryPage } from "./package-queries";

/**
 * The info package emails a call asked for, under the call's events
 * (docs/features/info-packages.md#offer-a-package-on-a-call-or-in-a-chat):
 * each package, the address and whether it arrived, with the Sent tab a
 * click away. Nothing shows for a call that asked for none.
 */
export function CallPackageEmails({ businessId, callId }: { businessId: string; callId: string }) {
  const { t } = useTranslation("packages");
  const emails = useQuery({
    queryKey: callPackageDeliveriesQueryKey(businessId, callId),
    queryFn: () => requestJson<PackageDeliveryPage>(callPackageDeliveriesUrl(businessId, callId)),
    retry: false,
  });
  const rows = emails.data?.deliveries ?? [];
  if (!rows.length) return null;
  return (
    <SectionBlock title={t("callEmails.title")}>
      <Surface className="flex flex-col divide-y divide-border px-4">
        {rows.map((row) => (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3" key={row.id}>
            <span className="type-item-title">{row.packageName}</span>
            <span className="type-body-muted ph-mask min-w-0 truncate">{row.recipientEmail}</span>
            <Badge title={deliveryBounceKey(row) ? t(deliveryBounceKey(row)!) : row.statusReason ?? undefined} variant={deliveryStatusVariants[row.status]}>{t(deliveryStatusKey(row))}</Badge>
          </div>
        ))}
        <div className="py-3">
          <Link className="type-body underline-offset-4 hover:underline" href={PACKAGES_SENT_PATH}>{t("callEmails.openSent")}</Link>
        </div>
      </Surface>
    </SectionBlock>
  );
}
