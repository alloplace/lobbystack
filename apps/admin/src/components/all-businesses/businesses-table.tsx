"use client";

import { useTranslation } from "react-i18next";

import { Table, TableBody, TableCard, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { OPEN_ITEM_CHIPS_SHOWN, type AccountBusiness } from "@/lib/all-businesses";
import { cn } from "@/lib/utils";

import { ActivityCount, BusinessActions, BusinessIdentity, LastActivity, MinutesUsed, OpenItems, type OpenBusiness } from "./business-cells";

// The chats column is the first to give way: it shows from a wider screen than the table itself does.
const chatsCell = "hidden @6xl/content:table-cell";

type BusinessesTableProps = {
  businesses: readonly AccountBusiness[];
  onOpen: OpenBusiness;
  /** The business being opened, if any. */
  switchingTo: string | null;
  className?: string;
};

/** The list on a wide screen: a row for each business. */
export function BusinessesTable({ businesses, onOpen, switchingTo, className }: BusinessesTableProps) {
  const { t } = useTranslation("dashboard");
  return (
    <TableCard className={className}>
      <Table className="table-fixed">
        <colgroup>
          <col />
          <col className="w-[22%]" />
          <col className="w-28" />
          <col className="hidden w-33 @6xl/content:table-column" />
          <col className="w-40" />
          <col className="w-29" />
          <col className="w-31" />
        </colgroup>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4" scope="col">{t("allBusinesses.columns.business")}</TableHead>
            <TableHead scope="col">{t("allBusinesses.columns.attention")}</TableHead>
            <TableHead className="text-right" scope="col">
              <ColumnTitle period={t("allBusinesses.columns.last30Days")} title={t("allBusinesses.columns.calls")} />
            </TableHead>
            <TableHead className={cn(chatsCell, "text-right")} scope="col" title={t("allBusinesses.columns.messagesHint")}>
              <ColumnTitle period={t("allBusinesses.columns.last30Days")} title={t("allBusinesses.columns.messages")} />
            </TableHead>
            <TableHead scope="col">{t("allBusinesses.columns.minutes")}</TableHead>
            <TableHead scope="col">{t("allBusinesses.columns.activity")}</TableHead>
            <TableHead className="pr-4" scope="col"><span className="sr-only">{t("allBusinesses.columns.actions")}</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {businesses.map((business) => (
            <TableRow className="group/row" key={business.businessId}>
              <TableCell className="pl-4"><BusinessIdentity business={business} onOpen={onOpen} /></TableCell>
              <TableCell className="whitespace-normal"><OpenItems business={business} limit={OPEN_ITEM_CHIPS_SHOWN} onOpen={onOpen} /></TableCell>
              <TableCell className="text-right"><ActivityCount aligned counted={business.activityCounted} previous={business.callsPrevious30d} value={business.calls30d} /></TableCell>
              <TableCell className={cn(chatsCell, "text-right")}><ActivityCount counted={business.activityCounted} value={business.chatMessages30d} /></TableCell>
              <TableCell><MinutesUsed business={business} /></TableCell>
              <TableCell className="whitespace-normal"><LastActivity business={business} /></TableCell>
              <TableCell className="pr-4"><BusinessActions business={business} onOpen={onOpen} switchingTo={switchingTo} /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableCard>
  );
}

/** A column's name over the days its numbers cover. */
function ColumnTitle({ title, period }: { title: string; period: string }) {
  return (
    <span className="flex flex-col items-end leading-4 whitespace-normal">
      <span>{title}</span>
      <span className="text-xs font-normal text-muted-foreground">{period}</span>
    </span>
  );
}
