"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useActiveBusiness } from "@/hooks/use-active-business";
import type { BillingUsageViewModel } from "@/lib/page-view-models";
import { requestJson } from "@/lib/request-json";
import { SectionBlock } from "@/components/section-block";
import { Skeleton } from "@/components/ui/skeleton";
import { Surface } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { intlLocale } from "@/lib/locale";
import { fetchPackages, packageListQueryKey } from "@/components/packages/package-queries";

/** `packages` is PACKAGES_ENABLED, which adds the month's info package emails beside billing's allowances. */
export function LiveUsageSurface({ packages = false }: { packages?: boolean }) {
  const { i18n, t } = useTranslation("settings");
  const { businesses, business } = useActiveBusiness();
  const billing = useQuery({ queryKey: ["billing", business?.businessId], queryFn: () => requestJson<BillingUsageViewModel>(`/api/billing?businessId=${encodeURIComponent(business!.businessId)}`), enabled: Boolean(business?.businessId) });
  // The Autoresponders page reads the same list, so either page fills the other's cache.
  const packageList = useQuery({ queryKey: packageListQueryKey(business?.businessId, "current"), queryFn: () => fetchPackages(business!.businessId, "current"), enabled: packages && Boolean(business?.businessId) });
  const plan = billing.data?.effectivePlan ?? "free_cloud";
  // The effective plan's allowances, from the billing catalog once one is applied, else the brand's billing.json as the build carries it. Null means custom.
  const limits = billing.data?.limits;
  const included = (value: number | null | undefined, per = 1) => (value === null || value === undefined ? null : value / per);
  const status = billing.data?.usageStatus ?? {
    voiceSecondsUsed: 0,
    alertSmsSegmentsUsed: 0,
    outboundCallAttemptsUsed: 0,
    voiceBlocked: false,
    alertSmsBlocked: false,
    outboundCallAttemptsBlocked: false,
    overageSpendCents: 0,
    overageSpendingCapCents: null,
    overageSpendingCapReached: false,
    usageComplete: true,
  };
  // Allowances count by UTC calendar month, whatever day the subscription renews.
  const now = new Date();
  const resetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

  if (businesses.isLoading || billing.isLoading) return <UsageSkeleton />;
  if (businesses.isError || billing.isError) return <Surface className="flex flex-col items-start gap-4 p-6"><p role="alert">{t("billing.usage.unavailable")}</p><Button variant="outline" onClick={() => { if (businesses.isError || !business) void businesses.refetch(); else void billing.refetch(); }}>{t("billing.actions.retry")}</Button></Surface>;
  if (plan === "self_host") return <SectionBlock title={t("billing.usage.title")}><Surface className="p-6"><p className="text-[15px] leading-6 text-muted-foreground">{t("billing.currentPlan.selfHostNotice")}</p></Surface></SectionBlock>;

  // On packs, everything draws on what the live packs hold for their whole length, which lasts until each pack
  // ends rather than resets with the month, as a plan's allowances do for its month.
  const pack = plan === "prepaid" ? status.pack ?? null : null;
  const resetLabel = new Intl.DateTimeFormat(intlLocale(i18n.language), { month: "long", day: "numeric", timeZone: "UTC" }).format(resetAt);
  const description = pack ? t("billing.usage.packDescription") : t("billing.usage.description", { resetAt: resetLabel });
  // Package emails count by calendar month (UTC) on every plan, packs included; a plan without any shows no line. They are never billed.
  const packageEmails = packages ? packageList.data?.usage : undefined;
  const emailLimit = packageEmails ? packageEmails.limits.emailsPerMonth : 0;
  // What the live top-ups have left on top of the plan, which uses draw once the plan's own allowance is used up.
  const topUp = plan === "enterprise" ? null : status.topUp ?? null;
  const topUpLine = (allowance: { total: number; left: number } | undefined, unit: string, per = 1) => !allowance || allowance.total <= 0 ? undefined
    : t("billing.usage.topUpLeft", { left: (Math.floor((allowance.left / per) * 10) / 10).toLocaleString(intlLocale(i18n.language)), total: (Math.floor((allowance.total / per) * 10) / 10).toLocaleString(intlLocale(i18n.language)), unit });
  // A top-up the viewer may buy now, on Free or a pack, is a link away: Settings > Plan sells them.
  const canBuyTopUp = billing.data?.topUpOffers?.some((offer) => offer.checkoutAvailable) === true;
  // The receptionist's replies to texts, where the deployment answers texts: their own allowance, which stops the
  // replies rather than bills past it, so the team answers new texts until it resets or another pack adds more.
  // No top-up holds any, and a plan or pack without any shows no line, as package emails don't.
  const aiReplies = billing.data?.textRepliesEnabled === true ? (pack ? pack.aiSmsSegments ?? null : { total: included(limits?.aiSmsSegmentsIncluded), used: status.aiSmsSegmentsUsed ?? 0 }) : null;
  return <div className="flex w-full flex-col gap-10"><SectionBlock action={canBuyTopUp ? <Button nativeButton={false} render={<Link href="/settings/plan#top-ups" />} size="sm" variant="outline">{t("billing.usage.buyTopUp")}</Button> : undefined} description={description} title={t("billing.usage.title")}><Surface className="p-0"><>
    {pack ? <UsageMeter blocked={pack.secondsLeft <= 0 && !topUp?.voiceSeconds.left} blockedText={t("billing.usage.packBlockedDescription")} extra={topUpLine(topUp?.voiceSeconds, t("billing.usage.units.voice"), 60)} included={Math.round((pack.secondsTotal / 60) * 10) / 10} label={t("billing.usage.voiceTitle")} unit={t("billing.usage.units.voice")} used={Math.round((pack.secondsUsed / 60) * 10) / 10} /> : <UsageMeter blocked={status.voiceBlocked} extra={topUpLine(topUp?.voiceSeconds, t("billing.usage.units.voice"), 60)} included={included(limits?.voiceSecondsIncluded, 60)} label={t("billing.usage.voiceTitle")} unit={t("billing.usage.units.voice")} used={Math.round((status.voiceSecondsUsed / 60) * 10) / 10} />}
    {pack ? <UsageMeter blocked={pack.outboundCallAttempts.left <= 0 && !topUp?.outboundCallAttempts.left} blockedText={t("billing.usage.packAllowanceBlockedDescription")} extra={topUpLine(topUp?.outboundCallAttempts, t("billing.usage.units.outboundAttempts"))} included={pack.outboundCallAttempts.total} label={t("billing.usage.outboundAttemptsTitle")} unit={t("billing.usage.units.outboundAttempts")} used={pack.outboundCallAttempts.used} /> : <UsageMeter blocked={status.outboundCallAttemptsBlocked} extra={topUpLine(topUp?.outboundCallAttempts, t("billing.usage.units.outboundAttempts"))} included={included(limits?.outboundCallAttemptsIncluded)} label={t("billing.usage.outboundAttemptsTitle")} unit={t("billing.usage.units.outboundAttempts")} used={status.outboundCallAttemptsUsed} />}
    {pack ? <UsageMeter blocked={pack.alertSmsSegments.left <= 0 && !topUp?.alertSmsSegments.left} blockedText={t("billing.usage.packAllowanceBlockedDescription")} extra={topUpLine(topUp?.alertSmsSegments, t("billing.usage.units.segments"))} included={pack.alertSmsSegments.total} label={t("billing.usage.alertSmsTitle")} unit={t("billing.usage.units.segments")} used={pack.alertSmsSegments.used} /> : <UsageMeter blocked={status.alertSmsBlocked} extra={topUpLine(topUp?.alertSmsSegments, t("billing.usage.units.segments"))} included={included(limits?.alertSmsSegmentsIncluded)} label={t("billing.usage.alertSmsTitle")} unit={t("billing.usage.units.segments")} used={status.alertSmsSegmentsUsed} />}
    {aiReplies && (aiReplies.total !== 0 || aiReplies.used > 0) ? <UsageMeter blocked={pack ? (pack.aiSmsSegments?.left ?? 0) <= 0 : status.aiSmsBlocked === true} blockedText={t(pack ? "billing.usage.packAiSmsBlockedDescription" : "billing.usage.aiSmsBlockedDescription")} included={aiReplies.total} label={t("billing.usage.aiSmsTitle")} unit={t("billing.usage.units.segments")} used={aiReplies.used} /> : null}
    <UsageMeter blocked={false} included={included(limits?.knowledgeStorageBytes, 1024 * 1024)} label={t("billing.usage.knowledgeTitle")} unit={t("billing.usage.units.storage")} showUsedUnit used={Math.round(((billing.data?.knowledgeStorageBytesUsed ?? 0) / (1024 * 1024)) * 100) / 100} />
    {packageEmails && emailLimit !== 0 ? <UsageMeter blocked={emailLimit !== null && packageEmails.emailsThisMonth >= emailLimit} blockedText={t("billing.usage.packageEmailsBlocked")} extra={pack ? t("billing.usage.packageEmailsResets", { resetAt: resetLabel }) : undefined} included={emailLimit} label={t("billing.usage.packageEmailsTitle")} unit={t("billing.usage.units.emails")} used={packageEmails.emailsThisMonth} /> : null}
  </></Surface></SectionBlock></div>;
}

