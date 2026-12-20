import { and, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";

import { contacts, conversationSessions, conversations, enqueueOutbox, messages, providerEvents, smsConsentEvents, withBusinessTransaction, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { brandLinks, contactEmailFor, deliveryProviderStatus, failedSmsProviderStatus, isTerminalTwilioMessageStatus, mapTwilioStatusToMessageStatus, normalizeTwilioMessageStatus, shouldApplyMessageStatusTransition, smsFailureReason, type SmsFailure, type SmsHoldReason, type TextMedia } from "@lobbystack/shared";

import { deploymentAppName } from "./branding";
import { findOrCreateContactByPhone, setContactBlockInTransaction } from "./contacts";
import type { DomainContext } from "./context";
import { contentExpiryForPlan, isContentRetentionEnabled, resolveBusinessBillingPlan } from "./contentRetentionPolicy";
import { queueMessageTranslationInTransaction } from "./conversationTranslations";
import { queueOperatorAlertInTransaction } from "./notifications";
import { emitWebhookEventInTransaction } from "./publicApi/webhooks";
import { businessSmsNumber } from "./smsSender";
import { textCodeInTransaction } from "./textCodes";
import { textReplyFilteredInTransaction } from "./textReplies/filtered";
import { prepareTextReplyInTransaction } from "./textReplies/prepare";
import { settleTextReplyMessageInTransaction } from "./textReplies/usage";
import { recordUnitEconomicsEventInTransaction } from "./unitEconomics";
import { requireBusinessAdmin, requireBusinessMembership } from "../authz";

// The FCC's seven opt-out words (STOP, QUIT, END, REVOKE, OPT OUT, CANCEL,
// UNSUBSCRIBE; rules in force since 2026-11-25), Twilio's STOPALL, and ARRÊT,
// the French STOP that Canadian texters use. "OPT OUT" and "opt-out" read as
// OPTOUT, and accents fold, so ARRÊT, arrêt and ARRET are one word.
const SMS_STOP_KEYWORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "END", "QUIT", "CANCEL", "REVOKE", "OPTOUT", "ARRET"]);
const SMS_START_KEYWORDS = new Set(["START", "UNSTOP", "SUBSCRIBE"]);
/** HELP, and AIDE, the French HELP. */
const SMS_HELP_KEYWORDS = new Set(["HELP", "AIDE"]);
/**
 * The French words, answered in French. Twilio's own opt-out knows only the
 * English words, so it neither blocks nor confirms ARRÊT: LobbyStack opts the
 * texter out and sends the one confirmation itself.
 */
const SMS_FRENCH_KEYWORDS = new Set(["ARRET", "AIDE"]);

export type SmsConsentUpdate = { status: "subscribed" | "opted_out"; source: string };
/** A fixed reply to a keyword; "stop" confirms an opt-out Twilio doesn't confirm (ARRÊT). */
export type SmsKeywordReply = { body: string; kind: "help" | "start" | "stop" };

