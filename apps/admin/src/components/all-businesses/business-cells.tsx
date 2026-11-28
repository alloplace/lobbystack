"use client";

import type { TFunction } from "i18next";
import { ChevronRight, ClipboardCheck, Ellipsis, MessageSquareMore, Phone, Settings, Triangle } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { activityTrend, minutesMeter, openItemChips, planLabelKey, type AccountBusiness, type OpenItemChip } from "@/lib/all-businesses";
import { formatDateTime, formatRelativeTime, intlLocale, resolveLocale } from "@/lib/locale";
import { formatPhoneNumberDisplay } from "@/lib/phone";
import { cn } from "@/lib/utils";

// What a row of the All businesses page shows, shared by the table of a wide
// screen and the cards of a narrow one, so the two never tell a business's
// numbers differently.

/** Opens a business: its Home, or the page of it that `path` names. */
export type OpenBusiness = (business: AccountBusiness, path?: string) => void;

const formatNumber = (value: number, language: string) => value.toLocaleString(intlLocale(language));

/** The business's first letter, its name, which opens it, and its phone number. */
export function BusinessIdentity({ business, onOpen }: { business: AccountBusiness; onOpen: OpenBusiness }) {
  const { i18n, t } = useTranslation("dashboard");
  const [first, ...others] = business.phoneNumbers;
  const phone = first ? formatPhoneNumberDisplay(first, i18n.language) : null;
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar aria-hidden="true" className="shadow-xs">
        <AvatarFallback>{Array.from(business.name.trim())[0]?.toUpperCase() ?? "?"}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-col items-start">
        <button
          className="ph-mask max-w-full truncate rounded-sm text-left font-medium text-foreground outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onClick={() => onOpen(business)}
          title={business.name}
          type="button"
        >
          {business.name}
        </button>
        <span className="ph-no-capture max-w-full truncate text-sm text-muted-foreground">
          {phone ? (others.length ? `${phone} · ${t("allBusinesses.row.moreNumbers", { count: others.length })}` : phone) : t("allBusinesses.row.noNumber")}
        </span>
      </div>
    </div>
  );
}

// Where each open item is dealt with, inside its business.
const chipPaths: Record<OpenItemChip["kind"], string> = {
  setup: "/settings/phone-number",
  chats: "/messages",
  followUps: "/",
  questions: "/agent/questions",
};

const chipClasses: Record<OpenItemChip["kind"], string> = {
  setup: "border-amber-500/30 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300",
  chats: "hover:bg-destructive/20",
  followUps: "hover:bg-muted",
  questions: "hover:bg-muted",
};

function chipLabel(chip: OpenItemChip, language: string, t: TFunction): string {
  return chip.kind === "setup" ? t("allBusinesses.chips.setup") : t(`allBusinesses.chips.${chip.kind}`, { count: chip.count, total: formatNumber(chip.count, language) });
}

/**
 * What waits for a person in a business, the most urgent first. Each chip
 * opens the page where it is dealt with. With `limit`, a table row shows that
 * many and folds the rest into "+N".
 */
export function OpenItems({ business, limit, onOpen }: { business: AccountBusiness; limit?: number; onOpen: OpenBusiness }) {
  const { i18n, t } = useTranslation("dashboard");
  const chips = openItemChips(business);
  if (chips.length === 0) return <span className="text-sm text-muted-foreground">{t("allBusinesses.row.none")}</span>;
  const shown = limit === undefined ? chips : chips.slice(0, limit);
  const folded = chips.slice(shown.length).map((chip) => chipLabel(chip, i18n.language, t));
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      {shown.map((chip) => (
        <Badge
          className={cn("cursor-pointer px-1.5", chipClasses[chip.kind])}
          key={chip.kind}
          render={<button onClick={() => onOpen(business, chipPaths[chip.kind])} type="button" />}
          title={chip.kind === "setup" ? t(business.setup === "number" ? "allBusinesses.chips.setupNumber" : "allBusinesses.chips.setupOnboarding") : undefined}
          variant={chip.kind === "chats" ? "destructive" : "outline"}
        >
          {chipLabel(chip, i18n.language, t)}
        </Badge>
      ))}
      {folded.length ? (
        <Badge className="px-1.5" title={folded.join(" · ")} variant="secondary">
          <span aria-hidden="true">{t("allBusinesses.chips.more", { count: folded.length })}</span>
          <span className="sr-only">{folded.join(", ")}</span>
        </Badge>
      ) : null}
    </div>
  );
}

