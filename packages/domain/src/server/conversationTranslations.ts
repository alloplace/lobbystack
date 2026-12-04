import { randomUUID } from "node:crypto";

import { and, asc, count, desc, eq, gt, isNull, ne, or } from "drizzle-orm";

import { auditLogs, businesses, calls, conversations, conversationSessions, enqueueOutbox, messages, transcripts, withBusinessTransaction, type DatabaseTransaction } from "@lobbystack/db";
import { MESSAGE_TRANSLATION_WAIT_MS, normalizeRuntimeLocale, normalizeSpokenLanguage, type RuntimeLocale, type TranslationLocale } from "@lobbystack/shared";

import { requireBusinessMembership } from "../authz";
import type { DomainContext } from "./context";

// Translated transcripts (docs/features/translations.md). Each business picks
// the language its team reads conversations in, English unless it changes it.
// A call's turns are translated right after the call, in the summary's job; a
// chat's or text conversation's messages as they arrive, by a
// conversation.translate job each new message queues. A turn or message
// carries its translation, the language that's in and the language it was in.
// The language it's in is set once the row has been through translation, so
// a row whose language differs from the business's still waits for one.

/** What retention leaves of a message's body, which has nothing left to translate. */
const EXPIRED_MESSAGE_BODY = "[content expired]";
/** Already-translated turns before the first one to translate that go with it, for context. */
const CONTEXT_TURNS = 6;
/** The messages of a conversation a translation reads: the ones its thread on the Messages page shows. */
const CONVERSATION_MESSAGES = 500;

/** A turn or message to translate, with who said it and, for a call turn, the revision its translation is for. */
export type PendingTranslation = { id: string; speaker: "customer" | "business"; text: string; revision?: number };

/** What the translation of one turn or message brought back. */
export type TranslationOutcome = { id: string; language: string | null; translation: string | null };

/** The turns or messages of a conversation still to translate into the business's language, and the ones just before them. */
export type PendingTranslations = { targetLocale: RuntimeLocale; turns: PendingTranslation[]; context: PendingTranslation[] };
export type PendingCallTranslations = PendingTranslations & { callId: string; conversationId: string | null };
export type PendingConversationTranslations = PendingTranslations & { conversationId: string };

async function translationLocaleOf(tx: DatabaseTransaction, businessId: string): Promise<TranslationLocale> {
  const row = (await tx.select({ locale: businesses.translationLocale }).from(businesses).where(eq(businesses.id, businessId)).limit(1))[0];
  return normalizeRuntimeLocale(row?.locale);
}

/** The business's translation language, or null when it turned translation off. */
export async function loadTranslationLocaleInTransaction(tx: DatabaseTransaction, input: { businessId: string }): Promise<TranslationLocale> {
  const row = (await tx.select({ locale: businesses.translationLocale }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1))[0];
  if (!row) throw Object.assign(new Error("Business not found."), { status: 404, code: "not_found" });
  return normalizeRuntimeLocale(row.locale);
}

/**
 * Changes the business's translation language, or turns translation off with
 * null, and records who changed it. Conversations already translated keep
 * their translations; new ones use the new language.
 */
export async function saveTranslationLocaleInTransaction(tx: DatabaseTransaction, input: { businessId: string; locale: TranslationLocale; audit: { actorUserId?: string | null | undefined; payload?: Record<string, unknown> | undefined } }): Promise<TranslationLocale> {
  const before = await loadTranslationLocaleInTransaction(tx, input);
  if (before === input.locale) return before;
  await tx.update(businesses).set({ translationLocale: input.locale, updatedAt: new Date() }).where(eq(businesses.id, input.businessId));
  await tx.insert(auditLogs).values({ businessId: input.businessId, ...(input.audit.actorUserId ? { actorUserId: input.audit.actorUserId } : {}), eventType: "translation_settings.updated", entityType: "business", entityId: input.businessId, payload: { locale: input.locale, previous: before, ...input.audit.payload } });
  return input.locale;
}

type TranslationRow = PendingTranslation & { translationLocale: string | null };

/**
 * Splits a conversation, oldest first, into the turns still waiting for a
 * translation into the language and the few with words before the first of
 * them. A turn without words still goes: the translation marks it done
 * without asking the model.
 */
function pendingAndContext(rows: TranslationRow[], targetLocale: RuntimeLocale): { turns: PendingTranslation[]; context: PendingTranslation[] } {
  const strip = ({ translationLocale: _locale, ...turn }: TranslationRow): PendingTranslation => turn;
  const first = rows.findIndex((row) => row.translationLocale !== targetLocale);
  if (first < 0) return { turns: [], context: [] };
  return {
    turns: rows.slice(first).filter((row) => row.translationLocale !== targetLocale).map(strip),
    context: rows.slice(0, first).filter((row) => row.text.trim()).slice(-CONTEXT_TURNS).map(strip),
  };
}

