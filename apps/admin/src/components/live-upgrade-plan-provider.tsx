"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { billingPlanName, isPaidSubscription, type BillingDisplay, type BillingInterval, type BillingPlanList, type BillingPlanSlug, type BillingPromoPlanView, type HostedCheckoutPlanIntervals, type PlanChangeRefusal } from "@lobbystack/shared";
import { useActiveBusiness } from "@/hooks/use-active-business";
import { usePackCheckout } from "@/hooks/use-pack-checkout";
import { requestJson } from "@/lib/request-json";
import { selectActiveBusiness } from "@/lib/active-business";
import { enterpriseSalesHref, isBillingRateLimited, isPlanChangePending, PLAN_CHANGE_SYNC_MS } from "@/lib/billing-plans";
import { setUpgradeInProgress } from "@/lib/upgrade-in-progress";
import type { BillingPackOfferViewModel, PackCheckoutViewModel, WorkspaceViewModel } from "@/lib/page-view-models";
import { BillingEmailForm, isBillingEmailRefusal, type BillingEmailRefusal } from "./billing-email-form";
import { PackEndsPlanDialog } from "./billing-packs";
import { UpgradePlanDialog, type HostedUpgradePlan } from "./upgrade-plan-dialog";
import { UpgradePlanDialogProvider } from "./upgrade-plan-dialog-context";

type WorkspaceResponse = { businesses: WorkspaceViewModel[] };
type Billing = {
  account: { plan: string | null; billingInterval: string | null; subscriptionState: string | null } | null;
  /** The plan in force: prepaid while a pack has time left, even beside a subscription the pack replaced. */
  effectivePlan?: BillingPlanSlug;
  /** The packs the business holds with time left: live, or frozen while a dispute holds them. */
  packs?: Array<{ secondsLeft: number }>;
  availableCheckoutPlans: HostedUpgradePlan[];
  availableCheckoutIntervals: HostedCheckoutPlanIntervals;
  plans: BillingPlanList;
  /** billing.json's words for the plan screens. */
  planDisplay?: BillingDisplay | null;
  promoPlan?: BillingPromoPlanView | null;
  /** The packs on sale, which billing.json can give cards of their own, and whether the business may buy one now. */
  packOffers?: BillingPackOfferViewModel[];
  packCheckout?: PackCheckoutViewModel | null;
  /** Whether the deployment's receptionist answers texts, so the cards name the replies' allowance. */
  textRepliesEnabled?: boolean;
};
type CheckoutInput = { businessId: string; target: HostedUpgradePlan; billingInterval: BillingInterval; billingEmail?: string };
type Checkout = { businessId: string; requestId: string; target: HostedUpgradePlan; billingInterval: BillingInterval; billingEmail: string | null };
/** A checkout Polar couldn't make this business's customer for, which starts again with a billing email. */
type EmailPrompt = { refusal: BillingEmailRefusal; email: string | null; target: HostedUpgradePlan; billingInterval: BillingInterval };
type CheckoutStatus = { status: string; checkoutUrl: string | null; error: string | null; synced: boolean; refusal: PlanChangeRefusal | null; providerName: string };

