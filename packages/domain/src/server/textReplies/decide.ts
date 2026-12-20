import { TEXT_REPLY_CAPS, TEXT_REPLY_MAX_AGE_MS, type TextReplyMode, type TextReplyQuietReason } from "@lobbystack/shared";

import { isCanadianLocalNumber } from "./numbers";

// Whether the receptionist answers a text (docs/roadmap/sms-ai-replies-design.md,
// "In the job"): the reply job reads what it needs once, and this decides
// with no reads of its own, so each rule has a test of its own.

/** What the team hears when the receptionist stays quiet. */
export type TextReplyAlert =
  /** The alert every text got before replies: "New message needs a reply", once for this text. */
  | "today"
  /** One alert a conversation a day that a cap stopped the replies. */
  | "cap"
  /** One alert that the replies look like another bot's, and the team has the conversation. */
  | "loop"
  /** Today's, and one alert a day for the business that the allowance of replies is used up. */
  | "allowance"
  /** Today's, and one alert a day for the business that replies are paused for now: the deployment sent as many as it may in a day. */
  | "deployment"
  /** None: a newer text's job answers both. */
  | "none";

export type TextReplyDecision = { answer: true } | { answer: false; reason: TextReplyQuietReason; alert: TextReplyAlert };

export type TextReplyDecisionInput = {
  /** The deployment's AI_TEXT_REPLIES_ENABLED, as the job reads it now. */
  enabled: boolean;
  /** The business's Answer texts setting now. */
  mode: TextReplyMode;
  /** Whether the receptionist that answers the conversation answers its texts now: someone can switch each one off (receptionists.ts). */
  receptionistAnswers: boolean;
  /**
   * pictures: how many of the text's files are pictures of the kinds the
   * receptionist looks at (isReadableTextPicture). wordsSinceReply: whether a
   * text the customer sent since the last reply, this one included, has
   * words, as when they texted a question and then a picture of it.
   */
  text: { body: string; createdAt: Date; hasMedia: boolean; pictures: number; wordsSinceReply: boolean };
  /** Whether the texter sent another text since, other than a keyword. */
  newerText: boolean;
  /** The conversation's automation state: ai_active while the receptionist has it. */
  automationState: string;
  /** The number the customer texts from. */
  texterPhone: string | null;
  /** Whether that number is one of the deployment's own, the shared sender included. */
  texterIsOwnNumber: boolean;
  /** The business's own number, which replies go out from. */
  businessNumber: string | null;
  /** Whether the customer can still be texted: not opted out or blocked since the text (loadSmsReachInTransaction). */
  reachable: boolean;
  /**
   * The replies the receptionist's model wrote, sent or not, in the last hour
   * and day in this conversation and in the last day across the business;
   * and the replies sent in the last day across the deployment, every
   * business together (migration 0192).
   */
  answered: { conversationHour: number; conversationDay: number; businessDay: number; deploymentDay: number };
  /** The most replies the deployment sends in a day: AI_TEXT_REPLIES_PER_DAY, as the job reads it now (textRepliesPerDay). */
  deploymentDayCap: number;
  /** Signs another bot is answering, since the loop guard last stopped the replies: the same words three times running, or each of the last five replies answered within seconds. */
  loop: { repeated: boolean; fast: boolean };
  /** Whether the deployment has a text model: AI_CHAT_API_KEY or OPENAI_API_KEY, or another endpoint. */
  modelConfigured: boolean;
  /** The worker's AI_TEXT_REPLIES_PICTURES, as the job reads it now: whether the receptionist looks at the pictures customers text (textRepliesReadPictures). */
  picturesEnabled: boolean;
};

const quiet = (reason: TextReplyQuietReason, alert: TextReplyAlert): TextReplyDecision => ({ answer: false, reason, alert });

