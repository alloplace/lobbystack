import { randomUUID } from "node:crypto";

import type { TextPicture, TextReplyWriter, TextReplyWriting } from "@lobbystack/agent-core";
import type { JobEnvelope } from "@lobbystack/contracts";
import { decideTextReply, getCachedReceptionistSnapshot, holdTextReplyUsage, loadTextReplyWork, phoneNumberOwnReceptionist, queueOperatorAlert, recordAiGenerationEvent, recordAiTrace, recordAssistantOptOut, recordQuietTextReply, saveTextReply, startTextReplyWriting, unansweredTextAlert, type DomainContext, type TextReplyFailure, type TextReplyInterrupted, type TextReplyWork } from "@lobbystack/domain";
import type { TwilioProvider } from "@lobbystack/providers/twilio/twilioProvider";
import { isTextRepliesEnabled, isUuid, receptionistsAreListings, TEXT_PICTURE_READ_MAX_BYTES, textPictureBytesMatch, textRepliesPerDay, textRepliesReadPictures, type BusinessContextSnapshot } from "@lobbystack/shared";
import { logEvent, reportError } from "@lobbystack/telemetry/node";

import type { JobExecution, JobResult } from "./handlers";
import { businessIdOrThrow } from "./jobInput";

// The receptionist's reply to a text (docs/roadmap/sms-ai-replies-design.md,
// "Follow one text through"): the sms.answer job, which the webhook queued 8
// seconds after the text instead of the team's alert. It reads the text,
// decides whether to answer, holds one segment of the business's replies to
// texts and runs the receptionist. While the reply to an older text of the
// conversation is still being written, it waits a few seconds first, so it
// reads what that reply said and did. Until the model runs, a failed try is
// tried again, and the last one alerts the team and gives the segment back.
// The model runs once: its tools may have booked an appointment or taken a
// message, so what came of it is saved with short retries of its own and the
// job never runs the model again. The text's run is marked writing just
// before the model runs, so a try that stopped while it wrote, as when the
// worker restarted, leaves the mark: the next try records the reply as failed
// and the team takes over, instead of running the model again. Where the worker's
// AI_TEXT_REPLIES_PICTURES is on, the pictures the customer texted since the
// last reply are fetched from Twilio for the model to look at
// (docs/features/sms.md#let-the-receptionist-read-pictures). Its log lines
// name the business, the conversation and the text, never the words, the
// number, a picture or a package's link.

type Dependencies = {
  domain: DomainContext;
  textReplyWriter?: TextReplyWriter | undefined;
  /** Fetches the pictures the receptionist looks at. Without it, it says it couldn't open them. */
  twilio?: Partial<Pick<TwilioProvider, "fetchMessageMedia">> | undefined;
  saveRetryDelaysMs?: readonly number[] | undefined;
};

/** The operation a reply's generation events are recorded under. Not `sms.`, which names the alert texts' operations (productEvents.ts). */
export const TEXT_REPLY_OPERATION = "text.reply";

/** The waits between tries to save what came of a reply, once the model has run. */
const SAVE_RETRY_DELAYS_MS = [250, 1000, 4000] as const;

/** How long a text waits, each time, while the reply to an older text of its conversation is still being written. */
const OLDER_REPLY_WAIT_MS = 3_000;

type RunKeys = { businessId: string; conversationId: string; messageId: string; receptionistId: string | null };
type LogIds = Pick<RunKeys, "businessId" | "conversationId" | "messageId">;

const logIds = (keys: RunKeys): LogIds => ({ businessId: keys.businessId, conversationId: keys.conversationId, messageId: keys.messageId });

const sleep = async (ms: number) => await new Promise((resolve) => setTimeout(resolve, ms));

/** Runs a save, and again after each wait while it throws; the last try's error stands. */
async function withRetries<T>(save: () => Promise<T>, delaysMs: readonly number[]): Promise<T> {
  for (const delayMs of delaysMs) {
    try {
      return await save();
    } catch {
      await sleep(delayMs);
    }
  }
  return await save();
}

