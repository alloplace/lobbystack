import type { AgentToolContext } from "@lobbystack/agent-core";
import { countFixedWindow, infoPackageLinkLimits, infoPackageRequestLimits, type FixedWindowStore } from "@lobbystack/jobs";
import { INFO_PACKAGE_LINK_LIMITS, INFO_PACKAGE_SEND_LIMITS } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";

/**
 * What a call's attach says of who is calling, for the package gate. `links`:
 * a call from the website chat, whose chat window shows a package's download
 * link (docs/features/info-packages.md#show-a-link-during-a-website-call).
 */
export type PackageGateCall = { businessId: string; channel: string; visitorId?: string; ipHash?: string; links?: boolean };

/**
 * A website call's info packages count against the visitor's and the IP
 * address's hourly package-email limits, on the counters a website chat counts
 * (apps/admin/src/lib/widget-policy.ts), so a visitor gets 5 an hour from chats
 * and calls together (docs/features/info-packages.md#limits). A call from the
 * website chat that shows links counts them on the chat's link counters too,
 * 10 an hour for the visitor and 30 for the IP address. The admin names the
 * visitor and the IP address's digest only for a website call: a phone call,
 * a dashboard test call and a prospect demo get no gate, and nor does a call
 * a recovery took over, which the domain's own limits still cover, and which
 * shows no link. Redis failing says no, as it does for a chat.
 */
export function websiteCallInfoPackages(store: FixedWindowStore | undefined, call: PackageGateCall): Pick<AgentToolContext, "infoPackages"> {
  if (!store || call.channel !== "web_voice" || (!call.visitorId && !call.ipHash)) return {};
  // Each request counts on the windows open when it asks.
  const counted = (limits: () => ReturnType<typeof infoPackageRequestLimits>) => async () => {
    try {
      return !(await countFixedWindow(store, limits()));
    } catch (error) {
      logEvent("warn", "info_package.gate_unavailable", { businessId: call.businessId, error });
      return false;
    }
  };
  return {
    infoPackages: {
      gate: counted(() => infoPackageRequestLimits(call, INFO_PACKAGE_SEND_LIMITS)),
      ...(call.links
        ? {
          linkGate: counted(() => infoPackageLinkLimits(call, INFO_PACKAGE_LINK_LIMITS)),
          // The chat window reads the call's links from the server (the admin's
          // /api/voice/live/session/links), so nothing goes to it from here.
          onLinkShared: () => undefined,
        }
        : {}),
    },
  };
}
