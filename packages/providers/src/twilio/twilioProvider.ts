import twilio from "twilio";

import { assertCertificationRecipient, assertCertificationOperationAllowed } from "@lobbystack/shared";

export type TwilioProviderConfig = {
  accountSid: string;
} & ({ authToken: string; apiKeySid?: never; apiKeySecret?: never } | { authToken?: never; apiKeySid: string; apiKeySecret: string });

export type TwilioMessagePricing = {
  providerUpdatedAt?: string;
  providerPrice?: number;
  providerPriceUnit?: string;
  providerCostUsd?: number;
  providerNumSegments?: number;
};

export type TwilioCallPricing = {
  providerUpdatedAt?: string;
  providerPrice?: number;
  providerPriceUnit?: string;
  providerCostUsd?: number;
};

export type AvailablePhoneNumber = {
  phoneE164: string;
  locality?: string;
  region?: string;
  countryCode: string;
  capabilities: { sms: boolean; voice: boolean };
};

export type TwilioProviderErrorCode = 21404 | 21422;

export function getTwilioProviderErrorCode(error: unknown): TwilioProviderErrorCode | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  const code = Number((error as { code?: unknown }).code);
  return code === 21404 || code === 21422 ? code : undefined;
}

function isEmergencyAddressReleaseError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return message.includes("emergency address") && (message.includes("remove") || message.includes("delete") || message.includes("release"));
}

function finiteNumber(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined || value.trim() === "") return undefined;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizedUnit(value: string | null | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized ? normalized : undefined;
}

// A text's SID and its media file's, the only parts of a media address taken from a message.
const MESSAGE_SID = /^(?:MM|SM)[0-9a-f]{32}$/;
const MEDIA_SID = /^ME[0-9a-f]{32}$/;
/** How long fetching one of a text's media files may take, its redirect included. */
const MEDIA_FETCH_TIMEOUT_MS = 15_000;

function assertTextMedia(input: { messageSid: string; mediaSid: string }): void {
  if (!MESSAGE_SID.test(input.messageSid) || !MEDIA_SID.test(input.mediaSid)) throw new Error("Not a Twilio media file.");
}

/** A text's media file is bigger than the caller takes. */
export class TwilioMediaTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super(`The media file is larger than ${maxBytes} bytes.`);
    this.name = "TwilioMediaTooLargeError";
  }
}