/**
 * The sms.answer job. Skipped for a text the business doesn't have or one
 * already decided; anything else is recorded once on the text, as answered,
 * quiet with why, passed to the team or failed, and the team gets the alert
 * the outcome calls for.
 */
export async function runTextReplyJob(dependencies: Dependencies, job: JobEnvelope, execution: JobExecution = {}): Promise<JobResult> {
  const messageId = String(job.payload.messageId ?? "");
  if (!isUuid(messageId)) return { status: "skipped" };
  const businessId = businessIdOrThrow(job);
  const hasMedia = job.payload.hasMedia === true;
  const to = typeof job.payload.to === "string" && job.payload.to ? job.payload.to : undefined;
  const now = new Date();
  let work: TextReplyWork | TextReplyInterrupted | null;
  try {
    work = await loadTextReplyWork(dependencies.domain, { businessId, messageId, hasMedia, now });
  } catch (error) {
    // The text can't even be read, so there's no run to record: the last try alerts the team as a text did before replies.
    if (execution.isFinalAttempt !== false) {
      await queueOperatorAlert(dependencies.domain, unansweredTextAlert(businessId, messageId)).catch(() => undefined);
      logEvent("warn", "text_reply.failed", { businessId, messageId, reason: "job_failed" });
    }
    throw error;
  }
  if (!work) return { status: "skipped", entityId: messageId };
  const keys: RunKeys = { businessId, conversationId: work.conversationId, messageId: work.messageId, receptionistId: work.receptionistId };
  // An earlier try stopped while the model wrote: its tools may have acted, so the model never runs again.
  if ("interrupted" in work) return await recordFailure(dependencies, keys, "interrupted");
  // The reply to an older text is still being written: wait for it, so the two never run side by side and this one reads what it did.
  if (work.inFlight) {
    logEvent("info", "text_reply.waiting", logIds(keys));
    return { status: "deferred", entityId: work.messageId, retryAt: new Date(now.getTime() + OLDER_REPLY_WAIT_MS) };
  }
  const writer = dependencies.textReplyWriter;
  let snapshot: BusinessContextSnapshot | null;
  let pictures: TextPicture[] | undefined;
  try {
    const picturesEnabled = textRepliesReadPictures(process.env);
    const decision = decideTextReply({ ...work.decision, enabled: isTextRepliesEnabled(process.env), deploymentDayCap: textRepliesPerDay(process.env), modelConfigured: writer !== undefined, picturesEnabled }, now);
    if (!decision.answer || !writer) {
      const reason = decision.answer ? "no_model" : decision.reason;
      const recorded = await recordQuietTextReply(dependencies.domain, { ...keys, outcome: "quiet", reason, alert: decision.answer ? "today" : decision.alert, now });
      // The deployment's cap stops every business's replies: the operator watches for it.
      if (recorded) logEvent(reason === "cap_deployment_day" ? "warn" : "info", "text_reply.quiet", { ...logIds(keys), reason });
      return { status: recorded ? "completed" : "skipped", entityId: work.messageId };
    }
    // The allowance of replies, held before the model runs: with none left the team answers, and the model never runs.
    const hold = await holdTextReplyUsage(dependencies.domain, { businessId, messageId: work.messageId, recordedAt: now });
    if (!hold.allowed) {
      const recorded = await recordQuietTextReply(dependencies.domain, { ...keys, outcome: "quiet", reason: "allowance_used", alert: "allowance", plan: hold.plan, now });
      if (recorded) logEvent("info", "text_reply.quiet", { ...logIds(keys), reason: "allowance_used" });
      return { status: recorded ? "completed" : "skipped", entityId: work.messageId };
    }
    // Where receptionists are listings, the listing a code in the texts names
    // (textCodes.ts), else the number's own listing: the default answering
    // for a sold or paused one names it, as on a call.
    const cameFromReceptionistId = !receptionistsAreListings() ? null
      : work.textCode ? work.textCode.receptionistId
      : to ? phoneNumberOwnReceptionist(dependencies.domain, { businessId, e164: to }).catch(() => null) : null;
    snapshot = await getCachedReceptionistSnapshot(dependencies.domain, { businessId, receptionistId: work.receptionistId, cameFromReceptionistId });
    if (!snapshot) return await recordFailure(dependencies, keys, "no_snapshot");
    pictures = picturesEnabled ? await loadPictures(dependencies, keys, work) : undefined;
    // The last step before the model: another try already writing, or done, leaves the text to it.
    if (!await startTextReplyWriting(dependencies.domain, keys)) {
      logEvent("info", "text_reply.skipped", { ...logIds(keys), reason: "writing_elsewhere" });
      return { status: "skipped", entityId: work.messageId };
    }
  } catch (error) {
    // Nothing has acted on the text yet, so a later try reads it again. The last one tells the team.
    if (execution.isFinalAttempt !== false) await recordFailure(dependencies, keys, "job_failed").catch(() => undefined);
    throw error;
  }
  return await answerText({ ...dependencies, textReplyWriter: writer }, { keys, work, snapshot, pictures });
}

