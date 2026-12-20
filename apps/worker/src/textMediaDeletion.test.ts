import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import type { JobEnvelope } from "@lobbystack/contracts";
import { reportWarning } from "@lobbystack/telemetry/node";

vi.mock("@lobbystack/telemetry/node", async (importOriginal) => ({ ...await importOriginal<typeof import("@lobbystack/telemetry/node")>(), reportWarning: vi.fn() }));

import { handleJob } from "./handlers";

// Deleting Twilio's copy of a text's pictures and files once the text's
// content expires (docs/features/sms.md#see-the-pictures-people-text): the
// retention sweep queues sms.deleteMedia with the SIDs it read before it
// blanked the text, so the job is the only place they still are.

const domain = { db: {} as never };
const hex = () => randomUUID().replace(/-/g, "");
const messageSid = `MM${hex()}`;
const photo = `ME${hex()}`;
const clip = `ME${hex()}`;

function deletion(payload: Record<string, unknown>, businessId: string | null = randomUUID()): JobEnvelope {
  return { jobId: randomUUID(), type: "sms.deleteMedia", queue: "maintenance", businessId, payload, trace: {}, idempotencyKey: `test:${randomUUID()}`, scheduled: false };
}

type DeleteMedia = (input: { messageSid: string; mediaSid: string }) => Promise<void>;
const twilio = (deleteMessageMedia: Mock<DeleteMedia> = vi.fn<DeleteMedia>(async () => undefined)) => ({ sendSms: vi.fn(), deleteMessageMedia });

afterEach(() => { vi.clearAllMocks(); });

describe("sms.deleteMedia", () => {
  it("deletes Twilio's copy of each of the text's files", async () => {
    const provider = twilio();
    expect(await handleJob(deletion({ messageSid, mediaSids: [photo, clip] }), { domain, twilio: provider })).toEqual({ status: "completed", entityId: messageSid });
    expect(provider.deleteMessageMedia.mock.calls).toEqual([[{ messageSid, mediaSid: photo }], [{ messageSid, mediaSid: clip }]]);
  });

  it("skips a job that names no text or no files of one", async () => {
    const provider = twilio();
    for (const payload of [{ mediaSids: [photo] }, { messageSid, mediaSids: [] }, { messageSid, mediaSids: "ME" }, { messageSid: 42, mediaSids: [photo] }]) {
      expect(await handleJob(deletion(payload), { domain, twilio: provider }), JSON.stringify(payload)).toMatchObject({ status: "skipped" });
    }
    expect(provider.deleteMessageMedia).not.toHaveBeenCalled();
  });

  it("deletes the other files when one fails, then fails the try so all of them are tried again", async () => {
    const provider = twilio(vi.fn<DeleteMedia>(async ({ mediaSid }) => { if (mediaSid === photo) throw new Error("Twilio timed out"); }));
    await expect(handleJob(deletion({ messageSid, mediaSids: [photo, clip] }), { domain, twilio: provider })).rejects.toThrow("Twilio timed out");
    expect(provider.deleteMessageMedia).toHaveBeenCalledWith({ messageSid, mediaSid: clip });
    expect(reportWarning).not.toHaveBeenCalled();
  });

  it("tells the operator on the last try which text's files to delete in Twilio's console", async () => {
    const businessId = randomUUID();
    const provider = twilio(vi.fn<DeleteMedia>(async () => { throw new Error("Twilio timed out"); }));
    await expect(handleJob(deletion({ messageSid, mediaSids: [photo] }, businessId), { domain, twilio: provider }, { isFinalAttempt: true })).rejects.toThrow("Twilio timed out");
    expect(reportWarning).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: `Twilio's copy of a text's pictures or files (${messageSid}) couldn't be deleted. Delete its media in Twilio's console.` }), { operation: "job.sms.deleteMedia", businessId });
  });

  it("fails while Twilio isn't configured, so the files aren't forgotten", async () => {
    await expect(handleJob(deletion({ messageSid, mediaSids: [photo] }), { domain })).rejects.toThrow("Twilio isn't configured");
  });
});
