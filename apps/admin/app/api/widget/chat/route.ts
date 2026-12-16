import { randomUUID } from "node:crypto";

import { createUIMessageStream, createUIMessageStreamResponse, type StepResult, type ToolSet } from "ai";
import { NextResponse } from "next/server";

import { createReceptionistAgent, receptionistInstructions, toAiTraceSteps, type ReceptionistStreamOptions } from "@lobbystack/agent-core/agent";
import type { InfoPackageHooks } from "@lobbystack/agent-core/infoPackages";
import { describeAgentFailure, EmptyReplyError } from "@lobbystack/agent-core/failure";
import { createAgentModel, describeAgentUsage } from "@lobbystack/agent-core/model";
import { announceLateWidgetReply, appendMessage, getCachedReceptionistSnapshot, getOrCreateWidgetConversation, loadWidgetChatHistory, recordAiGenerationEvent, recordAiTrace, reserveWidgetChatUsageInTransaction, returnQuietTeamChat, type AiTraceInput, type DomainContext } from "@lobbystack/domain";
import { withBusinessTransaction } from "@lobbystack/db";
import { billingErrorCodes, normalizeInterfaceLocale, WIDGET_CHAT_MESSAGE_MAX_LENGTH, widgetChatRequestSchema, type BusinessContextSnapshot, type InterfaceLocale } from "@lobbystack/shared";
import { addToCallContext, logEvent, withCallContext } from "@lobbystack/telemetry/node";

import { runAfterResponse } from "@/lib/after-response";
import { getWorkerDatabase, readJson } from "@/lib/api-helpers";
import { createWorkerDomainContext } from "@/lib/domain-context";
import { reportServerError } from "@/lib/error-reporting";
import { openChatSurvey } from "@/lib/survey-response";
import { resolveWidgetSessionAccess, type WidgetSession } from "@/lib/widget-access";
import { widgetChallengeRequired } from "@/lib/widget-challenge";
import { requestIpHash } from "@/lib/widget-keys";
import { packageLinkLines, packageLinkUrl, withoutPackageLinks, type ChatPackageLink } from "@/lib/widget-package-links";
import { allowInfoPackageLinkRequest, allowInfoPackageRequest, enforceWidgetRateLimits, widgetChatDailyPercent } from "@/lib/widget-policy";
import { loadWidgetReceptionist } from "@/lib/widget-receptionist";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const ROUTE = "/api/widget/chat";
const SAFE_CHAT_ERROR = "The chat could not be processed.";

/** The language the receptionist's replies start in, for each language the widget shows. */
const REPLY_LANGUAGES: Record<InterfaceLocale, string> = {
  en: "English",
  fr: "French",
  es: "Spanish",
  sr: "Serbian in Latin script (not Cyrillic)",
};

// The widget only says that the message couldn't be sent, so the log line is
// where an operator sees why. A rate limit's `reason` names the count that ran out.
function refused(status: number, code: string, error: string, fields: Record<string, string | undefined> = {}): NextResponse {
  logEvent("warn", "widget.chat_refused", { status, code, ...fields });
  return NextResponse.json({ error, code }, { status });
}

/**
 * The answer to a request the schema refuses. Only the names of the fields
 * that failed are logged, never their values. The chat's box takes no more
 * than a message holds, so a longer one comes from a chat window older than
 * the limit, or from a script: nothing is saved, and the widget says how long
 * a message can be.
 */
function refusedInput(issues: ReadonlyArray<{ code: string; path: ReadonlyArray<PropertyKey> }>): NextResponse {
  const invalid = [...new Set(issues.map((issue) => issue.path.join(".") || "body"))].join(",");
  if (issues.some((issue) => issue.code === "too_big" && issue.path.join(".") === "content")) {
    return refused(400, "chat_message_too_long", `A chat message can be up to ${WIDGET_CHAT_MESSAGE_MAX_LENGTH} characters.`, { invalid });
  }
  return refused(400, "widget_chat_input_invalid", "The chat message is invalid.", { invalid });
}

/**
 * What a failed reply ends with. The widget shows the Error ID, and the
 * admin's log line and error report with that `errorId` say why.
 */
function replyFailedText(errorId: string): string {
  return JSON.stringify({ error: SAFE_CHAT_ERROR, code: "chat_reply_failed", errorId });
}