/**
 * Records a text the receptionist couldn't answer: the team gets today's
 * alert and an aiReplyFailed one. One whose tools acted (acted, with the
 * tools it called), or whose try stopped while the model wrote
 * (interrupted), goes to the team, told what was done.
 */
async function recordFailure(dependencies: Dependencies, keys: RunKeys, reason: TextReplyFailure, did: { acted?: boolean; tools?: readonly string[] } = {}): Promise<JobResult> {
  const acted = did.acted ? { acted: true, tools: [...(did.tools ?? [])] } : {};
  const recorded = await recordQuietTextReply(dependencies.domain, { ...keys, outcome: "failed", reason, ...acted });
  if (recorded) logEvent("warn", "text_reply.failed", { ...logIds(keys), reason, ...(did.acted ? { acted: true } : {}) });
  return { status: recorded ? "completed" : "skipped", entityId: keys.messageId };
}

/**
 * Where a package link the receptionist texts leads: the deployment's own
 * download page at APP_BASE_URL's origin, as a website chat's links do
 * (docs/features/info-packages.md#give-a-package-by-text). Only an https
 * APP_BASE_URL gets a link texted: a link is a bearer token, and a texted
 * http one could be read on the way. A local http address (localhost or
 * 127.0.0.1) counts, for trying it on one's own computer. Without one the
 * receptionist only emails packages.
 */
export function textedPackageLinkUrl(env: Readonly<Record<string, string | undefined>> = process.env): ((token: string) => string) | undefined {
  let base: URL;
  try {
    base = new URL(env.APP_BASE_URL?.trim() ?? "");
  } catch {
    return undefined;
  }
  const local = base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.protocol !== "https:" && !local) return undefined;
  return (token) => `${base.origin}/d/${encodeURIComponent(token)}`;
}

/** Why a picture the receptionist would look at wasn't loaded, for the operator's log line. */
type UnreadPicture = "gone" | "too_large" | "not_a_picture" | "fetch_failed" | "no_twilio";

/**
 * The pictures the receptionist looks at, fetched from Twilio side by side,
 * each up to TEXT_PICTURE_READ_MAX_BYTES and only where its first bytes are
 * its type's. One that can't be loaded is left out and never fails the
 * reply: the receptionist is told something wasn't attached, and the
 * operator gets a warning with counts and reasons, never a SID.
 */
