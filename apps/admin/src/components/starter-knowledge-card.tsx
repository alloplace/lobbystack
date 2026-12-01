"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { pickableStarterIndustries, StarterIndustryGrid, useStarterIndustryName } from "@/components/starter-industry-grid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FieldError } from "@/components/ui/field";
import { intlLocale } from "@/lib/locale";
import { requestJson } from "@/lib/request-json";

type StarterItemKind = "document" | "snippet" | "rule" | "service";
type StarterLoadStatus = "queued" | "loading" | "loaded" | "partial" | "failed";

/** GET /api/knowledge/starter: the domain's StarterKnowledgeView as JSON. */
export type StarterKnowledgeState = {
  industry: string | null;
  load: null | {
    id: string;
    industry: string;
    status: StarterLoadStatus;
    /** A queued or loading load nothing has happened to for ten minutes, which can be tried again. */
    stalled?: boolean;
    error: string | null;
    outcome: { ownerKept?: string[]; failed?: Array<{ key: string; reason: string }> };
    reviewedAt: string | null;
    items: Array<{ key: string; kind: StarterItemKind; title: string | null; changed: boolean }>;
  };
};

export const starterKnowledgeQueryKey = (businessId: string | undefined) => ["starter-knowledge", businessId] as const;

const KINDS: readonly StarterItemKind[] = ["document", "snippet", "rule", "service"];
const inProgress = (status: StarterLoadStatus | undefined) => status === "queued" || status === "loading";

/**
 * The Knowledge page's starter knowledge (docs/features/starter-knowledge.md):
 * what the industry's load added and its state, with Review, Change industry,
 * Remove and Try again for owners and admins; or, for a business without one,
 * an offer to add an industry's. Its picker shows the industries the
 * deployment offers (offered, their keys) and the business's own when that
 * one isn't offered any more. Shows nothing where the deployment has starter
 * knowledge switched off, which the endpoint answers with 404.
 */
