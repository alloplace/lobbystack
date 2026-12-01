"use client";

import { useId, type ComponentType, type SVGProps } from "react";
import { BriefcaseBusiness, Bug, Building, Building2, Car, Droplets, Fan, House, KeyRound, MapPinHouse, Scissors, Sparkles, Store, Trees, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";

import { offeredStarterIndustries, STARTER_INDUSTRIES, STARTER_INDUSTRY_GROUPS, starterIndustryName, starterIndustrySummary, type StarterIndustry, type StarterIndustryIcon } from "@lobbystack/starter-knowledge/catalog";

import { cn } from "@/lib/utils";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** The icon of each name an industry may give (STARTER_INDUSTRY_ICONS), which pnpm starter:build checks. */
export const starterIndustryIcons: Record<StarterIndustryIcon, Icon> = {
  "building-2": Building2,
  building: Building,
  "briefcase-business": BriefcaseBusiness,
  "map-pin-house": MapPinHouse,
  droplets: Droplets,
  fan: Fan,
  zap: Zap,
  house: House,
  sparkles: Sparkles,
  trees: Trees,
  bug: Bug,
  "key-round": KeyRound,
  car: Car,
  scissors: Scissors,
  store: Store,
};

/** The industry's name in the interface's language, or the key of one that no longer exists. */
export function useStarterIndustryName(): (key: string | null | undefined) => string {
  const { i18n } = useTranslation();
  return (key) => {
    const industry = STARTER_INDUSTRIES.find((candidate) => candidate.key === key);
    return industry ? starterIndustryName(industry, i18n.resolvedLanguage) : key ?? "";
  };
}

/**
 * The industries a picker shows: the ones the server says this deployment
 * offers (offeredStarterIndustryKeys), in its order, with the business's own
 * when it has one that isn't offered any more, which it may keep or add
 * back. Every industry when the server names none.
 */
export function pickableStarterIndustries(offered: readonly string[] | null | undefined, own?: string | null): readonly StarterIndustry[] {
  if (!offered?.length) return STARTER_INDUSTRIES;
  return offeredStarterIndustries({ include: own && !offered.includes(own) ? [...offered, own] : offered });
}

/**
 * The industries as cards, two to a row and one on a phone, grouped, in the
 * order given, which is the catalog's unless a deployment names its own:
 * strata management first. Each card has the industry's name and, under it
 * in smaller text, a line on what its starter knowledge covers. The name is
 * the button's name and the line its description, so a screen reader says
 * the name first. Used by onboarding's industry step and the Knowledge
 * page's starter knowledge card, so both offer the same choices.
 */
export function StarterIndustryGrid({ value, onChange, disabled = false, industries = STARTER_INDUSTRIES }: { value: string | null; onChange: (key: string) => void; disabled?: boolean; industries?: readonly StarterIndustry[] }) {
  const { i18n, t } = useTranslation("common");
  const id = useId();
  const groups = STARTER_INDUSTRY_GROUPS.map((group) => ({ group, members: industries.filter((industry) => industry.group === group) })).filter(({ members }) => members.length);
  return (
    <div className="flex flex-col gap-5">
      {groups.map(({ group, members }) => (
        <section aria-labelledby={`starter-industry-group-${group}`} className="flex flex-col gap-2" key={group}>
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground" id={`starter-industry-group-${group}`}>{t(`starterKnowledge.groups.${group}`)}</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {members.map((industry) => {
              const active = value === industry.key;
              const IndustryIcon = starterIndustryIcons[industry.icon] ?? Store;
              const nameId = `${id}-${industry.key}-name`;
              const summaryId = `${id}-${industry.key}-summary`;
              return (
                <button aria-describedby={summaryId} aria-labelledby={nameId} aria-pressed={active} className={cn("flex items-start gap-3 rounded-xl border p-4 text-left transition-colors disabled:opacity-60", active ? "border-foreground bg-foreground text-background" : "border-border bg-card text-foreground hover:border-foreground/30")} disabled={disabled} key={industry.key} onClick={() => onChange(industry.key)} type="button">
                  <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", active ? "bg-background/15 text-background" : "bg-muted text-muted-foreground")}>
                    <IndustryIcon aria-hidden="true" className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="text-sm font-medium leading-snug" id={nameId}>{starterIndustryName(industry, i18n.resolvedLanguage)}</span>
                    <span className={cn("text-xs leading-relaxed", active ? "text-background/80" : "text-muted-foreground")} id={summaryId}>{starterIndustrySummary(industry, i18n.resolvedLanguage)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