/** Shown in place of a 30-day number the worker has not counted yet. */
function StillCounting({ className }: { className?: string | undefined }) {
  const { t } = useTranslation("dashboard");
  return (
    <span className={cn("text-muted-foreground", className)} title={t("allBusinesses.row.counting")}>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t("allBusinesses.row.counting")}</span>
    </span>
  );
}

/**
 * How the last 30 days compare with the 30 before. A row shows the mark and
 * the percent; `detail` writes it out, as a total's tile does.
 */
export function TrendMark({ current, previous, digits = 0, detail = false }: { current: number; previous: number; digits?: number; detail?: boolean }) {
  const { i18n, t } = useTranslation("dashboard");
  const trend = activityTrend(current, previous, digits);
  if (!trend) return detail ? <span>{t("allBusinesses.trend.none")}</span> : null;
  const value = new Intl.NumberFormat(intlLocale(i18n.language), { style: "percent", maximumFractionDigits: digits }).format(trend.ratio);
  if (trend.direction === "flat") {
    const same = t("allBusinesses.trend.flat");
    return detail ? <span>{same}</span> : <span className="text-xs text-muted-foreground" title={same}><span aria-hidden="true">{value}</span><span className="sr-only">{same}</span></span>;
  }
  const sentence = t(`allBusinesses.trend.${trend.direction}`, { value });
  return (
    <span className={detail ? undefined : "text-xs"} title={detail ? undefined : sentence}>
      <span aria-hidden="true" className={cn("inline-flex items-center gap-1 font-medium whitespace-nowrap", trend.direction === "up" ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>
        <Triangle className={cn("size-2.5 fill-current", trend.direction === "down" && "rotate-180")} />
        {value}
      </span>
      {detail ? <span aria-hidden="true">{" "}{t("allBusinesses.trend.from")}</span> : null}
      <span className="sr-only">{sentence}</span>
    </span>
  );
}

/**
 * A business's count over the last 30 days, with its trend where `previous`
 * is given. The trend keeps its width in a table, so the numbers above and
 * below line up.
 */
export function ActivityCount({ value, previous, counted, aligned = false }: { value: number; previous?: number; counted: boolean; aligned?: boolean }) {
  const { i18n } = useTranslation("dashboard");
  if (!counted) return <StillCounting />;
  return (
    <span className="inline-flex items-baseline gap-1.5 tabular-nums">
      <span className="font-medium text-foreground">{formatNumber(value, i18n.language)}</span>
      {previous === undefined ? null : <span className={cn("inline-flex", aligned && "min-w-11 justify-start")}><TrendMark current={value} previous={previous} /></span>}
    </span>
  );
}

function planName(plan: AccountBusiness["plan"], locale: string, t: TFunction): string {
  // A plan of its own, such as a promo plan, carries its names; the others are the tiers every screen names.
  return plan.names?.[locale] ?? plan.names?.en ?? t(planLabelKey(plan.slug));
}

/** The minutes a business has used of what its plan or its packs hold, as its own Usage page counts them. */
export function MinutesUsed({ business }: { business: AccountBusiness }) {
  const { i18n, t } = useTranslation(["dashboard", "settings"]);
  const plan = planName(business.plan, resolveLocale(i18n.resolvedLanguage, i18n.language), t);
  if (!business.minutes) return <span className="block truncate text-sm text-muted-foreground">{t("allBusinesses.minutes.noLimit")} · {plan}</span>;
  const meter = minutesMeter(business.minutes);
  const used = formatNumber(meter.used, i18n.language);
  const hint = meter.tone === "blocked" ? t("allBusinesses.minutes.blockedHint") : t(business.plan.slug === "prepaid" ? "allBusinesses.minutes.packHint" : "allBusinesses.minutes.planHint");
  return (
    <div className="flex min-w-0 flex-col gap-1.5" title={hint}>
      {meter.included !== null && meter.included > 0 ? (
        <div aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
          <div className={cn("h-full rounded-full", meter.tone === "blocked" ? "bg-destructive" : meter.tone === "near" ? "bg-amber-500" : "bg-foreground")} style={{ width: `${meter.share * 100}%` }} />
        </div>
      ) : null}
      {/* Where the two don't fit, the plan's name gives way and the numbers stay whole. */}
      <span className="flex min-w-0 gap-1 text-sm text-muted-foreground tabular-nums">
        <span className="shrink-0">
          {meter.tone === "blocked" ? <span className="text-destructive">{t("allBusinesses.minutes.limitReached")}</span>
            : meter.included === null ? t("allBusinesses.minutes.custom", { used })
              : t("allBusinesses.minutes.of", { used, included: formatNumber(meter.included, i18n.language) })}
        </span>
        <span className="truncate">· {plan}</span>
      </span>
      {meter.extra > 0 ? <span className="truncate text-xs text-muted-foreground tabular-nums">{t("allBusinesses.minutes.extra", { minutes: formatNumber(meter.extra, i18n.language) })}</span> : null}
    </div>
  );
}

/** A call in progress, else when the business last took a call, a message or a booking. */
export function LastActivity({ business, className }: { business: AccountBusiness; className?: string }) {
  const { i18n, t } = useTranslation("dashboard");
  if (business.liveCalls > 0) {
    return (
      <Badge className={cn("border-emerald-600/20 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300", className)} variant="outline">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
        {business.liveCalls === 1 ? t("allBusinesses.row.liveCall") : t("allBusinesses.row.liveCalls", { count: business.liveCalls })}
      </Badge>
    );
  }
  if (business.lastActivityAt) {
    return (
      <time className={cn("text-sm text-muted-foreground", className)} dateTime={business.lastActivityAt} title={formatDateTime(business.lastActivityAt, i18n.language, { dateStyle: "medium", timeStyle: "short" })}>
        {formatRelativeTime(business.lastActivityAt, i18n.language)}
      </time>
    );
  }
  if (!business.activityCounted) return <StillCounting className={className} />;
  return <span className={cn("text-sm text-muted-foreground", className)}>{t("allBusinesses.row.noActivity")}</span>;
}

// The pages of a business the menu beside Open goes to.
const shortcuts = [
  { path: "/calls", label: "nav:items.calls", icon: Phone },
  { path: "/messages", label: "nav:items.messages", icon: MessageSquareMore },
  { path: "/agent", label: "nav:items.agent", icon: ClipboardCheck },
  { path: "/settings/usage", label: "nav:items.settings", icon: Settings },
] as const;

/**
 * Open, and the menu of pages to open the business on. A business still in
 * its setup has no dashboard yet, so its button leads to the setup and it has
 * no menu. `switchingTo` is the business being opened, if any: its button
 * shows the progress and the others wait.
 */
export function BusinessActions({ business, onOpen, switchingTo, wide = false }: { business: AccountBusiness; onOpen: OpenBusiness; switchingTo: string | null; wide?: boolean }) {
  const { t } = useTranslation(["dashboard", "nav"]);
  const inSetup = business.setup === "onboarding";
  const opening = switchingTo === business.businessId;
  return (
    <div className={cn("flex items-center justify-end gap-2", wide && "w-full")}>
      <Button
        aria-label={t(inSetup ? "allBusinesses.row.finishSetupBusiness" : "allBusinesses.row.openBusiness", { name: business.name })}
        className={cn(wide ? "flex-1" : "group-hover/row:bg-primary group-hover/row:text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground")}
        disabled={switchingTo !== null && !opening}
        loading={opening}
        onClick={() => onOpen(business)}
        size="sm"
        variant="outline"
      >
        {t(inSetup ? "allBusinesses.row.finishSetup" : "allBusinesses.row.open")}
        {wide ? <ChevronRight data-icon="inline-end" /> : null}
      </Button>
      {inSetup ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button aria-label={t("allBusinesses.row.more", { name: business.name })} disabled={switchingTo !== null} size="icon-sm" variant="outline" />}>
            <Ellipsis />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {shortcuts.map((shortcut) => (
              <DropdownMenuItem key={shortcut.path} onClick={() => onOpen(business, shortcut.path)}>
                <shortcut.icon />
                {t(shortcut.label)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