async function loadPictures(dependencies: Dependencies, keys: RunKeys, work: TextReplyWork): Promise<TextPicture[]> {
  if (work.pictures.length === 0) return [];
  const fetchMedia = dependencies.twilio?.fetchMessageMedia?.bind(dependencies.twilio);
  const loaded = await Promise.all(work.pictures.map(async (file): Promise<TextPicture | UnreadPicture> => {
    if (!fetchMedia) return "no_twilio";
    try {
      const fetched = await fetchMedia({ messageSid: file.messageSid, mediaSid: file.mediaSid, maxBytes: TEXT_PICTURE_READ_MAX_BYTES });
      if (!fetched) return "gone";
      return textPictureBytesMatch(file.contentType, fetched.body) ? { data: fetched.body, mediaType: file.contentType } : "not_a_picture";
    } catch (error) {
      return error instanceof Error && error.name === "TwilioMediaTooLargeError" ? "too_large" : "fetch_failed";
    }
  }));
  const pictures = loaded.filter((picture): picture is TextPicture => typeof picture !== "string");
  const unread = loaded.filter((picture): picture is UnreadPicture => typeof picture === "string");
  if (unread.length) logEvent("warn", "text_reply.pictures_unread", { ...logIds(keys), pictures: work.pictures.length, unread: unread.length, reasons: [...new Set(unread)].sort() });
  return pictures;
}

/**
 * Runs the receptionist once and saves what came of it. A save that fails on
 * every retry is reported and recorded as a failure, which alerts the team:
 * trying the job again would run the model, and its tools, a second time. A
 * writer that throws is a failure the job never tries again for that reason.
 */
async function answerText(dependencies: Dependencies & { textReplyWriter: TextReplyWriter }, input: { keys: RunKeys; work: TextReplyWork; snapshot: BusinessContextSnapshot; pictures: TextPicture[] | undefined }): Promise<JobResult> {
  const { keys, work, snapshot, pictures } = input;
  const packageLinkUrl = textedPackageLinkUrl();
  // The files of the customer's texts since the last reply, at least one when Twilio said this text came with one.
  const files = Math.max(work.unansweredFiles, work.decision.text.hasMedia ? 1 : 0);
  let writing: TextReplyWriting;
  try {
    writing = await dependencies.textReplyWriter.write({
      context: { domain: dependencies.domain, snapshot, conversationId: work.conversationId, ...(work.texterPhone ? { callerPhone: work.texterPhone } : {}) },
      history: work.history,
      firstReply: work.firstReply,
      hasMedia: files > (pictures?.length ?? 0),
      ...(pictures ? { pictures } : {}),
      ...(packageLinkUrl ? { packageLinkUrl } : {}),
      textConsent: work.textConsent,
      ...(work.textCode ? { textCode: work.textCode } : {}),
    });
  } catch (error) {
    // writeTextReply never throws, but another writer may have, after its model ran.
    void reportError(error, { operation: TEXT_REPLY_OPERATION, ...logIds(keys), stage: "write_reply" }).catch(() => undefined);
    return await recordFailure(dependencies, keys, "generation_failed").catch(() => ({ status: "completed" as const, entityId: keys.messageId }));
  }
  if (writing.failure) {
    const { error, ...failure } = writing.failure;
    void reportError(error, { operation: TEXT_REPLY_OPERATION, ...logIds(keys), ...failure, tools: writing.toolNames.join(",") || undefined, durationMs: Math.round(writing.usage.latencyMs) }).catch(() => undefined);
  }
  let replyMessageId: string | null = null;
  try {
    replyMessageId = await withRetries(async () => await saveWriting(dependencies.domain, keys, writing, { pictures: pictures?.length ?? 0, seen: work.seenReplies }), dependencies.saveRetryDelaysMs ?? SAVE_RETRY_DELAYS_MS);
  } catch (error) {
    logEvent("error", "text_reply.unsaved", { ...logIds(keys), outcome: writing.outcome.kind, errorType: error instanceof Error ? error.name : typeof error });
    void reportError(error, { operation: TEXT_REPLY_OPERATION, ...logIds(keys), stage: "save_reply" }).catch(() => undefined);
    // So the team still hears of the text, and of what the receptionist did, unless the database is out altogether.
    await recordFailure(dependencies, keys, "save_failed", { acted: writing.acted, tools: writing.toolNames }).catch(() => undefined);
  }
  await recordGeneration(dependencies.domain, { keys, writing, snapshot, replyMessageId });
  return { status: "completed", entityId: keys.messageId };
}

