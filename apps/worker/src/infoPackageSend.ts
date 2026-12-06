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
// delivery failed.

type Storage = { createDownloadUrl(input: { key: string; expiresInSeconds: number }): Promise<string> };
type Dependencies = { domain: DomainContext; packageMailer?: PackageMailer | undefined; storage?: Storage | undefined };

/** How long the provider has to fetch an attached file from storage. */
const ATTACHMENT_URL_SECONDS = 60 * 60;

function appBaseUrl(env: Readonly<Record<string, string | undefined>> = process.env): string {
  return (env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

/** The files as attachments, when the package asks for them, they add up to 10 MB or less, and storage can hand out their addresses. */
async function attachments(work: InfoPackageSendWork, storage: Storage | undefined): Promise<PackageEmailMessage["attachments"]> {
  if (!work.attachFiles || !storage) return undefined;
  const files = work.items.filter((item) => item.kind === "file" && item.objectKey);
  const total = files.reduce((sum, file) => sum + (file.sizeBytes ?? Number.POSITIVE_INFINITY), 0);
  if (!files.length || total > INFO_PACKAGE_ATTACH_MAX_BYTES) return undefined;
  return await Promise.all(files.map(async (file) => ({ filename: file.objectKey!.split("/").at(-1) || file.name, path: await storage.createDownloadUrl({ key: file.objectKey!, expiresInSeconds: ATTACHMENT_URL_SECONDS }) })));
}

/** The email for one delivery, its links signed for it. */
export async function buildInfoPackageMessage(work: InfoPackageSendWork, input: { businessId: string; appName: string; storage: Storage | undefined }, env: Readonly<Record<string, string | undefined>> = process.env): Promise<PackageEmailMessage> {
  const { businessId } = input;
  const base = appBaseUrl(env);
  const { delivery } = work;
  const downloadUrl = `${base}/d/${createInfoPackageLinkToken({ businessId, deliveryId: delivery.id, linkVersion: delivery.linkVersion }, env)}`;
  const unsubscribeUrl = `${base}/u/${createInfoPackageUnsubscribeToken({ businessId, addressHash: delivery.recipientHash }, env)}`;
  const files = await attachments(work, input.storage);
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
  try {
    const message = await buildInfoPackageMessage(work, { businessId, appName: await deploymentAppName(dependencies.domain.db), storage: dependencies.storage });
    const sent = await mailer.send(message);
    await finishInfoPackageSend(dependencies.domain, { ...ids, status: "sent", provider: mailer.provider, providerMessageId: sent.messageId });
    logEvent("info", "info_package.sent", { ...ids, provider: mailer.provider, request: work.delivery.request, channel: work.delivery.channel, attached: Boolean(message.attachments?.length) });
    return { status: "completed", entityId: deliveryId };
  } catch (error) {
    const permanent = error instanceof PackageMailerError && error.permanent;
    const code = error instanceof PackageMailerError ? error.code : "send_failed";
    if (!permanent && execution.isFinalAttempt === false) throw error;
    await finishInfoPackageSend(dependencies.domain, { ...ids, status: "failed", reason: code });
    logEvent("warn", "info_package.send_failed", { ...ids, provider: mailer.provider, error: code, permanent });
    return { status: "completed", entityId: deliveryId };
  }
}
