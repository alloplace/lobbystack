import { createHash } from "node:crypto";

import { assertCertificationRecipient } from "@lobbystack/shared";

import { permanentSmtpRefusal, type SmtpEmailProvider } from "./smtp";

// How info package emails leave (docs/features/info-packages.md#sending):
// through Resend's HTTP API when RESEND_API_KEY is set, which hands back the
// email's ID so Resend's delivered, bounced and complained events reach the
// delivery; otherwise over the deployment's SMTP server, with the same headers
// and no delivery status. Through Resend, its API or its SMTP relay, a retry of
// one delivery sends one email: Resend keeps the idempotency key for 24 hours
// and answers a retry of the same email with the first one's ID. Another SMTP
// server ignores the key, so a try that fails after the server took the email
// can send a second copy; its Message-ID, made from the same key, lets most
// mail apps show the two as one.

export type PackageEmailMessage = {
  from: { name: string; address: string };
  replyTo?: string | undefined;
  to: string;
  subject: string;
  text: string;
  html: string;
  /** List-Unsubscribe and List-Unsubscribe-Post, at least. */
  headers: Record<string, string>;
  /** Files the provider fetches from these addresses itself, so the worker never loads them. */
  attachments?: Array<{ filename: string; path: string }> | undefined;
  /** One per delivery, so a retried job never sends twice. */
  idempotencyKey: string;
};

export type PackageMailer = {
  provider: "resend" | "smtp";
  send(message: PackageEmailMessage): Promise<{ messageId: string }>;
};

/** A send that failed, and whether trying again could help. */
export class PackageMailerError extends Error {
  readonly permanent: boolean;
  readonly code: string;

  constructor(message: string, options: { permanent: boolean; code: string }) {
    super(message);
    this.name = "PackageMailerError";
    this.permanent = options.permanent;
    this.code = options.code;
  }
}

/** The certification run's refusal of an address outside its own list, which no later try gets past. */
function certificationRefusal(error: unknown): PackageMailerError | undefined {
  if (!(error instanceof Error) || error.message !== "CERTIFICATION_RECIPIENT_BLOCKED") return undefined;
  return new PackageMailerError("A certification run sends only to its own addresses.", { permanent: true, code: "certification_blocked" });
}

/** A display name and address as one From value, the name quoted so a comma or a quote in it can't change the address. */
export function formatSenderAddress(from: { name: string; address: string }): string {
  const name = from.name.replace(/[\r\n]+/g, " ").replaceAll("\\", "\\\\").replaceAll('"', '\\"').trim();
  return name ? `"${name}" <${from.address}>` : from.address;
}

// Resend's answers that a later try can get past: its rate limit, a send with
// the same key still running, a locked resource, and its own failures. A daily
// quota resets at midnight UTC, past every retry, so it fails the delivery.
const RETRYABLE_RESEND_ERRORS = new Set(["rate_limit_exceeded", "concurrent_idempotent_requests", "resource_locked", "application_error", "dns_lookup_failed", "service_unavailable"]);

type Fetch = (input: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export function createResendPackageMailer(options: { apiKey: string; baseUrl?: string; fetch?: Fetch; timeoutMs?: number }): PackageMailer {
  const send = options.fetch ?? (fetch as unknown as Fetch);
  const url = `${(options.baseUrl ?? "https://api.resend.com").replace(/\/$/, "")}/emails`;
  return {
    provider: "resend",
    async send(message) {
      try {
        assertCertificationRecipient("email", message.to);
      } catch (error) {
        throw certificationRefusal(error) ?? error;
      }
      const body = {
        from: formatSenderAddress(message.from),
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
        headers: message.headers,
        ...(message.attachments?.length ? { attachments: message.attachments.map((file) => ({ filename: file.filename, path: file.path })) } : {}),
      };
      let response: Awaited<ReturnType<Fetch>>;
      try {
        response = await send(url, {
          method: "POST",
          headers: { authorization: `Bearer ${options.apiKey}`, "content-type": "application/json", "idempotency-key": message.idempotencyKey.slice(0, 256) },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
        });
      } catch (error) {
        throw new PackageMailerError(`Resend couldn't be reached: ${error instanceof Error ? error.message : String(error)}`, { permanent: false, code: "unreachable" });
      }
      const answer = await response.json().catch(() => ({})) as { id?: unknown; name?: unknown; message?: unknown };
      if (response.ok && typeof answer.id === "string" && answer.id) return { messageId: answer.id };
      const code = typeof answer.name === "string" ? answer.name : `http_${response.status}`;
      const permanent = response.ok ? false : !(RETRYABLE_RESEND_ERRORS.has(code) || response.status >= 500);
      throw new PackageMailerError(`Resend refused the email (${response.status} ${code}).`, { permanent, code });
    },
  };
}

export function createSmtpPackageMailer(smtp: Pick<SmtpEmailProvider, "sendMessage">): PackageMailer {
  return {
    provider: "smtp",
    async send(message) {
      try {
        return await smtp.sendMessage({
          from: message.from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
          ...(message.replyTo ? { replyTo: message.replyTo } : {}),
          // Resend's SMTP relay takes its idempotency key as a header; other servers ignore it.
          headers: { ...message.headers, "Resend-Idempotency-Key": message.idempotencyKey.slice(0, 256) },
          ...(message.attachments?.length ? { attachments: message.attachments } : {}),
          messageId: `<${createHash("sha256").update(message.idempotencyKey).digest("hex")}@mail.lobbystack.internal>`,
        });
      } catch (error) {
        const blocked = certificationRefusal(error);
        if (blocked) throw blocked;
        // Nodemailer couldn't fetch a file from storage: nothing went, and the email can still go with its links alone.
        if ((error as { code?: unknown } | null)?.code === "EFETCH") throw new PackageMailerError(`The mail server's client couldn't fetch an attached file: ${error instanceof Error ? error.message : String(error)}`, { permanent: true, code: "attachment_unavailable" });
        const refusal = permanentSmtpRefusal(error);
        throw new PackageMailerError(`The mail server refused the email${refusal ? ` (${refusal})` : ""}: ${error instanceof Error ? error.message : String(error)}`, { permanent: refusal !== undefined, code: refusal ? `smtp_${refusal}` : "smtp_failed" });
      }
    },
  };
}

/**
 * The mailer for package emails: Resend's API with RESEND_API_KEY, else the
 * SMTP server the deployment's other emails use, else none, and the worker
 * marks each package email as not sent.
 */
export function createPackageMailer(env: Readonly<Record<string, string | undefined>>, smtp: Pick<SmtpEmailProvider, "sendMessage"> | undefined): PackageMailer | undefined {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (apiKey) return createResendPackageMailer({ apiKey });
  return smtp ? createSmtpPackageMailer(smtp) : undefined;
}
