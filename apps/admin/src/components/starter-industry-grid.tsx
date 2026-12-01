"use client";

import type { ComponentType, SVGProps } from "react";
import { Bug, Building, Building2, Car, Droplets, Fan, House, KeyRound, Scissors, Sparkles, Store, Trees, Zap } from "lucide-react";
import { useTranslation } from "react-i18next";

import { STARTER_INDUSTRIES, STARTER_INDUSTRY_GROUPS, starterIndustryName, type StarterIndustry, type StarterIndustryIcon } from "@lobbystack/starter-knowledge/catalog";

import { cn } from "@/lib/utils";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** The icon of each name an industry may give (STARTER_INDUSTRY_ICONS), which pnpm starter:build checks. */
export const starterIndustryIcons: Record<StarterIndustryIcon, Icon> = {
  "building-2": Building2,
  building: Building,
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
 * The industries as cards, grouped, in the catalog's order: strata management
 * first. Used by onboarding's industry step and the Knowledge page's starter
 * knowledge card, so both offer the same choices.
 */
export function StarterIndustryGrid({ value, onChange, disabled = false, industries = STARTER_INDUSTRIES }: { value: string | null; onChange: (key: string) => void; disabled?: boolean; industries?: readonly StarterIndustry[] }) {
  const { i18n, t } = useTranslation("common");
  const groups = STARTER_INDUSTRY_GROUPS.map((group) => ({ group, members: industries.filter((industry) => industry.group === group) })).filter(({ members }) => members.length);
  return (
    <div className="flex flex-col gap-5">
      {groups.map(({ group, members }) => (
        <section aria-labelledby={`starter-industry-group-${group}`} className="flex flex-col gap-2" key={group}>
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground" id={`starter-industry-group-${group}`}>{t(`starterKnowledge.groups.${group}`)}</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 lg:[grid-template-columns:repeat(4,minmax(180px,1fr))]">
            {members.map((industry) => {
              const active = value === industry.key;
              const IndustryIcon = starterIndustryIcons[industry.icon] ?? Store;
              return (
                <button aria-pressed={active} className={cn("flex h-20 items-center gap-3 rounded-xl border px-4 text-left text-sm font-medium transition-colors disabled:opacity-60", active ? "border-foreground bg-foreground text-background" : "border-border bg-card text-foreground hover:border-foreground/30")} disabled={disabled} key={industry.key} onClick={() => onChange(industry.key)} type="button">
                  <IndustryIcon aria-hidden="true" className={cn("size-4 shrink-0", active ? "text-background" : "text-muted-foreground")} />
                  <span className="min-w-0 whitespace-normal break-words leading-snug">{starterIndustryName(industry, i18n.resolvedLanguage)}</span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