function callSpeaker(speaker: string): PendingTranslation["speaker"] {
  return speaker === "caller" || speaker === "user" ? "customer" : "business";
}

/** A call's final turns that retention keeps. */
function keptTurns(input: { businessId: string; callId: string }, now: Date) {
  return and(eq(transcripts.businessId, input.businessId), eq(transcripts.callId, input.callId), eq(transcripts.final, true), or(isNull(transcripts.expiresAt), gt(transcripts.expiresAt, now)));
}

/** A call's kept turns still waiting for a translation into the language. */
function waitingTurns(input: { businessId: string; callId: string }, targetLocale: RuntimeLocale, now: Date) {
  return and(keptTurns(input, now), or(isNull(transcripts.translationLocale), ne(transcripts.translationLocale, targetLocale)));
}

/**
 * The turns of a call still to translate into the business's language, and
 * the translated turns just before them as context. Undefined when the
 * business turned translation off, the call isn't its own, nothing is left
 * to translate, or, with unlessFinalized, the call's summary job already ran:
 * a retried job then leaves the rest to the follow-up job it queued.
 */
export async function loadCallTranslationInput(context: DomainContext, input: { businessId: string; callId: string; unlessFinalized?: boolean }): Promise<PendingCallTranslations | undefined> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const targetLocale = await translationLocaleOf(tx, input.businessId);
    if (!targetLocale) return undefined;
    const call = (await tx.select({ conversationId: calls.conversationId, summaryGeneratedAt: conversationSessions.summaryGeneratedAt }).from(calls)
      .leftJoin(conversationSessions, and(eq(conversationSessions.callId, calls.id), eq(conversationSessions.businessId, calls.businessId)))
      .where(and(eq(calls.id, input.callId), eq(calls.businessId, input.businessId)))
      .limit(1))[0];
    if (!call || (input.unlessFinalized && call.summaryGeneratedAt)) return undefined;
    const rows = await tx.select({ id: transcripts.id, revision: transcripts.revision, speaker: transcripts.speaker, text: transcripts.text, translationLocale: transcripts.translationLocale })
      .from(transcripts)
      .where(keptTurns(input, new Date()))
      .orderBy(asc(transcripts.sequence));
    const split = pendingAndContext(rows.map((row) => ({ ...row, speaker: callSpeaker(row.speaker) })), targetLocale);
    if (!split.turns.length) return undefined;
    return { callId: input.callId, conversationId: call.conversationId, targetLocale, ...split };
  });
}

/**
 * Saves the translations of a call's turns into the language, in the
 * caller's transaction. A turn that changed since it was read keeps waiting
 * for its own translation. Publishes transcript.translated for the call's
 * page unless told not to, as by the summary job, whose own update refreshes it.
 */
export async function saveCallTranslationsInTransaction(tx: DatabaseTransaction, input: { businessId: string; callId: string; targetLocale: RuntimeLocale; turns: Array<TranslationOutcome & { revision: number }>; publish?: boolean }): Promise<number> {
  let saved = 0;
  const now = new Date();
  for (const turn of input.turns) {
    const rows = await tx.update(transcripts)
      .set({ translation: turn.translation, translationLocale: input.targetLocale, sourceLocale: normalizeSpokenLanguage(turn.language), updatedAt: now })
      .where(and(eq(transcripts.id, turn.id), eq(transcripts.businessId, input.businessId), eq(transcripts.callId, input.callId), eq(transcripts.revision, turn.revision)))
      .returning({ id: transcripts.id });
    saved += rows.length;
  }
  if (saved && input.publish !== false) {
    await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "call", aggregateId: input.callId, dedupeKey: `call:${input.callId}:translated:${randomUUID()}`, payload: { type: "transcript.translated", entityId: input.callId } });
  }
  return saved;
}

/** saveCallTranslationsInTransaction in a transaction of its own, for the follow-up job. */
export async function saveCallTranslations(context: DomainContext, input: { businessId: string; callId: string; targetLocale: RuntimeLocale; turns: Array<TranslationOutcome & { revision: number }> }): Promise<number> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => await saveCallTranslationsInTransaction(tx, input));
}

type MessageTranslationState = { body: string; contentExpiresAt: Date | null; translationLocale: string | null };

