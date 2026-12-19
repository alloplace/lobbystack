"use client";

import Link from "next/link";
import { requestJson } from "@/lib/request-json";
import { usePathname, useRouter } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import {
  AppWindow,
  Blocks,
  BookText,
  ChartColumnIncreasing,
  ClipboardCheck,
  Headset,
  House,
  ListChecks,
  MessageCircleQuestionMark,
  MessageSquareMore,
  PackageOpen,
  Phone,
  QrCode,
  Settings,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { useSignOut } from "@/hooks/use-sign-out";
import { WorkspaceSwitcher } from "@/components/layout/workspace-switcher";
import { Main } from "@/components/layout/main";
import { SiteHeader } from "@/components/site-header";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { LiveUpgradePlanProvider } from "./live-upgrade-plan-provider";
import { BillingPastDueBanner, type BillingPermissions } from "./billing-past-due-banner";
import { DashboardUtilityBar } from "./dashboard-utility-bar";
import { DashboardSetupGuideCard } from "./dashboard-setup-guide-card";
import { NavUser } from "./nav-user";
import { useOpenUpgradePlanDialog } from "./upgrade-plan-dialog-context";

type DashboardShellProps = {
  children: React.ReactNode;
  /** Whether PACKAGES_ENABLED is on, which the layout reads on the server: the Autoresponders link shows only then. */
  packages?: boolean;
  /** Whether SURVEY_ENABLED is on, which the layout reads on the server: the Surveys link shows only then. */
  surveys?: boolean;
  user: {
    email: string;
    name: string;
  };
};

type NavigationItem = {
  href: string;
  label: string;
  icon: LucideIcon;
};

/** Settings pages with a sidebar link of their own: on them that link is highlighted, not Settings. Each keeps its Settings tab too. */
const settingsPagesWithOwnLink = ["/settings/qrcode", "/settings/widget"];

function isPageOrBelow(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function getSidebarDefaultOpen(): boolean {
  if (typeof document === "undefined") return true;
  const value = document.cookie.split("; ").find((entry) => entry.startsWith("sidebar_state="));
  return value?.split("=")[1] !== "false";
}

export function DashboardShell({ children, packages = false, surveys = false, user }: DashboardShellProps) {
  const { t } = useTranslation("common");
  const pathname = usePathname();
  const contentScrollRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const contentScroll = contentScrollRef.current;
    if (!contentScroll) return;
    contentScroll.scrollTop = 0;
    contentScroll.scrollLeft = 0;
  }, [pathname]);

  return (
    <LiveUpgradePlanProvider>
    <div className="flex h-svh w-full flex-col overflow-hidden bg-background">
      <a href="#dashboard-main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded-xl focus:bg-background focus:p-4">{t("accessibility.skipToContent")}</a>
      <BillingBanner />
      <SidebarProvider
        className="relative min-h-0 flex-1 overflow-hidden"
        defaultOpen={getSidebarDefaultOpen()}
        style={{ "--sidebar-width": "16rem" } as React.CSSProperties}
      >
        <ReplacementSidebar packages={packages} surveys={surveys} user={user} />
        <SidebarInset
          ref={contentScrollRef}
          className="@container/content min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain has-data-[layout=fixed]:h-full peer-data-[variant=inset]:has-data-[layout=fixed]:h-[calc(100%-(var(--spacing)*4))]"
        >
          <SiteHeader fixed scrollContainerRef={contentScrollRef} />
          <div className="hidden h-16 shrink-0 border-b md:block" />
          <DashboardUtilityBar />
          <Main id="dashboard-main-content" tabIndex={-1} className="flex flex-1 flex-col" fixed={pathname === "/messages"}>
            {children}
          </Main>
        </SidebarInset>
      </SidebarProvider>
    </div>
    </LiveUpgradePlanProvider>
  );
}

function BillingBanner() {
  const { business } = useActiveBusiness();
  const billing = useQuery({ queryKey: ["billing", business?.businessId], queryFn: async () => {
    const response = await fetch(`/api/billing?businessId=${encodeURIComponent(business!.businessId)}`, { credentials: "include" });
    if (!response.ok) throw new Error("Billing unavailable");
    return await response.json() as { account: { plan: string | null; subscriptionState: string | null } | null; permissions: BillingPermissions };
  }, enabled: Boolean(business?.businessId) });
  if (!business || !billing.data?.account || !billing.data.permissions) return null;
  return <BillingPastDueBanner businessId={business.businessId} plan={billing.data.account.plan} subscriptionState={billing.data.account.subscriptionState} permissions={billing.data.permissions} />;
}

