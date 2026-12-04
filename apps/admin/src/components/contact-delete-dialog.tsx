"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { requestJson } from "@/lib/request-json";

// Deleting a contact, from the Contacts list or the contact's page (docs/features/calls.md#delete-a-call).

/** The contact to delete, with what points at it. The list has no conversation count and passes its messages instead. */
export type ContactDeleteTarget = {
  id: string;
  phone: string | null;
  email: string | null;
  calls: number;
  conversations: number;
  appointments: number;
};

/**
 * What deleting the contact does, as deleteContact decides it on the server:
 * a contact nothing points at just goes; a caller-only contact, with no
 * number and no email (a website caller, or a phone caller whose number was
 * hidden), goes with its calls; any other contact with calls, conversations
 * or appointments stays, so its history stays complete.
 */
export function contactDeleteMode(target: ContactDeleteTarget): "plain" | "withCalls" | "refused" {
  if (target.calls + target.conversations + target.appointments === 0) return "plain";
  return target.phone === null && target.email === null && target.calls > 0 && target.appointments === 0 ? "withCalls" : "refused";
}

/**
 * Asks before deleting `target`, saying what goes with it, or says why it
 * can't be deleted. Open while `target` is set. A refusal the page couldn't
 * foresee, such as a call still going on or a chat, shows as a toast, and
 * the dialog stays open.
 */
export function ContactDeleteDialog({ businessId, target, onClose, onDeleted }: { businessId: string; target: ContactDeleteTarget | null; onClose: () => void; onDeleted: () => void }) {
  const { t } = useTranslation("contacts");
  const queryClient = useQueryClient();
  // The contact being shown, kept while the dialog closes so its words don't change as it fades out.
  const [shown, setShown] = useState(target);
  if (target && target !== shown) setShown(target);
  const current = target ?? shown;
  const mode = current ? contactDeleteMode(current) : "plain";
  const remove = useMutation({
    mutationFn: (contactId: string) => requestJson(`/api/contacts/${encodeURIComponent(contactId)}?businessId=${encodeURIComponent(businessId)}`, { method: "DELETE" }),
    onSuccess: async () => {
      toast.success(t("table.actions.deleteSuccess"));
      onDeleted();
      // A caller-only contact's calls went with it.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["contacts", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["calls", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["call", businessId] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
    },
    onError: (error) => {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      toast.error(t(code === "call_in_progress" ? "table.actions.deleteInProgress" : code === "contact_has_history" ? "table.actions.deleteRefused" : "table.actions.deleteFailed"));
    },
  });
  const onOpenChange = (open: boolean) => { if (!open && !remove.isPending) onClose(); };
  if (mode === "refused") {
    return <ConfirmActionDialog cancelLabel={t("table.actions.deleteClose")} description={t("table.actions.deleteRefusedDescription")} onOpenChange={onOpenChange} open={Boolean(target)} title={t("table.actions.deleteRefusedTitle")} />;
  }
  return (
    <ConfirmActionDialog
      cancelLabel={t("table.actions.deleteCancel")}
      confirmLabel={t("table.actions.deleteConfirm")}
      confirmVariant="destructive"
      description={mode === "withCalls" ? t("table.actions.deleteWithCallsDescription", { count: current?.calls ?? 0 }) : t("table.actions.deleteDescription")}
      onConfirm={async () => { if (current) await remove.mutateAsync(current.id); }}
      onOpenChange={onOpenChange}
      open={Boolean(target)}
      pending={remove.isPending}
      title={t("table.actions.deleteTitle")}
    />
  );
}