/** A text as one keyword: accents folded, uppercase, letters and digits only ("Arrêt !" is ARRET). */
export function normalizeSmsKeyword(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function classifySmsConsentUpdate(input: { body: string; optOutType?: string }): SmsConsentUpdate | null {
  const normalizedOptOutType = input.optOutType?.trim().toUpperCase();
  if (normalizedOptOutType) {
    if (SMS_STOP_KEYWORDS.has(normalizedOptOutType)) return { status: "opted_out", source: `twilio_opt_out:${normalizedOptOutType}` };
    if (SMS_START_KEYWORDS.has(normalizedOptOutType)) return { status: "subscribed", source: `twilio_opt_out:${normalizedOptOutType}` };
  }
  const normalizedBody = normalizeSmsKeyword(input.body ?? "");
  if (SMS_STOP_KEYWORDS.has(normalizedBody)) return { status: "opted_out", source: `keyword:${normalizedBody}` };
  if (SMS_START_KEYWORDS.has(normalizedBody)) return { status: "subscribed", source: `keyword:${normalizedBody}` };
  return null;
}

// The compliance replies open with the deployment's name (deploymentAppName),
// as carriers expect the sender to be named. They are part of the registered
// SMS campaign, so update the registration when the wording or name changes.

/** The HELP reply, with the deployment's name, address and website (see docs/branding.md). */
export function smsHelpReply(appName: string): string {
  const links = brandLinks();
  return `${appName}: For help, contact ${contactEmailFor(links, "sms")} or visit ${links.siteUrl}. Reply STOP to opt out.`;
}

export function smsStartReply(appName: string): string {
  return `${appName}: You are subscribed again. Reply HELP for help or STOP to opt out.`;
}

// The French replies spell ARRET without its accent and avoid letters such as
// ê, so they stay in the cheaper GSM-7 encoding like the English ones.

/** The HELP reply in French, for AIDE. */
export function smsHelpReplyFrench(appName: string): string {
  const links = brandLinks();
  return `${appName} : Pour de l'aide, écrivez à ${contactEmailFor(links, "sms")} ou visitez ${links.siteUrl}. Répondez ARRET pour ne plus recevoir de textos.`;
}

/** The one confirmation of ARRÊT, which Twilio doesn't send. */
export function smsStopReplyFrench(appName: string): string {
  return `${appName} : Vous ne recevrez plus de textos de ce numéro. Répondez START pour les recevoir de nouveau.`;
}

/** The one confirmation of OPT OUT in two words, which Twilio doesn't take as its OPTOUT and so doesn't send. */
export function smsStopReply(appName: string): string {
  return `${appName}: You won't get any more texts from this number. Reply START to get them again.`;
}

/** Whether a text is a French keyword, so its reply goes out in French. */
function isFrenchKeyword(keyword: string): boolean {
  return SMS_FRENCH_KEYWORDS.has(keyword);
}

/**
 * OPT OUT written as two words ("opt out", "Opt-Out"): an opt-out the FCC
 * names, but Twilio's keywords can't hold a space, so Twilio takes only
 * OPTOUT, which it confirms itself. The words around it may only be
 * punctuation.
 */
function isOptOutInTwoWords(body: string): boolean {
  return /^\s*opt[\s_.\-]+out[\s.!]*$/i.test(body);
}

export function classifySmsKeywordReply(input: { body: string; optOutType?: string }, appName: string): SmsKeywordReply | null {
  const normalizedOptOutType = input.optOutType?.trim().toUpperCase();
  const normalizedBody = normalizeSmsKeyword(input.body ?? "");
  const keyword = normalizedOptOutType || normalizedBody;
  if (SMS_HELP_KEYWORDS.has(keyword)) return { body: isFrenchKeyword(keyword) ? smsHelpReplyFrench(appName) : smsHelpReply(appName), kind: "help" };
  if (SMS_START_KEYWORDS.has(keyword)) return { body: smsStartReply(appName), kind: "start" };
  if (isFrenchKeyword(keyword) && SMS_STOP_KEYWORDS.has(keyword)) return { body: smsStopReplyFrench(appName), kind: "stop" };
  if (!normalizedOptOutType && isOptOutInTwoWords(input.body ?? "")) return { body: smsStopReply(appName), kind: "stop" };
  return null;
}

/**
 * Stops the alerts by text a team member agreed to, when their phone texts
 * an opt-out word (STOP, ARRÊT, OPT OUT and the rest) to a number the alerts
 * come from: the business's own number (`businessId`), or the shared sender
 * (no business), which texts the alerts of every business without a number
 * of its own (migration 0193). Records a consent event for each; they turn
 * alerts by text back on, agreeing again, on the Notifications screen.
 * Returns how many businesses' alerts it stopped.
 */
async function stopOperatorAlertTextsInTransaction(tx: DatabaseTransaction, input: { phone: string; source: string; businessId: string | null }): Promise<number> {
  const result = await tx.execute<{ stopped: number }>(sql`select app.revoke_operator_alert_texts(${input.phone}, ${input.source}, ${input.businessId}::uuid) as stopped`);
  return Number(result.rows[0]?.stopped ?? 0);
}

/** Whether a text is only a keyword (STOP, HELP, START, ARRÊT and the rest), which nothing but the fixed replies answers. */
export function isSmsKeyword(body: string): boolean {
  const keyword = normalizeSmsKeyword(body);
  return SMS_STOP_KEYWORDS.has(keyword) || SMS_START_KEYWORDS.has(keyword) || SMS_HELP_KEYWORDS.has(keyword);
}

/** Marks a contact's consent status as set by a text to the shared sender: "shared_sender:STOP". */
const SHARED_SENDER_SOURCE = "shared_sender";
/** The shared sender's HELP reply, with the deployment's name and its own address when it sets one. */
export function sharedSenderHelpReply(appName: string): string {
  return `${appName}: For help with an appointment, call the business you booked with. For anything else, email ${contactEmailFor(brandLinks(), "sms")}. Reply STOP to opt out.`;
}
export function sharedSenderStartReply(appName: string): string {
  return `${appName}: You can get texts from this number again. Reply HELP for help or STOP to opt out.`;
}
/** The shared sender's HELP reply in French, for AIDE. */
export function sharedSenderHelpReplyFrench(appName: string): string {
  return `${appName} : Pour de l'aide avec un rendez-vous, appelez l'entreprise qui l'a pris. Pour toute autre question, écrivez à ${contactEmailFor(brandLinks(), "sms")}. Répondez ARRET pour ne plus recevoir de textos.`;
}

/**
 * Handles a text a phone sent to the shared sender, the number that texts for
 * every cloud business without a number of its own (see resolveSmsSender).
 * No business owns it and it holds no conversations, so it answers only STOP,
 * START and HELP; anything else gets no reply and isn't stored.
 *
 * Twilio blocks every text from the shared number to a phone that sent STOP,
 * so STOP opts the phone out at every business that has it as a contact,
 * keeping the status each contact had. START undoes exactly that: a contact
 * the STOP opted out gets its earlier status back (subscribed, declined, or
 * never asked). A contact that opted out some other way, such as STOP to a
 * business's own number, stays opted out. Returns the reply to send back
 * for HELP and START.
 */
export async function receiveSharedSenderSms(
  context: DomainContext,
  input: { from: string; body: string; optOutType?: string },
): Promise<{ reply: string | null; contactsChanged: number }> {
  const consentUpdate = classifySmsConsentUpdate(input);
  const appName = await deploymentAppName(context.db);
  const keywordReply = classifySmsKeywordReply(input, appName);
  const french = isFrenchKeyword(normalizeSmsKeyword(input.body ?? ""));
  const reply = keywordReply?.kind === "help" ? (french ? sharedSenderHelpReplyFrench(appName) : sharedSenderHelpReply(appName)) : keywordReply?.kind === "start" ? sharedSenderStartReply(appName) : null;
  if (!consentUpdate) return { reply, contactsChanged: 0 };
  // "keyword:STOP" or "twilio_opt_out:STOP" becomes "shared_sender:STOP".
  const source = `${SHARED_SENDER_SOURCE}:${consentUpdate.source.slice(consentUpdate.source.indexOf(":") + 1)}`;
  const listed = await withBusinessTransaction(context.db, { actorType: "worker" }, async (tx) => await tx.execute<{ business_id: string }>(sql`select app.list_businesses_by_contact_phone(${input.from}) as business_id`));
  let contactsChanged = 0;
  // One transaction per business, so each change runs under that business's
  // RLS context. Both changes are idempotent, so a retried webhook finishes
  // any business a failure skipped.
  for (const { business_id: businessId } of listed.rows) {
    contactsChanged += await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (tx) => consentUpdate.status === "opted_out"
      ? await optOutForSharedSender(tx, { businessId, phone: input.from, source })
      : await restoreAfterSharedSenderOptOut(tx, { businessId, phone: input.from, source }));
  }
  // A team member's phone gets alerts from this number too: an opt-out stops them, START doesn't bring them back.
  const alertsStopped = consentUpdate.status === "opted_out"
    ? await withBusinessTransaction(context.db, { actorType: "worker" }, async (tx) => await stopOperatorAlertTextsInTransaction(tx, { phone: input.from, source, businessId: null }))
    : 0;
  // ARRÊT and OPT OUT get one confirmation: when they opted out a contact or
  // stopped alerts, or when no business has the phone as a contact. A
  // repeated one changes nothing and gets none.
  if (keywordReply?.kind === "stop") return { reply: contactsChanged > 0 || alertsStopped > 0 || listed.rows.length === 0 ? keywordReply.body : null, contactsChanged };
  return { reply, contactsChanged };
}