export function StarterKnowledgeCard({ businessId, canManage, onChanged, offered }: { businessId: string; canManage: boolean; onChanged: () => Promise<void>; offered?: readonly string[] | undefined }) {
  const { i18n, t } = useTranslation("agent");
  const industryName = useStarterIndustryName();
  const queryClient = useQueryClient();
  const [picker, setPicker] = useState<"add" | "change" | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [showItems, setShowItems] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queryKey = starterKnowledgeQueryKey(businessId);
  const url = `/api/knowledge/starter?businessId=${encodeURIComponent(businessId)}`;
  const starter = useQuery({
    queryKey,
    queryFn: () => requestJson<StarterKnowledgeState>(url),
    retry: false,
    // A stalled load is looked at less often: it changes only if someone tries it again elsewhere.
    refetchInterval: (query) => !inProgress(query.state.data?.load?.status) ? false : query.state.data?.load?.stalled ? 30_000 : 2000,
  });
  const status = starter.data?.load?.status;
  // Once a load finishes, the list below shows what it added.
  const previous = useRef(status);
  useEffect(() => {
    if (inProgress(previous.current) && !inProgress(status)) void onChanged();
    previous.current = status;
  }, [status, onChanged]);
  const settle = async (state?: StarterKnowledgeState) => {
    if (state) queryClient.setQueryData(queryKey, state);
    await Promise.all([queryClient.invalidateQueries({ queryKey }), onChanged()]);
  };
  const apply = useMutation({ mutationFn: (industry: string) => requestJson<StarterKnowledgeState>(url, { method: "POST", body: JSON.stringify({ industry }) }), onSuccess: settle, meta: { inlineError: true } });
  const review = useMutation({ mutationFn: () => requestJson<StarterKnowledgeState>(`/api/knowledge/starter/review?businessId=${encodeURIComponent(businessId)}`, { method: "POST" }), onSuccess: settle });
  const remove = useMutation({ mutationFn: () => requestJson<{ deleted: number; ownerKept: string[] }>(url, { method: "DELETE" }), onSuccess: async (result) => { toast.success(result.ownerKept.length ? t("sections.knowledge.starter.removedKept", { count: result.ownerKept.length }) : t("sections.knowledge.starter.removed")); await settle(); } });

  if (!starter.data) return null;
  const { industry, load } = starter.data;
  const openPicker = (mode: "add" | "change") => { setError(null); setChoice(mode === "change" ? null : industry); setPicker(mode); };
  const submitPick = async () => {
    if (!choice) return;
    setError(null);
    try {
      await apply.mutateAsync(choice);
      setPicker(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("sections.knowledge.starter.requestFailed"));
    }
  };
  // The picker shows its own error; a try again has no dialog, so its failure is a toast.
  const retry = async (retried: string) => {
    try {
      await apply.mutateAsync(retried);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("sections.knowledge.starter.requestFailed"));
    }
  };
  const pickerDialog = (
    <Dialog onOpenChange={(open) => { if (!open) setPicker(null); }} open={picker !== null}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t("sections.knowledge.starter.pickerTitle")}</DialogTitle>
          <DialogDescription>{t(picker === "change" ? "sections.knowledge.starter.changeDescription" : "sections.knowledge.starter.pickerDescription")}</DialogDescription>
        </DialogHeader>
        <StarterIndustryGrid disabled={apply.isPending} industries={pickableStarterIndustries(offered, industry)} onChange={setChoice} value={choice} />
        {error ? <FieldError>{error}</FieldError> : null}
        <DialogFooter>
          <Button onClick={() => setPicker(null)} type="button" variant="outline">{t("sections.knowledge.starter.cancel")}</Button>
          <Button disabled={!choice || apply.isPending || (picker === "change" && choice === load?.industry)} onClick={() => void submitPick()} type="button">{apply.isPending ? <><LoaderCircle className="size-4 animate-spin" />{t("sections.knowledge.starter.applying")}</> : t(picker === "change" ? "sections.knowledge.starter.change" : "sections.knowledge.starter.add")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (!load) {
    if (!canManage) return null;
    return (
      <>
        <Card size="sm">
          <CardHeader>
            <CardTitle>{t("sections.knowledge.starter.addTitle")}</CardTitle>
            <CardDescription>{t("sections.knowledge.starter.addDescription")}</CardDescription>
            <CardAction><Button onClick={() => openPicker("add")} type="button" variant="outline">{t("sections.knowledge.starter.choose")}</Button></CardAction>
          </CardHeader>
        </Card>
        {pickerDialog}
      </>
    );
  }

  const ownerKept = load.outcome.ownerKept?.length ?? 0;
  const storageFull = load.outcome.failed?.some((failure) => failure.reason === "knowledge_storage_full") ?? false;
  const reviewable = !load.reviewedAt && (load.status === "loaded" || load.status === "partial");
  // A load whose job was lost never fails by itself: it reads as stopped, with Try again.
  const stalled = inProgress(load.status) && load.stalled === true;
  const stopped = load.status === "failed" || stalled;
  const adding = inProgress(load.status) && !stalled;
  // In the dashboard's language: the load's error is the API's English.
  const message = adding ? t("sections.knowledge.starter.adding")
    : stopped ? t("sections.knowledge.starter.failed")
    : storageFull ? t("sections.knowledge.starter.storageFull")
    : load.status === "partial" ? t("sections.knowledge.starter.partial")
    : t("sections.knowledge.starter.ready", { count: load.items.length });
  return (
    <>
      <Card size="sm">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            {t("sections.knowledge.starter.title", { industry: industryName(load.industry) })}
            <Badge variant={stopped ? "destructive" : load.status === "loaded" ? "secondary" : "outline"}>{adding ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}{t(`sections.knowledge.starter.status.${stalled ? "failed" : load.status}`)}</Badge>
          </CardTitle>
          <CardDescription>{message}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {ownerKept ? <p className="text-sm text-muted-foreground">{t("sections.knowledge.starter.ownerKept", { count: ownerKept })}</p> : null}
          {reviewable ? <p className="text-sm text-foreground">{t("sections.knowledge.starter.reviewPrompt")}</p> : null}
          {load.reviewedAt ? <p className="text-sm text-muted-foreground">{t("sections.knowledge.starter.reviewedOn", { date: new Intl.DateTimeFormat(intlLocale(i18n.resolvedLanguage), { dateStyle: "medium" }).format(new Date(load.reviewedAt)) })}</p> : null}
          {showItems ? (
            <div className="flex flex-col gap-3">
              {KINDS.map((kind) => {
                const items = load.items.filter((item) => item.kind === kind);
                return items.length ? (
                  <div className="flex flex-col gap-1" key={kind}>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t(`sections.knowledge.starter.kinds.${kind}`)}</p>
                    <ul className="flex flex-col gap-1">
                      {items.map((item) => <li className="flex flex-wrap items-center gap-2 text-sm" key={item.key}><span>{item.title ?? item.key}</span>{item.changed ? <Badge variant="outline">{t("sections.knowledge.starter.changed")}</Badge> : null}</li>)}
                    </ul>
                  </div>
                ) : null;
              })}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {load.items.length ? <Button onClick={() => setShowItems(!showItems)} size="sm" type="button" variant="ghost">{t(showItems ? "sections.knowledge.starter.hideItems" : "sections.knowledge.starter.showItems")}</Button> : null}
            {canManage && reviewable ? <Button disabled={review.isPending} onClick={() => review.mutate()} size="sm" type="button" variant="outline">{t("sections.knowledge.starter.markReviewed")}</Button> : null}
            {canManage && (stopped || load.status === "partial") ? <Button disabled={apply.isPending} onClick={() => void retry(load.industry)} size="sm" type="button" variant="outline">{t("sections.knowledge.starter.retry")}</Button> : null}
            {canManage ? <Button onClick={() => openPicker("change")} size="sm" type="button" variant="outline">{t("sections.knowledge.starter.changeIndustry")}</Button> : null}
            {canManage ? <Button onClick={() => setRemoving(true)} size="sm" type="button" variant="ghost">{t("sections.knowledge.starter.remove")}</Button> : null}
          </div>
        </CardContent>
      </Card>
      {pickerDialog}
      <ConfirmActionDialog cancelLabel={t("sections.knowledge.starter.cancel")} confirmLabel={t("sections.knowledge.starter.remove")} confirmVariant="destructive" description={t("sections.knowledge.starter.removeDescription")} onConfirm={async () => { await remove.mutateAsync(); }} onOpenChange={setRemoving} open={removing} pending={remove.isPending} title={t("sections.knowledge.starter.removeTitle")} />
    </>
  );
}
