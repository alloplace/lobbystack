import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { JobEnvelope } from "@lobbystack/contracts";
import { deploymentAppName, finishInfoPackageSend, loadInfoPackageSend, readInfoPackageLinkToken, readInfoPackageUnsubscribeToken, type InfoPackageSendWork } from "@lobbystack/domain";
import { PackageMailerError, type PackageEmailMessage, type PackageMailer } from "@lobbystack/providers/email/packageMailer";

vi.mock("@lobbystack/domain", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@lobbystack/domain")>();
  return { ...actual, loadInfoPackageSend: vi.fn(), finishInfoPackageSend: vi.fn(async () => true), deploymentAppName: vi.fn(async () => "Brand") };
});

import { handleJob } from "./handlers";
import { attachmentFileName, buildInfoPackageMessage, runInfoPackageSendJob } from "./infoPackageSend";

const domain = { db: undefined as never };
const businessId = randomUUID();
const deliveryId = randomUUID();
const ids = { businessId, deliveryId };

function job(): JobEnvelope {
  return { jobId: randomUUID(), type: "package.send", queue: "default", businessId, payload: { deliveryId }, trace: {}, idempotencyKey: `package-send:${deliveryId}`, scheduled: false };
}

function work(change: Partial<InfoPackageSendWork> = {}): InfoPackageSendWork {
  return {
    delivery: { id: deliveryId, packageId: randomUUID(), status: "queued", request: "asked", channel: "call", recipientEmail: "jane@example.test", recipientHash: "a".repeat(64), linkVersion: 2, linkExpiresAt: new Date("2027-01-05T12:00:00Z"), createdAt: new Date("2026-12-06T20:00:00Z"), locale: "en" },
    packageName: "Move-in guide",
    subject: "Your move-in guide",
    body: "Hi Jane,\n\nHere it is.",
    attachFiles: false,
    items: [{ name: "Price list", kind: "file", contentType: "application/pdf", sizeBytes: 2_000_000, objectKey: `${businessId}/package/obj/price-list.pdf` }, { name: "Our website", kind: "link", contentType: null, sizeBytes: null, objectKey: null }],
    settings: { senderName: "Maple Strata", replyTo: "office@maple.example.test", mailingAddress: "100 Main Street, Vancouver", contactLine: "", privacyUrl: null },
    timeZone: "America/Vancouver",
    hold: null,
    ...change,
  };
}

function mailer(send: (message: PackageEmailMessage) => Promise<{ messageId: string }> = async () => ({ messageId: "resend-1" })): PackageMailer & { send: ReturnType<typeof vi.fn> } {
  return { provider: "resend", send: vi.fn(send) };
}

