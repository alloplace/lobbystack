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
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Surface } from "@/components/ui/surface";
import { useTelemetry } from "@/components/product-analytics";
import { attributionSources, type AttributionSource } from "@/components/onboarding-attribution-surface";
import { pickableStarterIndustries, StarterIndustryGrid } from "@/components/starter-industry-grid";
import { clearAffiliateReferralCode, getStoredAffiliateReferralCode } from "@/lib/affiliate-referral";

/**
 * Onboarding's last step where industry starter knowledge is on
 * (docs/features/starter-knowledge.md): the industries this deployment
 * offers (offered, the keys the page reads on the server), strata management
 * first where it offers them all, whether to add the picked one's starter
 * answers, and the attribution step's question as an optional list. Finish
 * needs an industry; Skip finishes without one.
 */
export function OnboardingIndustrySurface({ offered }: { offered?: readonly string[] | undefined } = {}) {
  const { t } = useTranslation("onboarding");
  const router = useRouter();
  const telemetry = useTelemetry();
  const { business } = useActiveBusiness();
  const [industry, setIndustry] = useState<string | null>(null);
  const [starterKnowledge, setStarterKnowledge] = useState(true);
  const [source, setSource] = useState<AttributionSource | "">("");
  const [error, setError] = useState<string | null>(null);
  const starterId = useId();
  const sourceId = useId();
  const industries = useMemo(() => pickableStarterIndustries(offered), [offered]);
  const finish = useMutation({
    mutationFn: (pick: string | null) => requestJson(`/api/onboarding/industry?businessId=${encodeURIComponent(business!.businessId)}`, {
      method: "POST",
      body: JSON.stringify({ industry: pick, starterKnowledge: pick !== null && starterKnowledge, source: source || null, referralCode: getStoredAffiliateReferralCode() }),
    }),
    onSuccess: (_result, pick) => {
      if (business) {
        if (pick) telemetry.track("web.onboarding.industry_selected", { businessId: business.businessId, industry: pick, starterKnowledge });
        else telemetry.track("web.onboarding.industry_skipped", { businessId: business.businessId });
        if (source) telemetry.track("web.onboarding.attribution_submitted", { businessId: business.businessId, source });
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
      {/* The step is wider than the others, for two cards to a row. What follows keeps the other steps' width. */}
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
        <Surface className="flex items-start gap-3 p-4">
          <Checkbox aria-describedby={`${starterId}-hint`} checked={starterKnowledge} disabled={finish.isPending} id={starterId} onCheckedChange={(checked) => setStarterKnowledge(checked === true)} />
          <div className="flex min-w-0 flex-col gap-1">
            <label className="text-sm font-medium leading-none text-foreground" htmlFor={starterId}>{t("industry.starterKnowledge")}</label>
            <p className="text-sm text-muted-foreground" id={`${starterId}-hint`}>{t("industry.starterKnowledgeHint")}</p>
          </div>
        </Surface>
        <div className="flex flex-col gap-2">
          <label className="text-sm font-medium text-foreground" htmlFor={sourceId}>{t("industry.sourceLabel")}</label>
          <NativeSelect className="w-full sm:w-80" disabled={finish.isPending} id={sourceId} onChange={(event) => setSource(event.target.value as AttributionSource | "")} value={source}>
            <NativeSelectOption value="">{t("industry.sourcePlaceholder")}</NativeSelectOption>
            {attributionSources.map((key) => <NativeSelectOption key={key} value={key}>{t(`attribution.options.${key}`)}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        {error ? <FieldError>{error}</FieldError> : null}
        <Button className="h-11 w-full" disabled={!business || industry === null || finish.isPending} onClick={() => void submit(industry)} type="button">{finish.isPending ? <><LoaderCircle className="size-4 animate-spin" />{t("industry.finishing")}</> : t("industry.finish")}</Button>
        <button className="mx-auto text-sm text-muted-foreground hover:text-foreground disabled:opacity-50" disabled={!business || finish.isPending} onClick={() => void submit(null)} type="button">{t("industry.skip")}</button>
      </div>
    </div>
  );
}
