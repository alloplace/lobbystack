import { NextResponse } from "next/server";

import { listCallInfoPackageLinks } from "@lobbystack/domain";
import { infoPackagesEnabled } from "@lobbystack/shared";
import { asApiResponse, readJson } from "@/lib/api-helpers";
import { readCallWebAddresses } from "@/lib/call-web-addresses";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { requireLivePrototype } from "@/lib/live-prototype";
import { readCallLinksToken } from "@/lib/live-web-call";
import { appOrigin } from "@/lib/public-api/http";
import { packageLinkUrl } from "@/lib/widget-package-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * What a call from the website chat showed in the chat window that started
 * it, for the window to show under the call's captions: the package download
 * links, as cards (docs/features/info-packages.md#show-a-link-during-a-website-call),
 * and the web addresses the business gave, as links
 * (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat).
 * The caller must present the links token from the start response, which
 * names the call. The window asks while the call is live and once after it
 * ends; the domain lists a call's package links until 10 minutes after its
 * end, and Redis keeps its addresses for two hours. A package link goes to
 * this deployment's own download page, as a chat's does. The addresses are
 * left out when Redis doesn't answer, so the window keeps those it shows.
 */
export async function POST(request: Request) {
  try {
    requireLivePrototype();
    const body = await readJson(request);
    const value = body && typeof body === "object" ? (body as Record<string, unknown>).token : undefined;
    const token = typeof value === "string" && value.length > 0 && value.length <= 256 ? value : undefined;
    if (!token) return NextResponse.json({ code: "invalid_request", error: "A token is required." }, { status: 400, headers: NO_STORE });
    const call = readCallLinksToken(token);
    if (!call) return NextResponse.json({ code: "forbidden", error: "That call's links can't be read from here." }, { status: 403, headers: NO_STORE });
    const [links, addresses] = await Promise.all([
      infoPackagesEnabled() ? listCallInfoPackageLinks(createWorkerDomainContext(), call) : [],
      readCallWebAddresses(call.callId),
    ]);
    const origin = appOrigin(request);
    return NextResponse.json({ links: links.map((link) => ({ packageName: link.packageName, url: packageLinkUrl(origin, link.token) })), ...(addresses ? { addresses } : {}) }, { headers: NO_STORE });
  } catch (error) {
    return asApiResponse(error);
  }
}