/** True when retention keeps a message's words: it hasn't blanked them and isn't about to. */
function keptMessage(row: Pick<MessageTranslationState, "body" | "contentExpiresAt">, now: Date): boolean {
  return row.body !== EXPIRED_MESSAGE_BODY && (!row.contentExpiresAt || row.contentExpiresAt > now);
}

/** True when a message still waits for a translation into the language: the business translates, and retention keeps its words. */
export function messageAwaitsTranslation(row: MessageTranslationState, targetLocale: TranslationLocale, now: Date): boolean {
  return targetLocale !== null && row.translationLocale !== targetLocale && keptMessage(row, now);
}

/** The newest messages of a conversation, oldest first: the ones its thread shows and a translation reads. */
async function conversationMessages(tx: DatabaseTransaction, input: { businessId: string; conversationId: string }) {
  const rows = await tx.select({ id: messages.id, direction: messages.direction, body: messages.body, contentExpiresAt: messages.contentExpiresAt, translationLocale: messages.translationLocale })
    .from(messages)
    .where(and(eq(messages.businessId, input.businessId), eq(messages.conversationId, input.conversationId)))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(CONVERSATION_MESSAGES);
  return rows.reverse();
}

/**
 * The messages of a chat or text conversation still to translate into the
 * business's language, oldest first, and the translated ones just before
 * them as context. Undefined when the business turned translation off, the
 * conversation isn't its own or nothing is left to translate.
 */
export async function loadConversationTranslationInput(context: DomainContext, input: { businessId: string; conversationId: string }): Promise<PendingConversationTranslations | undefined> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    const targetLocale = await translationLocaleOf(tx, input.businessId);
    if (!targetLocale) return undefined;
    const now = new Date();
    const rows = (await conversationMessages(tx, input)).filter((row) => keptMessage(row, now));
    const split = pendingAndContext(rows.map((row) => ({ id: row.id, speaker: row.direction === "inbound" ? "customer" as const : "business" as const, text: row.body, translationLocale: row.translationLocale })), targetLocale);
    if (!split.turns.length) return undefined;
    return { conversationId: input.conversationId, targetLocale, ...split };
  });
}

/**
 * Saves the translations of a conversation's messages into the language and
 * publishes message.translated for the Messages page. A message retention
 * blanked meanwhile gets none.
 */
export async function saveMessageTranslations(context: DomainContext, input: { businessId: string; conversationId: string; targetLocale: RuntimeLocale; turns: TranslationOutcome[] }): Promise<number> {
  return await withBusinessTransaction(context.db, { businessId: input.businessId, actorType: "worker" }, async (tx) => {
    let saved = 0;
    const now = new Date();
    for (const turn of input.turns) {
      const rows = await tx.update(messages)
        .set({ translation: turn.translation, translationLocale: input.targetLocale, sourceLocale: normalizeSpokenLanguage(turn.language), updatedAt: now })
        .where(and(eq(messages.id, turn.id), eq(messages.businessId, input.businessId), eq(messages.conversationId, input.conversationId), ne(messages.body, EXPIRED_MESSAGE_BODY)))
        .returning({ id: messages.id });
      saved += rows.length;
    }
    if (saved) {
      await enqueueOutbox(tx, { topic: "realtime.publish", businessId: input.businessId, aggregateType: "conversation", aggregateId: input.conversationId, dedupeKey: `conversation:${input.conversationId}:translated:${randomUUID()}`, payload: { type: "message.translated", entityId: input.conversationId } });
    }
    return saved;
  });
}

type TranslationTarget = { callId: string } | { conversationId: string };

/**
 * Queues a conversation.translate job for a call's turns or a conversation's
 * messages. The key tells requests apart: the same key queues one job.
 */
export async function queueTranslationInTransaction(tx: DatabaseTransaction, input: { businessId: string; target: TranslationTarget; key: string }): Promise<void> {
  const [aggregateType, aggregateId] = "callId" in input.target ? ["call", input.target.callId] : ["conversation", input.target.conversationId];
  await enqueueOutbox(tx, { topic: "conversation.translate", businessId: input.businessId, aggregateType, aggregateId, dedupeKey: `${aggregateType}:${aggregateId}:translate:${input.key}`, payload: { ...input.target } });
}

/**
 * Queues the translation of a new message when the business translates
 * conversations, in the transaction that saves it. The job translates every
 * message of the conversation still waiting, so one that failed before goes
 * with the next.
 */
export async function queueMessageTranslationInTransaction(tx: DatabaseTransaction, input: { businessId: string; conversationId: string; messageId: string }): Promise<boolean> {
  if (!await translationLocaleOf(tx, input.businessId)) return false;
  await queueTranslationInTransaction(tx, { businessId: input.businessId, target: { conversationId: input.conversationId }, key: `message:${input.messageId}` });
  return true;
}