/** The JSON lines the worker logged at one level. */
function lines(spy: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> {
  return spy.mock.calls.flatMap(([line]) => { try { return [JSON.parse(String(line)) as Record<string, unknown>]; } catch { return []; } });
}

beforeEach(() => {
  vi.stubEnv("PACKAGES_ENABLED", "true");
  vi.stubEnv("APP_BASE_URL", "https://app.example.test/");
  vi.stubEnv("PACKAGE_EMAIL_FROM", "packages@send.example.test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("package.send", () => {
  it("sends the email from the business via the deployment, with signed links, one-click unsubscribing and the delivery's key, and records the provider's ID", async () => {
    vi.mocked(loadInfoPackageSend).mockResolvedValue(work());
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const packageMailer = mailer();
    await expect(handleJob(job(), { domain, packageMailer })).resolves.toMatchObject({ status: "completed", entityId: deliveryId });
    const message = packageMailer.send.mock.calls[0]![0] as PackageEmailMessage;
    expect(message).toMatchObject({ from: { name: "Maple Strata via Brand", address: "packages@send.example.test" }, replyTo: "office@maple.example.test", to: "jane@example.test", subject: "Your move-in guide", idempotencyKey: `info-package:${deliveryId}` });
    expect(message.attachments).toBeUndefined();
    const download = /https:\/\/app\.example\.test\/d\/([A-Za-z0-9_-]+)/.exec(message.text)?.[1];
    expect(readInfoPackageLinkToken(download ?? "")).toEqual({ businessId, deliveryId, linkVersion: 2 });
    const oneClick = /^<https:\/\/app\.example\.test\/u\/([A-Za-z0-9_-]+)\/one-click>$/.exec(message.headers["List-Unsubscribe"] ?? "")?.[1];
    expect(readInfoPackageUnsubscribeToken(oneClick ?? "")).toEqual({ businessId, addressHash: "a".repeat(64) });
    expect(message.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(finishInfoPackageSend).toHaveBeenCalledWith(domain, { ...ids, status: "sent", provider: "resend", providerMessageId: "resend-1" });
    expect(deploymentAppName).toHaveBeenCalled();
    expect(lines(info)).toEqual([{ level: "info", message: "info_package.sent", ...ids, provider: "resend", request: "asked", channel: "call", attached: false }]);
  });

  it("attaches the files by their storage address when the package asks and they add up to 10 MB or less", async () => {
    vi.mocked(loadInfoPackageSend).mockResolvedValue(work({ attachFiles: true }));
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const storage = { createDownloadUrl: vi.fn(async ({ key }: { key: string }) => `https://storage.example.test/${key}?sig=1`) };
    const packageMailer = mailer();
    await handleJob(job(), { domain, packageMailer, storage: storage as never });
    // Named as the email lists it, with the file's own extension.
    expect((packageMailer.send.mock.calls[0]![0] as PackageEmailMessage).attachments).toEqual([{ filename: "Price list.pdf", path: `https://storage.example.test/${businessId}/package/obj/price-list.pdf?sig=1` }]);
    // Signed as of the request and good for a day, so every try of the job sends the same email.
    expect(storage.createDownloadUrl).toHaveBeenCalledWith({ key: `${businessId}/package/obj/price-list.pdf`, expiresInSeconds: 86_400, signedAt: new Date("2026-12-06T20:00:00Z") });

    vi.mocked(loadInfoPackageSend).mockResolvedValue(work({ attachFiles: true, items: [{ name: "Big", kind: "file", contentType: "application/pdf", sizeBytes: 11 * 1024 * 1024, objectKey: "k/big.pdf" }] }));
    await handleJob(job(), { domain, packageMailer, storage: storage as never });
    expect((packageMailer.send.mock.calls[1]![0] as PackageEmailMessage).attachments).toBeUndefined();
  });

  it("sends nothing to an address that unsubscribed since the request, nor while packages are off or no mailer is set, and says why", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const packageMailer = mailer();
    vi.mocked(loadInfoPackageSend).mockResolvedValue(work({ hold: "unsubscribed" }));
    await handleJob(job(), { domain, packageMailer });
    expect(finishInfoPackageSend).toHaveBeenLastCalledWith(domain, { ...ids, status: "suppressed", reason: "unsubscribed" });
    vi.mocked(loadInfoPackageSend).mockResolvedValue(work());
    await handleJob(job(), { domain });
    expect(finishInfoPackageSend).toHaveBeenLastCalledWith(domain, { ...ids, status: "failed", reason: "email_off" });
    vi.stubEnv("PACKAGES_ENABLED", "false");
    await handleJob(job(), { domain, packageMailer });
    expect(finishInfoPackageSend).toHaveBeenLastCalledWith(domain, { ...ids, status: "failed", reason: "packages_off" });
    expect(packageMailer.send).not.toHaveBeenCalled();
    expect(lines(warn).map((line) => line.reason)).toEqual(["unsubscribed", "email_off", "packages_off"]);
    expect(lines(warn)[0]).toEqual({ level: "warn", message: "info_package.not_sent", ...ids, reason: "unsubscribed", request: "asked" });
  });

  it("builds the same email on every try, so the provider's key answers a second try with the first email", async () => {
    const storage = { createDownloadUrl: vi.fn(async ({ key, signedAt }: { key: string; signedAt?: Date }) => `https://storage.example.test/${key}?date=${signedAt?.toISOString() ?? new Date().toISOString()}`) };
    const input = { businessId, appName: "Brand", storage };
    const first = await buildInfoPackageMessage(work({ attachFiles: true }), input);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await buildInfoPackageMessage(work({ attachFiles: true }), input)).toEqual(first);
  });

  it.each(["invalid_attachment", "attachment_unavailable", "smtp_552"])("sends the files as links when the provider refuses them for good (%s), under a key of its own", async (code) => {
    vi.mocked(loadInfoPackageSend).mockResolvedValue(work({ attachFiles: true }));
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const storage = { createDownloadUrl: vi.fn(async ({ key }: { key: string }) => `https://storage.example.test/${key}?sig=1`) };
    const packageMailer = mailer(async (message) => {
      if (message.attachments?.length) throw new PackageMailerError("The provider refused the attached files.", { permanent: true, code });
      return { messageId: "resend-2" };
    });
    await expect(handleJob(job(), { domain, packageMailer, storage: storage as never }, { isFinalAttempt: false })).resolves.toMatchObject({ status: "completed" });
    const [withFiles, withLinks] = packageMailer.send.mock.calls.map(([message]) => message as PackageEmailMessage);
    expect(withFiles?.idempotencyKey).toBe(`info-package:${deliveryId}`);
    expect(withLinks).toMatchObject({ idempotencyKey: `info-package:${deliveryId}:links`, to: "jane@example.test" });
    expect(withLinks?.attachments).toBeUndefined();
    expect(withLinks?.text).not.toBe(withFiles?.text);
    expect(finishInfoPackageSend).toHaveBeenCalledTimes(1);
    expect(finishInfoPackageSend).toHaveBeenCalledWith(domain, { ...ids, status: "sent", provider: "resend", providerMessageId: "resend-2" });
    expect(lines(warn)).toEqual([{ level: "warn", message: "info_package.attachments_refused", ...ids, provider: "resend", error: code }]);
    expect(lines(info)).toEqual([{ level: "info", message: "info_package.sent", ...ids, provider: "resend", request: "asked", channel: "call", attached: false }]);
  });

  it("sends no second email when the refusal is of the key, not the files, since the first may have gone", async () => {
    vi.mocked(loadInfoPackageSend).mockResolvedValue(work({ attachFiles: true }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const storage = { createDownloadUrl: vi.fn(async ({ key }: { key: string }) => `https://storage.example.test/${key}?sig=1`) };
    // Resend's answer when an earlier try sent another email under the same key, as when the link was turned off in between.
    const packageMailer = mailer(async () => { throw new PackageMailerError("Resend refused the email (409 invalid_idempotent_request).", { permanent: true, code: "invalid_idempotent_request" }); });
    await expect(handleJob(job(), { domain, packageMailer, storage: storage as never }, { isFinalAttempt: false })).resolves.toMatchObject({ status: "completed" });
    expect(packageMailer.send).toHaveBeenCalledTimes(1);
    expect(finishInfoPackageSend).toHaveBeenCalledWith(domain, { ...ids, status: "failed", reason: "invalid_idempotent_request" });
    expect(lines(warn).map((line) => line.message)).toEqual(["info_package.send_failed"]);
  });

  it("records an email that went though the first writes fail, and never marks it failed", async () => {
    vi.mocked(loadInfoPackageSend).mockResolvedValue(work());
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.mocked(finishInfoPackageSend).mockRejectedValueOnce(new Error("connection reset")).mockRejectedValueOnce(new Error("connection reset"));
    const packageMailer = mailer();
    await expect(runInfoPackageSendJob({ domain, packageMailer, recordRetryDelaysMs: [0, 0, 0] }, job(), { isFinalAttempt: false })).resolves.toMatchObject({ status: "completed" });
    expect(packageMailer.send).toHaveBeenCalledTimes(1);
    expect(vi.mocked(finishInfoPackageSend).mock.calls.map(([, input]) => input.status)).toEqual(["sent", "sent", "sent"]);
  });

  it("leaves an email it can't record to the job's next try, and says so", async () => {
    vi.mocked(loadInfoPackageSend).mockResolvedValue(work());
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const down = new Error("database is down");
    vi.mocked(finishInfoPackageSend).mockRejectedValueOnce(down).mockRejectedValueOnce(down).mockRejectedValueOnce(down).mockRejectedValueOnce(down);
    await expect(runInfoPackageSendJob({ domain, packageMailer: mailer(), recordRetryDelaysMs: [0, 0, 0] }, job(), { isFinalAttempt: true })).rejects.toThrow("database is down");
    expect(vi.mocked(finishInfoPackageSend).mock.calls.map(([, input]) => input.status)).toEqual(["sent", "sent", "sent", "sent"]);
    expect(lines(error)).toEqual([{ level: "error", message: "info_package.record_failed", ...ids, provider: "resend", error: "Error" }]);
  });

  it("names an attached file as the email lists it, never as a path or with its text turned around", () => {
    const objectKey = "b/package/o/R_glement_int_rieur.pdf";
    expect(attachmentFileName({ name: "Règlement intérieur", objectKey })).toBe("Règlement intérieur.pdf");
    expect(attachmentFileName({ name: "Bylaws.PDF", objectKey })).toBe("Bylaws.PDF");
    expect(attachmentFileName({ name: "../../etc/passwd", objectKey })).toBe("etc passwd.pdf");
    expect(attachmentFileName({ name: "invoice\u202Efdp.exe", objectKey })).toBe("invoice fdp.exe.pdf");
    expect(attachmentFileName({ name: "  \u0000 ", objectKey })).toBe("R_glement_int_rieur.pdf");
  });

  it("skips a delivery an earlier run already settled", async () => {
    vi.mocked(loadInfoPackageSend).mockResolvedValue(null);
    await expect(handleJob(job(), { domain, packageMailer: mailer() })).resolves.toEqual({ status: "skipped", entityId: deliveryId });
    expect(finishInfoPackageSend).not.toHaveBeenCalled();
  });

  it("tries again after a refusal a later try can get past, and marks the delivery failed on the last try or a permanent refusal", async () => {
    vi.mocked(loadInfoPackageSend).mockResolvedValue(work());
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const busy = mailer(async () => { throw new PackageMailerError("busy", { permanent: false, code: "rate_limit_exceeded" }); });
    await expect(handleJob(job(), { domain, packageMailer: busy }, { isFinalAttempt: false })).rejects.toThrow("busy");
    expect(finishInfoPackageSend).not.toHaveBeenCalled();
    await expect(handleJob(job(), { domain, packageMailer: busy }, { isFinalAttempt: true })).resolves.toMatchObject({ status: "completed" });
    expect(finishInfoPackageSend).toHaveBeenLastCalledWith(domain, { ...ids, status: "failed", reason: "rate_limit_exceeded" });
    const refused = mailer(async () => { throw new PackageMailerError("bad address", { permanent: true, code: "invalid_parameter" }); });
    await handleJob(job(), { domain, packageMailer: refused }, { isFinalAttempt: false });
    expect(finishInfoPackageSend).toHaveBeenLastCalledWith(domain, { ...ids, status: "failed", reason: "invalid_parameter" });
    expect(lines(warn)).toEqual([
      { level: "warn", message: "info_package.send_failed", ...ids, provider: "resend", error: "rate_limit_exceeded", permanent: false },
      { level: "warn", message: "info_package.send_failed", ...ids, provider: "resend", error: "invalid_parameter", permanent: true },
    ]);
  });
});