/** blockedText says what stops once nothing is left, when it isn't the month's allowance; extra says what top-ups add on top. */
function UsageMeter({ label, used, included, unit, blocked, blockedText, extra, showUsedUnit = false }: { label: string; used: number; included: number | null; unit: string; blocked: boolean; blockedText?: string; extra?: string | undefined; showUsedUnit?: boolean }) {
  const { i18n, t } = useTranslation("settings");
  const percentage = included && included > 0 ? Math.min(100, (used / included) * 100) : 0;
  return <div className="border-b border-border px-6 py-5 last:border-b-0"><div className="flex flex-col gap-2"><div className="flex items-center justify-between gap-4"><span className="text-[15px] font-medium leading-6">{label}</span><span className="text-[15px] leading-6 text-muted-foreground tabular-nums">{included === null ? t("billing.usage.customAllowance", { used: used.toLocaleString(intlLocale(i18n.language)), unit }) : <>{used.toLocaleString(intlLocale(i18n.language))}{showUsedUnit ? ` ${unit}` : ""} / {included.toLocaleString(intlLocale(i18n.language))} {unit}</>}</span></div>{included !== null && included > 0 ? <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"><div className={blocked ? "h-full rounded-full bg-destructive" : "h-full rounded-full bg-foreground transition-all duration-700"} style={{ width: `${percentage}%` }} /></div> : null}{extra ? <span className="text-sm leading-6 text-muted-foreground tabular-nums">{extra}</span> : null}{blocked ? <span className="text-sm leading-6 text-destructive">{blockedText ?? t("billing.usage.blockedDescription")}</span> : null}</div></div>;
}

function UsageSkeleton() { return <div className="flex flex-col gap-3"><div className="space-y-2"><Skeleton className="h-5 w-32" /><Skeleton className="h-4 w-44" /></div><Surface>{Array.from({ length: 4 }).map((_, index) => <div className="space-y-2 border-b px-6 py-5 last:border-b-0" key={index}><div className="flex justify-between"><Skeleton className="h-5 w-32" /><Skeleton className="h-5 w-24" /></div><Skeleton className="h-1.5 w-full rounded-full" /></div>)}</Surface></div>; }