/** Reads a response's body up to maxBytes, refusing one past it before reading all of it. */
async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? Number.NaN);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw new TwilioMediaTooLargeError(maxBytes);
  }
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel();
      throw new TwilioMediaTooLargeError(maxBytes);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export class TwilioProvider {
  private readonly client: ReturnType<typeof twilio>;
  private readonly accountSid: string;
  /** The account's credentials as Basic authentication, which Twilio asks for to serve a text's media file. */
  private readonly mediaAuthorization: string;

  constructor(config: TwilioProviderConfig) {
    this.client = config.apiKeySid
      ? twilio(config.apiKeySid, config.apiKeySecret, { accountSid: config.accountSid })
      : twilio(config.accountSid, config.authToken);
    this.accountSid = config.accountSid;
    const credentials = config.apiKeySid ? `${config.apiKeySid}:${config.apiKeySecret}` : `${config.accountSid}:${config.authToken}`;
    this.mediaAuthorization = `Basic ${Buffer.from(credentials).toString("base64")}`;
  }

  /**
   * One picture or file a text came with (docs/features/sms.md#see-the-pictures-people-text).
   * Twilio serves it only with the account's credentials, at its own address
   * built from the two SIDs, which redirects to where the file is kept; fetch
   * leaves the credentials off that cross-origin redirect. Null when Twilio
   * no longer has the file; one past maxBytes is refused.
   */
  async fetchMessageMedia(input: { messageSid: string; mediaSid: string; maxBytes: number }): Promise<{ body: Uint8Array; contentType: string | null } | null> {
    assertTextMedia(input);
    const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${this.accountSid}/Messages/${input.messageSid}/Media/${input.mediaSid}`, {
      headers: { authorization: this.mediaAuthorization },
      redirect: "follow",
      signal: AbortSignal.timeout(MEDIA_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404) return null;
      throw new Error(`Twilio answered ${response.status} for a text's media file.`);
    }
    return { body: await readCapped(response, input.maxBytes), contentType: response.headers.get("content-type") };
  }

  /** Deletes Twilio's copy of a text's picture or file. One Twilio no longer has counts as deleted. */
  async deleteMessageMedia(input: { messageSid: string; mediaSid: string }): Promise<void> {
    assertCertificationOperationAllowed();
    assertTextMedia(input);
    try {
      await this.client.messages(input.messageSid).media(input.mediaSid).remove();
    } catch (error) {
      if ((error as { status?: unknown } | null)?.status === 404) return;
      throw error;
    }
  }

  async sendSms(input: { to: string; from: string; body: string; statusCallback?: string }): Promise<{ providerMessageId: string }> {
    assertCertificationRecipient("phone", input.to);
    const message = await this.client.messages.create({ to: input.to, from: input.from, body: input.body, ...(input.statusCallback ? { statusCallback: input.statusCallback } : {}) });
    return { providerMessageId: message.sid };
  }

  async getMessagePricing(input: { providerMessageId: string }): Promise<TwilioMessagePricing> {
    const message = await this.client.messages(input.providerMessageId).fetch();
    const providerPrice = finiteNumber(message.price);
    const providerPriceUnit = normalizedUnit(message.priceUnit);
    const providerNumSegments = finiteNumber(message.numSegments);
    return {
      ...(message.dateUpdated ? { providerUpdatedAt: message.dateUpdated.toISOString() } : {}),
      ...(providerPrice !== undefined ? { providerPrice } : {}),
      ...(providerPriceUnit !== undefined ? { providerPriceUnit } : {}),
      ...(providerPrice !== undefined && providerPriceUnit === "usd" ? { providerCostUsd: Math.abs(providerPrice) } : {}),
      ...(providerNumSegments !== undefined ? { providerNumSegments: Math.max(0, Math.trunc(providerNumSegments)) } : {}),
    };
  }

  /**
   * Finds the Twilio call behind a call that reached GPT-Live over the SIP
   * trunk. Twilio records that leg as `trunking-originating`, addressed to the
   * OpenAI SIP URI rather than the dialled number, so match the caller, the
   * trunk, and the start time closest to `near`.
   */
  async findTrunkCall(input: { trunkSid: string; from?: string; near: Date; windowMs?: number }): Promise<string | undefined> {
    const windowMs = input.windowMs ?? 2 * 60_000;
    const after = new Date(input.near.getTime() - windowMs);
    const before = new Date(input.near.getTime() + windowMs);
    const calls = await this.client.calls.list({ ...(input.from ? { from: input.from } : {}), startTimeAfter: after, startTimeBefore: before, limit: 50 });
    let best: { sid: string; distance: number } | undefined;
    for (const call of calls) {
      if (!call.startTime || call.direction !== "trunking-originating" || call.trunkSid !== input.trunkSid) continue;
      const distance = Math.abs(call.startTime.getTime() - input.near.getTime());
      if (distance > windowMs) continue;
      if (!best || distance < best.distance) best = { sid: call.sid, distance };
    }
    return best?.sid;
  }

  async getCallPricing(input: { providerCallId: string }): Promise<TwilioCallPricing> {
    const call = await this.client.calls(input.providerCallId).fetch();
    const providerPrice = finiteNumber(call.price);
    const providerPriceUnit = normalizedUnit(call.priceUnit);
    return {
      ...(call.dateUpdated ? { providerUpdatedAt: call.dateUpdated.toISOString() } : {}),
      ...(providerPrice !== undefined ? { providerPrice } : {}),
      ...(providerPriceUnit !== undefined ? { providerPriceUnit } : {}),
      ...(providerPrice !== undefined && providerPriceUnit === "usd" ? { providerCostUsd: Math.abs(providerPrice) } : {}),
    };
  }

  async releasePhoneNumber(input: { providerPhoneId: string }): Promise<void> {
    assertCertificationOperationAllowed();
    const number = this.client.incomingPhoneNumbers(input.providerPhoneId);
    try {
      await number.remove();
      return;
    } catch (error) {
      if (!isEmergencyAddressReleaseError(error)) throw error;
    }
    await number.update({ emergencyStatus: "Inactive" });
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const current = await number.fetch();
      if (current.emergencyStatus !== "Active" && current.emergencyAddressStatus !== "pending-unregistration") break;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await number.update({ emergencyAddressSid: "" });
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const current = await number.fetch();
      if (!current.emergencyAddressSid || current.emergencyAddressStatus === "unregistered") break;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await number.remove();
  }

  async verifyPhone(input: { to: string; serviceSid: string }): Promise<{ verificationSid: string; status: string }> {
    assertCertificationRecipient("phone", input.to);
    const verification = await this.client.verify.v2.services(input.serviceSid).verifications.create({ to: input.to, channel: "sms" });
    return { verificationSid: verification.sid, status: verification.status };
  }

  async listAvailablePhoneNumbers(input: { countryCode: string; kind: "local" | "toll_free"; areaCode?: string; city?: string; regionCode?: string; postalCode?: string; limit: number }): Promise<AvailablePhoneNumber[]> {
    const collection = this.client.availablePhoneNumbers(input.countryCode);
    const filters = { smsEnabled: true, voiceEnabled: true, limit: Math.max(1, Math.min(20, Math.trunc(input.limit))), ...(input.areaCode && /^\d+$/.test(input.areaCode) ? { areaCode: Number(input.areaCode) } : {}), ...(input.city ? { inLocality: input.city } : {}), ...(input.regionCode ? { inRegion: input.regionCode } : {}), ...(input.postalCode ? { inPostalCode: input.postalCode } : {}) };
    const numbers = input.kind === "toll_free" ? await collection.tollFree.list(filters) : await collection.local.list(filters);
    // Twilio returns capability keys as "SMS"/"MMS"/"voice", while its TypeScript
    // types use lowercase. Read both so real inventory is not filtered out.
    return numbers
      .map((number) => {
        const capabilities = (number.capabilities ?? {}) as Record<string, boolean | undefined>;
        const sms = Boolean(capabilities.sms ?? capabilities.SMS);
        const voice = Boolean(capabilities.voice ?? capabilities.VOICE);
        return { phoneE164: number.phoneNumber, ...(number.locality ? { locality: number.locality } : {}), ...(number.region ? { region: number.region } : {}), countryCode: input.countryCode.toUpperCase(), capabilities: { sms, voice } };
      })
      .filter((number) => number.capabilities.sms && number.capabilities.voice);
  }

  /**
   * Buys a number that posts its texts to smsUrl. Twilio retries an incoming
   * text's webhook only when it can't connect, so the same URL is also its
   * fallback: a request that fails or times out gets one more try, and the
   * text is still stored once, since its message SID is saved only once.
   */
  async purchasePhoneNumber(input: { e164: string; friendlyName: string; smsUrl: string; statusCallbackUrl: string }): Promise<{ providerPhoneId: string; e164: string; smsUrl?: string }> {
    assertCertificationOperationAllowed();
    const number = await this.client.incomingPhoneNumbers.create({ phoneNumber: input.e164, friendlyName: input.friendlyName, smsUrl: input.smsUrl, smsMethod: "POST", smsFallbackUrl: input.smsUrl, smsFallbackMethod: "POST", statusCallback: input.statusCallbackUrl, statusCallbackMethod: "POST" });
    return { providerPhoneId: number.sid, e164: number.phoneNumber, ...(number.smsUrl ? { smsUrl: number.smsUrl } : {}) };
  }

  async findOwnedPhoneNumber(input: { e164: string }): Promise<{ providerPhoneId: string; e164: string; friendlyName?: string } | null> {
    const number = (await this.client.incomingPhoneNumbers.list({ phoneNumber: input.e164, limit: 1 }))[0];
    return number ? { providerPhoneId: number.sid, e164: number.phoneNumber, ...(number.friendlyName ? { friendlyName: number.friendlyName } : {}) } : null;
  }

  /** Routes the number's calls through an Elastic SIP trunk (to GPT-Live) instead of its voice URL. */
  async addNumberToSipTrunk(input: { trunkSid: string; providerPhoneId: string }): Promise<void> {
    assertCertificationOperationAllowed();
    const number = await this.client.incomingPhoneNumbers(input.providerPhoneId).fetch();
    if (number.trunkSid === input.trunkSid) return;
    await this.client.trunking.v1.trunks(input.trunkSid).phoneNumbers.create({ phoneNumberSid: input.providerPhoneId });
  }
}
