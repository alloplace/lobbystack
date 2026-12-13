"use client";

import { useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { SectionBlock } from "@/components/section-block";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { requestJson } from "@/lib/request-json";

import { callPackageDeliveriesQueryKey, callPackageDeliveriesUrl, deliveryBounceKey, deliveryStatusKey, deliveryStatusVariants, PACKAGES_SENT_PATH, type PackageDelivery, type PackageDeliveryPage } from "./package-queries";
import { SendPackageDialog } from "./send-package-dialog";

/**
 * The info package emails a call asked for, under the call's events
 * (docs/features/info-packages.md#offer-a-package-on-a-call-or-in-a-chat):
 * each package, the address and whether it arrived, with the Sent tab a
 * click away. A link a call from the website chat showed in the chat window
 * is listed too (#show-a-link-during-a-website-call). A package the caller asked for and didn't get waits for the
 * team, with a Send button for everyone but viewers (`canSend`)
 * (docs/features/info-packages.md#requests-that-werent-sent). Nothing shows
 * for a call that asked for none.
 */
export function CallPackageEmails({ businessId, callId, canSend = false }: { businessId: string; callId: string; canSend?: boolean }) {
  const { t } = useTranslation("packages");
  const [sending, setSending] = useState<{ request: PackageDelivery; open: boolean } | null>(null);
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
            {row.recipientEmail ? <span className="type-body-muted ph-mask min-w-0 truncate">{row.recipientEmail}</span> : <span className="type-body-muted">{t(row.status === "shared" ? "sent.linkInChat" : "sent.noAddress")}</span>}
            <Badge title={deliveryBounceKey(row) ? t(deliveryBounceKey(row)!) : row.statusReason ?? undefined} variant={deliveryStatusVariants[row.status]}>{t(deliveryStatusKey(row))}</Badge>
            {row.status === "requested" && canSend ? (
              <Button className="ml-auto" onClick={() => setSending({ request: row, open: true })} size="sm" variant="outline"><Send data-icon="inline-start" />{t("sent.sendRequest")}</Button>
            ) : null}
          </div>
        ))}
        <div className="py-3">
          <Link className="type-body underline-offset-4 hover:underline" href={PACKAGES_SENT_PATH}>{t("callEmails.openSent")}</Link>
        </div>
      </Surface>
      <SendPackageDialog
        businessId={businessId}
        onOpenChange={(open) => setSending((current) => (current ? { ...current, open } : null))}
        open={sending?.open ?? false}
        target={sending ? { kind: "request", request: sending.request } : null}
      />
    </SectionBlock>
  );
}