/** One key per minute, so pressing Translate again in that minute queues nothing more. */
function requestKey(now: Date): string {
  return `request:${Math.floor(now.getTime() / 60_000)}`;
}

/**
 * Translates a call's turns into the business's language now: a call from
 * before translation, one whose translation failed, or one translated into
 * the business's earlier language. Anyone on the team who can reply to
 * customers can ask. Null when the business has no such call; queued false
 * when translation is off or nothing is left to translate.
 */
export async function requestCallTranslation(context: DomainContext, input: { userId: string; businessId: string; callId: string }): Promise<{ queued: boolean } | null> {
  return await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessMembership(tx, { userId: input.userId, businessId: input.businessId, minimumRole: "scheduler" });
    const call = (await tx.select({ id: calls.id }).from(calls).where(and(eq(calls.id, input.callId), eq(calls.businessId, input.businessId))).limit(1))[0];
    if (!call) return null;
    const targetLocale = await translationLocaleOf(tx, input.businessId);
    if (!targetLocale) return { queued: false };
    const now = new Date();
    const waiting = (await tx.select({ id: transcripts.id }).from(transcripts).where(waitingTurns(input, targetLocale, now)).limit(1))[0];
    if (!waiting) return { queued: false };
    await queueTranslationInTransaction(tx, { businessId: input.businessId, target: { callId: input.callId }, key: requestKey(now) });
    return { queued: true };
  });
}

/**
 * Translates a chat's or text conversation's messages into the business's
 * language now, as requestCallTranslation does a call's turns.
 */
export async function requestConversationTranslation(context: DomainContext, input: { userId: string; businessId: string; conversationId: string }): Promise<{ queued: boolean } | null> {
  return await withBusinessTransaction(context.db, { userId: input.userId, businessId: input.businessId, actorType: "operator" }, async (tx) => {
    await requireBusinessMembership(tx, { userId: input.userId, businessId: input.businessId, minimumRole: "scheduler" });
    const conversation = (await tx.select({ id: conversations.id }).from(conversations).where(and(eq(conversations.id, input.conversationId), eq(conversations.businessId, input.businessId))).limit(1))[0];
    if (!conversation) return null;
    const targetLocale = await translationLocaleOf(tx, input.businessId);
    if (!targetLocale) return { queued: false };
    const now = new Date();
    if (!(await conversationMessages(tx, input)).some((row) => messageAwaitsTranslation(row, targetLocale, now))) return { queued: false };
    await queueTranslationInTransaction(tx, { businessId: input.businessId, target: { conversationId: input.conversationId }, key: requestKey(now) });
    return { queued: true };
  });
}

/**
 * Where a call's translation stands, for its page: the business's language,
 * how many of its turns still wait for a translation into it, and whether
 * Translate is worth offering, which it is once the call's summary job has
 * run and left turns waiting.
 */
export async function loadCallTranslationStateInTransaction(tx: DatabaseTransaction, input: { businessId: string; callId: string; finalized: boolean }): Promise<{ locale: TranslationLocale; pending: number; requestable: boolean }> {
  const locale = await translationLocaleOf(tx, input.businessId);
  if (!locale) return { locale, pending: 0, requestable: false };
  const pending = (await tx.select({ count: count() }).from(transcripts).where(waitingTurns(input, locale, new Date())))[0]?.count ?? 0;
  return { locale, pending, requestable: input.finalized && pending > 0 };
}

/**
 * Where the translation of the messages a conversation's thread shows
 * stands: the business's language, the messages whose translation is on its
 * way, and whether Translate is worth offering, which it is once a message
 * has waited longer than its translation takes. The server's clock decides
 * both, so a browser's clock that's off changes neither.
 */
export async function loadThreadTranslationStateInTransaction(tx: DatabaseTransaction, input: { businessId: string; messages: Array<MessageTranslationState & { id: string; createdAt: Date }>; now?: Date }): Promise<{ locale: TranslationLocale; translating: Set<string>; requestable: boolean }> {
  const locale = await translationLocaleOf(tx, input.businessId);
  const now = input.now ?? new Date();
  const waiting = input.messages.filter((message) => messageAwaitsTranslation(message, locale, now));
  const late = (message: { createdAt: Date }) => now.getTime() - message.createdAt.getTime() > MESSAGE_TRANSLATION_WAIT_MS;
  return { locale, translating: new Set(waiting.filter((message) => !late(message)).map((message) => message.id)), requestable: waiting.some(late) };
}
