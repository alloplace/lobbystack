"use client";

import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { entryLinkPath, externalLinkDisplay } from "@lobbystack/shared";

import { ReceptionistAvatar } from "../receptionists/receptionist-avatar";
import type { ReceptionistOption } from "../receptionists/receptionist-choices";
import { Badge } from "../ui/badge";
import { TableCell, TableRow } from "../ui/table";
import type { EntryLinkView } from "./qr-links";
import { ScansSparkline } from "./scans-chart";

// One QR link's row in "Your QR codes": its name, who answers it with several
// receptionists, the short address its sign carries, its scans and its menu.
// An external link shows the web address it opens under its name, and that no
// receptionist answers it while it's on.

/** Who answers, as the receptionist's initials and name. */
export function ReceptionistChip({ receptionist, archivedLabel }: { receptionist: ReceptionistOption | undefined; archivedLabel: string }) {
  if (!receptionist) return <span className="text-xs text-muted-foreground">{archivedLabel}</span>;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-1.5 py-0.5 text-xs" title={receptionist.name}>
      <ReceptionistAvatar id={receptionist.id} name={receptionist.name} size="sm" />
      <span className="truncate">{receptionist.name}</span>
    </span>
  );
}

type Props = {
  link: EntryLinkView;
  /** What the dashboard calls it: its label, or its code. */
  name: string;
  selected: boolean;
  /** The business's receptionists by id; with several, the row says who answers. */
  receptionists: Map<string, ReceptionistOption> | null;
  defaultName: string;
  /** Its scans in the last 30 days, in the dashboard's numbers. */
  scans: string;
  /** The sign card's id, which choosing the row changes. */
  signId: string;
  onSelect: () => void;
  /** The row's menu, or a busy button while a change runs. */
  menu: ReactNode;
};

export function QrLinkRow({ link, name, selected, receptionists, defaultName, scans, signId, onSelect, menu }: Props) {
  const { t } = useTranslation("settings");
  // The default receptionist answers while the link or the one it names is paused or archived, and while an external link is paused.
  const opensSomeoneElse = link.opensReceptionistId !== link.receptionistId;
  const answersNow = link.opensReceptionistId ? receptionists?.get(link.opensReceptionistId)?.name ?? defaultName : defaultName;
  return (
    <TableRow className="h-14 cursor-pointer" data-link={link.id} data-state={selected ? "selected" : undefined} onClick={onSelect}>
      <TableCell className="max-w-0">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <button aria-controls={signId} aria-current={selected ? "true" : undefined} className="min-w-0 truncate rounded-sm text-left font-medium outline-none underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={(event) => { event.stopPropagation(); onSelect(); }} title={name} type="button">
              {name}
            </button>
            {link.status === "paused" ? <Badge className="flex-none" variant="outline">{t("qrCode.links.paused")}</Badge> : null}
          </div>
          {link.externalUrl ? (
            <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground" title={link.externalUrl}>
              <ExternalLink aria-hidden="true" className="size-3 flex-none" />
              <span className="truncate" dir="ltr">{externalLinkDisplay(link.externalUrl)}</span>
            </span>
          ) : null}
        </div>
      </TableCell>
      {receptionists ? (
        <TableCell className="max-w-0">
          <div className="flex min-w-0 flex-col items-start gap-0.5">
            {link.receptionistId
              ? <ReceptionistChip archivedLabel={t("qrCode.links.archivedReceptionist")} receptionist={receptionists.get(link.receptionistId)} />
              : <span className="text-xs text-muted-foreground">{t("qrCode.links.anotherWebsite")}</span>}
            {opensSomeoneElse ? <span className="max-w-full truncate text-xs text-muted-foreground">{t("qrCode.links.answersNow", { name: answersNow })}</span> : null}
          </div>
        </TableCell>
      ) : null}
      <TableCell className="max-w-0"><span className="block truncate font-mono text-[13px]" dir="ltr">{entryLinkPath(link.code)}</span></TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-2">
          <span className="tabular-nums">{scans}</span>
          <ScansSparkline counts={link.recentScans?.counts ?? []} />
        </div>
      </TableCell>
      <TableCell className="text-right" onClick={(event) => event.stopPropagation()}>{menu}</TableCell>
    </TableRow>
  );
}
