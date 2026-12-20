import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { twilioSmsStatusSchema } from "@lobbystack/contracts";
import { updateNotificationDeliveryStatus, updateOperatorNotificationDeliveryStatus, updateSmsDeliveryStatus } from "@lobbystack/domain";
import { resolveTwilioWebhookUrl, validateTwilioSignature } from "@lobbystack/providers/twilio/webhookSecurity";
import { getAppDatabase } from "@/lib/api-helpers";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { twilioStatusAuthToken } from "@/lib/twilio-status-auth";
import { failedTwilioWebhook, invalidTwilioWebhook, twilioMessageSid } from "@/lib/twilio-webhook-failure";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/webhooks/twilio/status";

/**
 * A sent text's delivery status. A delivery the schema refuses answers 400;
 * one whose status couldn't be saved is never acknowledged: it answers 503,
 * with an error ID and a trace that names only the message SID.
 */
export async function POST(request: Request) {
  let messageSid: string | undefined;
  try {
    const rawBody = await request.text();
    const params = Object.fromEntries(new URLSearchParams(rawBody));
    const valid = validateTwilioSignature({ authToken: twilioStatusAuthToken(params, request.url, process.env, request.headers.get("x-twilio-signature-key-sid")), signatureHeader: request.headers.get("x-twilio-signature"), url: resolveTwilioWebhookUrl(request.url, process.env.TWILIO_STATUS_CALLBACK_URL), params });
    if (!valid) return new NextResponse("Unauthorized", { status: 401 });
    messageSid = twilioMessageSid(params);
    const parsed = twilioSmsStatusSchema.safeParse(params);
    if (!parsed.success) return invalidTwilioWebhook(parsed.error, { route: ROUTE, messageSid });
    const body = parsed.data;
    const providerPrice = body.Price !== undefined && Number.isFinite(Number(body.Price)) ? Number(body.Price) : undefined;
    const providerPriceUnit = body.PriceUnit?.trim().toLowerCase() || undefined;
    const providerCostUsd = providerPrice !== undefined && providerPriceUnit === "usd" ? Math.abs(providerPrice) : undefined;
    const providerMessageId = body.MessageSid ?? body.SmsSid;
    if (!providerMessageId) return NextResponse.json({ ok: true });
    const messageId = new URL(request.url).searchParams.get("messageId");
    const notificationId = new URL(request.url).searchParams.get("notificationId");
    const operatorDeliveryId = new URL(request.url).searchParams.get("operatorDeliveryId");
    const resolved = await getAppDatabase().db.execute<{ business_id: string }>(sql`select app.resolve_business_by_message(${providerMessageId}) as business_id`);
    const byMessageId = messageId && /^[0-9a-f-]{36}$/i.test(messageId)
      ? await getAppDatabase().db.execute<{ business_id: string }>(sql`select app.resolve_business_by_message_id(${messageId}::uuid) as business_id`)
      : null;
    const byNotificationId = notificationId && /^[0-9a-f-]{36}$/i.test(notificationId)
      ? await getAppDatabase().db.execute<{ business_id: string }>(sql`select app.resolve_business_by_notification_id(${notificationId}::uuid) as business_id`)
      : null;
    const byOperatorDeliveryId = operatorDeliveryId && /^[0-9a-f-]{36}$/i.test(operatorDeliveryId)
      ? await getAppDatabase().db.execute<{ business_id: string }>(sql`select app.resolve_business_by_operator_delivery_id(${operatorDeliveryId}::uuid) as business_id`)
      : null;
    const businessId = resolved.rows[0]?.business_id ?? byMessageId?.rows[0]?.business_id ?? byNotificationId?.rows[0]?.business_id ?? byOperatorDeliveryId?.rows[0]?.business_id;
    if (!businessId) return NextResponse.json({ ok: true });
    const workerContext = createWorkerDomainContext();
    // Twilio's error for a text it couldn't deliver, such as 30007 for one a carrier filtered.
    const providerErrorCode = body.ErrorCode?.trim() || undefined;
    const errorCode = providerErrorCode ? { providerErrorCode } : {};
    if (messageId && /^[0-9a-f-]{36}$/i.test(messageId)) await updateSmsDeliveryStatus(workerContext, { businessId, providerMessageId, providerStatus: body.MessageStatus, ...errorCode, messageId });
    else if (notificationId && /^[0-9a-f-]{36}$/i.test(notificationId)) await updateNotificationDeliveryStatus(workerContext, { businessId, notificationId, providerMessageId, providerStatus: body.MessageStatus, ...(providerPrice !== undefined ? { providerPrice } : {}), ...(providerPriceUnit ? { providerPriceUnit } : {}), ...(providerCostUsd !== undefined ? { providerCostUsd } : {}), ...(body.NumSegments !== undefined ? { providerNumSegments: body.NumSegments } : {}) });
    else if (operatorDeliveryId && /^[0-9a-f-]{36}$/i.test(operatorDeliveryId)) await updateOperatorNotificationDeliveryStatus(workerContext, { businessId, deliveryId: operatorDeliveryId, providerMessageId, providerStatus: body.MessageStatus, ...(providerPrice !== undefined ? { providerPrice } : {}), ...(providerPriceUnit ? { providerPriceUnit } : {}), ...(providerCostUsd !== undefined ? { providerCostUsd } : {}), ...(body.NumSegments !== undefined ? { providerNumSegments: body.NumSegments } : {}) });
    else await updateSmsDeliveryStatus(workerContext, { businessId, providerMessageId, providerStatus: body.MessageStatus, ...errorCode });
    return NextResponse.json({ ok: true });
  } catch (error) {
    // Twilio tries a status callback again only when it can't connect, unless its URL asks for more (docs/features/sms.md).
    return failedTwilioWebhook(error, { route: ROUTE, operation: "twilio.status", messageSid });
  }
}