async function optOutForSharedSender(tx: DatabaseTransaction, input: { businessId: string; phone: string; source: string }): Promise<number> {
  const now = new Date();
  // SET reads the row as it was, so the old status is what gets kept.
  const changed = await tx.update(contacts)
    .set({ smsConsentStatusBeforeOptOut: sql`${contacts.smsConsentStatus}`, smsConsentStatus: "opted_out", smsConsentSource: input.source, smsConsentUpdatedAt: now, updatedAt: now })
    .where(and(eq(contacts.businessId, input.businessId), eq(contacts.phone, input.phone), or(isNull(contacts.smsConsentStatus), ne(contacts.smsConsentStatus, "opted_out"))))
    .returning({ id: contacts.id });
  for (const contact of changed) await tx.insert(smsConsentEvents).values({ businessId: input.businessId, contactId: contact.id, phone: input.phone, recipientType: "contact", action: "opted_out", source: input.source });
  return changed.length;
}

async function restoreAfterSharedSenderOptOut(tx: DatabaseTransaction, input: { businessId: string; phone: string; source: string }): Promise<number> {
  const now = new Date();
  const restored = await tx.update(contacts)
    .set({ smsConsentStatus: sql`${contacts.smsConsentStatusBeforeOptOut}`, smsConsentStatusBeforeOptOut: null, smsConsentSource: input.source, smsConsentUpdatedAt: now, updatedAt: now })
    .where(and(eq(contacts.businessId, input.businessId), eq(contacts.phone, input.phone), eq(contacts.smsConsentStatus, "opted_out"), sql`starts_with(${contacts.smsConsentSource}, ${`${SHARED_SENDER_SOURCE}:`})`))
    .returning({ id: contacts.id, status: contacts.smsConsentStatus });
  for (const contact of restored) await tx.insert(smsConsentEvents).values({ businessId: input.businessId, contactId: contact.id, phone: input.phone, recipientType: "contact", action: contact.status === "subscribed" ? "resubscribed" : "opt_out_cleared", source: input.source });
  return restored.length;
}

