import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { twilioInboundMedia, twilioSmsInboundSchema } from "@lobbystack/contracts";
import { isSharedSmsSender, receiveInboundSms, receiveSharedSenderSms } from "@lobbystack/domain";
import { isTextRepliesEnabled } from "@lobbystack/shared";
import { resolveTwilioWebhookUrl, validateTwilioSignature } from "@lobbystack/providers/twilio/webhookSecurity";
import { getAppDatabase } from "@/lib/api-helpers";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { failedTwilioWebhook, invalidTwilioWebhook, twilioMessageSid } from "@/lib/twilio-webhook-failure";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/webhooks/twilio/sms";

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** TwiML for Twilio, with a reply text when there is one. */
function twiml(reply?: string | null): NextResponse {
  const message = reply ? `<Message>${escapeXml(reply)}</Message>` : "";
  return new NextResponse(`<?xml version="1.0" encoding="UTF-8"?><Response>${message}</Response>`, { status: 200, headers: { "content-type": "text/xml" } });
}

/**
 * A text to one of the deployment's numbers. A delivery the schema refuses
 * answers 400 and one that fails answers 503, each with an error ID and a
 * trace that names only the message SID.
 */
export async function POST(request: Request) {
  let messageSid: string | undefined;
  try {
    const rawBody = await request.text();
    const params = Object.fromEntries(new URLSearchParams(rawBody));
    const valid = validateTwilioSignature({ authToken: process.env.TWILIO_AUTH_TOKEN, signatureHeader: request.headers.get("x-twilio-signature"), url: resolveTwilioWebhookUrl(request.url, process.env.TWILIO_SMS_WEBHOOK_URL), params });
    if (!valid) return new NextResponse("Unauthorized", { status: 401 });
    messageSid = twilioMessageSid(params);
    const parsed = twilioSmsInboundSchema.safeParse(params);
    if (!parsed.success) return invalidTwilioWebhook(parsed.error, { route: ROUTE, messageSid });
    const body = parsed.data;
    const resolved = await getAppDatabase().db.execute<{ business_id: string }>(sql`select app.resolve_business_by_phone(${body.To}) as business_id`);
    const businessId = resolved.rows[0]?.business_id;
    if (!businessId) {
      // The shared sender texts for every cloud business without a number of
      // its own and belongs to none.
      // It answers STOP, START and HELP, and the reply goes out from it.
      if (!isSharedSmsSender(body.To)) return twiml();
      const { reply } = await receiveSharedSenderSms(createWorkerDomainContext(), { from: body.From, body: body.Body, ...(body.OptOutType ? { optOutType: body.OptOutType } : {}) });
      return twiml(reply);
    }
    const providerMessageId = body.MessageSid ?? body.SmsSid;
    if (!providerMessageId) return twiml();
    await receiveInboundSms(createWorkerDomainContext(), {
      businessId,
      providerMessageId,
      from: body.From,
      to: body.To,
      body: body.Body,
      // The pictures and files it came with, by their SIDs at Twilio, which Messages shows (docs/features/sms.md#see-the-pictures-people-text).
      media: twilioInboundMedia(params),
      payload: { From: body.From, To: body.To, Body: body.Body, MessageSid: providerMessageId, ...(body.NumMedia !== undefined ? { NumMedia: body.NumMedia } : {}), ...(body.OptOutType ? { OptOutType: body.OptOutType } : {}) },
      // With AI_TEXT_REPLIES_ENABLED on, a business that answers texts gets the receptionist's reply instead of the alert.
      textReplies: isTextRepliesEnabled(process.env),
    });
    return twiml();
  } catch (error) {
    return failedTwilioWebhook(error, { route: ROUTE, operation: "twilio.sms", messageSid });
  }
}
