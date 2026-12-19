"use client";

import { useEffect, useRef, useState } from "react";
import { requestJson } from "@/lib/request-json";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { useStepNavigation } from "@/lib/use-step-navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Building2, LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

import { getStoredAffiliateReferralCode } from "@/lib/affiliate-referral";
import { businessLimitMessage, getSafeOnboardingErrorMessage, refusedBusinessDetail, type RefusedBusinessDetail } from "@/lib/onboarding-errors";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useTelemetry } from "@/components/product-analytics";
import { RequiredMark, RequiredNote } from "@/components/required-mark";
import { recordPendingOnboardingBusiness } from "@/lib/onboarding-analytics";
import { onboardingStagePath } from "@/lib/onboarding-steps";

import { BusinessDetailsFields, useBusinessDetails, type SavedBusinessDetails } from "./onboarding-business-details";

/**
 * The name step, with the owner's name and the address under the name. The
 * plan step follows it where the deployment has one (planStep), else the
 * website step: the server's answer says which, and planStep is only what to
 * expect while it's awaited. saved holds the details of the business the step
 * shows again, and is null for one still to be made. listings, the brand's
 * setting unless a test sets it, words the address as the first listing's.
 */
// The step's message, which the field it refuses names.
const ERROR_ID = "onboarding-business-error";

export function OnboardingBusinessSurface({ createNew = false, planStep = false, saved = null, listings }: { createNew?: boolean; planStep?: boolean; saved?: SavedBusinessDetails | null; listings?: boolean }) {
  const { t } = useTranslation("onboarding");
  const { navigate, navigating, prefetch, router } = useStepNavigation();
  const telemetry = useTelemetry();
  const queryClient = useQueryClient();
  // Hydration resets the field, so keep what someone typed before the page finished loading.
  const [name, setName] = useState(() => typeof document === "undefined" ? "" : (document.getElementById("onboarding-business-name") as HTMLInputElement | null)?.value ?? "");
  const [error, setError] = useState<string | null>(null);
  // The detail the server refused, which the step marks and moves to.
  const [refused, setRefused] = useState<RefusedBusinessDetail | undefined>(undefined);
  const details = useBusinessDetails(createNew ? null : saved);
  const { businesses, business: existing } = useActiveBusiness();
  const limit = businesses.data?.businessLimit;
  // A new business at the account's limit would be refused, so say so before anyone types a name.
  const atLimit = createNew && limit !== undefined && limit.owned >= limit.max;
  const nextStep = planStep ? "/onboarding/plan" : "/onboarding/website";
  const create = useMutation({
    mutationFn: () => requestJson<{ businessId: string; onboardingStage?: string }>("/api/businesses", {
      method: "POST",
      body: JSON.stringify({
        name: name.trim(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        businessType: "service_company",
        referralCode: getStoredAffiliateReferralCode(),
        ...details.details,
      }),
    }),
    onSuccess: async (created: { businessId: string; onboardingStage?: string }) => {
      recordPendingOnboardingBusiness(created.businessId);
      // The next step looks this workspace up before it can save, so it has to
      // be in the cache before we move.
      await queryClient.invalidateQueries({ queryKey: ["businesses"] });
      navigate(onboardingStagePath(created.onboardingStage) ?? nextStep);
    },
    meta: { inlineError: true },
  });
  useEffect(() => { prefetch(nextStep); }, [nextStep, prefetch]);
  useEffect(() => {
    if (existing && !createNew) setName(existing.name);
  }, [createNew, existing]);
  // Back after the business was made draws the step as it was before, without
  // the details saved since. So when the step opens over a business that
  // already exists and shows none of its details, it asks the server for them
  // again, once; they fill the fields the owner hasn't touched when they
  // arrive (useBusinessDetails). Decided when the list first loads, so a
  // business this step makes never asks.
  const checkedSaved = useRef(false);
  useEffect(() => {
    if (checkedSaved.current || !businesses.data) return;
    checkedSaved.current = true;
    if (!createNew && saved === null && existing) router.refresh();
  }, [businesses.data, createNew, existing, router, saved]);
  const update = useMutation({
    mutationFn: async () => {
      const businessId = encodeURIComponent(existing!.businessId);
      await requestJson(`/api/businesses?businessId=${businessId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: name.trim(), ...details.changes }),
      });
      // A claimed prospect demo starts on this step, unlike a new signup. The
      // next step redirects back here until the stage moves on, and the
      // server ignores this for a business that is already further along.
      // It asks for the plan step, and the server answers with the website
      // step where the deployment has no plan step.
      return await requestJson<{ stage?: string }>(`/api/onboarding/stage?businessId=${businessId}`, {
        method: "POST",
        body: JSON.stringify({ to: "plan" }),
      });
    },
    onSuccess: async (moved) => {
      if (existing) telemetry.track("web.onboarding.business_name_submitted", { businessId: existing.businessId });
      await queryClient.invalidateQueries({ queryKey: ["businesses"] });
      navigate(onboardingStagePath(moved.stage) ?? nextStep);
    },
    meta: { inlineError: true },
  });

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setRefused(undefined);
    try {
      if (businesses.data?.businesses.length && !createNew) {
        await update.mutateAsync();
        return;
      }
      await create.mutateAsync();
    } catch (cause) {
      // Another tab may have taken the last place, so the count here and in the sidebar catches up.
      if ((cause as { code?: unknown } | null)?.code === "business_limit") void queryClient.invalidateQueries({ queryKey: ["businesses"] });
      setError(getSafeOnboardingErrorMessage(cause, t, "businessName.submitFailed", limit));
      setRefused(refusedBusinessDetail(cause));
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <RequiredNote text={t("businessName.requiredNote")} />
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor="onboarding-business-name">{t("businessName.label")}<RequiredMark className="-ml-1" /></FieldLabel>
          <div className="relative">
            <Building2 aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input autoComplete="organization" autoFocus className="h-11 pl-9" id="onboarding-business-name" onChange={(event) => setName(event.target.value)} placeholder={t("businessName.placeholder")} required type="text" value={name} />
          </div>
        </Field>
        <BusinessDetailsFields details={details} refused={refused} errorId={ERROR_ID} {...(listings !== undefined ? { listings } : {})} />
        {error || businesses.isError || atLimit ? <FieldError id={ERROR_ID}>{error ?? (atLimit ? businessLimitMessage(t, limit) : t("businessName.unavailable"))}</FieldError> : null}
        <Button className="mt-2 h-11 w-full" disabled={atLimit || businesses.isLoading || create.isPending || update.isPending || navigating || name.trim().length === 0} type="submit">{create.isPending || update.isPending || navigating ? <><LoaderCircle className="size-4 animate-spin" />{t("businessName.submitting")}</> : t("businessName.continue")}</Button>
      </FieldGroup>
    </form>
  );
}
