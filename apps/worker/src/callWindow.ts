import type { AgentToolContext } from "@lobbystack/agent-core";
import { addCallWebAddress, type FixedWindowStore } from "@lobbystack/jobs";
import { logEvent } from "@lobbystack/telemetry/node";

import { websiteCallInfoPackages, type PackageGateCall } from "./infoPackageGate";

/**
 * What the receptionist behind a website call may put on the caller's
 * screen: its info packages, under the package gate (infoPackageGate.ts),
 * and, on a call from the website chat's call button whose window reads them
 * (`webLinks`), a web address the business gave, in the chat window under
 * the call's captions
 * (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat).
 * The address goes to Redis under the call, where the admin's
 * /api/voice/live/session/links reads it for the window. Redis failing says
 * it can't be shown, so the receptionist gives the site's name instead.
 */
export function websiteCallWindow(store: FixedWindowStore | undefined, call: PackageGateCall & { callId: string; webLinks?: boolean }): Pick<AgentToolContext, "infoPackages" | "webAddresses"> {
  const packages = websiteCallInfoPackages(store, call);
  if (!store || !call.webLinks || call.channel !== "web_voice") return packages;
  return {
    ...packages,
    webAddresses: {
      show: async (address) => {
        try {
          await addCallWebAddress(store, call.callId, address);
          return true;
        } catch (error) {
          logEvent("warn", "live.web_address_unsaved", { businessId: call.businessId, callId: call.callId, error });
          return false;
        }
      },
    },
  };
}
