import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.hoisted(() => vi.fn());

vi.mock("@/lib/live-prototype", () => ({ requireLivePrototype: vi.fn(), sendTypedTextToCall: send }));

import { callLinksToken, callTypingToken } from "@/lib/live-web-call";
import { POST } from "./route";

function type(body: unknown) {
  return POST(new Request("https://internal.example/api/voice/live/session/text", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("INTERNAL_SERVICE_SECRET", "test-secret");
  send.mockResolvedValue("told");
});
afterEach(() => { vi.unstubAllEnvs(); });

// docs/features/website-widget.md#type-into-a-call-from-the-chat
describe("POST /api/voice/live/session/text", () => {
  it("hands what the caller typed to the call its typing token names", async () => {
    const response = await type({ token: callTypingToken("rtc_1"), text: "  jane@example.com\n" });
    expect(response.status).toBe(202);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(send).toHaveBeenCalledWith({ sessionId: "rtc_1", text: "jane@example.com" });
  });

  it("refuses a body without a token or text the chat's box would take", async () => {
    const token = callTypingToken("rtc_1");
    for (const body of [{}, { token }, { token, text: "   " }, { token, text: 42 }, { token, text: "x".repeat(1_001) }, { token: 42, text: "hi" }, { token: "x".repeat(513), text: "hi" }]) {
      const response = await type(body);
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ code: "invalid_request" });
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a token this deployment didn't sign, and a call's links token", async () => {
    for (const token of [`${callTypingToken("rtc_1")}x`, callTypingToken("rtc_1").replace("rtc_1", "rtc_2"), callLinksToken({ businessId: "00000000-0000-4000-8000-000000000001", callId: "00000000-0000-4000-8000-000000000002" })]) {
      const response = await type({ token, text: "hi" });
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({ code: "forbidden" });
    }
    expect(send).not.toHaveBeenCalled();
  });

  it("says when the call has ended or doesn't take typed text", async () => {
    for (const outcome of ["not_live", "not_taken"]) {
      send.mockResolvedValueOnce(outcome);
      const response = await type({ token: callTypingToken("rtc_1"), text: "hi" });
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toMatchObject({ code: "call_not_live" });
    }
  });

  it("says when the call has taken all the typed text it takes", async () => {
    send.mockResolvedValueOnce("too_many");
    const response = await type({ token: callTypingToken("rtc_1"), text: "hi" });
    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toMatchObject({ code: "call_typing_limit" });
  });

  it("answers 500 with an error ID when the worker can't be asked", async () => {
    send.mockRejectedValueOnce(new TypeError("fetch failed"));
    const response = await type({ token: callTypingToken("rtc_1"), text: "hi" });
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({ errorId: expect.any(String) });
  });
});
