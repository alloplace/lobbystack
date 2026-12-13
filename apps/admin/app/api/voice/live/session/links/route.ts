import { NextResponse } from "next/server";

import { listCallInfoPackageLinks } from "@lobbystack/domain";
import { infoPackagesEnabled } from "@lobbystack/shared";
import { asApiResponse, readJson } from "@/lib/api-helpers";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { requireLivePrototype } from "@/lib/live-prototype";
import { readCallLinksToken } from "@/lib/live-web-call";
import { appOrigin } from "@/lib/public-api/http";
import { packageLinkUrl } from "@/lib/widget-package-links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * The package download links a website call showed, for the chat window
 * that started it, which shows them as cards under the call's captions
 * (docs/features/info-packages.md#show-a-link-during-a-website-call). The
 * caller must present the links token from the start response, which names
 * the call. The window asks while the call is live and once after it ends;
 * the domain lists a call's links until 10 minutes after its end. A link goes
 * to this deployment's own download page, as a chat's does.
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
    if (!infoPackagesEnabled()) return NextResponse.json({ links: [] }, { headers: NO_STORE });
    const links = await listCallInfoPackageLinks(createWorkerDomainContext(), call);
    const origin = appOrigin(request);
    return NextResponse.json({ links: links.map((link) => ({ packageName: link.packageName, url: packageLinkUrl(origin, link.token) })) }, { headers: NO_STORE });
  } catch (error) {
    return asApiResponse(error);
  }
}
