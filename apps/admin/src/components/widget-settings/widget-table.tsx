"use client";

import { CopyPlus, Ellipsis, Eye, MessageCircle, Pause, Pencil, Phone, Play, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { intlLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";
import type { ReceptionistOption } from "../receptionists/receptionist-choices";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { Surface } from "../ui/surface";
import { Table, TableBody, TableCard, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { CopyCodeMenu, useCopyCode } from "./widget-install";
import { DEFAULT_COLOR, displayWebsite, parseColor, websitesToShow, widgetName, type WidgetKeyRecord, type WidgetStatus } from "./widget-model";

// The list of widgets: a table where the page has room for one, else a plain
// list (phones, narrow windows), each row with its code to copy and a menu of
// what can be done with it.

export type RowActions = {
  /** Opens the widget's dialog: to edit it, or to look at it for people who can't. */
  onOpen: (record: WidgetKeyRecord) => void;
  /** Starts a new widget from this one's look and options; absent while new widgets can't be made. */
  onDuplicate?: ((record: WidgetKeyRecord) => void) | undefined;
  onStatus: (record: WidgetKeyRecord, status: Exclude<WidgetStatus, "revoked">) => void;
  onRevoke: (record: WidgetKeyRecord) => void;
};

export function ColorDot({ color, className }: { color: string | undefined; className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block size-3 flex-none rounded-full ring-1 ring-black/10", className)} style={{ background: parseColor(color ?? "") ?? DEFAULT_COLOR }} />;
}

export function StatusBadge({ status }: { status: WidgetStatus }) {
  const { t } = useTranslation("settings");
  return (
    <Badge className="flex-none" variant={status === "active" ? "secondary" : "outline"}>
      {status === "revoked" ? null : <span aria-hidden="true" className={cn("size-1.5 rounded-full", status === "active" ? "bg-emerald-500" : "bg-amber-500")} />}
      {t(`widget.status.${status}`)}
    </Badge>
  );
}

/** The ⋯ menu of a row, and of a widget's dialog (without Edit there). `withCopy` adds the codes, for phones. */
export function WidgetRowMenu({ record, ownOrigin, canManage, actions, withEdit = true, withCopy = false, disabled = false }: { record: WidgetKeyRecord; ownOrigin: string; canManage: boolean; actions: RowActions; withEdit?: boolean; withCopy?: boolean; disabled?: boolean }) {
  const { t } = useTranslation("settings");
  const copy = useCopyCode();
  const name = widgetName(record, ownOrigin) || t("widget.list.untitled");
  const live = record.status !== "revoked";
  const editable = canManage && live;
  const duplicate = canManage && actions.onDuplicate;
  const copyable = withCopy && live && record.key;
  if (!withEdit && !editable && !duplicate) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button aria-label={t("widget.list.moreOptions", { name })} disabled={disabled} size="icon-sm" variant="ghost" />}><Ellipsis /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-52">
        {copyable ? (
          <>
            <DropdownMenuItem onClick={() => void copy("chat", record.key!)}><MessageCircle />{t("widget.list.copyChat")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => void copy("talk", record.key!)}><Phone />{t("widget.list.copyTalk")}</DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        ) : null}
        {withEdit ? <DropdownMenuItem onClick={() => actions.onOpen(record)}>{editable ? <Pencil /> : <Eye />}{t(editable ? "widget.actions.edit" : "widget.actions.view")}</DropdownMenuItem> : null}
        {duplicate ? <DropdownMenuItem onClick={() => actions.onDuplicate?.(record)}><CopyPlus />{t("widget.actions.duplicate")}</DropdownMenuItem> : null}
        {editable ? (
          <>
            {record.status === "disabled"
              ? <DropdownMenuItem onClick={() => actions.onStatus(record, "active")}><Play />{t("widget.actions.resume")}</DropdownMenuItem>
              : <DropdownMenuItem onClick={() => actions.onStatus(record, "disabled")}><Pause />{t("widget.actions.pause")}</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => actions.onRevoke(record)} variant="destructive"><Trash2 />{t("widget.actions.revoke")}</DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A widget's main website and how many more it has, `websites` in the order to show them. */
function Websites({ websites }: { websites: string[] }) {
  const { t } = useTranslation("settings");
  if (!websites.length) return <span className="text-sm text-muted-foreground">{t("widget.list.noWebsites")}</span>;
  return (
    <div className="flex min-w-0 items-center gap-1.5" title={websites.map(displayWebsite).join("\n")}>
      <span className="truncate text-sm" dir="ltr">{displayWebsite(websites[0]!)}</span>
      {websites.length > 1 ? <Badge className="flex-none" variant="secondary">{t("widget.list.moreWebsites", { number: websites.length - 1 })}</Badge> : null}
    </div>
  );
}

/**
 * `busyIds`: the widgets whose status is changing, whose menus wait for it.
 * `ownOrigin`: the dashboard's own address, which a new widget starts with,
 * listed after a widget's own websites and naming it only when it has none.
 */
type TableProps = { rows: WidgetKeyRecord[]; receptionists: ReceptionistOption[]; canManage: boolean; busyIds: ReadonlySet<string>; ownOrigin: string; actions: RowActions };

/** Who answers a widget's chats, by name: the default receptionist for a widget that names nobody, or one that was archived. */
function answeringName(record: WidgetKeyRecord, receptionists: ReceptionistOption[]): string {
  const named = record.receptionistId ? receptionists.find((receptionist) => receptionist.id === record.receptionistId) : undefined;
  return (named ?? receptionists.find((receptionist) => receptionist.isDefault))?.name ?? "";
}

function useLastUsed() {
  const { i18n, t } = useTranslation("settings");
  const format = new Intl.DateTimeFormat(intlLocale(i18n.resolvedLanguage ?? i18n.language), { dateStyle: "medium" });
  return (record: WidgetKeyRecord) => record.lastUsedAt ? format.format(new Date(record.lastUsedAt)) : t("widget.list.never");
}

/** Phones and narrow windows: one line per widget, its menu holding the codes too. */
function WidgetList({ rows, canManage, busyIds, ownOrigin, actions }: TableProps) {
  const { t } = useTranslation("settings");
  return (
    <Surface className="@3xl/content:hidden">
      <ul aria-label={t("widget.list.title")} className="flex flex-col divide-y">
        {rows.map((record) => {
          const [main, ...more] = websitesToShow(record.allowedOrigins, ownOrigin);
          return (
            <li className={cn("flex items-center gap-3 px-4 py-3", record.status === "revoked" && "opacity-70")} key={record.id}>
              <ColorDot color={record.config.color} />
              <button className="flex min-w-0 flex-1 flex-col text-start" onClick={() => actions.onOpen(record)} type="button">
                <span className="flex min-w-0 items-center gap-2"><span className="truncate font-medium">{widgetName(record, ownOrigin) || t("widget.list.untitled")}</span>{record.status === "active" ? null : <StatusBadge status={record.status} />}</span>
                <span className="truncate text-sm text-muted-foreground" dir="ltr">{main ? displayWebsite(main) : t("widget.list.noWebsites")}{more.length ? ` ${t("widget.list.moreWebsites", { number: more.length })}` : ""}</span>
              </button>
              <WidgetRowMenu actions={actions} canManage={canManage} disabled={busyIds.has(record.id)} ownOrigin={ownOrigin} record={record} withCopy />
            </li>
          );
        })}
      </ul>
    </Surface>
  );
}

export function WidgetTable(props: TableProps) {
  const { rows, receptionists, canManage, busyIds, ownOrigin, actions } = props;
  const { t } = useTranslation("settings");
  const lastUsed = useLastUsed();
  // With one receptionist it answers every widget, so the column would only repeat its name.
  const showReceptionist = receptionists.length > 1;
  // The status, the last use and the actions are as wide as what they show, in any language, and the
  // other columns share what's left. On a narrower page the last use goes first, then who answers: a
  // widget's dialog shows both.
  const receptionistColumn = "hidden @4xl/content:table-cell";
  const lastUsedColumn = showReceptionist ? "hidden @5xl/content:table-cell" : "hidden @4xl/content:table-cell";
  return (
    <>
      <WidgetList {...props} />
      <TableCard className="hidden @3xl/content:block">
        <Table aria-label={t("widget.list.title")}>
          <TableHeader>
            <TableRow>
              <TableHead className={showReceptionist ? "w-1/2 @4xl/content:w-2/5" : "w-1/2"}>{t("widget.list.columns.widget")}</TableHead>
              <TableHead className={showReceptionist ? "w-1/2 @4xl/content:w-[35%]" : "w-1/2"}>{t("widget.list.columns.websites")}</TableHead>
              {showReceptionist ? <TableHead className={cn(receptionistColumn, "w-1/4")}>{t("widget.list.columns.receptionist")}</TableHead> : null}
              <TableHead className="w-px">{t("widget.list.columns.status")}</TableHead>
              <TableHead className={cn(lastUsedColumn, "w-px")}>{t("widget.list.columns.lastUsed")}</TableHead>
              <TableHead className="w-px"><span className="sr-only">{t("widget.list.columns.actions")}</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((record) => {
              const name = widgetName(record, ownOrigin) || t("widget.list.untitled");
              return (
                <TableRow className={cn("h-14 cursor-pointer", record.status === "revoked" && "text-muted-foreground")} data-widget-id={record.id} key={record.id} onClick={() => actions.onOpen(record)}>
                  <TableCell className="max-w-0">
                    <div className="flex min-w-0 items-center gap-3">
                      <ColorDot color={record.config.color} />
                      <button className="truncate text-start font-medium underline-offset-4 hover:underline" onClick={(event) => { event.stopPropagation(); actions.onOpen(record); }} title={name} type="button">{name}</button>
                    </div>
                  </TableCell>
                  <TableCell className="max-w-0"><Websites websites={websitesToShow(record.allowedOrigins, ownOrigin)} /></TableCell>
                  {showReceptionist ? <TableCell className={cn(receptionistColumn, "max-w-0")}><span className="block truncate text-sm">{answeringName(record, receptionists)}</span></TableCell> : null}
                  <TableCell><StatusBadge status={record.status} /></TableCell>
                  <TableCell className={cn(lastUsedColumn, "text-sm text-muted-foreground")}>{lastUsed(record)}</TableCell>
                  <TableCell onClick={(event) => event.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      {record.status !== "revoked" && record.key ? <CopyCodeMenu disabled={busyIds.has(record.id)} name={name} widgetKey={record.key} /> : null}
                      <WidgetRowMenu actions={actions} canManage={canManage} disabled={busyIds.has(record.id)} ownOrigin={ownOrigin} record={record} />
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableCard>
    </>
  );
}