/** The alert a text the receptionist doesn't answer gets, once per text: the only one before replies. */
export function unansweredTextAlert(businessId: string, messageId: string) {
  return { businessId, eventKind: "pausedSms" as const, eventKey: `pausedSms:${messageId}`, subject: "New message needs a reply", body: "A customer sent a message. Open the inbox to respond." };
}

export async function receiveInboundSms(
  context: DomainContext,
  input: {
    businessId: string; providerMessageId: string; from: string; to: string; body: string; payload: Record<string, unknown>;
    /** The pictures and files it came with, by their SIDs at Twilio (twilioInboundMedia), which Messages shows. */
    media?: ReadonlyArray<TextMedia>;
    /** The deployment's AI_TEXT_REPLIES_ENABLED: with it on, a text the business answers queues the reply job instead of the alert. */
    textReplies?: boolean;
  },
): Promise<{ messageId?: string; duplicate: boolean }> {
  const appName = await deploymentAppName(context.db);
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [providerEvent] = await tx.insert(providerEvents).values({
      provider: "twilio",
      providerEventId: input.providerMessageId,
      eventType: "sms.received",
      businessId: input.businessId,
      payload: input.payload,
    }).onConflictDoNothing({ target: [providerEvents.provider, providerEvents.providerEventId] }).returning({ id: providerEvents.id });
    if (!providerEvent) return { duplicate: true };

    const { contact, created: contactCreated } = await findOrCreateContactByPhone(tx, { businessId: input.businessId, phone: input.from });
    if (contactCreated) await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "contact.created", resourceId: contact.id });
    // A new text conversation names the receptionist of the number texted, so
    // Messages lists it under that receptionist; the team answers texts. Texts
    // to the shared sender, or to a paused receptionist's number, get the default.
    // A released number keeps its row as 'reclaimed', and a business can buy the
    // same number again (migration 0124), so only the row in use names one.
    const textedReceptionist = sql`(select app.effective_receptionist(number.business_id, number.receptionist_id) from public.phone_numbers number where number.business_id = ${input.businessId}::uuid and number.e164 = ${input.to} and number.status <> 'reclaimed' order by number.created_at desc, number.id limit 1)`;
    // A text that holds a sign's code or a listing's MLS® number is about the
    // receptionist the code names (textCodes.ts): its conversation, new or
    // open, goes to that one, or to the default while it's paused or archived.
    const coded = await textCodeInTransaction(tx, { businessId: input.businessId, bodies: [input.body] });
    const codedReceptionist = coded ? sql`app.effective_receptionist(${input.businessId}::uuid, ${coded.receptionistId}::uuid)` : undefined;
    const conversation = (await tx.select({ id: conversations.id, automationState: conversations.automationState }).from(conversations).where(and(eq(conversations.businessId, input.businessId), eq(conversations.contactId, contact.id), eq(conversations.channel, "sms"), eq(conversations.status, "open"))).orderBy(sql`${conversations.updatedAt} desc`).limit(1))[0] ?? (await tx.insert(conversations).values({ businessId: input.businessId, contactId: contact.id, channel: "sms", status: "open", automationState: "ai_active", receptionistId: codedReceptionist ?? textedReceptionist }).returning({ id: conversations.id, automationState: conversations.automationState }))[0];
    if (!conversation) throw new Error("Inbound SMS conversation could not be created.");
    const session = (await tx.select({ id: conversationSessions.id }).from(conversationSessions).where(and(eq(conversationSessions.businessId, input.businessId), eq(conversationSessions.conversationId, conversation.id), eq(conversationSessions.status, "open"))).orderBy(sql`${conversationSessions.startedAt} desc`).limit(1))[0] ?? (await tx.insert(conversationSessions).values({ businessId: input.businessId, conversationId: conversation.id, channel: "sms", status: "open" }).returning({ id: conversationSessions.id }))[0];
    if (!session) throw new Error("Inbound SMS session could not be created.");
    const retentionPlan = isContentRetentionEnabled() ? await resolveBusinessBillingPlan(tx, input.businessId) : null;
    const contentExpiresAt = retentionPlan ? contentExpiryForPlan(retentionPlan, "messages") : null;
    const [message] = await tx.insert(messages).values({ businessId: input.businessId, conversationId: conversation.id, conversationSessionId: session.id, direction: "inbound", channel: "sms", body: input.body, media: input.media?.length ? input.media.map(({ sid, contentType }) => ({ sid, contentType })) : null, contentExpiresAt, providerMessageId: input.providerMessageId, status: "received" }).onConflictDoNothing({ target: messages.providerMessageId }).returning({ id: messages.id });
    if (!message) {
      const existing = (await tx.select({ id: messages.id }).from(messages).where(and(eq(messages.businessId, input.businessId), eq(messages.providerMessageId, input.providerMessageId))).limit(1))[0];
      if (!existing) throw new Error("Inbound SMS message could not be persisted.");
      await tx.update(providerEvents).set({ status: "processed", updatedAt: new Date() }).where(eq(providerEvents.id, providerEvent.id));
      return { messageId: existing.id, duplicate: false };
    }
    // A customer's text brings an archived conversation back to the Messages list, and one with a code moves it.
    await tx.update(conversations).set({ updatedAt: new Date(), archivedAt: null, ...(codedReceptionist ? { receptionistId: codedReceptionist } : {}) }).where(and(eq(conversations.id, conversation.id), eq(conversations.businessId, input.businessId)));
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "message", aggregateId: message.id, dedupeKey: `message:${message.id}:created`, payload: { type: "message.upserted", entityId: message.id, conversationId: conversation.id } });
    await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "text.received", resourceId: message.id });
    // Translated into the business's language like every message, with the keyword reply below.
    await queueMessageTranslationInTransaction(tx, { businessId: input.businessId, conversationId: conversation.id, messageId: message.id });
    const optOutType = typeof input.payload?.OptOutType === "string" && input.payload.OptOutType ? input.payload.OptOutType : undefined;
    const consentUpdate = classifySmsConsentUpdate({ body: input.body, ...(optOutType !== undefined ? { optOutType } : {}) });
    const keywordReply = classifySmsKeywordReply({ body: input.body, ...(optOutType !== undefined ? { optOutType } : {}) }, appName);
    if (consentUpdate) {
      const now = new Date();
      await tx.update(contacts).set({ smsConsentStatus: consentUpdate.status, smsConsentSource: consentUpdate.source, smsConsentUpdatedAt: now, updatedAt: now }).where(and(eq(contacts.id, contact.id), eq(contacts.businessId, input.businessId)));
      await tx.insert(smsConsentEvents).values({ businessId: input.businessId, contactId: contact.id, phone: input.from, recipientType: "contact", action: consentUpdate.status === "opted_out" ? "opted_out" : "resubscribed", source: consentUpdate.source });
      // A team member who texts an opt-out word to their business's number stops its alerts by text too.
      if (consentUpdate.status === "opted_out") await stopOperatorAlertTextsInTransaction(tx, { phone: input.from, source: consentUpdate.source, businessId: input.businessId });
    }
    const optedOut = Boolean(contact.operatorBlockedAt) || consentUpdate?.status === "opted_out" || (contact.smsConsentStatus === "opted_out" && !consentUpdate);
    // ARRÊT gets one confirmation, when it opts the texter out; a repeated
    // ARRÊT, or one from a blocked contact, gets none.
    const confirmsOptOut = keywordReply?.kind === "stop" && consentUpdate?.status === "opted_out" && contact.smsConsentStatus !== "opted_out" && !contact.operatorBlockedAt;
    if (keywordReply && (!optedOut || confirmsOptOut)) {
      const [replyMessage] = await tx.insert(messages).values({ businessId: input.businessId, conversationId: conversation.id, conversationSessionId: session.id, direction: "outbound", channel: "sms", body: keywordReply.body, contentExpiresAt, aiGenerated: false, status: "queued", providerStatus: "compliance_reply" }).returning({ id: messages.id });
      if (replyMessage) {
        await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "message", aggregateId: replyMessage.id, dedupeKey: `message:${replyMessage.id}:created`, payload: { type: "message.upserted", entityId: replyMessage.id, conversationId: conversation.id } });
        await enqueueOutbox(tx, { topic: "sms.send", businessId: input.businessId, aggregateType: "message", aggregateId: replyMessage.id, dedupeKey: `message:${replyMessage.id}:send`, payload: { messageId: replyMessage.id } });
      }
    }
    if (!optedOut && keywordReply === null) {
      // With replies on, the receptionist may answer it instead (textReplies/prepare.ts); its job alerts the team if it doesn't.
      const answering = input.textReplies === true && await prepareTextReplyInTransaction(tx, { businessId: input.businessId, conversationId: conversation.id, messageId: message.id, to: input.to, hasMedia: Number(input.payload.NumMedia ?? 0) > 0 });
      if (!answering) await queueOperatorAlertInTransaction(tx, unansweredTextAlert(input.businessId, message.id));
    }
    await tx.update(providerEvents).set({ status: "processed", updatedAt: new Date() }).where(eq(providerEvents.id, providerEvent.id));
    return { messageId: message.id, duplicate: false };
  });
}

