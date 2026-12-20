import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const numberResource = { remove: vi.fn(), update: vi.fn(), fetch: vi.fn() };
  const incomingPhoneNumbers = Object.assign(vi.fn(() => numberResource), { create: vi.fn(), list: vi.fn() });
  const localList = vi.fn();
  const tollFreeList = vi.fn();
  const verificationCreate = vi.fn();
  const client = {
    incomingPhoneNumbers,
    availablePhoneNumbers: vi.fn(() => ({ local: { list: localList }, tollFree: { list: tollFreeList } })),
    verify: { v2: { services: vi.fn(() => ({ verifications: { create: verificationCreate } })) } },
    messages: Object.assign(vi.fn(), { create: vi.fn() }),
    calls: vi.fn(),
  };
  return { client, incomingPhoneNumbers, numberResource, localList, tollFreeList, verificationCreate };
});

vi.mock("twilio", () => ({ default: vi.fn(() => mocks.client) }));

import { getTwilioProviderErrorCode, TwilioMediaTooLargeError, TwilioProvider } from "./twilioProvider";
import twilio from "twilio";

describe("TwilioProvider phone provisioning", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllEnvs());

  it("blocks unapproved sends and inventory mutations during certification", async () => {
    vi.stubEnv("LOBBYSTACK_CERTIFICATION_MODE", "true");
    vi.stubEnv("LOBBYSTACK_CERTIFICATION_PHONES", "+14165550123");
    const client = provider();
    await expect(client.sendSms({ to: "+14165550999", from: "+14165550100", body: "fixture" })).rejects.toThrow("CERTIFICATION_RECIPIENT_BLOCKED");
    await expect(client.verifyPhone({ to: "+14165550999", serviceSid: "fixture" })).rejects.toThrow("CERTIFICATION_RECIPIENT_BLOCKED");
    await expect(client.releasePhoneNumber({ providerPhoneId: "fixture" })).rejects.toThrow("CERTIFICATION_OPERATION_BLOCKED");
    await expect(client.addNumberToSipTrunk({ trunkSid: "fixture", providerPhoneId: "fixture" })).rejects.toThrow("CERTIFICATION_OPERATION_BLOCKED");
    expect(mocks.client.messages.create).not.toHaveBeenCalled();
    expect(mocks.verificationCreate).not.toHaveBeenCalled();
    expect(mocks.incomingPhoneNumbers).not.toHaveBeenCalled();
  });

  it("authenticates a restricted REST key with the owning account", () => {
    new TwilioProvider({ accountSid: "ACowner", apiKeySid: "SKrestricted", apiKeySecret: "restricted-secret" });
    expect(twilio).toHaveBeenCalledWith("SKrestricted", "restricted-secret", { accountSid: "ACowner" });
  });

  it("requests voice-and-SMS inventory and normalizes Twilio's uppercase capability keys", async () => {
    mocks.localList.mockResolvedValue([{ phoneNumber: "+14165550100", locality: "Toronto", region: "ON", capabilities: { SMS: true, voice: true } }, { phoneNumber: "+14165550101", capabilities: { SMS: false, voice: true } }]);
    const result = await provider().listAvailablePhoneNumbers({ countryCode: "ca", kind: "local", areaCode: "416", limit: 50 });
    expect(mocks.localList).toHaveBeenCalledWith(expect.objectContaining({ areaCode: 416, smsEnabled: true, voiceEnabled: true, limit: 20 }));
    expect(result).toEqual([{ phoneE164: "+14165550100", locality: "Toronto", region: "ON", countryCode: "CA", capabilities: { sms: true, voice: true } }]);
  });

  it("purchases and can reconcile an already-owned number", async () => {
    mocks.incomingPhoneNumbers.create.mockResolvedValue({ sid: "PN123", phoneNumber: "+14165550100", smsUrl: "https://app.test/sms", voiceUrl: "https://app.test/voice" });
    mocks.incomingPhoneNumbers.list.mockResolvedValue([{ sid: "PN123", phoneNumber: "+14165550100", friendlyName: "LobbyStack" }]);
    const twilio = provider();
    expect(await twilio.purchasePhoneNumber({ e164: "+14165550100", friendlyName: "LobbyStack", smsUrl: "https://app.test/sms", statusCallbackUrl: "https://app.test/status" })).toEqual({ providerPhoneId: "PN123", e164: "+14165550100", smsUrl: "https://app.test/sms" });
    // A text whose first request fails gets one more try at the same webhook.
    expect(mocks.incomingPhoneNumbers.create).toHaveBeenCalledWith(expect.objectContaining({ smsUrl: "https://app.test/sms", smsMethod: "POST", smsFallbackUrl: "https://app.test/sms", smsFallbackMethod: "POST" }));
    expect(await twilio.findOwnedPhoneNumber({ e164: "+14165550100" })).toEqual({ providerPhoneId: "PN123", e164: "+14165550100", friendlyName: "LobbyStack" });
  });

  it("starts Verify and returns the durable verification SID", async () => {
    mocks.verificationCreate.mockResolvedValue({ sid: "VE123", status: "pending" });
    expect(await provider().verifyPhone({ to: "+14165550100", serviceSid: "VA123" })).toEqual({ verificationSid: "VE123", status: "pending" });
    expect(mocks.verificationCreate).toHaveBeenCalledWith({ to: "+14165550100", channel: "sms" });
  });

  it("removes emergency configuration before retrying release", async () => {
    mocks.numberResource.remove.mockRejectedValueOnce(new Error("Remove the emergency address before release.")).mockResolvedValueOnce(undefined);
    mocks.numberResource.fetch.mockResolvedValue({ emergencyStatus: "Inactive", emergencyAddressSid: null, emergencyAddressStatus: "unregistered" });
    await provider().releasePhoneNumber({ providerPhoneId: "PN123" });
    expect(mocks.numberResource.update).toHaveBeenNthCalledWith(1, { emergencyStatus: "Inactive" });
    expect(mocks.numberResource.update).toHaveBeenNthCalledWith(2, { emergencyAddressSid: "" });
    expect(mocks.numberResource.remove).toHaveBeenCalledTimes(2);
  });

  it("preserves actionable purchase error codes", () => {
    expect(getTwilioProviderErrorCode({ code: 21422 })).toBe(21422);
    expect(getTwilioProviderErrorCode({ code: 21404 })).toBe(21404);
    expect(getTwilioProviderErrorCode({ code: 500 })).toBeUndefined();
  });
});

