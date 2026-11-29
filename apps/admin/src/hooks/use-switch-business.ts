"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { useActiveBusiness } from "@/hooks/use-active-business";
import { ALL_BUSINESSES_QUERY_KEY } from "@/lib/all-businesses";
import { recordPendingWorkspaceSwitch } from "@/lib/workspace-analytics";

// What the browser keeps of the account rather than of one business. A switch leaves it in place.
const accountQueries: readonly unknown[] = ["businesses", ALL_BUSINESSES_QUERY_KEY];

export type SwitchBusinessOptions = {
  /** A page of the business to open once it is the active one. Without it, the page on screen reloads for the business. */
  path?: string;
  /** Load the page afresh rather than move inside the app, for a page outside the dashboard, such as an unfinished business's setup. */
  reload?: boolean;
};

/**
 * Makes another business the account's active one, as the sidebar's switcher
 * and the All businesses page both do. The server stores the choice, and what
 * the browser held of the business before is dropped, so no page shows one
 * business's data under another's name.
 */
export function useSwitchBusiness() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { business: active } = useActiveBusiness();
  const [switchingTo, setSwitchingTo] = useState<string | null>(null);

  /** Rejects when the server refuses the switch, such as after the account left the business. */
  async function switchBusiness(businessId: string, { path, reload = false }: SwitchBusinessOptions = {}): Promise<void> {
    const open = (target: string) => { if (reload) window.location.assign(target); else router.push(target); };
    if (businessId === active?.businessId) {
      if (path) open(path);
      return;
    }
    // The page on screen goes away once another opens, so the button keeps showing its progress until then.
    let leaving = false;
    setSwitchingTo(businessId);
    try {
      const response = await fetch("/api/businesses/switch", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ businessId }),
      });
      if (!response.ok) throw new Error("Workspace switch failed.");
      recordPendingWorkspaceSwitch(businessId, active?.businessId ?? businessId);
      queryClient.removeQueries({ predicate: (query) => !accountQueries.includes(query.queryKey[0]) });
      leaving = Boolean(path);
      if (path && reload) {
        window.location.assign(path);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["businesses"] });
      if (path) router.push(path);
      // The dashboard's layout is the business's too: it sends an unfinished one to its setup.
      router.refresh();
    } finally {
      if (!leaving) setSwitchingTo(null);
    }
  }

  return { switchBusiness, switchingTo };
}
