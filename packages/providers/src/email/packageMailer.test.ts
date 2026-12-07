import { describe, expect, it, vi } from "vitest";

import { createPackageMailer, createResendPackageMailer, createSmtpPackageMailer, formatSenderAddress, PackageMailerError, type PackageEmailMessage } from "./packageMailer";

const message: PackageEmailMessage = {
  from: { name: 'Maple "Strata" via Brand', address: "packages@send.example.test" },
  replyTo: "office@maple.example.test",
  to: "jane@example.test",
  subject: "Your guide",
  text: "Text",
  html: "<p>Text</p>",
  headers: { "List-Unsubscribe": "<https://app.example.test/u/t/one-click>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  attachments: [{ filename: "guide.pdf", path: "https://storage.example.test/guide.pdf?sig=1" }],
  idempotencyKey: "info-package:delivery-1",
};

function answer(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

describe("package mailers", () => {
  it("quotes the sender's name so a comma or a quote in it can't change the address", () => {
    expect(formatSenderAddress({ name: 'Maple "Strata", Inc.', address: "p@example.test" })).toBe('"Maple \\"Strata\\", Inc." <p@example.test>');
    expect(formatSenderAddress({ name: "Line\r\nBcc: x@evil.test", address: "p@example.test" })).toBe('"Line Bcc: x@evil.test" <p@example.test>');
  });

  it("sends through Resend's API with the delivery's idempotency key and gives back Resend's email ID", async () => {
    const fetch = vi.fn(async () => answer(200, { id: "resend-email-1" }));
    const mailer = createResendPackageMailer({ apiKey: "re_test", fetch });
    await expect(mailer.send(message)).resolves.toEqual({ messageId: "resend-email-1" });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers).toMatchObject({ authorization: "Bearer re_test", "idempotency-key": "info-package:delivery-1" });
    expect(JSON.parse(init.body)).toEqual({
      from: '"Maple \\"Strata\\" via Brand" <packages@send.example.test>',
      to: ["jane@example.test"],
      subject: "Your guide",
      text: "Text",
      html: "<p>Text</p>",
      reply_to: "office@maple.example.test",
      headers: message.headers,
      attachments: [{ filename: "guide.pdf", path: "https://storage.example.test/guide.pdf?sig=1" }],
    });
  });

  it("tells a refusal a retry can get past from one it can't", async () => {
    const refused = async (status: number, name: string) => {
      const mailer = createResendPackageMailer({ apiKey: "re_test", fetch: async () => answer(status, { name, message: "no" }) });
      return await mailer.send(message).catch((error: unknown) => error as PackageMailerError);
    };
    expect(await refused(429, "rate_limit_exceeded")).toMatchObject({ permanent: false, code: "rate_limit_exceeded" });
    expect(await refused(409, "concurrent_idempotent_requests")).toMatchObject({ permanent: false });
    expect(await refused(500, "application_error")).toMatchObject({ permanent: false });
    expect(await refused(422, "invalid_parameter")).toMatchObject({ permanent: true, code: "invalid_parameter" });
    expect(await refused(429, "daily_quota_exceeded")).toMatchObject({ permanent: true });
    const unreachable = createResendPackageMailer({ apiKey: "re_test", fetch: async () => { throw new Error("socket hang up"); } });
    await expect(unreachable.send(message)).rejects.toMatchObject({ permanent: false, code: "unreachable" });
  });

  it("falls back to SMTP with the same headers and a message ID made from the key, and to none without either", async () => {
    const sendMessage = vi.fn(async () => ({ messageId: "<smtp-1@example.test>" }));
    const mailer = createPackageMailer({}, { sendMessage });
    expect(mailer?.provider).toBe("smtp");
    await mailer!.send(message);
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({
      from: message.from,
      replyTo: "office@maple.example.test",
      headers: { ...message.headers, "Resend-Idempotency-Key": "info-package:delivery-1" },
      messageId: expect.stringMatching(/^<[0-9a-f]{64}@mail\.lobbystack\.internal>$/),
    }));
    expect(createPackageMailer({ RESEND_API_KEY: "re_x" }, { sendMessage })?.provider).toBe("resend");
    expect(createPackageMailer({}, undefined)).toBeUndefined();
  });

  it("reports a mail server's permanent refusal as permanent", async () => {
    const mailer = createSmtpPackageMailer({ sendMessage: async () => { throw Object.assign(new Error("550 no such user"), { code: "EENVELOPE", responseCode: 550 }); } });
    await expect(mailer.send(message)).rejects.toMatchObject({ permanent: true, code: "smtp_550" });
  });

  it("reports a file the mail server's client couldn't fetch as permanent, so the email can go with its links", async () => {
    const mailer = createSmtpPackageMailer({ sendMessage: async () => { throw Object.assign(new Error("Invalid status code 403"), { code: "EFETCH" }); } });
    await expect(mailer.send(message)).rejects.toMatchObject({ permanent: true, code: "attachment_unavailable" });
  });

  it("refuses for good, through either mailer, an address a certification run doesn't own", async () => {
    vi.stubEnv("LOBBYSTACK_CERTIFICATION_MODE", "true");
    vi.stubEnv("LOBBYSTACK_CERTIFICATION_EMAILS", "owner@example.test");
    try {
      const fetch = vi.fn(async () => answer(200, { id: "resend-email-1" }));
      await expect(createResendPackageMailer({ apiKey: "re_test", fetch }).send(message)).rejects.toMatchObject({ permanent: true, code: "certification_blocked" });
      expect(fetch).not.toHaveBeenCalled();
      const smtp = createSmtpPackageMailer({ sendMessage: async () => { throw new Error("CERTIFICATION_RECIPIENT_BLOCKED"); } });
      await expect(smtp.send(message)).rejects.toMatchObject({ permanent: true, code: "certification_blocked" });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
