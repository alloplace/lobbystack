import { randomInt, randomUUID } from "node:crypto";

import { and, asc, eq } from "drizzle-orm";

import { writeTextReply, type TextReplyWriter } from "@lobbystack/agent-core";
import type { JobEnvelope } from "@lobbystack/contracts";
import { businessMemberships, businesses, contacts, conversations, createDatabaseClient, messages, operatorNotificationDeliveries, outboxMessages, phoneNumbers, textReplyRuns, textReplySettings, users } from "@lobbystack/db";
import { appendMessage, receiveInboundSms, refreshBusinessSnapshot, setAutomationState, setContactSmsManualBlock } from "@lobbystack/domain";
import { handleJob } from "../apps/worker/src/handlers";

// The design's certification of the receptionist's replies to texts
// (docs/roadmap/sms-ai-replies-design.md, "Testing"), against a migrated
// database with the deployment's switch on: a text gets one reply; STOP stops
// it; a plain "stop texting me" opts out; a contact the team blocked gets
// nothing; a team reply takes over and Resume AI hands back at once; the caps
// hold; another business's texts are untouched. The webhook's step and the worker's sms.answer job run as they
// do on a deployment, with a scripted model in place of the AI provider.

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** A Canadian local number in Toronto's 437 area code, as the replies need on both ends. */
const torontoNumber = () => `+1437${randomInt(2, 10)}${String(randomInt(0, 1_000_000)).padStart(6, "0")}`;

/** The time zone of the businesses the check makes. The job keys its once-a-day alerts on the business's date, not UTC's. */
const BUSINESS_TIME_ZONE = "America/Toronto";

/** Today in the businesses' time zone, as YYYY-MM-DD: from 7 PM to midnight in Toronto, UTC has already reached tomorrow. */
function businessToday(): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

type Step = { tool: string; input?: Record<string, unknown> } | { text: string };

/**
 * The receptionist's writer with a scripted model: each call of the model
 * gives the next step, a tool call or the reply's words, so the real reply
 * writer runs, with its text tools and its cleaner.
 */
function scriptedWriter(steps: Step[]): TextReplyWriter & { calls: () => number } {
  let calls = 0;
  const usage = { inputTokens: { total: 120, noCache: 120, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 12, text: 12, reasoning: undefined } };
  const model = {
    specificationVersion: "v4",
    provider: "certification",
    modelId: "scripted",
    supportedUrls: {},
    doGenerate: async () => {
      const step = steps[calls];
      calls += 1;
      if (!step) throw new Error("The model was called more times than scripted.");
      if ("tool" in step) return { content: [{ type: "tool-call", toolCallId: `call_${calls}`, toolName: step.tool, input: JSON.stringify(step.input ?? {}) }], finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [] };
      return { content: step.text ? [{ type: "text", text: step.text }] : [], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] };
    },
    doStream: async () => { throw new Error("Text replies don't stream."); },
  };
  return { modelId: { provider: "certification", model: "scripted" }, write: async (input) => await writeTextReply(model as never, input), calls: () => calls };
}