const smsDeliveryLeaseMs = 10 * 60_000;

export async function claimSmsDelivery(context: DomainContext, input: { businessId: string; messageId: string }): Promise<boolean> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const staleBefore = new Date(Date.now() - smsDeliveryLeaseMs);
    const rows = await tx.update(messages)
      .set({ status: "sending", revision: sql`${messages.revision} + 1`, updatedAt: new Date() })
      .where(and(
        eq(messages.id, input.messageId),
        eq(messages.businessId, input.businessId),
        eq(messages.direction, "outbound"),
        eq(messages.channel, "sms"),
        or(eq(messages.status, "queued"), and(eq(messages.status, "sending"), lt(messages.updatedAt, staleBefore))),
      ))
      .returning({ id: messages.id });
    return rows.length > 0;
  });
}

/** When a send holds this message, the time its lease ends and another run may claim it. */
export async function smsDeliveryLeaseEndsAt(context: DomainContext, input: { businessId: string; messageId: string }): Promise<Date | null> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const row = (await tx.select({ updatedAt: messages.updatedAt }).from(messages).where(and(eq(messages.id, input.messageId), eq(messages.businessId, input.businessId), eq(messages.direction, "outbound"), eq(messages.channel, "sms"), eq(messages.status, "sending"))).limit(1))[0];
    return row ? new Date(row.updatedAt.getTime() + smsDeliveryLeaseMs) : null;
  });
}

