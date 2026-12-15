import type { JobEnvelope } from "@lobbystack/contracts";
import { createInfoPackageLinkToken, createInfoPackageUnsubscribeToken, deploymentAppName, finishInfoPackageSend, loadInfoPackageSend, type DomainContext, type InfoPackageSendWork } from "@lobbystack/domain";
import { renderInfoPackageEmail } from "@lobbystack/providers/email/infoPackageEmail";
import { PackageMailerError, type PackageEmailMessage, type PackageMailer } from "@lobbystack/providers/email/packageMailer";
import { envFlag, INFO_PACKAGE_ATTACH_MAX_BYTES, infoPackageItemKind, packageEmailSender } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";

import type { JobExecution, JobResult } from "./handlers";
import { businessIdOrThrow } from "./jobInput";

// Sending one info package email (docs/features/info-packages.md#sending):
// the package.send job, which a request queued with its delivery. It checks
// again what the request checked, builds the email in the person's language,
// sends it through Resend's API or SMTP with the delivery's idempotency key,
// and records what became of it. A send a later try could get past throws,
// so the job tries again for about 3 hours (longRetryJobTypes in
// packages/jobs); one no try could get past, or the last try, marks the
// delivery failed. Every try builds the same email, its file links signed as
// of the request, so a try after one that sent gets the provider's first
// answer back instead of a second email, and an email that went is never
// marked failed.

type Storage = { createDownloadUrl(input: { key: string; expiresInSeconds: number; signedAt?: Date }): Promise<string> };
type Dependencies = { domain: DomainContext; packageMailer?: PackageMailer | undefined; storage?: Storage | undefined; recordRetryDelaysMs?: readonly number[] | undefined };

/** How long the provider may fetch an attached file, from the request on: past the job's last try. */
const ATTACHMENT_URL_SECONDS = 24 * 60 * 60;

/** The waits between tries to record an email that went, before the job's own retry takes over. */
const RECORD_RETRY_DELAYS_MS = [250, 1000, 4000] as const;

/**
 * Refusals a file can cause, which the email with links only may get past:
 * Resend's of an attachment or of a field of the request, the SMTP client's
 * when it couldn't fetch a file, and an SMTP server's permanent refusal, as
 * of a message too large. Never a refusal of the key, as Resend's of a
 * changed email under a key it already sent (invalid_idempotent_request),
 * since the first email may have gone, nor of the account or its quota.
 */
const FILE_REFUSAL = /^(?:invalid_attachment|validation_error|attachment_unavailable|smtp_5\d\d)$/;

