import type { AgentToolContext } from "@lobbystack/agent-core";
import { countFixedWindow, infoPackageRequestLimits, type FixedWindowStore } from "@lobbystack/jobs";
import { INFO_PACKAGE_SEND_LIMITS } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";

/** What a call's attach says of who is calling, for the package gate. */
export type PackageGateCall = { businessId: string; channel: string; visitorId?: string; ipHash?: string };

/**
 * A website call's info packages count against the visitor's and the IP
 * address's hourly package-email limits, on the counters a website chat counts
 * (apps/admin/src/lib/widget-policy.ts), so a visitor gets 3 an hour from chats
 * and calls together (docs/features/info-packages.md#limits). The admin names
 * the visitor and the IP address's digest only for a website call: a phone
 * call, a dashboard test call and a prospect demo get no gate, and nor does a
 * call a recovery took over, which the domain's own limits still cover. Redis
 * failing says no, as it does for a chat.
 */
export function websiteCallInfoPackages(store: FixedWindowStore | undefined, call: PackageGateCall): Pick<AgentToolContext, "infoPackages"> {
  if (!store || call.channel !== "web_voice" || (!call.visitorId && !call.ipHash)) return {};
  return {
    infoPackages: {
      gate: async () => {
        try {
          return !(await countFixedWindow(store, infoPackageRequestLimits(call, INFO_PACKAGE_SEND_LIMITS)));
        } catch (error) {
          logEvent("warn", "info_package.gate_unavailable", { businessId: call.businessId, error });
          return false;
        }
      },
    },
  };
}
