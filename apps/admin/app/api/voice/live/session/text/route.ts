import { NextResponse } from "next/server";

import { typedCallText } from "@lobbystack/shared";
import { asApiResponse, readJson } from "@/lib/api-helpers";
import { requireLivePrototype, sendTypedTextToCall } from "@/lib/live-prototype";
import { readCallTypingToken } from "@/lib/live-web-call";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Text the caller typed in the website chat's window during a call from it,
 * for the call's receptionist, who answers aloud
 * (docs/features/website-widget.md#type-into-a-call-from-the-chat). The window must
 * present the typing token from the call's start response, which names the
 * session; the copy of the worker holding it tells GPT-Live. Without this the
 * box would post to the chat's own receptionist, which the call never hears.
 */
export async function POST(request: Request) {
  try {
    requireLivePrototype();
    const body = await readJson(request);
    const values = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const token = typeof values.token === "string" && values.token.length > 0 && values.token.length <= 512 ? values.token : undefined;
    const text = typedCallText(values.text);
    if (!token || !text) return NextResponse.json({ code: "invalid_request", error: "A token and text, as the chat's box takes it, are required." }, { status: 400, headers: NO_STORE });
    const sessionId = readCallTypingToken(token);
    if (!sessionId) return NextResponse.json({ code: "forbidden", error: "That call can't be typed into from here." }, { status: 403, headers: NO_STORE });
    const outcome = await sendTypedTextToCall({ sessionId, text });
    if (outcome === "told") return NextResponse.json({ ok: true }, { status: 202, headers: NO_STORE });
    if (outcome === "too_many") return NextResponse.json({ code: "call_typing_limit", error: "The call has taken all the typed text it takes." }, { status: 429, headers: NO_STORE });
    return NextResponse.json({ code: "call_not_live", error: "The call has ended." }, { status: 409, headers: NO_STORE });
  } catch (error) {
    return asApiResponse(error);
  }
}