// Saving the reply's telemetry never fails the chat. Only the error's type is
// logged: a database error can carry the values it was given.
function logUnsaved(message: string) {
  return (cause: unknown) => logEvent("warn", message, { errorType: cause instanceof Error ? cause.name : typeof cause });
}

/**
 * Tells the business's team, once a day, that the receptionist has started
 * as many chats today as one day allows, and why that may matter. The
 * visitor's answer doesn't wait on it or change with it.
 */
async function alertDailyChatLimit(context: DomainContext, businessId: string, dailyLimit: number | undefined): Promise<void> {
  try {
    const { queueOperatorAlert } = await import("@lobbystack/domain");
    await queueOperatorAlert(context, {
      businessId,
      eventKind: "widgetChatLimit",
      // One alert a day: the unique event key drops the rest.
      eventKey: `widget-chat-limit:${businessId}:${new Date().toISOString().slice(0, 10)}`,
      subject: "Your website chat reached today's limit",
      body: `The AI receptionist has started ${dailyLimit ?? "as many"} website chats today, the most it starts in one day. Until midnight UTC, new visitors' messages still reach Messages, where your team can answer them, but the receptionist won't reply to them. If today wasn't unusually busy, someone may be using the chat on your website to spend your plan's chats.`,
    });
  } catch (error) {
    runAfterResponse(() => reportServerError(error, { operation: "widget.chat_limit_alert", route: ROUTE }));
  }
}

/**
 * Where a package's download page is: the dashboard's public address, which
 * also serves the widget and the emails' links, or this request's origin
 * where none is set, as in development (appOrigin in public-api/http.ts).
 */
function downloadOrigin(request: Request): string {
  try {
    return new URL(process.env.APP_BASE_URL ?? "").origin;
  } catch {
    return new URL(request.url).origin;
  }
}

/**
 * What the receptionist's package tools need from the chat: the visitor's
 * hourly limits on package emails (5, and 10 from one IP address) and on
 * links shown in the chat (10, and 30), and where a shared link goes, to be
 * put under the reply. The model never sees a link.
 */
function chatPackageHooks(request: Request, visitor: { businessId: string; visitorId: string }, sharedLinks: ChatPackageLink[]): InfoPackageHooks {
  const counted = { ...visitor, ipHash: requestIpHash(request) };
  return {
    gate: () => allowInfoPackageRequest(counted),
    linkGate: () => allowInfoPackageLinkRequest(counted),
    onLinkShared: (link) => { sharedLinks.push({ packageName: link.packageName, url: packageLinkUrl(downloadOrigin(request), link.token) }); },
  };
}

function toolNames(steps: ReadonlyArray<StepResult<ToolSet>>): string[] {
  return steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
}

function fallbackSnapshot(session: WidgetSession): BusinessContextSnapshot {
  return {
    businessId: session.businessId,
    version: "widget-fallback",
    generatedAt: new Date().toISOString(),
    displayName: session.businessName,
    timezone: "UTC",
    defaultLocale: session.defaultLocale,
    businessType: "other",
    greeting: session.config.greeting ?? "Welcome!",
    voiceInstructions: "",
    smsInstructions: "",
    chatInstructions: "Be friendly and concise in the chat widget.",
    summary: session.businessName,
    bookingPolicy: "Confirm availability before booking.",
    knowledgeDigest: "",
    transferPolicy: { mode: "never" },
    hours: [],
    closures: [],
    services: [],
    contactChannels: {},
  };
}

export async function POST(request: Request) {
  // Logs and error reports carry the business once the session names it,
  // those from the receptionist's tools included.
  return await withCallContext({}, () => answerChat(request));
}

