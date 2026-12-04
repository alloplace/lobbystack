"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import { requestJson } from "@/lib/request-json";

// Deleting a call for good, on the call's page (docs/features/calls.md#delete-a-call).

/**
 * Deletes the call after a confirmation that says what goes with it, then
 * goes back to the Calls list. `callerOnly` says the caller left no number or
 * email, so their contact goes too when this is their only call. The server
 * refuses a call that is still going on (409 `call_in_progress`).
 */
export function CallDeleteButton({ businessId, callId, callerOnly }: { businessId: string; callId: string; callerOnly: boolean }) {
  const { t } = useTranslation("calls");
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: () => requestJson<{ callId: string; contactId: string | null; contactDeleted: boolean }>(`/api/calls/${encodeURIComponent(callId)}?businessId=${encodeURIComponent(businessId)}`, { method: "DELETE" }),
    onSuccess: async () => {
      toast.success(t("detail.delete.done"));
      // Back to the list, which mustn't show the call from its cache while it reloads.
      queryClient.setQueriesData<{ calls: Array<{ id: string }> }>({ queryKey: ["calls", businessId] }, (data) => data && { ...data, calls: data.calls.filter((row) => row.id !== callId) });
      router.push("/calls");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["calls", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["contact", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["contacts", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
    },
    onError: (error) => {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      toast.error(t(code === "call_in_progress" ? "detail.delete.inProgress" : "detail.delete.failed"));
    },
  });
  return (
    <>
      <Button onClick={() => setOpen(true)} size="sm" variant="outline"><Trash2 data-icon="inline-start" />{t("detail.delete.action")}</Button>
      <ConfirmActionDialog
        cancelLabel={t("detail.delete.cancel")}
        confirmLabel={t("detail.delete.confirm")}
        confirmVariant="destructive"
        description={t(callerOnly ? "detail.delete.descriptionCallerOnly" : "detail.delete.description")}
        onConfirm={async () => { await remove.mutateAsync(); }}
        onOpenChange={(next) => { if (!remove.isPending) setOpen(next); }}
        open={open}
        pending={remove.isPending}
        title={t("detail.delete.title")}
      />
    </>
  );
}