// The pictures and files texts come with (docs/features/sms.md#see-the-pictures-people-text):
// Twilio serves each only with the account's credentials, and deletes its copy on request.
describe("TwilioProvider text media", () => {
  const hex = (seed: string) => seed.repeat(32).slice(0, 32);
  const messageSid = `MM${hex("b2")}`;
  const mediaSid = `ME${hex("c3")}`;
  const mediaUrl = `https://api.twilio.com/2010-04-01/Accounts/AC_test/Messages/${messageSid}/Media/${mediaSid}`;
  const fetchMock = vi.fn<typeof fetch>();
  const picture = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("fetches a text's media file from Twilio's address for it, with the account's credentials, following its redirect", async () => {
    fetchMock.mockResolvedValue(new Response(picture, { status: 200, headers: { "content-type": "image/jpeg", "content-length": String(picture.byteLength) } }));
    expect(await provider().fetchMessageMedia({ messageSid, mediaSid, maxBytes: 1_000 })).toEqual({ body: picture, contentType: "image/jpeg" });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(mediaUrl, expect.objectContaining({ redirect: "follow", headers: { authorization: `Basic ${Buffer.from("AC_test:secret").toString("base64")}` }, signal: expect.any(AbortSignal) }));
  });

  it("signs in with a restricted REST key where the provider has one", async () => {
    fetchMock.mockResolvedValue(new Response(picture, { status: 200, headers: { "content-type": "image/png" } }));
    await new TwilioProvider({ accountSid: "ACowner", apiKeySid: "SKrestricted", apiKeySecret: "restricted-secret" }).fetchMessageMedia({ messageSid, mediaSid, maxBytes: 1_000 });
    expect(fetchMock).toHaveBeenCalledWith(mediaUrl.replace("AC_test", "ACowner"), expect.objectContaining({ headers: { authorization: `Basic ${Buffer.from("SKrestricted:restricted-secret").toString("base64")}` } }));
  });

  it("has nothing when Twilio no longer has the file, and fails on any other refusal", async () => {
    fetchMock.mockResolvedValueOnce(new Response("gone", { status: 404 }));
    expect(await provider().fetchMessageMedia({ messageSid, mediaSid, maxBytes: 1_000 })).toBeNull();
    fetchMock.mockResolvedValueOnce(new Response("unauthorized", { status: 401 }));
    await expect(provider().fetchMessageMedia({ messageSid, mediaSid, maxBytes: 1_000 })).rejects.toThrow("Twilio answered 401");
  });

  it("refuses a file past the size it may be, whether Twilio says its length or not", async () => {
    fetchMock.mockResolvedValueOnce(new Response(picture, { status: 200, headers: { "content-length": "5000" } }));
    await expect(provider().fetchMessageMedia({ messageSid, mediaSid, maxBytes: 1_000 })).rejects.toBeInstanceOf(TwilioMediaTooLargeError);
    const stream = new ReadableStream<Uint8Array>({ start(controller) { for (let chunk = 0; chunk < 3; chunk++) controller.enqueue(new Uint8Array(600)); controller.close(); } });
    fetchMock.mockResolvedValueOnce(new Response(stream, { status: 200 }));
    await expect(provider().fetchMessageMedia({ messageSid, mediaSid, maxBytes: 1_000 })).rejects.toBeInstanceOf(TwilioMediaTooLargeError);
  });

  it("never asks Twilio for anything but a text's media file", async () => {
    for (const sids of [{ messageSid: "MM../../Calls", mediaSid }, { messageSid, mediaSid: `ME${hex("c3")}/../x` }, { messageSid: `CA${hex("b2")}`, mediaSid }]) {
      await expect(provider().fetchMessageMedia({ ...sids, maxBytes: 1_000 })).rejects.toThrow("Not a Twilio media file");
      await expect(provider().deleteMessageMedia(sids)).rejects.toThrow("Not a Twilio media file");
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.client.messages).not.toHaveBeenCalled();
  });

  it("deletes Twilio's copy of a media file, counting one Twilio no longer has as deleted", async () => {
    const remove = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(Object.assign(new Error("The requested resource was not found"), { status: 404 })).mockRejectedValueOnce(Object.assign(new Error("Too many requests"), { status: 429 }));
    const media = vi.fn(() => ({ remove }));
    mocks.client.messages.mockReturnValue({ media });
    await provider().deleteMessageMedia({ messageSid, mediaSid });
    expect(mocks.client.messages).toHaveBeenCalledWith(messageSid);
    expect(media).toHaveBeenCalledWith(mediaSid);
    await provider().deleteMessageMedia({ messageSid, mediaSid });
    await expect(provider().deleteMessageMedia({ messageSid, mediaSid })).rejects.toThrow("Too many requests");
    expect(remove).toHaveBeenCalledTimes(3);
  });

  it("deletes nothing during certification", async () => {
    vi.stubEnv("LOBBYSTACK_CERTIFICATION_MODE", "true");
    await expect(provider().deleteMessageMedia({ messageSid, mediaSid })).rejects.toThrow("CERTIFICATION_OPERATION_BLOCKED");
    expect(mocks.client.messages).not.toHaveBeenCalled();
  });
});

function provider(): TwilioProvider {
  return new TwilioProvider({ accountSid: "AC_test", authToken: "secret" });
}