async function main(): Promise<void> {
  const migrator = createDatabaseClient("lobbystack_migrator");
  const worker = createDatabaseClient("lobbystack_worker");
  const app = createDatabaseClient("lobbystack_app");
  const businessId = randomUUID();
  const otherBusinessId = randomUUID();
  const ownerId = randomUUID();
  const number = torontoNumber();
  const otherNumber = torontoNumber();
  const switchBefore = process.env.AI_TEXT_REPLIES_ENABLED;
  const domain = { db: worker.db };
  try {
    await migrator.db.insert(users).values({ id: ownerId, email: `${ownerId}@example.invalid`, normalizedEmail: `${ownerId}@example.invalid` });
    await migrator.db.insert(businesses).values([
      { id: businessId, slug: `text-replies-${businessId}`, name: "Maple Dental", deploymentMode: "self_hosted_standard", timezone: BUSINESS_TIME_ZONE, businessType: "test" },
      { id: otherBusinessId, slug: `text-replies-${otherBusinessId}`, name: "Birch Clinic", deploymentMode: "self_hosted_standard", timezone: BUSINESS_TIME_ZONE, businessType: "test" },
    ]);
    await migrator.db.insert(businessMemberships).values({ businessId, userId: ownerId, role: "business_owner" });
    await migrator.db.insert(phoneNumbers).values([{ businessId, e164: number, providerPhoneId: `PN-${randomUUID()}` }, { businessId: otherBusinessId, e164: otherNumber, providerPhoneId: `PN-${randomUUID()}` }]);
    await migrator.db.insert(textReplySettings).values([{ businessId, mode: "always" }, { businessId: otherBusinessId, mode: "always" }]);
    await refreshBusinessSnapshot(domain, { businessId });

    /** A text from a customer, through the webhook's step with the deployment's switch as given. */
    const text = async (from: string, body: string, values: { to?: string; business?: string; textReplies?: boolean } = {}) => {
      const received = await receiveInboundSms(domain, { businessId: values.business ?? businessId, providerMessageId: `SM${randomUUID().replace(/-/g, "")}`, from, to: values.to ?? number, body, payload: {}, textReplies: values.textReplies ?? true });
      assert(received.messageId, `The text "${body}" wasn't saved.`);
      return received.messageId;
    };
    const answerJob = async (messageId: string) => (await migrator.db.select({ payload: outboxMessages.payload, dedupeKey: outboxMessages.dedupeKey }).from(outboxMessages).where(and(eq(outboxMessages.topic, "sms.answer"), eq(outboxMessages.aggregateId, messageId))))[0];
    /** Runs the reply job the webhook queued for a text, as the worker does, under the business given. */
    const runJob = async (messageId: string, writer: TextReplyWriter, values: { business?: string; envelopeMessageId?: string } = {}) => {
      const queued = await answerJob(values.envelopeMessageId ?? messageId);
      assert(queued, "The webhook didn't queue the reply job.");
      const envelope: JobEnvelope = { jobId: randomUUID(), type: "sms.answer", queue: "default", businessId: values.business ?? businessId, payload: { ...queued.payload, messageId }, trace: {}, idempotencyKey: queued.dedupeKey, scheduled: false };
      return await handleJob(envelope, { domain, textReplyWriter: writer });
    };
    const conversationOf = async (phone: string, business: string = businessId) => {
      const [row] = await migrator.db.select({ id: conversations.id, contactId: contacts.id, state: conversations.automationState, consent: contacts.smsConsentStatus, consentSource: contacts.smsConsentSource }).from(conversations).innerJoin(contacts, eq(contacts.id, conversations.contactId)).where(and(eq(conversations.businessId, business), eq(contacts.phone, phone))).limit(1);
      assert(row, "The texter's conversation wasn't saved.");
      return row;
    };
    const thread = async (conversationId: string) => await migrator.db.select({ id: messages.id, direction: messages.direction, body: messages.body, aiGenerated: messages.aiGenerated, providerStatus: messages.providerStatus }).from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.createdAt), asc(messages.id));
    const runOf = async (messageId: string) => (await migrator.db.select({ outcome: textReplyRuns.outcome, reason: textReplyRuns.reason, replyMessageId: textReplyRuns.replyMessageId }).from(textReplyRuns).where(eq(textReplyRuns.inboundMessageId, messageId)))[0];
    const sendJobs = async (messageId: string) => (await migrator.db.select({ id: outboxMessages.id }).from(outboxMessages).where(and(eq(outboxMessages.topic, "sms.send"), eq(outboxMessages.aggregateId, messageId)))).length;
    const alerted = async (eventKey: string) => (await migrator.db.select({ id: operatorNotificationDeliveries.id }).from(operatorNotificationDeliveries).where(and(eq(operatorNotificationDeliveries.businessId, businessId), eq(operatorNotificationDeliveries.eventKey, eventKey)))).length > 0;

    // With the deployment's switch off, a text takes today's path: the team's alert, no reply job.
    delete process.env.AI_TEXT_REPLIES_ENABLED;
    const offTexter = torontoNumber();
    const offText = await text(offTexter, "Is anyone there?", { textReplies: false });
    assert(!(await answerJob(offText)) && await alerted(`pausedSms:${offText}`), "With the switch off, a text didn't take today's path.");
    process.env.AI_TEXT_REPLIES_ENABLED = "true";

    // A text gets one reply, from the business's number, saying it's the business's AI assistant.
    const customer = torontoNumber();
    const question = await text(customer, "Are you open Saturday?");
    assert(await answerJob(question) && !(await alerted(`pausedSms:${question}`)), "A text the receptionist answers queued no reply job, or alerted the team as well.");
    const replying = scriptedWriter([{ text: "Yes, we're open Saturday from 9 to 1." }]);
    const answered = await runJob(question, replying);
    assert(answered.status === "completed" && replying.calls() === 1, "The reply job didn't answer the text.");
    const firstRun = await runOf(question);
    assert(firstRun?.outcome === "answered" && firstRun.replyMessageId, "The text's run wasn't recorded as answered.");
    const conversation = await conversationOf(customer);
    const reply = (await thread(conversation.id)).find((row) => row.id === firstRun.replyMessageId);
    assert(reply?.direction === "outbound" && reply.aiGenerated && reply.body === "Maple Dental's AI assistant: Yes, we're open Saturday from 9 to 1.", "The reply wasn't saved as the receptionist's, with the AI label.");
    assert(await sendJobs(reply.id) === 1, "The reply wasn't queued to be sent.");
    // The job delivered twice answers once.
    const again = scriptedWriter([{ text: "Yes." }]);
    assert((await runJob(question, again)).status === "skipped" && again.calls() === 0, "A second run of the job ran the model again.");
    assert((await thread(conversation.id)).filter((row) => row.aiGenerated).length === 1, "A second run of the job sent a second reply.");

    // STOP stops it: a STOP in the seconds before the job keeps it quiet, and a STOP never gets a reply job.
    const stopper = torontoNumber();
    const booking = await text(stopper, "Can I book a cleaning next week?");
    const stop = await text(stopper, "STOP");
    assert(!(await answerJob(stop)), "A STOP queued a reply job.");
    const silenced = scriptedWriter([{ text: "Sure, which day suits you?" }]);
    await runJob(booking, silenced);
    assert((await runOf(booking))?.reason === "unreachable" && silenced.calls() === 0, "A texter who sent STOP got a reply, or the model ran.");
    assert((await thread((await conversationOf(stopper)).id)).every((row) => !row.aiGenerated), "A texter who sent STOP got a reply.");

    // "Please stop texting me" opts the texter out, with one confirmation and no reply.
    const plainWords = torontoNumber();
    const optOut = await text(plainWords, "Please stop texting me.");
    await runJob(optOut, scriptedWriter([{ tool: "optOutOfTexts", input: { language: "en" } }, { text: "" }]));
    const optedOut = await conversationOf(plainWords);
    assert(optedOut.consent === "opted_out" && optedOut.consentSource === "assistant:opt_out_request", "Asking in plain words didn't opt the texter out.");
    const confirmation = (await thread(optedOut.id)).filter((row) => row.direction === "outbound");
    assert(confirmation.length === 1 && confirmation[0]!.providerStatus === "compliance_reply" && !confirmation[0]!.aiGenerated && (await runOf(optOut))?.reason === "opted_out", "The opt-out wasn't confirmed once, as a compliance reply.");

    // A contact the team blocked gets nothing: a text queued before the block stays quiet, and a text after it queues no reply job.
    const blockedTexter = torontoNumber();
    const beforeBlock = await text(blockedTexter, "Hi, can I come in today?");
    const blocked = await conversationOf(blockedTexter);
    assert(await setContactSmsManualBlock({ db: app.db }, { userId: ownerId, businessId, contactId: blocked.contactId, blocked: true }), "The team couldn't block the contact.");
    const blockedWriter = scriptedWriter([{ text: "Yes, come by at 3." }]);
    await runJob(beforeBlock, blockedWriter);
    assert((await runOf(beforeBlock))?.reason === "unreachable" && blockedWriter.calls() === 0, "A contact blocked after texting got a reply, or the model ran.");
    const afterBlock = await text(blockedTexter, "Hello?");
    assert(!(await answerJob(afterBlock)), "A blocked contact's text queued a reply job.");
    assert((await thread(blocked.id)).every((row) => row.direction === "inbound"), "A blocked contact got a text.");

    // A team reply takes the conversation over: the next text is the team's, with today's alert.
    await appendMessage({ db: app.db }, { businessId, conversationId: conversation.id, body: "Hi, it's Sam from the front desk. Saturday works.", direction: "outbound", channel: "sms", userId: ownerId });
    assert((await conversationOf(customer)).state === "human_handoff", "A team reply didn't take the conversation over.");
    const toTeam = await text(customer, "Great, 10 am then?");
    assert(!(await answerJob(toTeam)) && await alerted(`pausedSms:${toTeam}`), "A text in a conversation the team took over didn't go to the team.");
    // Resume AI hands it back at once: the next text is the receptionist's.
    await setAutomationState({ db: app.db }, { userId: ownerId, businessId, conversationId: conversation.id, state: "ai_active" });
    const handedBack = await text(customer, "Also, do you take new patients?");
    await runJob(handedBack, scriptedWriter([{ text: "Yes, we're taking new patients." }]));
    assert((await runOf(handedBack))?.outcome === "answered", "Resume AI didn't hand the conversation back at once.");

    // The caps hold: a conversation answered 20 times in the last hour waits for the team, which hears why once.
    const busy = torontoNumber();
    await text(busy, "Hello");
    const busyConversation = await conversationOf(busy);
    for (let index = 0; index < 20; index += 1) {
      const [earlier] = await migrator.db.insert(messages).values({ businessId, conversationId: busyConversation.id, direction: "inbound", channel: "sms", body: `Question ${index}`, status: "received", createdAt: new Date(Date.now() - (50 - index) * 60_000) }).returning({ id: messages.id });
      await migrator.db.insert(textReplyRuns).values({ businessId, conversationId: busyConversation.id, inboundMessageId: earlier!.id, outcome: "answered", segments: 1, createdAt: new Date(Date.now() - (50 - index) * 60_000) });
    }
    const capped = await text(busy, "One more question?");
    const overCap = scriptedWriter([{ text: "Sure." }]);
    await runJob(capped, overCap);
    assert((await runOf(capped))?.reason === "cap_conversation_hour" && overCap.calls() === 0, "The conversation's hourly cap didn't hold.");
    assert(await alerted(`pausedSms:cap:${busyConversation.id}:${businessToday()}`), "The team wasn't told the cap paused the conversation.");

    // Another business's texts are untouched: the stopper's STOP to this business doesn't stop the other's texts, its text queues its own job, and a job naming it under this business does nothing.
    const elsewhere = await text(stopper, "Do you have openings today?", { business: otherBusinessId, to: otherNumber });
    assert(await answerJob(elsewhere), "The other business's text didn't queue its own reply job.");
    const otherConversation = await conversationOf(stopper, otherBusinessId);
    assert(otherConversation.consent !== "opted_out", "A STOP to one business opted the texter out of another's texts.");
    const crossed = scriptedWriter([{ text: "Yes." }]);
    assert((await runJob(elsewhere, crossed, { envelopeMessageId: elsewhere })).status === "skipped" && crossed.calls() === 0, "A reply job read another business's text.");
    assert((await thread(otherConversation.id)).length === 1 && !(await runOf(elsewhere)), "Another business's conversation was touched.");

    console.log(JSON.stringify({ switchOffTodaysPath: true, oneReplyPerText: true, aiLabel: true, stopStopsReplies: true, plainWordsOptOut: true, blockedGetNothing: true, teamTakesOver: true, resumeHandsBack: true, capsHold: true, otherBusinessUntouched: true }));
  } finally {
    if (switchBefore === undefined) delete process.env.AI_TEXT_REPLIES_ENABLED; else process.env.AI_TEXT_REPLIES_ENABLED = switchBefore;
    await migrator.db.delete(businesses).where(eq(businesses.id, businessId)).catch(() => undefined);
    await migrator.db.delete(businesses).where(eq(businesses.id, otherBusinessId)).catch(() => undefined);
    await migrator.db.delete(users).where(eq(users.id, ownerId)).catch(() => undefined);
    await Promise.all([migrator.pool.end(), worker.pool.end(), app.pool.end()]);
  }
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
