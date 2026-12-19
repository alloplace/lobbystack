"use client";

import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { buttonVariants } from "../ui/button";

// The sign card's "Opens" line: the address the chosen code holds, a button
// that goes straight to the page it opens now (so checking it isn't a scan),
// and why that page isn't the one it names, if it isn't. An active external
// link says where its scans go on to.

type Props = {
  /** The address the code holds. */
  signUrl: string;
  /** Where the code takes a visitor now. */
  destination: string;
  /** Whether the business page is published; until it is, the button previews it. */
  published: boolean;
  /** The web address an active external link opens after counting the scan. */
  externalUrl: string | null;
  /** Why the code opens something else for now. */
  note: string | null;
};

export function SignOpens({ signUrl, destination, published, externalUrl, note }: Props) {
  const { t } = useTranslation("settings");
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{t("qrCode.opens")}</span>
        <code className="min-w-0 break-all rounded-xl bg-muted px-3 py-2 text-sm" dir="ltr">{signUrl}</code>
        <a className={cn(buttonVariants({ size: "sm", variant: "outline" }))} href={destination} rel="noopener noreferrer" target="_blank"><ExternalLink />{published ? t("qrCode.open") : t("qrCode.preview")}</a>
      </div>
      {externalUrl ? <p className="text-xs [overflow-wrap:anywhere] text-muted-foreground">{t("qrCode.signCard.externalNote", { url: externalUrl })}</p> : null}
      {note ? <p className="text-xs text-amber-700 dark:text-amber-400">{note}</p> : null}
    </div>
  );
}