/** Whether a text can go to a conversation's contact now: where to and from, or why not. */
export type SmsReach = { ok: true; to: string; from: string } | { ok: false; reason: SmsHoldReason };

/**
 * Whether a text can go to a conversation's contact now, by the rules every
 * text to a contact follows, whether a team member is writing it or the
 * worker is about to send it. A text the business starts needs the contact's
 * yes. HELP and START answers don't, and neither does a reply in a
 * conversation the contact texted: declining was about appointment texts, so
 * only an opt-out stops it. A blocked contact gets nothing.
 */
export async function loadSmsReachInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; complianceReply?: boolean }): Promise<SmsReach> {
  const [contact] = await tx.select({ phone: contacts.phone, blockedAt: contacts.operatorBlockedAt, consent: contacts.smsConsentStatus })
    .from(conversations)
    .innerJoin(contacts, and(eq(contacts.id, conversations.contactId), eq(contacts.businessId, input.businessId)))
    .where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId)))
    .limit(1);
  if (!contact?.phone) return { ok: false, reason: "no_phone" };
  if (contact.blockedAt) return { ok: false, reason: "blocked" };
  if (!input.complianceReply && contact.consent !== "subscribed") {
    const replyAllowed = contact.consent === null || contact.consent === "declined";
    const [contactText] = replyAllowed ? await tx.select({ id: messages.id }).from(messages).where(and(eq(messages.businessId, input.businessId), eq(messages.conversationId, input.conversationId), eq(messages.direction, "inbound"), eq(messages.channel, "sms"))).limit(1) : [];
    if (!contactText) return { ok: false, reason: contact.consent === "opted_out" ? "opted_out" : "no_consent" };
  }
  // A conversation is the business's own, so it never goes through the shared sender.
  const sender = await businessSmsNumber(tx, input.businessId);
  if (!sender) return { ok: false, reason: "no_sender" };
  return { ok: true, to: contact.phone, from: sender };
}

const smsHoldMessages: Record<SmsHoldReason, string> = {
  no_phone: "This contact has no phone number to text.",
  blocked: "This contact is blocked, so they don't get texts.",
  opted_out: "This contact texted STOP, so they don't get texts.",
  no_consent: "This contact hasn't agreed to texts or texted you in this conversation, so you can't text them.",
  no_sender: "This business has no number that can send texts.",
};

/** The refusal of a team member's text that can't reach the contact, with the reason in its code: "sms_opted_out". */
export function smsHoldError(reason: SmsHoldReason): Error & { status: number; code: string } {
  return Object.assign(new Error(smsHoldMessages[reason]), { status: 409, code: `sms_${reason}` });
}

/** What the worker does with a claimed text: send it, fail it with the reason it's held, or nothing (null) when it's gone. */
export type SmsDeliveryTarget = { ok: true; to: string; from: string; body: string } | { ok: false; reason: SmsHoldReason };

/**
 * Where and what to text for a queued outbound text, or why it can't go out
 * (see loadSmsReachInTransaction). Null when the text is gone or no longer
 * waits to be sent.
 */
export async function loadSmsDeliveryTarget(db: Database, input: { businessId: string; messageId: string }): Promise<SmsDeliveryTarget | null> {
  return await withBusinessTransaction(db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [message] = await tx.select({ conversationId: messages.conversationId, body: messages.body, providerStatus: messages.providerStatus }).from(messages).where(and(eq(messages.id, input.messageId), eq(messages.businessId, input.businessId), eq(messages.direction, "outbound"), eq(messages.channel, "sms"), inArray(messages.status, ["queued", "sending"]))).limit(1);
    if (!message) return null;
    const reach = await loadSmsReachInTransaction(tx, { businessId: input.businessId, conversationId: message.conversationId, complianceReply: message.providerStatus === "compliance_reply" });
    return reach.ok ? { ...reach, body: message.body } : reach;
  });
}

/**
 * Blocks or unblocks a contact from Contacts or its page, which blocks its
 * calls as well as its texts (setContactBlockInTransaction). Owners and
 * admins only. False when the business has no such contact.
 */