export function LiveUpgradePlanProvider({ children }: { children: ReactNode }) {
  const { i18n, t } = useTranslation("settings");
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  // The tab the person picked; until then the dialog opens on billing.json's choice, else Annual.
  const [interval, setInterval] = useState<BillingInterval | null>(null);
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [emailPrompt, setEmailPrompt] = useState<EmailPrompt | null>(null);
  // The pack whose purchase, which ends the business's Starter or Pro plan, waits for the person to confirm.
  const [confirmingPack, setConfirmingPack] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  // Redirect once per checkout. A page restored from the browser's cache can rerun the
  // effect with the old ready checkout and send them straight back to it.
  const redirectedRequestId = useRef<string | null>(null);
  const announcedRequestId = useRef<string | null>(null);
  const businessId = useActiveBusiness().business?.businessId;
  const billing = useQuery({ queryKey: ["billing", businessId], enabled: Boolean(businessId && open), queryFn: () => requestJson<Billing>(`/api/billing?businessId=${encodeURIComponent(businessId!)}`) });
  const rawPlan = billing.data?.account?.plan;
  // A cancelled or lapsed tier is not the plan someone is on, and marking its
  // card as current leaves them unable to start the tier they just lost. On a
  // pack no card is current, and a plan starts with a checkout, even while the
  // provider still reports the subscription the pack replaced as live.
  const plan: BillingPlanSlug = billing.data?.effectivePlan === "prepaid" ? "prepaid" : rawPlan === "self_hosted_standard" || rawPlan === "self_host" ? "self_host" : isPaidSubscription(rawPlan, billing.data?.account?.subscriptionState) ? rawPlan as BillingPlanSlug : "free_cloud";
  // Starter or Pro already paid through Polar: picking another plan changes that subscription.
  const changesPlan = plan === "starter" || plan === "pro";
  // Moving off a promo plan drops it, its discount and its allowances.
  const promoPlan = changesPlan && billing.data?.promoPlan?.tier === plan ? billing.data.promoPlan : null;
  // A checkout from Free or a pack starts a subscription, which ends every pack the business
  // holds, frozen ones too, and the minutes left on them. A plan changed in place ends none,
  // and where no plan is sold, buying another pack only adds to them, so nothing warns.
  const plansOnSale = (billing.data?.availableCheckoutPlans ?? []).some((target) => (billing.data?.availableCheckoutIntervals?.[target] ?? []).length > 0);
  const packMinutesLeft = plansOnSale && (plan === "free_cloud" || plan === "prepaid") ? Math.floor((billing.data?.packs ?? []).reduce((seconds, pack) => seconds + pack.secondsLeft, 0) / 60) : 0;
  const activeBusinessId = () => selectActiveBusiness(client.getQueryData<WorkspaceResponse>(["businesses"])?.businesses)?.businessId;
  const mutation = useMutation({
    mutationFn: (input: CheckoutInput) => requestJson<{ requestId: string }>("/api/billing/checkout", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: (result, input) => { if (activeBusinessId() === input.businessId) setCheckout({ businessId: input.businessId, requestId: result.requestId, target: input.target, billingInterval: input.billingInterval, billingEmail: input.billingEmail ?? null }); },
    onError: (error, input) => { if (activeBusinessId() === input.businessId) toast.error(t(isBillingRateLimited(error) ? "billing.toast.rateLimited" : isPlanChangePending(error) ? "billing.toast.planChangeRefused.change_pending" : changesPlan ? "billing.toast.planChangeFailed" : "billing.toast.checkoutFailed")); },
  });
  const result = useQuery({
    queryKey: ["billing-checkout", checkout?.businessId, checkout?.requestId],
    enabled: Boolean(checkout && checkout.businessId === businessId),
    queryFn: () => requestJson<CheckoutStatus>(`/api/billing/checkout?businessId=${encodeURIComponent(checkout!.businessId)}&requestId=${encodeURIComponent(checkout!.requestId)}`),
    // A plan change keeps checking until Polar's webhook has moved the business onto the plan.
    refetchInterval: query => ["ready", "error"].includes(query.state.data?.status ?? "") || (query.state.data?.status === "changed" && query.state.data.synced) ? false : 1500,
  });
  useEffect(() => { setOpen(false); setCheckout(null); setEmailPrompt(null); setConfirmingPack(null); }, [businessId]);
  // A pack a card shows is bought as on Settings > Plan: its checkout, then the provider's page, which sends
  // the person back to Settings > Plan. The packs on sale are none where the business's plan sells none.
  const packCheckout = usePackCheckout(businessId, "upgrade-pack");
  const packRefusal = billing.data?.packCheckout?.refusal ?? null;
  const packOffers = packRefusal === "managed_plan" || packRefusal === "pack_not_sold_on_plan" ? [] : billing.data?.packOffers ?? [];
  const packEnds = billing.data?.packCheckout?.endsSubscription ?? null;
  const packPrompt = packCheckout.emailPrompt;
  // The provider wouldn't make the business's customer with the person's email: the dialog asks for another.
  useEffect(() => { if (packPrompt) setOpen(true); }, [packPrompt]);
  const buyPack = (code: string) => {
    if (packCheckout.pending) return;
    setEmailPrompt(null);
    packCheckout.dismissEmailPrompt();
    if (packEnds) setConfirmingPack(code);
    else packCheckout.start(code);
  };
  const resetCheckoutRequest = mutation.reset;
  useEffect(() => {
    // The back button from checkout can restore this page from the browser's cache, still
    // waiting on a checkout that already opened. Let them pick a plan again.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setLeaving(false);
      setCheckout(null);
      resetCheckoutRequest();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [resetCheckoutRequest]);
  useEffect(() => {
    if (checkout?.businessId !== businessId) return;
    if (result.data?.status === "ready" && result.data.checkoutUrl && checkout && redirectedRequestId.current !== checkout.requestId) {
      redirectedRequestId.current = checkout.requestId;
      // Heading to checkout is leaving on purpose. Say so before the page
      // starts to unload, not after the next render.
      setUpgradeInProgress(true);
      setLeaving(true);
      window.location.assign(result.data.checkoutUrl);
    }
    if (result.data?.status === "error" || result.isError) {
      const refusal = result.data?.refusal;
      if (checkout && isBillingEmailRefusal(refusal)) {
        // Polar wouldn't make this business's customer with that email, so the dialog asks for another.
        setEmailPrompt({ refusal, email: checkout.billingEmail, target: checkout.target, billingInterval: checkout.billingInterval });
        setOpen(true);
      } else {
        setEmailPrompt(null);
        toast.error(refusal ? t(`billing.toast.planChangeRefused.${refusal}`) : t(changesPlan ? "billing.toast.planChangeFailed" : "billing.toast.checkoutFailed"));
      }
      setCheckout(null);
    }
  }, [businessId, changesPlan, checkout, result.data, result.isError, t]);
  useEffect(() => {
    // A business that already pays has its subscription changed in place, with no checkout page to visit.
    if (!checkout || checkout.businessId !== businessId || result.data?.status !== "changed") return;
    if (announcedRequestId.current !== checkout.requestId) {
      announcedRequestId.current = checkout.requestId;
      setOpen(false);
      toast.success(t("billing.toast.planChanged", { provider: result.data.providerName }));
    }
    const finish = () => {
      void client.invalidateQueries({ queryKey: ["billing", checkout.businessId] });
      setCheckout(null);
    };
    if (result.data.synced) { finish(); return; }
    const timer = window.setTimeout(finish, PLAN_CHANGE_SYNC_MS);
    return () => window.clearTimeout(timer);
  }, [businessId, checkout, client, result.data, t]);
  const pending = mutation.isPending && mutation.variables.businessId === businessId || checkout?.businessId === businessId;
  const busy = pending || packCheckout.pending;
  // The picker only renders once billing loads. If that request fails, an open flag alone
  // would hold the survey off for the rest of the visit.
  const pickerShown = open && Boolean(businessId && billing.data);
  const upgrading = pickerShown || pending || leaving;
  useEffect(() => {
    setUpgradeInProgress(upgrading);
    return () => setUpgradeInProgress(false);
  }, [upgrading]);
  return <UpgradePlanDialogProvider onOpen={() => setOpen(true)}>
    {children}
    {businessId && billing.data && packEnds ? <PackEndsPlanDialog ends={packEnds} onConfirm={() => { if (confirmingPack) packCheckout.start(confirmingPack); }} onOpenChange={(next) => { if (!next) setConfirmingPack(null); }} open={confirmingPack !== null} pending={packCheckout.pending} /> : null}
    {businessId && billing.data ? <UpgradePlanDialog
      availableCheckoutPlans={billing.data.availableCheckoutPlans ?? []}
      availableCheckoutIntervals={billing.data.availableCheckoutIntervals ?? { starter: [], pro: [] }}
      billingInterval={interval}
      changesPlan={changesPlan}
      currentPlan={plan}
      display={billing.data.planDisplay ?? null}
      leavesPromoPlan={promoPlan ? billingPlanName(promoPlan.names, i18n.language) ?? promoPlan.plan : null}
      leavesPacks={packMinutesLeft > 0 ? { minutesLeft: packMinutesLeft } : null}
      loading={busy ? "checkout" : null}
      loadingPack={packCheckout.pendingPack}
      loadingPlan={pending ? checkout?.target ?? (mutation.isPending ? mutation.variables.target : null) : null}
      locale={i18n.language}
      onBillingIntervalChange={setInterval}
      onBuyPack={buyPack}
      onContactEnterprise={() => window.location.assign(enterpriseSalesHref(t("billing.upgradeDialog.enterpriseSubject")))}
      onOpenChange={(next) => { setOpen(next); if (!next) { setEmailPrompt(null); packCheckout.dismissEmailPrompt(); } }}
      onStartCheckout={(target, billingInterval) => { setEmailPrompt(null); packCheckout.dismissEmailPrompt(); mutation.mutate({ businessId, target, billingInterval }); }}
      open={open}
      packOffers={packOffers}
      packUnavailable={packRefusal ? t(`billing.packs.refusals.${packRefusal}`) : t("billing.packs.unavailable")}
      plans={billing.data.plans}
      textReplies={billing.data.textRepliesEnabled === true}
      prompt={emailPrompt
        ? <BillingEmailForm key={`${emailPrompt.target}:${emailPrompt.billingInterval}`} onCancel={() => setEmailPrompt(null)} onSubmit={(billingEmail) => mutation.mutate({ businessId, target: emailPrompt.target, billingInterval: emailPrompt.billingInterval, billingEmail })} pending={pending} refusal={emailPrompt.refusal} refusedEmail={emailPrompt.email} />
        : packPrompt ? <BillingEmailForm key={`pack:${packPrompt.pack}`} onCancel={packCheckout.dismissEmailPrompt} onSubmit={(billingEmail) => packCheckout.start(packPrompt.pack, billingEmail)} pending={packCheckout.pending} refusal={packPrompt.refusal} refusedEmail={packPrompt.email} /> : null}
      t={t}
    /> : null}
  </UpgradePlanDialogProvider>;
}