async function answerChat(request: Request) {
  try {
    const parsed = widgetChatRequestSchema.safeParse(await readJson(request));
    if (!parsed.success) return refusedInput(parsed.error.issues);
    const body = parsed.data;
    const access = await resolveWidgetSessionAccess(request);
    if (!access.ok) {
      const { code } = await access.response.clone().json().catch(() => ({})) as { code?: string };
      logEvent("warn", "widget.chat_refused", { status: access.response.status, code });
      return access.response;
    }
    const { session } = access;
    addToCallContext({ businessId: session.businessId });
    if (session.visitorId !== body.visitorId) return refused(403, "widget_visitor_mismatch", "The visitor does not match the widget session.");
    // Only a session that passed the chat's Turnstile check gets an answer
    // (AUDIT-004). Checked first, so a script without one saves nothing and
    // spends none of the visitor's message count.
    if (widgetChallengeRequired() && session.verifiedAt === undefined) return refused(403, "widget_challenge_required", "Confirm you're a person before chatting.");
    const rate = await enforceWidgetRateLimits({ businessId: session.businessId, widgetKeyId: session.widgetKeyId, visitorId: body.visitorId, ...(requestIpHash(request) ? { ipHash: requestIpHash(request) } : {}), operation: "chat" });
    if (!rate.allowed) return refused(rate.status, rate.code, "Chat rate limit reached.", { reason: rate.reason });

    const context = createWorkerDomainContext();
    // Each receptionist reads its own view of the business's snapshot. The
    // page's receptionist (the default one for a paused or archived one) picks
    // the visitor's chat, and the chat's receptionist answers in it, which a
    // chat the team had keeps when the visitor moved to another receptionist's page.
    const { receptionistId: pageReceptionistId } = await loadWidgetReceptionist(context, session);
    const conversation = await getOrCreateWidgetConversation(context, { businessId: session.businessId, widgetVisitorId: body.visitorId, ...(pageReceptionistId ? { receptionistId: pageReceptionistId } : {}) });
    const { conversationId } = conversation;
    // A chat the team has, but went quiet in, goes back to the receptionist.
    const automationState = conversation.automationState === "human_handoff" ? await returnQuietTeamChat(context, { businessId: session.businessId, conversationId }) : conversation.automationState;
    await appendMessage(context, { businessId: session.businessId, conversationId, body: body.content, direction: "inbound", channel: "web_chat" });
    const { queueOperatorAlert } = await import("@lobbystack/domain");
    await queueOperatorAlert(context, {
      businessId: session.businessId,
      eventKind: "widgetChat",
      // One alert per chat per day: the unique event key drops the rest.
      eventKey: `widget-chat:${conversationId}:${new Date().toISOString().slice(0, 10)}`,
      subject: "New website chat message",
      body: body.content.slice(0, 240) || "A website visitor sent a chat message.",
    });
    const model = automationState === "ai_active" ? createAgentModel() : undefined;
    if (automationState === "ai_active" && !model) {
      return refused(503, "ai_provider_unavailable", "The AI chat provider is not configured.", { conversationId });
    }
    if (automationState === "ai_active") {
      const reservation = await withBusinessTransaction(getWorkerDatabase().db, { businessId: session.businessId, actorType: "worker" }, async (tx) => await reserveWidgetChatUsageInTransaction(tx, { businessId: session.businessId, conversationId, dailyPercent: widgetChatDailyPercent() }));
      // The visitor's message is saved, so the team still sees it and can answer.
      if (!reservation.allowed && reservation.errorCode === billingErrorCodes.chatDailyLimitReached) {
        await alertDailyChatLimit(context, session.businessId, reservation.dailyLimit);
        return refused(429, "chat_daily_limit_reached", "Today's chat limit has been reached.", { conversationId, plan: reservation.plan, dailyLimit: reservation.dailyLimit === undefined ? undefined : String(reservation.dailyLimit) });
      }
      if (!reservation.allowed) return refused(402, "chat_ai_limit_reached", "This month's chat session limit has been reached.", { conversationId, plan: reservation.plan });
    }
    const assistantMessageId = randomUUID();
    const traceId = randomUUID();
    const generationStartedAt = performance.now();
    // Set when the receptionist asks the team to join: the chat then waits for them.
    let teamRequested = false;
    // The download links the receptionist shared, for under its reply (docs/features/info-packages.md#share-a-link-in-a-chat).
    const sharedLinks: ChatPackageLink[] = [];
    // What this reply's AI debug trace keeps (ADR 0009), filled in as the reply is built.
    let trace: Omit<AiTraceInput, "kind" | "channel" | "businessId"> | undefined;
    const replyMetadata = () => teamRequested ? { automationState: "human_handoff", waitingForTeam: true } : { automationState: "ai_active" };
    const stream = createUIMessageStream({
      onError: () => SAFE_CHAT_ERROR,
      execute: async ({ writer }) => {
        writer.write({ type: "start", messageId: assistantMessageId });
        // How far the reply got, and the model steps it finished, for the report when it fails.
        let stage: "load_context" | "generate" | "save_reply" = "load_context";
        const finishedSteps: Array<StepResult<ToolSet>> = [];
        try {
          if (automationState === "human_handoff") {
            writer.write({ type: "finish", finishReason: "stop", messageMetadata: { automationState: "human_handoff" } });
            return;
          }

          // Where receptionists are listings, the default answering for a paused or
          // archived listing names it: the one the page signed, else the widget's own.
          const activeSnapshot = await getCachedReceptionistSnapshot(context, { businessId: session.businessId, receptionistId: conversation.receptionistId, cameFromReceptionistId: session.cameFromReceptionistId ?? session.receptionistId })
            ?? fallbackSnapshot(session);
          const history = await loadWidgetChatHistory(context, { businessId: session.businessId, conversationId });
          // The widget's language, which the visitor reads the chat in. A widget
          // from before it sent one shows its settings' language, or else the
          // business's when the widget is translated into it, or else English.
          const locale: InterfaceLocale = body.locale ?? normalizeInterfaceLocale(session.config.localeOverride) ?? normalizeInterfaceLocale(session.defaultLocale) ?? "en";
          // A chat whose receptionist runs a survey is the survey: its response, as this message finds it.
          // One that starts now names the QR sign that brought the visitor, when the session has one.
          const surveyChat = await openChatSurvey(context, { snapshot: activeSnapshot, conversationId, locale, entryLinkId: session.entryLinkId });
          const agentInput = {
            model: model!,
            context: {
              domain: context,
              snapshot: activeSnapshot,
              channel: "web_chat" as const,
              conversationId,
              // With live chat on, a visitor who asks for a person can get someone from the team here.
              ...(session.config.liveChat?.enabled ? { liveChat: { locale, onTeamRequested: () => { teamRequested = true; } } } : {}),
              ...(surveyChat ? { surveyChat } : {}),
              infoPackages: chatPackageHooks(request, { businessId: session.businessId, visitorId: body.visitorId }, sharedLinks),
            },
            // The chat starts in the widget's language and then follows the
            // visitor's, as a call follows the caller's. Documents and tool
            // results are often in another language, so the rule holds after them too.
            extraInstructions: `Reply in ${REPLY_LANGUAGES[locale]} until the visitor writes in another language or asks for one. Then reply in the visitor's language and keep using it for the rest of the chat, even when a document or tool result is in another language. Switch again only when the visitor does.`,
          };
          const agent = createReceptionistAgent(agentInput);
          // The model reads a note where an earlier reply showed a package's link, never the link.
          const chatHistory = history.slice(-20).map((row) => row.direction === "inbound" ? row : { ...row, body: withoutPackageLinks(row.body) });
          trace = {
            conversationId,
            snapshot: activeSnapshot,
            instructions: receptionistInstructions(agentInput),
            input: chatHistory.map((row) => `${row.direction === "inbound" ? "Visitor" : "Receptionist"}: ${row.body}`).join("\n"),
          };
          writer.write({ type: "text-start", id: assistantMessageId });
          const text: string[] = [];
          let timeToFirstTokenMs: number | undefined;
          let streamError: unknown;
          stage = "generate";
          // The history already ends with the visitor's new message. The reply
          // isn't tied to the visitor's connection: one who moves to another
          // page mid-reply finds it saved in the chat there.
          const options: ReceptionistStreamOptions = {
            messages: chatHistory.map((row) => ({ role: row.direction === "inbound" ? "user" as const : "assistant" as const, content: row.body })),
            onStepEnd: (step) => { finishedSteps.push(step); },
            // A request the model provider refuses ends the text without an
            // error of its own: this is where its reason arrives.
            onError: ({ error }) => { streamError ??= error; },
          };
          const generation = await agent.stream(options);
          for await (const part of generation.textStream) {
            timeToFirstTokenMs ??= Math.round(performance.now() - generationStartedAt);
            text.push(part);
            writer.write({ type: "text-delta", id: assistantMessageId, delta: part });
          }
          if (streamError !== undefined) throw streamError;
          // The links the receptionist shared go under its words, each once, as the widget shows them.
          const links = packageLinkLines(text.join(""), sharedLinks);
          if (links) writer.write({ type: "text-delta", id: assistantMessageId, delta: links });
          const reply = text.join("") + links;
          if (!reply.trim()) throw new EmptyReplyError(await Promise.resolve(generation.finishReason).catch(() => undefined));
          const [rawUsage, finishReason] = await Promise.all([generation.totalUsage, generation.finishReason]);
          const usage = describeAgentUsage(rawUsage, performance.now() - generationStartedAt);
          stage = "save_reply";
          const persistedAssistantMessageId = await appendMessage(context, { businessId: session.businessId, conversationId, body: reply, direction: "outbound", channel: "web_chat", aiGenerated: true });
          // The widget on the visitor's next page may have loaded the chat before the reply was saved.
          if (request.signal.aborted) await announceLateWidgetReply(context, { businessId: session.businessId, conversationId, messageId: persistedAssistantMessageId });
          void recordAiGenerationEvent(context, {
            businessId: session.businessId,
            operation: "widget.chat",
            conversationId,
            messageId: persistedAssistantMessageId,
            traceId,
            isStreaming: true,
            ...usage,
          }).catch(logUnsaved("widget.ai_generation_unrecorded"));
          writer.write({ type: "text-end", id: assistantMessageId });
          writer.write({ type: "message-metadata", messageMetadata: replyMetadata() });
          writer.write({ type: "finish", finishReason });
          const steps = await generation.steps;
          logEvent("info", "widget.chat_reply", { conversationId, durationMs: Math.round(usage.latencyMs), timeToFirstTokenMs, modelSteps: steps.length, tools: toolNames(steps), finishReason, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, reasoningTokens: usage.reasoningTokens, teamRequested });
          void recordAiTrace(context, { ...trace, businessId: session.businessId, kind: "chat_reply", channel: "web_chat", messageId: persistedAssistantMessageId, model: usage.model, steps: toAiTraceSteps(steps), output: reply, usage: { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }, durationMs: usage.latencyMs }).catch(logUnsaved("widget.ai_trace_unsaved"));
        } catch (cause) {
          const errorId = randomUUID();
          const latencyMs = performance.now() - generationStartedAt;
          const { error, ...failure } = describeAgentFailure(cause);
          // The report has the provider's status, code and explanation, never
          // the chat's content. The visitor sees its Error ID.
          void reportServerError(error, {
            operation: "widget.chat_reply",
            route: ROUTE,
            errorId,
            conversationId,
            stage,
            ...failure,
            modelSteps: finishedSteps.length,
            tools: toolNames(finishedSteps).join(",") || undefined,
            durationMs: Math.round(latencyMs),
          });
          void recordAiGenerationEvent(context, {
            businessId: session.businessId,
            operation: "widget.chat",
            conversationId,
            traceId,
            ...describeAgentUsage(undefined, latencyMs),
            isStreaming: true,
            isError: true,
            error: failure.category,
          }).catch(logUnsaved("widget.ai_generation_unrecorded"));
          if (trace) void recordAiTrace(context, { ...trace, businessId: session.businessId, kind: "chat_reply", channel: "web_chat", failed: true, steps: toAiTraceSteps(finishedSteps), durationMs: latencyMs }).catch(logUnsaved("widget.ai_trace_unsaved"));
          writer.write({ type: "error", errorText: replyFailedText(errorId) });
          writer.write({ type: "message-metadata", messageMetadata: replyMetadata() });
          writer.write({ type: "finish", finishReason: "error" });
        }
      },
    });

    return createUIMessageStreamResponse({
      stream,
      headers: {
        "cache-control": "no-cache, no-transform",
        "x-accel-buffering": "no",
      },
    });
  } catch (error) {
    if (error instanceof NextResponse) {
      logEvent("warn", "widget.chat_refused", { status: error.status });
      return error;
    }
    const status = error !== null && typeof error === "object" && "status" in error && typeof (error as { status?: unknown }).status === "number" ? (error as { status: number }).status : 500;
    if (status < 500) {
      logEvent("warn", "widget.chat_refused", { status, error });
      return NextResponse.json({ error: error instanceof Error ? error.message : "Request failed." }, { status });
    }
    // Before the reply starts, such as when the visitor's message can't be
    // saved. The widget shows the Error ID; the report says what failed.
    const errorId = randomUUID();
    runAfterResponse(() => reportServerError(error, { operation: "widget.chat", route: ROUTE, errorId }));
    return NextResponse.json({ error: "Request failed.", code: "chat_failed", errorId }, { status, headers: { "x-error-id": errorId } });
  }
}
