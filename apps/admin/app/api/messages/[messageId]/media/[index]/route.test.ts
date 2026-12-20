import { beforeEach, describe, expect, it, vi } from "vitest";

const businessId = "00000000-0000-4000-8000-000000000001";
const messageId = "00000000-0000-4000-8000-000000000002";
const messageSid = `MM${"b2".repeat(16)}`;
const mediaSid = `ME${"c3".repeat(16)}`;

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  fetchMedia: vi.fn(),
  configured: vi.fn(),
  report: vi.fn(),
  limit: vi.fn(),
  /** The business the signed-in member opened. */
  transaction: vi.fn(),
}));

vi.mock("@/lib/api-helpers", async (original) => ({
  ...await original<typeof import("@/lib/api-helpers")>(),
  withOperatorTransaction: async (request: Request, callback: (input: { session: unknown; businessId: string; tx: unknown }) => Promise<unknown>) => {
    mocks.transaction(new URL(request.url).searchParams.get("businessId"));
    return await callback({ session: { user: { id: "user_1" } }, businessId, tx: "tx" });
  },
}));
vi.mock("@/lib/error-reporting", () => ({ reportServerError: mocks.report }));
vi.mock("@/lib/fixed-window-limit", async (original) => ({ ...await original<typeof import("@/lib/fixed-window-limit")>(), enforceFixedWindow: mocks.limit }));
vi.mock("@/lib/twilio-provider", () => ({ getTwilioProvider: () => ({ fetchMessageMedia: mocks.fetchMedia }), twilioConfigured: mocks.configured }));
vi.mock("@lobbystack/domain", () => ({ loadTextMediaInTransaction: mocks.load }));

import { TwilioMediaTooLargeError } from "@lobbystack/providers";
import { TEXT_MEDIA_MAX_BYTES } from "@lobbystack/shared";

import { GET } from "./route";

// A picture or file a customer texted, as Messages shows it
// (docs/features/sms.md#see-the-pictures-people-text): Twilio serves it only
// with the account's credentials, so this route fetches it for a signed-in
// member of the business.

const picture = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const get = (index: string, id = messageId) => GET(new Request(`http://localhost/api/messages/${id}/media/${index}?businessId=${businessId}`), { params: Promise.resolve({ messageId: id, index }) });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.configured.mockReturnValue(true);
  mocks.limit.mockResolvedValue({ allowed: true });
  mocks.load.mockResolvedValue({ messageSid, mediaSid, contentType: "image/jpeg" });
  mocks.fetchMedia.mockResolvedValue({ body: picture, contentType: "image/jpeg" });
});

describe("GET /api/messages/{messageId}/media/{index}", () => {
  it("shows a picture to the business's team, fetched from Twilio by its SIDs, as a picture of its type that nothing else can use", async () => {
    const response = await get("1");

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(picture);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "image/jpeg",
      "content-disposition": "inline; filename=\"picture-2.jpg\"",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cross-origin-resource-policy": "same-origin",
    });
    expect(mocks.transaction).toHaveBeenCalledWith(businessId);
    expect(mocks.load).toHaveBeenCalledWith("tx", { businessId, messageId, index: 1 });
    expect(mocks.fetchMedia).toHaveBeenCalledWith({ messageSid, mediaSid, maxBytes: TEXT_MEDIA_MAX_BYTES });
  });

  it("offers any other file as a download, never as its own type", async () => {
    for (const [contentType, fileName] of [["video/mp4", "file-1.mp4"], ["text/vcard", "file-1.vcf"], ["text/html", "file-1"], ["image/svg+xml", "file-1"]] as const) {
      mocks.load.mockResolvedValueOnce({ messageSid, mediaSid, contentType });
      const response = await get("0");
      expect(response.headers.get("content-type"), contentType).toBe("application/octet-stream");
      expect(response.headers.get("content-disposition"), contentType).toBe(`attachment; filename="${fileName}"`);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });

  it("answers 404 for a place that can't hold a file or an id that can't be a message, before reading anything", async () => {
    for (const [index, id] of [["10", messageId], ["-1", messageId], ["1.5", messageId], ["one", messageId], ["01", messageId], ["0", "message-1"]] as const) {
      expect((await get(index, id)).status, `${id} ${index}`).toBe(404);
    }
    expect(mocks.load).not.toHaveBeenCalled();
  });

  it("answers 404 for a file the business doesn't have, or whose text's content expired", async () => {
    mocks.load.mockResolvedValue(null);
    const response = await get("0");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "File not found.", code: "not_found" });
    expect(mocks.fetchMedia).not.toHaveBeenCalled();
  });

  it("says when Twilio no longer has the file, and when it's too large to show", async () => {
    mocks.fetchMedia.mockResolvedValueOnce(null);
    const gone = await get("0");
    expect(gone.status).toBe(410);
    expect(await gone.json()).toEqual({ error: "Twilio no longer has this file.", code: "media_gone" });
    mocks.fetchMedia.mockRejectedValueOnce(new TwilioMediaTooLargeError(TEXT_MEDIA_MAX_BYTES));
    const large = await get("0");
    expect(large.status).toBe(413);
    expect(await large.json()).toMatchObject({ code: "media_too_large" });
  });

  it("counts each fetch from Twilio against the person's and the business's hourly limits, and stops at either", async () => {
    await get("0");
    expect(mocks.limit).toHaveBeenCalledWith([
      expect.objectContaining({ key: expect.stringContaining("user_1"), limit: 600, windowSeconds: 3600, reason: "rate_limit_user_hour" }),
      expect.objectContaining({ key: expect.stringContaining(businessId), limit: 3000, windowSeconds: 3600, reason: "rate_limit_business_hour" }),
    ]);

    mocks.limit.mockResolvedValueOnce({ allowed: false, status: 429, reason: "rate_limit_user_hour" });
    const limited = await get("0");
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({ code: "rate_limit_user_hour" });
    expect(mocks.fetchMedia).toHaveBeenCalledTimes(1);

    // A file the business doesn't have counts nothing.
    mocks.limit.mockClear();
    mocks.load.mockResolvedValueOnce(null);
    await get("0");
    expect(mocks.limit).not.toHaveBeenCalled();
  });

  it("answers 503 where Twilio isn't set up, and 502 with an error ID when Twilio fails", async () => {
    mocks.configured.mockReturnValueOnce(false);
    const unset = await get("0");
    expect(unset.status).toBe(503);
    expect(await unset.json()).toMatchObject({ code: "twilio_unavailable" });
    expect(mocks.fetchMedia).not.toHaveBeenCalled();

    const failure = new Error("Twilio answered 500 for a text's media file.");
    mocks.fetchMedia.mockRejectedValueOnce(failure);
    const failed = await get("0");
    expect(failed.status).toBe(502);
    const body = await failed.json() as { error: string; errorId: string };
    expect(body).toEqual({ error: "Request failed.", errorId: expect.any(String) });
  });
});