export async function setContactSmsManualBlock(
  context: DomainContext,
  input: { userId: string; businessId: string; contactId: string; blocked: boolean },
): Promise<boolean> {
  return await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessAdmin(tx, input);
    return (await setContactBlockInTransaction(tx, { businessId: input.businessId, contactId: input.contactId, blocked: input.blocked, userId: input.userId, source: "contacts" })) !== null;
  });
}

/** Whether a text to a customer went out with this change: Twilio took it, sent or delivered it, for the first time. */
function textWentOut(from: string, to: string): boolean {
  return (from === "queued" || from === "sending") && (to === "sent" || to === "delivered" || to === "undelivered");
}

/** Records that Twilio took a text, which sends text.sent to the webhooks that want it. */
export async function markSmsSent(context: DomainContext, input: { businessId: string; messageId: string; providerMessageId: string }): Promise<void> {
  await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    // Locked, so this and a status callback for the same text can't both see it go out.
    const current = (await tx.select({ status: messages.status, providerMessageId: messages.providerMessageId }).from(messages).where(and(eq(messages.id, input.messageId), eq(messages.businessId, input.businessId))).limit(1).for("update"))[0];
    if (!current) return;
    const applySent = shouldApplyMessageStatusTransition(current.status, "sent");
    await tx.update(messages).set({ ...(current.providerMessageId ? {} : { providerMessageId: input.providerMessageId }), ...(applySent ? { status: "sent", providerStatus: "sent" } : {}), revision: sql`${messages.revision} + 1`, updatedAt: new Date() }).where(and(eq(messages.id, input.messageId), eq(messages.businessId, input.businessId)));
    if (!applySent) return;
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "message", aggregateId: input.messageId, dedupeKey: `message:${input.messageId}:sent:${input.providerMessageId}`, payload: { type: "message.deliveryUpdated", entityId: input.messageId } });
    if (textWentOut(current.status, "sent")) await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "text.sent", resourceId: input.messageId });
    await enqueueOutbox(tx, { topic: "sms.syncPrice", businessId: input.businessId, aggregateType: "message", aggregateId: input.messageId, dedupeKey: `message:${input.messageId}:price:sent`, payload: { providerMessageId: input.providerMessageId, providerStatus: "sent" } });
  });
}

export async function releaseSmsDelivery(context: DomainContext, input: { businessId: string; messageId: string }): Promise<void> {
  await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    await tx.update(messages)
      .set({ status: "queued", revision: sql`${messages.revision} + 1`, updatedAt: new Date() })
      .where(and(eq(messages.id, input.messageId), eq(messages.businessId, input.businessId), eq(messages.status, "sending")));
  });
}

async function queueSmsFailedAlertInTransaction(tx: DatabaseTransaction, input: { businessId: string; messageId: string }): Promise<void> {
  await queueOperatorAlertInTransaction(tx, { businessId: input.businessId, eventKind: "smsFailed", eventKey: `smsFailed:${input.messageId}`, subject: "SMS delivery failed", body: "A message could not be delivered. Open the inbox to review it." });
}

/**
 * Fails a claimed text that won't go out, keeping why in its provider status
 * (see failedSmsProviderStatus): the contact can't get texts now, such as
 * after texting STOP, Twilio refused the number, or the last try to send it
 * failed. The thread shows the reason, and the team gets the failed-text alert.
 * A reply of the receptionist's that never left gives back its segments.
 */
export async function markSmsFailed(context: DomainContext, input: { businessId: string; messageId: string; failure: SmsFailure }): Promise<void> {
  await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [failed] = await tx.update(messages)
      .set({ status: "failed", providerStatus: failedSmsProviderStatus(input.failure), revision: sql`${messages.revision} + 1`, updatedAt: new Date() })
      .where(and(eq(messages.id, input.messageId), eq(messages.businessId, input.businessId), eq(messages.status, "sending")))
      .returning({ id: messages.id, aiGenerated: messages.aiGenerated });
    if (!failed) return;
    if (failed.aiGenerated) await settleTextReplyMessageInTransaction(tx, { businessId: input.businessId, replyMessageId: failed.id, segments: 0 });
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "message", aggregateId: failed.id, dedupeKey: `message:${failed.id}:delivery:failed`, payload: { type: "message.deliveryUpdated", entityId: failed.id } });
    await queueSmsFailedAlertInTransaction(tx, { businessId: input.businessId, messageId: failed.id });
  });
}

/**
 * Saves what Twilio's status callback says of a text the business sent: its
 * status, and for one Twilio couldn't deliver, the error it gave
 * (providerErrorCode). A reply of the receptionist's that a carrier filtered
 * goes to the team (textReplies/filtered.ts). False when the business has no
 * such text, or the status would take it back.
 */
