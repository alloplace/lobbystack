import { describe, expect, it } from "vitest";

import { decideTextReply, textLoopSigns, type TextLoopMessage, type TextReplyDecisionInput } from "./decide";
import { isCanadianLocalNumber } from "./numbers";

const now = new Date("2026-12-19T18:00:00Z");
const secondsAgo = (seconds: number) => new Date(now.getTime() - seconds * 1000);

/** A text the receptionist answers: every rule passes. */
const answerable = (): TextReplyDecisionInput => ({
  enabled: true,
  mode: "always",
  receptionistAnswers: true,
  text: { body: "Are you open Saturday?", createdAt: secondsAgo(10), hasMedia: false, pictures: 0, wordsSinceReply: true },
  newerText: false,
  automationState: "ai_active",
  texterPhone: "+14165550134",
  texterIsOwnNumber: false,
  businessNumber: "+16045550199",
  reachable: true,
  answered: { conversationHour: 0, conversationDay: 0, businessDay: 0, deploymentDay: 0 },
  deploymentDayCap: 2_000,
  loop: { repeated: false, fast: false },
  modelConfigured: true,
  picturesEnabled: false,
});

describe("decideTextReply", () => {
  it("answers a Canadian customer's text to a Canadian local number", () => {
    expect(decideTextReply(answerable(), now)).toEqual({ answer: true });
  });

  it.each<[string, (input: TextReplyDecisionInput) => TextReplyDecisionInput, string, string]>([
    ["the deployment's switch went off since", (input) => ({ ...input, enabled: false }), "switched_off", "today"],
    ["the business turned Answer texts off since", (input) => ({ ...input, mode: "off" }), "mode_off", "today"],
    ["someone switched off the texts of the receptionist that answers the conversation", (input) => ({ ...input, receptionistAnswers: false }), "receptionist_off", "today"],
    ["a newer text came in, whose job answers both", (input) => ({ ...input, newerText: true }), "newer_text", "none"],
    ["the text came in more than 10 minutes ago", (input) => ({ ...input, text: { ...input.text, createdAt: secondsAgo(10 * 60 + 1) } }), "stale", "today"],
    ["the team took the conversation over", (input) => ({ ...input, automationState: "human_handoff" }), "team_has_it", "today"],
    ["the business texts from a US number", (input) => ({ ...input, businessNumber: "+12125550123" }), "business_number", "today"],
    ["the business has no number of its own", (input) => ({ ...input, businessNumber: null }), "business_number", "today"],
    ["the customer texts from a US phone", (input) => ({ ...input, texterPhone: "+12125550123" }), "texter_number", "today"],
    ["the text comes from a short code", (input) => ({ ...input, texterPhone: "262966" }), "texter_number", "today"],
    ["the text comes from a toll-free number", (input) => ({ ...input, texterPhone: "+18445550123" }), "texter_number", "today"],
    ["the text comes from one of the deployment's own numbers", (input) => ({ ...input, texterIsOwnNumber: true }), "texter_number", "today"],
    ["the customer opted out or was blocked since the text", (input) => ({ ...input, reachable: false }), "unreachable", "today"],
    ["the text is a picture without words", (input) => ({ ...input, text: { ...input.text, body: " ", hasMedia: true, pictures: 1, wordsSinceReply: false } }), "media_only", "today"],
    ["the text is only a file the receptionist can't open, even where it reads pictures", (input) => ({ ...input, picturesEnabled: true, text: { ...input.text, body: "", hasMedia: true, pictures: 0, wordsSinceReply: false } }), "media_only", "today"],
    ["20 answers in the conversation this hour", (input) => ({ ...input, answered: { ...input.answered, conversationHour: 20 } }), "cap_conversation_hour", "cap"],
    ["50 answers in the conversation today", (input) => ({ ...input, answered: { ...input.answered, conversationDay: 50 } }), "cap_conversation_day", "cap"],
    ["300 answers for the business today", (input) => ({ ...input, answered: { ...input.answered, businessDay: 300 } }), "cap_business_day", "cap"],
    ["the deployment sent its 2,000 replies of the day", (input) => ({ ...input, answered: { ...input.answered, deploymentDay: 2_000 } }), "cap_deployment_day", "deployment"],
    ["the deployment sent the replies AI_TEXT_REPLIES_PER_DAY allows", (input) => ({ ...input, deploymentDayCap: 40, answered: { ...input.answered, deploymentDay: 40 } }), "cap_deployment_day", "deployment"],
    ["the same words three times running", (input) => ({ ...input, loop: { repeated: true, fast: false } }), "loop_repeated", "loop"],
    ["answers within seconds, five times", (input) => ({ ...input, loop: { repeated: false, fast: true } }), "loop_fast", "loop"],
    ["the deployment has no text model", (input) => ({ ...input, modelConfigured: false }), "no_model", "today"],
  ])("stays quiet when %s", (_case, change, reason, alert) => {
    expect(decideTextReply(change(answerable()), now)).toEqual({ answer: false, reason, alert });
  });

  it("answers a picture without words where the receptionist reads pictures", () => {
    expect(decideTextReply({ ...answerable(), picturesEnabled: true, text: { ...answerable().text, body: " ", hasMedia: true, pictures: 2, wordsSinceReply: false } }, now)).toEqual({ answer: true });
  });

  it("answers a picture without words when the customer's texts since the last reply have words, as a question and then a picture of it", () => {
    expect(decideTextReply({ ...answerable(), text: { ...answerable().text, body: "", hasMedia: true, pictures: 1, wordsSinceReply: true } }, now)).toEqual({ answer: true });
  });

  it("still answers a picture with words, and right up to the caps", () => {
    expect(decideTextReply({ ...answerable(), text: { ...answerable().text, hasMedia: true } }, now)).toEqual({ answer: true });
    expect(decideTextReply({ ...answerable(), answered: { conversationHour: 19, conversationDay: 49, businessDay: 299, deploymentDay: 1_999 } }, now)).toEqual({ answer: true });
    expect(decideTextReply({ ...answerable(), text: { ...answerable().text, createdAt: secondsAgo(10 * 60) } }, now)).toEqual({ answer: true });
  });

  it("takes the first rule that applies", () => {
    // Switched off and from a US phone: the switch decides, with today's alert.
    expect(decideTextReply({ ...answerable(), enabled: false, texterPhone: "+12125550123" }, now)).toEqual({ answer: false, reason: "switched_off", alert: "today" });
    // A newer text over a cap: no alert, since the newer text's job decides.
    expect(decideTextReply({ ...answerable(), newerText: true, answered: { conversationHour: 20, conversationDay: 0, businessDay: 0, deploymentDay: 0 } }, now)).toEqual({ answer: false, reason: "newer_text", alert: "none" });
    // The business's cap before the deployment's: the team hears about the business's own.
    expect(decideTextReply({ ...answerable(), answered: { conversationHour: 0, conversationDay: 0, businessDay: 300, deploymentDay: 2_000 } }, now)).toEqual({ answer: false, reason: "cap_business_day", alert: "cap" });
  });
});