/**
 * Saves what came of the reply and logs it, with how many pictures the
 * receptionist looked at. Whether its tools acted and the replies it read
 * after the texts they answered go with it (saveTextReply), and a failed one
 * whose tools acted hands the conversation to the team. Returns the reply's
 * message, when one was saved.
 */
async function saveWriting(domain: DomainContext, keys: RunKeys, writing: TextReplyWriting, read: { pictures: number; seen: readonly string[] }): Promise<string | null> {
  const { outcome } = writing;
  const pictures = read.pictures;
  // The tools it called go with it, so the team hears what was done when the reply doesn't go.
  const acted = writing.acted ? { acted: true, tools: [...writing.toolNames] } : {};
  if (outcome.kind === "opt_out") {
    if (await recordAssistantOptOut(domain, { ...keys, language: outcome.language })) logEvent("info", "text_reply.quiet", { ...logIds(keys), reason: "opted_out" });
    return null;
  }
  if (outcome.kind === "failed") {
    if (await recordQuietTextReply(domain, { ...keys, outcome: "failed", reason: outcome.reason, ...acted })) logEvent("warn", "text_reply.failed", { ...logIds(keys), reason: outcome.reason, category: writing.failure?.category, ...(writing.acted ? { acted: true } : {}) });
    return null;
  }
  const saved = await saveTextReply(domain, { ...keys, body: outcome.sms.text, segments: outcome.sms.segments, passToTeam: outcome.passToTeam, ...(outcome.textPreference ? { textPreference: outcome.textPreference } : {}), ...acted, ...(read.seen.length ? { seen: [...read.seen] } : {}) });
  if (!saved.saved) {
    logEvent("info", "text_reply.quiet", { ...logIds(keys), reason: saved.reason });
    return null;
  }
  const { usage } = writing;
  logEvent("info", "text_reply.answered", {
    ...logIds(keys),
    ...(saved.replyMessageId ? { replyMessageId: saved.replyMessageId } : {}),
    segments: outcome.sms.segments,
    passedToTeam: outcome.passToTeam !== undefined,
    ...(outcome.textPreference ? { textPreference: outcome.textPreference } : {}),
    labeled: outcome.sms.labeled,
    cut: outcome.sms.cut,
    removedAddresses: outcome.sms.removedAddresses,
    links: outcome.sms.links,
    ...(pictures ? { pictures } : {}),
    durationMs: Math.round(usage.latencyMs),
    modelSteps: writing.trace.steps.length,
    tools: writing.toolNames,
    finishReason: writing.finishReason,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    reasoningTokens: usage.reasoningTokens,
  });
  return saved.replyMessageId;
}

/** The reply's generation event and, where the business keeps them, its AI debug trace. Neither fails the job. */
async function recordGeneration(domain: DomainContext, input: { keys: RunKeys; writing: TextReplyWriting; snapshot: BusinessContextSnapshot; replyMessageId: string | null }): Promise<void> {
  const { keys, writing } = input;
  const messageId = input.replyMessageId ?? undefined;
  const failed = writing.failure !== undefined;
  await recordAiGenerationEvent(domain, {
    ...writing.usage,
    businessId: keys.businessId,
    operation: TEXT_REPLY_OPERATION,
    conversationId: keys.conversationId,
    messageId,
    traceId: randomUUID(),
    ...(failed ? { isError: true, error: writing.failure?.category } : {}),
  }).catch(() => logEvent("warn", "text_reply.generation_unrecorded", logIds(keys)));
  await recordAiTrace(domain, {
    ...writing.trace,
    businessId: keys.businessId,
    kind: "chat_reply",
    channel: "sms",
    conversationId: keys.conversationId,
    messageId,
    model: writing.usage.model,
    snapshot: input.snapshot,
    usage: { inputTokens: writing.usage.inputTokens, outputTokens: writing.usage.outputTokens },
    durationMs: writing.usage.latencyMs,
    ...(failed ? { failed: true } : {}),
  }).catch(() => logEvent("warn", "text_reply.trace_unsaved", logIds(keys)));
}
