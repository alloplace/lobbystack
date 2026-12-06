"use client";

import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { WidgetConfig } from "@lobbystack/shared";

import { requestJson } from "@/lib/request-json";
import { entryPointErrorMessage, isEntryPointError } from "../receptionists/receptionist-errors";
import type { WidgetKeyRecord, WidgetStatus } from "./widget-model";

// The widget keys of the active business and the changes Settings > Website
// widget makes to them, through /api/widget-keys. Creating and saving show
// their errors in their dialog; a status change shows its own in a toast.

type StatusChange = { id: string; status: WidgetStatus };

export type WidgetCreate = { label?: string; allowedOrigins: string[]; config: WidgetConfig; receptionistId?: string };
export type WidgetSave = { id: string; label?: string; allowedOrigins: string[]; config: WidgetConfig; receptionistId?: string };
type CreateResult = { key: { id: string; key: string }; record?: Omit<WidgetKeyRecord, "key"> };

export const widgetKeysQueryKey = (businessId: string | undefined) => ["widget-keys", businessId] as const;
const statusChangeKey = (businessId: string | undefined) => ["widget-keys", businessId, "status"] as const;

export function useWidgetKeys(businessId: string | undefined) {
  const queryClient = useQueryClient();
  const query = `businessId=${encodeURIComponent(businessId ?? "")}`;
  const billing = useQuery({ queryKey: ["billing", businessId], queryFn: () => requestJson<{ widgetIssuanceEnabled?: boolean }>(`/api/billing?${query}`), enabled: Boolean(businessId) });
  const keys = useQuery({
    queryKey: widgetKeysQueryKey(businessId),
    queryFn: () => requestJson<{ keys: WidgetKeyRecord[] }>(`/api/widget-keys?${query}`),
    enabled: Boolean(businessId),
    // Read again on coming back to the page, unlike the dashboard's other lists: someone who just put a
    // widget on their website comes back to see it used, and a teammate may have paused one meanwhile.
    refetchOnWindowFocus: true,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: widgetKeysQueryKey(businessId) });

  const create = useMutation({
    mutationFn: async (input: WidgetCreate): Promise<WidgetKeyRecord> => {
      const result = await requestJson<CreateResult>(`/api/widget-keys?${query}`, { method: "POST", body: JSON.stringify(input) });
      // What the list will show once it reloads, for the dialogs that open the new widget before that.
      return {
        status: "active", lastUsedAt: null, createdAt: new Date().toISOString(), label: input.label ?? null, allowedOrigins: input.allowedOrigins, config: input.config, receptionistId: input.receptionistId ?? null,
        ...result.record,
        id: result.key.id,
        key: result.key.key,
      };
    },
    onSuccess: () => refresh(),
    meta: { inlineError: true },
  });
  const save = useMutation({
    mutationFn: ({ id, ...body }: WidgetSave) => requestJson(`/api/widget-keys?${query}&id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => refresh(),
    meta: { inlineError: true },
  });
  const setStatus = useMutation({
    mutationKey: statusChangeKey(businessId),
    mutationFn: ({ id, status }: StatusChange) => requestJson(`/api/widget-keys?${query}&id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) }),
    onSuccess: () => refresh(),
    meta: { inlineError: true },
  });
  // Every status change on its way, not only the latest: several widgets can be paused one after another.
  const changing = useMutationState({ filters: { mutationKey: statusChangeKey(businessId), status: "pending" }, select: (mutation) => mutation.state.variables as StatusChange });
  return { billing, keys, create, save, setStatus, changing };
}

/** A refused create or save in the dashboard's language where the page knows the refusal, else the server's words. */
export function widgetErrorMessage(error: unknown, t: TFunction<"settings">): string {
  if (isEntryPointError(error)) return entryPointErrorMessage(error, t);
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  if (code === "widget_issuance_disabled") return t("widget.restricted.title");
  // Someone else revoked or removed it meanwhile.
  if (code === "not_found") return t("receptionists:entry.errors.gone");
  if (code === "forbidden") return t("widget.readOnly");
  return error instanceof Error && error.message ? error.message : t("widget.errors.generic");
}
