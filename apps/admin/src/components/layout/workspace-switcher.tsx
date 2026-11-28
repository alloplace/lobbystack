"use client";
import Link from "next/link";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Building2, Check, ChevronsUpDown, Plus, Search, Sparkles } from "lucide-react";
import { useActiveBusiness, type Business } from "@/hooks/use-active-business";
import { useSwitchBusiness } from "@/hooks/use-switch-business";
import { SidebarTeamSkeleton } from "@/components/loading-skeletons";
import { businessSearchKey } from "@/lib/all-businesses";
import { intlLocale } from "@/lib/locale";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
import { SidebarMenu, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";

// An account with a few businesses sees them all in the menu, as it always
// did. Past SWITCHER_LIST_MAX the menu would run off the screen, so it shows
// a search box and SWITCHER_SHOWN of them, and the All businesses page has
// the rest.
export const SWITCHER_LIST_MAX = 10;
export const SWITCHER_SHOWN = 8;

/** The businesses a long list's menu shows: those the search text finds, else the active one and then the others by name. */
export function switcherBusinesses<T extends Pick<Business, "businessId" | "name">>(businesses: readonly T[], activeId: string | undefined, query: string, language: string): T[] {
  const collator = new Intl.Collator(intlLocale(language), { sensitivity: "base", numeric: true });
  const text = businessSearchKey(query);
  const found = text ? businesses.filter((business) => businessSearchKey(business.name).includes(text)) : [...businesses];
  return found
    .sort((left, right) => (text ? 0 : Number(right.businessId === activeId) - Number(left.businessId === activeId)) || collator.compare(left.name, right.name))
    .slice(0, SWITCHER_SHOWN);
}

export function WorkspaceSwitcher() {
  const { i18n, t } = useTranslation("nav");
  const { isMobile } = useSidebar();
  const { businesses, business: active } = useActiveBusiness();
  const { switchBusiness, switchingTo } = useSwitchBusiness();
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const all = businesses.data?.businesses;
  const long = (all?.length ?? 0) > SWITCHER_LIST_MAX;
  const listed = useMemo(() => (long ? switcherBusinesses(all ?? [], active?.businessId, query, i18n.language) : all ?? []), [active?.businessId, all, i18n.language, long, query]);
  const limit = businesses.data?.businessLimit;
  // At the limit the server refuses another business, so the menu says so instead of opening the form.
  const atLimit = limit !== undefined && limit.owned >= limit.max;

  // The search box is above the names without being one of them, so the menu's own arrows would pass it by: the down arrow leaves it for the first name, and the up arrow on the first name goes back to it.
  const moveBetweenSearchAndNames = (event: KeyboardEvent<HTMLElement>) => {
    const first = event.currentTarget.querySelector<HTMLElement>('[role="menuitem"]');
    const from = event.key === "ArrowDown" ? search.current : event.key === "ArrowUp" ? first : null;
    if (!from || event.target !== from) return;
    event.preventDefault();
    event.stopPropagation();
    (from === first ? search.current : first)?.focus();
  };

  if (businesses.isLoading) return <SidebarMenu className="group-data-[collapsible=icon]:hidden"><SidebarMenuItem><SidebarTeamSkeleton /></SidebarMenuItem></SidebarMenu>;

  return (
    <SidebarMenu className="group-data-[collapsible=icon]:hidden">
      <SidebarMenuItem>
        {/* In a long list the pointer leaves the keyboard where it is, so typing in the search box goes on while it passes over the names. */}
        <DropdownMenu highlightItemOnHover={!long} onOpenChange={(open) => { if (!open) setQuery(""); }}>
          <DropdownMenuTrigger
            render={
              <Item
                className="w-full gap-2 rounded-lg px-2 py-2 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[popup-open=true]:bg-sidebar-accent data-[popup-open=true]:text-sidebar-accent-foreground"
                render={<button disabled={switchingTo !== null} type="button" />}
                size="xs"
              />
            }
          >
            <ItemMedia><WorkspaceInitial name={active?.name} /></ItemMedia>
            <ItemContent className="min-w-0">
              <ItemTitle className="ph-mask w-full truncate text-left font-medium">
                {active?.name ?? t("sidebar.businessSlugFallback")}
              </ItemTitle>
            </ItemContent>
            <ItemActions><ChevronsUpDown className="size-4 text-muted-foreground" /></ItemActions>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className={long ? "min-w-64 rounded-xl" : "min-w-56 rounded-xl"} onKeyDownCapture={long ? moveBetweenSearchAndNames : undefined} side={isMobile ? "bottom" : "right"} sideOffset={4}>
            {long ? (
              <div className="relative mb-1">
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  aria-label={t("sidebar.searchBusinesses")}
                  autoComplete="off"
                  className="h-9 w-full rounded-lg bg-transparent pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:bg-muted/60"
                  onChange={(event) => setQuery(event.target.value)}
                  // The menu reads a letter as a jump to a name. Here it is the search text; Escape and Tab stay the menu's.
                  onKeyDown={(event) => { if (!["Escape", "Tab"].includes(event.key)) event.stopPropagation(); }}
                  placeholder={t("sidebar.searchBusinesses")}
                  ref={search}
                  type="text"
                  value={query}
                />
              </div>
            ) : null}
            <DropdownMenuGroup>
              {listed.map((business) => (
                <DropdownMenuItem className={long ? "gap-2.5 px-3 py-2 hover:bg-accent hover:text-accent-foreground" : "gap-2.5 px-3 py-2"} key={business.businessId} onClick={() => void switchBusiness(business.businessId)}>
                  {business.businessId === active?.businessId ? <Check className="size-4" /> : <span className="size-4 shrink-0" />}
                  <span className="ph-mask truncate">{business.name}</span>
                </DropdownMenuItem>
              ))}
              {long && listed.length === 0 ? <p className="px-3 py-2 text-sm text-muted-foreground">{t("sidebar.noBusinessesFound")}</p> : null}
            </DropdownMenuGroup>
            {all && all.length > 1 ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="gap-2.5 px-3 py-2" render={<Link href="/businesses" />}>
                  <Building2 className="size-4" />
                  {t("sidebar.allBusinesses")}
                  <span className="ml-auto pl-3 text-xs text-muted-foreground tabular-nums">{all.length.toLocaleString(intlLocale(i18n.language))}</span>
                </DropdownMenuItem>
              </>
            ) : null}
            <DropdownMenuSeparator />
            {atLimit ? (
              <>
                <DropdownMenuItem className="gap-2.5 px-3 py-2" disabled>
                  <Plus className="size-4" />
                  {t("sidebar.createBusiness")}
                  <span className="ml-auto pl-3 text-xs text-muted-foreground">{t("sidebar.businessCount", { owned: limit.owned, max: limit.max })}</span>
                </DropdownMenuItem>
                <p className="max-w-56 px-3 pb-2 text-xs text-muted-foreground">{t(limit.upgrade ? "sidebar.businessLimitUpgrade" : "sidebar.businessLimitReached")}</p>
                {limit.upgrade ? (
                  <DropdownMenuItem className="gap-2.5 px-3 py-2" render={<Link href="/settings/plan" />}>
                    <Sparkles className="size-4" />
                    {t("sidebar.seePlans")}
                  </DropdownMenuItem>
                ) : null}
              </>
            ) : (
              <DropdownMenuItem className="gap-2.5 px-3 py-2" render={<Link href="/onboarding/business?create=true" />}>
                <Plus className="size-4" />
                {t("sidebar.createBusiness")}
                {limit ? <span className="ml-auto pl-3 text-xs text-muted-foreground">{t("sidebar.businessCount", { owned: limit.owned, max: limit.max })}</span> : null}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/**
 * The workspace's first letter, matching the account avatar in the sidebar
 * footer, so the two account rows match.
 */
function WorkspaceInitial({ name }: { name: string | undefined }) {
  return (
    <Avatar aria-hidden="true" className="shadow-xs" size="sm">
      <AvatarFallback>{name?.trim().charAt(0).toUpperCase() || "?"}</AvatarFallback>
    </Avatar>
  );
}