/** Characters a file name can't hold in a mail app, that would read as a path, or that turn its text around to hide its type. */
const UNSAFE_NAME = /[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069\\/:*?"<>|]+/gu;

/**
 * An attached file's name as the person reads it: the item's name in the
 * package, which the email lists too, with the uploaded file's extension.
 * The stored key's own name lost its accents and spaces (planUpload).
 */
export function attachmentFileName(item: { name: string; objectKey: string }): string {
  const stored = item.objectKey.split("/").at(-1) || "file";
  const extension = /\.[A-Za-z0-9]{1,8}$/.exec(stored)?.[0] ?? "";
  // Words of dots alone go too, so "../" leaves nothing of a path behind.
  const name = item.name.normalize("NFC").replace(UNSAFE_NAME, " ").split(/\s+/).filter((word) => word && !/^\.+$/.test(word)).join(" ").replace(/^\.+/, "").slice(0, 100).trim();
  if (!name) return stored;
  return extension && !name.toLowerCase().endsWith(extension.toLowerCase()) ? `${name}${extension}` : name;
}

function appBaseUrl(env: Readonly<Record<string, string | undefined>> = process.env): string {
  return (env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

/**
 * The files as attachments, when the package asks for them, they add up to 10
 * MB or less, and storage can hand out their addresses. Each address is signed
 * as of the request, so every try of the job sends the same email.
 */
async function attachments(work: InfoPackageSendWork, storage: Storage | undefined): Promise<PackageEmailMessage["attachments"]> {
  if (!work.attachFiles || !storage) return undefined;
  const files = work.items.filter((item) => item.kind === "file" && item.objectKey);
  const total = files.reduce((sum, file) => sum + (file.sizeBytes ?? Number.POSITIVE_INFINITY), 0);
  if (!files.length || total > INFO_PACKAGE_ATTACH_MAX_BYTES) return undefined;
  return await Promise.all(files.map(async (file) => ({
    filename: attachmentFileName({ name: file.name, objectKey: file.objectKey! }),
    path: await storage.createDownloadUrl({ key: file.objectKey!, expiresInSeconds: ATTACHMENT_URL_SECONDS, signedAt: work.delivery.createdAt }),
  })));
}

/** The email for one delivery, its links signed for it. `attach: false` leaves the files as links only. */
export async function buildInfoPackageMessage(work: InfoPackageSendWork, input: { businessId: string; appName: string; storage: Storage | undefined; attach?: boolean | undefined }, env: Readonly<Record<string, string | undefined>> = process.env): Promise<PackageEmailMessage> {
  const { businessId } = input;
  const base = appBaseUrl(env);
  const { delivery } = work;
  const downloadUrl = `${base}/d/${createInfoPackageLinkToken({ businessId, deliveryId: delivery.id, linkVersion: delivery.linkVersion }, env)}`;
  const unsubscribeUrl = `${base}/u/${createInfoPackageUnsubscribeToken({ businessId, addressHash: delivery.recipientHash }, env)}`;
  const files = input.attach === false ? undefined : await attachments(work, input.storage);
  const email = renderInfoPackageEmail({
    locale: delivery.locale,
    senderName: work.settings.senderName,
    packageName: work.packageName,
    subject: work.subject,
    body: work.body,
    downloadUrl,
    unsubscribeUrl,
    linkExpiresAt: delivery.linkExpiresAt,
    timeZone: work.timeZone,
    items: work.items.map((item) => ({ name: item.name, kind: infoPackageItemKind(item.contentType, item.kind === "link") })),
    channel: delivery.channel,
    test: delivery.request === "test",
    requestedAt: delivery.createdAt,
    mailingAddress: work.settings.mailingAddress,
    contactLine: work.settings.contactLine,
    privacyUrl: work.settings.privacyUrl,
    attached: Boolean(files?.length),
  });
  return {
    from: packageEmailSender({ senderName: work.settings.senderName, appName: input.appName }, env),
    replyTo: work.settings.replyTo,
    to: delivery.recipientEmail,
    subject: email.subject,
    text: email.text,
    html: email.html,
    // One click in the mail app unsubscribes (RFC 8058), with no page to open.
    headers: { "List-Unsubscribe": `<${unsubscribeUrl}/one-click>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    ...(files?.length ? { attachments: files } : {}),
    idempotencyKey: `info-package:${delivery.id}`,
  };
}

export async function runInfoPackageSendJob(dependencies: Dependencies, job: JobEnvelope, execution: JobExecution = {}): Promise<JobResult> {
  const businessId = businessIdOrThrow(job);
  const deliveryId = typeof job.payload.deliveryId === "string" ? job.payload.deliveryId : "";
  if (!deliveryId) return { status: "skipped" };
  const ids = { businessId, deliveryId };
  const work = await loadInfoPackageSend(dependencies.domain, ids);
  // Already sent, or failed, by an earlier run.
  if (!work) return { status: "skipped", entityId: deliveryId };
  const hold = !envFlag(process.env, "PACKAGES_ENABLED") ? "packages_off" : work.hold ?? (dependencies.packageMailer ? null : "email_off");
  if (hold) {
    await finishInfoPackageSend(dependencies.domain, { ...ids, status: hold === "unsubscribed" ? "suppressed" : "failed", reason: hold });
    logEvent("warn", "info_package.not_sent", { ...ids, reason: hold, request: work.delivery.request });
    return { status: "completed", entityId: deliveryId };
  }
  const mailer = dependencies.packageMailer!;
  let sent: { messageId: string; attached: boolean };
  try {
    sent = await sendPackageEmail(work, { businessId, appName: await deploymentAppName(dependencies.domain.db), storage: dependencies.storage, mailer });
  } catch (error) {
    const permanent = error instanceof PackageMailerError && error.permanent;
    const code = error instanceof PackageMailerError ? error.code : "send_failed";
    if (!permanent && execution.isFinalAttempt === false) throw error;
    await finishInfoPackageSend(dependencies.domain, { ...ids, status: "failed", reason: code });
    logEvent("warn", "info_package.send_failed", { ...ids, provider: mailer.provider, error: code, permanent });
    return { status: "completed", entityId: deliveryId };
  }
  // The email went: from here nothing marks it failed.
  await recordSent(dependencies, { ...ids, provider: mailer.provider, providerMessageId: sent.messageId });
  logEvent("info", "info_package.sent", { ...ids, provider: mailer.provider, request: work.delivery.request, channel: work.delivery.channel, attached: sent.attached });
  return { status: "completed", entityId: deliveryId };
}

/**
 * Sends the email. When the provider refuses it with its files attached, for
 * good and for a reason a file can cause (FILE_REFUSAL), the same email goes
 * again with the files as links only, under a key of its own: a file the
 * provider couldn't fetch, or didn't take, shouldn't cost the person the
 * whole package.
 */
async function sendPackageEmail(work: InfoPackageSendWork, input: { businessId: string; appName: string; storage: Storage | undefined; mailer: PackageMailer }): Promise<{ messageId: string; attached: boolean }> {
  const message = await buildInfoPackageMessage(work, input);
  try {
    return { messageId: (await input.mailer.send(message)).messageId, attached: Boolean(message.attachments?.length) };
  } catch (error) {
    if (!message.attachments?.length || !(error instanceof PackageMailerError) || !error.permanent || !FILE_REFUSAL.test(error.code)) throw error;
    logEvent("warn", "info_package.attachments_refused", { businessId: input.businessId, deliveryId: work.delivery.id, provider: input.mailer.provider, error: error.code });
    const links = await buildInfoPackageMessage(work, { ...input, attach: false });
    return { messageId: (await input.mailer.send({ ...links, idempotencyKey: `${links.idempotencyKey}:links` })).messageId, attached: false };
  }
}

/**
 * Records an email that went, trying a few times over about 5 seconds. Still
 * failing, it throws: the job's next try sends the same email under the same
 * key, gets the provider's first answer back, and records that.
 */
async function recordSent(dependencies: Dependencies, input: { businessId: string; deliveryId: string; provider: PackageMailer["provider"]; providerMessageId: string }): Promise<void> {
  const delays = dependencies.recordRetryDelaysMs ?? RECORD_RETRY_DELAYS_MS;
  for (let attempt = 0; ; attempt += 1) {
    try {
      await finishInfoPackageSend(dependencies.domain, { ...input, status: "sent" });
      return;
    } catch (error) {
      if (attempt >= delays.length) {
        logEvent("error", "info_package.record_failed", { businessId: input.businessId, deliveryId: input.deliveryId, provider: input.provider, error: error instanceof Error ? error.name : "unknown" });
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
}