export async function updateSmsDeliveryStatus(
  context: DomainContext,
  input: { businessId: string; providerMessageId: string; providerStatus: string; providerErrorCode?: string; messageId?: string },
): Promise<boolean> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const current = (await tx.select({ id: messages.id, status: messages.status, direction: messages.direction, conversationId: messages.conversationId, aiGenerated: messages.aiGenerated })
      .from(messages)
      .where(and(eq(messages.businessId, input.businessId), input.messageId ? eq(messages.id, input.messageId) : eq(messages.providerMessageId, input.providerMessageId)))
      .limit(1)
      // Locked, so this and the sending job's record of the same text can't both see it go out.
      .for("update"))[0];
    if (!current) {
      return false;
    }

    const nextStatus = mapTwilioStatusToMessageStatus(input.providerStatus);
    if (!shouldApplyMessageStatusTransition(current.status, nextStatus)) {
      return false;
    }

    const providerStatus = deliveryProviderStatus(input.providerStatus, input.providerErrorCode);
    await tx.update(messages).set({
      providerMessageId: input.providerMessageId,
      status: nextStatus,
      providerStatus,
      revision: sql`${messages.revision} + 1`,
      updatedAt: new Date(),
    }).where(and(eq(messages.id, current.id), eq(messages.businessId, input.businessId)));
    await enqueueOutbox(tx, {
      topic: "realtime.publish",
      businessId: input.businessId,
      aggregateType: "message",
      aggregateId: current.id,
      dedupeKey: `message:${current.id}:delivery:${nextStatus}`,
      payload: { type: "message.deliveryUpdated", entityId: current.id },
    });
    if (isTerminalTwilioMessageStatus(input.providerStatus)) {
      await enqueueOutbox(tx, {
        topic: "sms.syncPrice",
        businessId: input.businessId,
        aggregateType: "message",
        aggregateId: current.id,
        dedupeKey: `message:${current.id}:price:${normalizeTwilioMessageStatus(input.providerStatus)}`,
        payload: { providerMessageId: input.providerMessageId, providerStatus: input.providerStatus },
      });
    }
    // Twilio's callback can come before the sending job records that it took the text.
    if (current.direction === "outbound" && textWentOut(current.status, nextStatus)) await emitWebhookEventInTransaction(tx, { businessId: input.businessId, type: "text.sent", resourceId: current.id });
    if (nextStatus === "failed" || nextStatus === "undelivered") await queueSmsFailedAlertInTransaction(tx, { businessId: input.businessId, messageId: current.id });
    if (current.aiGenerated && smsFailureReason(providerStatus) === "filtered") await textReplyFilteredInTransaction(tx, { businessId: input.businessId, conversationId: current.conversationId, replyMessageId: current.id });
    // Twilio sends no failed text, so a reply of the receptionist's it failed gives back its segments.
    if (nextStatus === "failed" && current.aiGenerated) await settleTextReplyMessageInTransaction(tx, { businessId: input.businessId, replyMessageId: current.id, segments: 0 });
    return true;
  });
}

export async function recordSmsProviderPricing(
  context: DomainContext,
  input: { businessId: string; providerMessageId: string; providerUpdatedAt?: string; providerPrice?: number; providerPriceUnit?: string; providerCostUsd?: number; providerNumSegments?: number },
): Promise<boolean> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const [message] = await tx.update(messages).set({
      ...(input.providerUpdatedAt ? { providerUpdatedAt: new Date(input.providerUpdatedAt) } : {}),
      providerPrice: input.providerPrice,
      providerPriceUnit: input.providerPriceUnit,
      providerCostUsd: input.providerCostUsd,
      providerNumSegments: input.providerNumSegments,
      revision: sql`${messages.revision} + 1`,
      updatedAt: new Date(),
    }).where(and(eq(messages.businessId, input.businessId), eq(messages.providerMessageId, input.providerMessageId))).returning({ id: messages.id, revision: messages.revision, status: messages.status, aiGenerated: messages.aiGenerated, conversationId: messages.conversationId, createdAt: messages.createdAt });
    if (!message) return false;
    // A reply of the receptionist's settles its segments on Twilio's count, or on none when Twilio failed to send it.
    if (message.aiGenerated && input.providerNumSegments !== undefined) await settleTextReplyMessageInTransaction(tx, { businessId: input.businessId, replyMessageId: message.id, segments: message.status === "failed" ? 0 : input.providerNumSegments });
    // A reply of the receptionist's costs what any text costs.
    if (input.providerCostUsd !== undefined) {
      await recordUnitEconomicsEventInTransaction(tx, { businessId: input.businessId, eventKey: `sms_provider:${message.id}`, eventKind: "sms_provider", channel: "sms", costUsd: input.providerCostUsd, occurredAt: message.createdAt, ...(input.providerNumSegments !== undefined ? { quantity: input.providerNumSegments, quantityUnit: "segment" } : {}), provider: "twilio", messageId: message.id, conversationId: message.conversationId });
    }
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "message", aggregateId: message.id, dedupeKey: `message:${message.id}:pricing:${message.revision}`, payload: { type: "message.deliveryUpdated", entityId: message.id, revision: message.revision } });
    return true;
  });
}
