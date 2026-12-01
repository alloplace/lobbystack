"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ShieldBan, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/locale";
import { requestJson } from "@/lib/request-json";

// Blocking the number a call came from, on the call's page (docs/features/calls.md#block-a-callers-number).

/**
 * Under the caller's name: the number blocked now, and by whom, or else this
 * call having been declined, which stays true after the number is unblocked.
 */
export function CallerBlockStatus({ blockedAt, blockedBy, declined }: { blockedAt: string | null; blockedBy: "team" | "receptionist" | null; declined: boolean }) {
  const { i18n, t } = useTranslation("calls");
  if (!blockedAt && !declined) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {blockedAt ? <>
        <Badge variant="destructive">{t("detail.blocking.badge")}</Badge>
        <span className="type-body-muted">{t(blockedBy === "receptionist" ? "detail.blocking.blockedByReceptionistInline" : "detail.blocking.blockedAtInline", { time: formatDateTime(blockedAt, i18n.language, { dateStyle: "medium", timeStyle: "short" }) })}</span>
      </> : <>
        <Badge variant="secondary">{t("detail.blocking.callBadge")}</Badge>
        <span className="type-body-muted">{t("detail.blocking.callBlockedInline")}</span>
      </>}
    </div>
  );
}

/**
 * Blocks the number the call came from, or unblocks it, after a confirmation
 * that names it: its next calls are declined and its texts get no replies.
 * The server refuses a call with no number, or one of the business's own.
 */
export function CallerBlockButton({ businessId, callId, blocked, number }: { businessId: string; callId: string; blocked: boolean; number: string }) {
  const { t } = useTranslation("calls");
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  // Whether the open dialog blocks or unblocks, fixed when it opens so its words don't flip once the change lands.
  const [intent, setIntent] = useState(true);
  const setCallerBlocked = useMutation({
    mutationFn: (block: boolean) => requestJson<{ contactId: string; blockedAt: string | null }>(`/api/calls/${encodeURIComponent(callId)}?businessId=${encodeURIComponent(businessId)}`, { method: "PATCH", body: JSON.stringify({ action: block ? "block_caller" : "unblock_caller" }) }),
    onSuccess: async (_, block) => {
      toast.success(t(block ? "detail.blocking.blockSuccess" : "detail.blocking.unblockSuccess"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["call", businessId, callId] }),
        queryClient.invalidateQueries({ queryKey: ["calls", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["contact", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["contacts", businessId] }),
      ]);
    },
    onError: (error) => {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      toast.error(t(code === "own_number" ? "detail.blocking.ownNumber" : code === "caller_has_no_number" ? "detail.blocking.noNumber" : "detail.blocking.updateFailed"));
    },
  });
  return (
    <>
      <Button disabled={setCallerBlocked.isPending} onClick={() => { setIntent(!blocked); setOpen(true); }} size="sm" variant="outline">
        {blocked ? <ShieldCheck data-icon="inline-start" /> : <ShieldBan data-icon="inline-start" />}{t(blocked ? "detail.blocking.unblockAction" : "detail.blocking.blockAction")}
      </Button>
      <ConfirmActionDialog
        cancelLabel={t("detail.blocking.cancel")}
        confirmLabel={t(intent ? "detail.blocking.blockConfirm" : "detail.blocking.unblockConfirm")}
        confirmVariant={intent ? "destructive" : "default"}
        description={t(intent ? "detail.blocking.blockDescription" : "detail.blocking.unblockDescription", { number })}
        descriptionClassName="ph-mask"
        onConfirm={async () => { await setCallerBlocked.mutateAsync(intent); }}
        onOpenChange={(next) => { if (!setCallerBlocked.isPending) setOpen(next); }}
        open={open}
        pending={setCallerBlocked.isPending}
        title={t(intent ? "detail.blocking.blockTitle" : "detail.blocking.unblockTitle")}
      />
    </>
  );
}