/** The first rule that applies decides; with none, the receptionist answers. */
export function decideTextReply(input: TextReplyDecisionInput, now: Date): TextReplyDecision {
  // A text queued before a switch went off.
  if (!input.enabled) return quiet("switched_off", "today");
  if (input.mode === "off") return quiet("mode_off", "today");
  if (!input.receptionistAnswers) return quiet("receptionist_off", "today");
  // The newer text's job answers both.
  if (input.newerText) return quiet("newer_text", "none");
  // A late answer to an old question confuses more than it helps: the worker was behind.
  if (now.getTime() - input.text.createdAt.getTime() > TEXT_REPLY_MAX_AGE_MS) return quiet("stale", "today");
  if (input.automationState !== "ai_active") return quiet("team_has_it", "today");
  // Phase 1 answers from a Canadian local number of the business's own, to a Canadian phone.
  if (!isCanadianLocalNumber(input.businessNumber)) return quiet("business_number", "today");
  if (input.texterIsOwnNumber || !isCanadianLocalNumber(input.texterPhone)) return quiet("texter_number", "today");
  // A STOP, or a block, in the seconds since the text: no reply could go out, so the model doesn't run.
  if (!input.reachable) return quiet("unreachable", "today");
  // A text of only a picture or a file: the team's, unless the receptionist
  // looks at pictures and it holds one, or the customer's texts since the last
  // reply have words to answer, which the receptionist answers saying what it
  // couldn't open.
  if (input.text.hasMedia && !input.text.body.trim() && !input.text.wordsSinceReply && !(input.picturesEnabled && input.text.pictures > 0)) return quiet("media_only", "today");
  if (input.answered.conversationHour >= TEXT_REPLY_CAPS.conversationHour) return quiet("cap_conversation_hour", "cap");
  if (input.answered.conversationDay >= TEXT_REPLY_CAPS.conversationDay) return quiet("cap_conversation_day", "cap");
  if (input.answered.businessDay >= TEXT_REPLY_CAPS.businessDay) return quiet("cap_business_day", "cap");
  // A backstop on the deployment's texting costs, every business together.
  if (input.answered.deploymentDay >= input.deploymentDayCap) return quiet("cap_deployment_day", "deployment");
  if (input.loop.repeated) return quiet("loop_repeated", "loop");
  if (input.loop.fast) return quiet("loop_fast", "loop");
  if (!input.modelConfigured) return quiet("no_model", "today");
  return { answer: true };
}

/** One message of a text conversation, oldest first, as the loop guard reads it. */
export type TextLoopMessage = { direction: "inbound" | "outbound"; aiGenerated: boolean; body: string; createdAt: Date };

/** How quickly a bot answers: each of the last five replies answered within this. */
const FAST_ANSWER_MS = 5_000;

/** The shortest text whose repeats look like a bot's: people answer "yes" or "ok" to three questions running. */
const REPEATED_MIN_CHARACTERS = 12;

/**
 * The loop guard's signs, from the conversation's latest messages oldest
 * first: the texter sent the same words, 12 characters or more, three times
 * running, or answered each of the receptionist's last five replies within
 * five seconds, as only another bot does. Keyword texts and the team's
 * messages are left out by the caller.
 */
export function textLoopSigns(rows: ReadonlyArray<TextLoopMessage>): { repeated: boolean; fast: boolean } {
  const words = (body: string) => body.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  const texts = rows.filter((row) => row.direction === "inbound");
  const lastThree = texts.slice(-3).map((row) => words(row.body));
  const repeated = lastThree.length === 3 && [...(lastThree[0] ?? "")].length >= REPEATED_MIN_CHARACTERS && lastThree.every((text) => text === lastThree[0]);
  const answers: number[] = [];
  rows.forEach((row, index) => {
    if (row.direction !== "outbound" || !row.aiGenerated) return;
    const next = rows.slice(index + 1).find((later) => later.direction === "inbound");
    answers.push(next ? next.createdAt.getTime() - row.createdAt.getTime() : Number.POSITIVE_INFINITY);
  });
  const lastFive = answers.slice(-5);
  const fast = lastFive.length === 5 && lastFive.every((delay) => delay <= FAST_ANSWER_MS);
  return { repeated, fast };
}