function ReplacementSidebar({ packages, surveys, user }: Pick<DashboardShellProps, "packages" | "surveys" | "user">) {
  const pathname = usePathname();
  const { isMobile, setOpenMobile } = useSidebar();
  const { t } = useTranslation(["nav", "settings", "agent"]);
  const general: NavigationItem[] = [
    { label: t("nav:items.home"), href: "/", icon: House },
    { label: t("nav:items.calls"), href: "/calls", icon: Phone },
    { label: t("nav:items.messages"), href: "/messages", icon: MessageSquareMore },
    { label: t("nav:items.contacts"), href: "/contacts", icon: Users },
  ];
  const receptionist: NavigationItem[] = [
    { label: t("agent:sections.basicSettings.title"), href: "/agent", icon: ClipboardCheck },
    { label: t("agent:sections.receptionists.title"), href: "/agent/receptionists", icon: Headset },
    { label: t("agent:sections.knowledge.title"), href: "/agent/knowledge", icon: BookText },
    { label: t("agent:sections.questions.title"), href: "/agent/questions", icon: MessageCircleQuestionMark },
    { label: t("agent:sections.services.title"), href: "/agent/services", icon: Blocks },
    { label: t("agent:sections.rules.title"), href: "/agent/rules", icon: Workflow },
    ...(surveys ? [{ label: t("agent:sections.surveys.title"), href: "/agent/surveys", icon: ListChecks }] : []),
    // Autoresponders, the info packages, come last: right below Surveys, or below Rules where surveys are off.
    ...(packages ? [{ label: t("agent:sections.packages.title"), href: "/agent/packages", icon: PackageOpen }] : []),
  ];
  const other: NavigationItem[] = [
    { label: t("nav:items.analytics"), href: "/analytics", icon: ChartColumnIncreasing },
    { label: t("nav:items.qrCodes"), href: "/settings/qrcode", icon: QrCode },
    { label: t("settings:sections.widget"), href: "/settings/widget", icon: AppWindow },
    { label: t("settings:sections.integrations"), href: "/integrations", icon: Blocks },
    { label: t("nav:items.settings"), href: "/settings/usage", icon: Settings },
  ];

  return (
    <Sidebar className="absolute inset-y-0 h-full" collapsible="icon" variant="sidebar">
      <SidebarHeader>
        <WorkspaceSwitcher />
      </SidebarHeader>
      <SidebarContent>
        <NavigationGroup items={general} pathname={pathname} title={t("nav:sidebar.general")} />
        <NavigationGroup items={receptionist} pathname={pathname} title={t("nav:sidebar.agent")} />
        <NavigationGroup items={other} pathname={pathname} title={t("nav:sidebar.other")} />
      </SidebarContent>
      <SidebarFooter>
        <DashboardSetupGuideCard onNavigate={() => { if (isMobile) setOpenMobile(false); }} />
        <UserMenu user={user} />
        <BuildVersion />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function NavigationGroup({ items, pathname, title }: { items: NavigationItem[]; pathname: string; title: string }) {
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{title}</SidebarGroupLabel>
      <SidebarMenu>
        {items.map((item) => {
          const active = item.href === "/"
            ? pathname === "/"
            : item.href === "/settings/usage"
              ? pathname.startsWith("/settings") && !settingsPagesWithOwnLink.some((href) => isPageOrBelow(pathname, href))
              : settingsPagesWithOwnLink.includes(item.href)
                ? isPageOrBelow(pathname, item.href)
                : pathname === item.href;
          return (
            <SidebarMenuItem key={item.href}>
              <SidebarMenuButton
                isActive={active}
                {...(!isMobile ? { render: <Link href={item.href} /> } : {})}
                tooltip={item.label}
                onClick={() => { if (isMobile) { router.push(item.href); setOpenMobile(false); } }}
              >
                <item.icon className="size-4 shrink-0" />
                <span>{item.label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          );
        })}
      </SidebarMenu>
    </SidebarGroup>
  );
}


function UserMenu({ user }: Pick<DashboardShellProps, "user">) {
  const openUpgradePlanDialog = useOpenUpgradePlanDialog();
  const signOut = useSignOut();
  const { businesses, business } = useActiveBusiness();
  const billing = useQuery({ queryKey: ["billing", business?.businessId], enabled: Boolean(business?.businessId), queryFn: () => requestJson<{ account: { plan: string | null } | null; effectivePlan?: string; permissions: BillingPermissions; availableCheckoutPlans: Array<"starter" | "pro">; availableCheckoutIntervals: Record<"starter" | "pro", string[]>; packOffers?: Array<{ checkoutAvailable: boolean }> }>(`/api/billing?businessId=${encodeURIComponent(business!.businessId)}`) });
  // A business on a pack can start a plan too, even beside the subscription the pack replaced.
  const onFreeOrPack = billing.data?.effectivePlan === "prepaid" || (billing.data?.account?.plan ?? "free_cloud") === "free_cloud";
  const plansOnSale = billing.data?.permissions.hasCheckoutAccess === true && (billing.data.availableCheckoutPlans ?? []).some(plan => billing.data?.availableCheckoutIntervals[plan].length);
  // Packs are bought as plans are, from the Upgrade plan dialog, so where only packs are on sale it opens for them.
  const packsOnSale = (billing.data?.packOffers ?? []).some((offer) => offer.checkoutAvailable);
  const showUpgradeToPro = Boolean(billing.data) && onFreeOrPack && (plansOnSale || packsOnSale);
  return <NavUser businessCount={businesses.data?.businesses.length} user={user} onSignOut={() => void signOut()} onUpgradeToPro={openUpgradePlanDialog} showUpgradeToPro={showUpgradeToPro} upgradeLabel={plansOnSale ? "pro" : "plan"} />;
}

// The commit the build came from (next.config.ts), so anyone signed in can tell
// which code a deployment runs. Hidden when the build named none.
function BuildVersion() {
  const { t } = useTranslation("nav");
  const version = process.env.NEXT_PUBLIC_DISPLAY_VERSION;
  if (!version) return null;
  return <p className="-mt-1 truncate px-3 text-[10px] leading-4 text-muted-foreground/50 group-data-[collapsible=icon]:hidden">{t("sidebar.version", { commit: version })}</p>;
}
