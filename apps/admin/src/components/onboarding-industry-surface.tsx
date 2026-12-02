"use client";

import { useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

import { requestJson } from "@/lib/request-json";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldError } from "@/components/ui/field";
import { Surface } from "@/components/ui/surface";
import { useTelemetry } from "@/components/product-analytics";
import { pickableStarterIndustries, StarterIndustryGrid } from "@/components/starter-industry-grid";
import { clearAffiliateReferralCode, getStoredAffiliateReferralCode } from "@/lib/affiliate-referral";

/**
 * Onboarding's last step where industry starter knowledge is on
 * (docs/features/starter-knowledge.md): the industries this deployment
 * offers (offered, the keys the page reads on the server), strata management
 * first where it offers them all, and whether to add the picked one's starter
 * answers. Finish needs an industry; Skip finishes without one. The step
 * doesn't ask how the owner heard about the app, which the attribution step
 * it replaces does.
 */
export function OnboardingIndustrySurface({ offered }: { offered?: readonly string[] | undefined } = {}) {
  const { t } = useTranslation("onboarding");
  const router = useRouter();
  const telemetry = useTelemetry();
  const { business } = useActiveBusiness();
  const [industry, setIndustry] = useState<string | null>(null);
  const [starterKnowledge, setStarterKnowledge] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const starterId = useId();
  const industries = useMemo(() => pickableStarterIndustries(offered), [offered]);
  const finish = useMutation({
    mutationFn: (pick: string | null) => requestJson(`/api/onboarding/industry?businessId=${encodeURIComponent(business!.businessId)}`, {
      method: "POST",
      body: JSON.stringify({ industry: pick, starterKnowledge: pick !== null && starterKnowledge, referralCode: getStoredAffiliateReferralCode() }),
    }),
    onSuccess: (_result, pick) => {
      if (business) {
        if (pick) telemetry.track("web.onboarding.industry_selected", { businessId: business.businessId, industry: pick, starterKnowledge });
        else telemetry.track("web.onboarding.industry_skipped", { businessId: business.businessId });
      }
      clearAffiliateReferralCode();
      router.push("/");
      router.refresh();
    },
    meta: { inlineError: true },
  });

  async function submit(pick: string | null) {
    setError(null);
    try {
      await finish.mutateAsync(pick);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("industry.submitFailed"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <StarterIndustryGrid disabled={finish.isPending} industries={industries} onChange={setIndustry} value={industry} />
      {/* A card like the ones above it and as wide as their two columns: its edges line up with theirs, its box sits under their icons, and its words start and read as theirs do. */}
      <Surface className="flex items-start gap-3 p-4">
        <span className="flex w-9 shrink-0 justify-center pt-0.5">
          <Checkbox aria-describedby={`${starterId}-hint`} checked={starterKnowledge} disabled={finish.isPending} id={starterId} onCheckedChange={(checked) => setStarterKnowledge(checked === true)} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <label className="text-sm font-medium leading-snug text-foreground" htmlFor={starterId}>{t("industry.starterKnowledge")}</label>
          <p className="text-xs leading-relaxed text-muted-foreground" id={`${starterId}-hint`}>{t("industry.starterKnowledgeHint")}</p>
        </div>
      </Surface>
      {/* The step is wider than the others, for two cards to a row. Finish and Skip keep the other steps' width. */}
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
        {error ? <FieldError>{error}</FieldError> : null}
        <Button className="h-11 w-full" disabled={!business || industry === null || finish.isPending} onClick={() => void submit(industry)} type="button">{finish.isPending ? <><LoaderCircle className="size-4 animate-spin" />{t("industry.finishing")}</> : t("industry.finish")}</Button>
        <button className="mx-auto text-sm text-muted-foreground hover:text-foreground disabled:opacity-50" disabled={!business || finish.isPending} onClick={() => void submit(null)} type="button">{t("industry.skip")}</button>
      </div>
    </div>
  );
}