describe("isCanadianLocalNumber", () => {
  it("knows Canadian local numbers from US, toll-free, short and malformed ones", () => {
    for (const number of ["+14165550134", "+16045550199", "+15145550123", "+14372222222", "+17785550100"]) expect(isCanadianLocalNumber(number), number).toBe(true);
    for (const number of ["+12125550123", "+18005550123", "+18885550123", "+18335550123", "262966", "4165550134", "+1416555013", "+441632960961", "", null, undefined]) expect(isCanadianLocalNumber(number), String(number)).toBe(false);
  });
});

describe("textLoopSigns", () => {
  const at = (seconds: number) => secondsAgo(1000 - seconds);
  const text = (body: string, seconds: number): TextLoopMessage => ({ direction: "inbound", aiGenerated: false, body, createdAt: at(seconds) });
  const reply = (seconds: number): TextLoopMessage => ({ direction: "outbound", aiGenerated: true, body: "Thanks, we'll be in touch.", createdAt: at(seconds) });

  it("sees the same words three times running, whatever their case and spacing", () => {
    const echo = "Thank you for your message!";
    expect(textLoopSigns([text(echo, 0), reply(10), text(` thank  you for your MESSAGE!`, 30), reply(40), text(echo, 60)])).toEqual({ repeated: true, fast: false });
    expect(textLoopSigns([text(echo, 0), reply(10), text("Can I book?", 30), reply(40), text(echo, 60)]).repeated).toBe(false);
    expect(textLoopSigns([text(echo, 0), text(echo, 60)]).repeated).toBe(false);
  });

  it("leaves out short answers people repeat, such as yes or ok", () => {
    expect(textLoopSigns([text("Yes", 0), reply(10), text("yes", 60), reply(70), text("YES", 120)]).repeated).toBe(false);
    expect(textLoopSigns([text("Sounds good", 0), reply(10), text("Sounds good", 60), reply(70), text("Sounds good", 120)]).repeated).toBe(false);
  });

  it("sees five replies in a row answered within five seconds, as only a bot does", () => {
    const quick = [0, 20, 40, 60, 80].flatMap((start) => [reply(start), text(`Message ${start}`, start + 3)]);
    expect(textLoopSigns(quick)).toEqual({ repeated: false, fast: true });
    // One answer a person took longer over breaks the run.
    const human = [...quick.slice(0, 8), reply(80), text("Got it", 95)];
    expect(textLoopSigns(human).fast).toBe(false);
    // Four quick answers aren't enough, and an unanswered last reply counts as slow.
    expect(textLoopSigns(quick.slice(0, 8)).fast).toBe(false);
    expect(textLoopSigns([...quick, reply(100)]).fast).toBe(false);
  });
});
