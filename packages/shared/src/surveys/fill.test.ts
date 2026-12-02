import { describe, expect, it } from "vitest";

import type { SurveyDefinition, SurveyQuestion } from "./definition";
import { surveyFill, surveyFillQuestions, surveySaidAnything, type SurveyFillProposal } from "./fill";
import { visitSurvey } from "./testing";

const survey = visitSurvey();
const context = { today: "2026-12-01" };
const answered = (key: string, value: unknown, quote: string | null): SurveyFillProposal => ({ key, status: "answered", value, quote });
const fill = (said: string[], proposals: SurveyFillProposal[], definition: SurveyDefinition = survey) => surveyFill(definition, { said, proposals, context });
const noCounts = { answered: 0, unclear: 0, declined: 0, unfit: 0, unverified: 0, notApplicable: 0, unknown: 0 };
/** The survey with one question changed. */
const withQuestion = (key: string, change: Partial<SurveyQuestion>): SurveyDefinition => ({ ...survey, questions: survey.questions.map((question) => (question.key === key ? { ...question, ...change } : question)) });

/** What a happy caller said, turn by turn, and what a careful reading makes of it. */
const happyCall = [
  "Sure, go ahead.",
  "I'd say a nine.",
  "Five, the staff were lovely.",
  "No, I've been a few times.",
  "We took it to go.",
  "The coffee and, uh, the staff.",
  "Just the two of us.",
  "Probably next Friday.",
  "Yes, that's fine.",
];
const happyReading: SurveyFillProposal[] = [
  answered("recommend", "9", "I'd say a nine."),
  { key: "why_low", status: "not_asked", value: null, quote: null },
  answered("service", "5", "Five, the staff were lovely."),
  answered("first_visit", "no", "No, I've been a few times."),
  answered("order", "Take away", "We took it to go."),
  answered("liked", ["Coffee", "Staff"], "The coffee and, uh, the staff."),
  answered("party", "2", "Just the two of us."),
  answered("next_visit", "2026-12-04", "Probably next Friday."),
  answered("follow_up", "yes", "Yes, that's fine."),
];

describe("the answers kept from a reading of a finished call", () => {
  it("keeps an answer of every type, in the survey's order, when the caller said its quote and its question takes its value", () => {
    // The reading may name the questions in any order.
    const result = fill(happyCall, [...happyReading].reverse());
    expect(result.entries).toEqual([
      { key: "recommend", status: "answered", value: 9, quote: "I'd say a nine", source: "voice" },
      { key: "service", status: "answered", value: 5, quote: "Five, the staff were lovely", source: "voice" },
      { key: "first_visit", status: "answered", value: false, quote: "No, I've been a few times", source: "voice" },
      { key: "order", status: "answered", value: "take_away", quote: "We took it to go", source: "voice" },
      { key: "liked", status: "answered", value: ["coffee", "staff"], quote: "The coffee and, uh, the staff", source: "voice" },
      { key: "party", status: "answered", value: 2, quote: "Just the two of us", source: "voice" },
      { key: "next_visit", status: "answered", value: "2026-12-04", quote: "Probably next Friday", source: "voice" },
      { key: "follow_up", status: "answered", value: true, quote: "Yes, that's fine", source: "voice" },
    ]);
    expect(result.status).toBe("completed");
    expect(result.counts).toEqual({ ...noCounts, answered: 8 });
  });

  it("gives the same answers for the same call and reading, and changes neither", () => {
    const said = [...happyCall];
    const proposals = happyReading.map((proposal) => ({ ...proposal }));
    expect(fill(said, proposals)).toEqual(fill(said, proposals));
    expect(said).toEqual(happyCall);
    expect(proposals).toEqual(happyReading);
  });

  it("keeps the transcript's own words, whatever capitals, punctuation and spacing the model copied them with", () => {
    const [entry] = fill(["Oh,   I'd say a NINE, definitely!"], [answered("recommend", 9, "i'd say a nine  definitely")]).entries;
    expect(entry).toEqual({ key: "recommend", status: "answered", value: 9, quote: "I'd say a NINE, definitely", source: "voice" });
    // A letter and its accent match whichever way each side wrote them, and so do wide and plain digits.
    expect(fill(["Très bien, un neuf."], [answered("recommend", 9, "Très bien, un neuf")]).entries[0]).toMatchObject({ value: 9, quote: "Très bien, un neuf" });
    expect(fill(["１０ points"], [answered("recommend", 10, "10 points")]).entries[0]).toMatchObject({ value: 10, quote: "１０ points" });
  });

  it("leaves out an answer whose quote the caller never said, or that came without one", () => {
    const result = fill(["I'd say a nine.", "Five."], [
      answered("recommend", 10, "A ten, easily."),
      answered("service", 5, null),
      answered("first_visit", "yes", " … "),
      { key: "order", status: "declined", value: null, quote: "I'd rather not say" },
      { key: "liked", status: "unclear", value: null },
    ]);
    expect(result.entries).toEqual([]);
    expect(result.status).toBe("declined");
    expect(result.counts).toEqual({ ...noCounts, unverified: 5 });
  });

  it("finds whole words only, in the order they were said", () => {
    const said = ["I don't know, it was fine. Not now."];
    // "no" is in "know" and in "now", and the caller said neither as a word.
    expect(fill(said, [answered("first_visit", "no", "no")]).counts.unverified).toBe(1);
    expect(fill(said, [answered("first_visit", "no", "it was fine I don't know")]).counts.unverified).toBe(1);
    expect(fill(said, [answered("first_visit", "no", "know it")]).entries[0]).toMatchObject({ quote: "know, it" });
  });

  it("finds a quote that runs on from one of the caller's turns into the next", () => {
    const result = fill(["Six.", "Well, the wait was", "really long, about an hour."], [answered("recommend", 6, "Six"), answered("why_low", null, "the wait was really long")]);
    expect(result.entries[1]).toEqual({ key: "why_low", status: "answered", value: "the wait was really long", quote: "the wait was really long", source: "voice" });
  });

  it("finds part of a sentence in a language written without spaces", () => {
    expect(fill(["とても良かったです、九点です。"], [answered("recommend", 9, "九点")]).entries[0]).toMatchObject({ value: 9, quote: "九点" });
    expect(fill(["我觉得很好，打九分。"], [answered("recommend", 9, "打九分")]).entries[0]).toMatchObject({ value: 9, quote: "打九分" });
    // A language with spaces between its words keeps to whole words, beside one without.
    expect(fill(["아주 좋았어요"], [answered("recommend", 9, "좋았")]).counts.unverified).toBe(1);
  });

  it("gives a question that takes the caller's own words the transcript's stretch, whatever the model gave as its value", () => {
    const result = fill(["A four.", "Honestly? The wait was LONG, and nobody said sorry."], [answered("recommend", 4, "A four"), answered("why_low", "Slow service and no apology", "the wait was long, and nobody said sorry")]);
    expect(result.entries[1]).toEqual({ key: "why_low", status: "answered", value: "The wait was LONG, and nobody said sorry", quote: "The wait was LONG, and nobody said sorry", source: "voice" });
  });

  it("keeps an answer that isn't one its question takes as unclear, beside the caller's words", () => {
    const result = fill(["Eleven!", "Maybe a four and a half.", "Kind of.", "We drove through.", "The coffee and the music.", "A crowd.", "On the 31st of February."], [
      answered("recommend", "11", "Eleven"),
      answered("service", "4.5", "a four and a half"),
      answered("first_visit", "maybe", "Kind of"),
      answered("order", "Drive through", "We drove through"),
      answered("liked", ["Coffee", "Music"], "The coffee and the music"),
      answered("party", "a crowd", "A crowd"),
      answered("next_visit", "2027-02-31", "On the 31st of February"),
    ]);
    expect(result.entries).toEqual(["recommend", "service", "first_visit", "order", "liked", "party", "next_visit"].map((key) => expect.objectContaining({ key, status: "unclear", source: "voice" })));
    expect(result.entries.every((entry) => !("value" in entry))).toBe(true);
    expect(result.entries[0]!.quote).toBe("Eleven");
    expect(result.counts).toEqual({ ...noCounts, unclear: 7, unfit: 7 });
    // A score that isn't answered meets no "only ask if", and the other questions have all come up but two.
    expect(result.status).toBe("partial");
  });

  it("keeps a question the caller skipped or answered unclearly with their words, and none that was never asked", () => {
    const result = fill(["Pretty good, I guess.", "I'd rather skip that one.", "Yes."], [
      { key: "recommend", status: "unclear", value: null, quote: "Pretty good, I guess." },
      { key: "service", status: "declined", value: "5", quote: "I'd rather skip that one" },
      { key: "first_visit", status: "not_asked", value: "yes", quote: "Yes." },
      { key: "order", status: "skipped" as never, value: null, quote: "Yes." },
    ]);
    expect(result.entries).toEqual([
      { key: "recommend", status: "unclear", quote: "Pretty good, I guess", source: "voice" },
      { key: "service", status: "declined", quote: "I'd rather skip that one", source: "voice" },
    ]);
    expect(result.counts).toEqual({ ...noCounts, unclear: 1, declined: 1 });
    expect(result.status).toBe("partial");
  });

  it("leaves out an answer to a question the survey wouldn't have asked", () => {
    // After a 9, the survey doesn't ask what went wrong, whatever the receptionist did on the call.
    const happy = fill(["Nine.", "Nothing, really."], [answered("recommend", 9, "Nine"), answered("why_low", null, "Nothing, really")]);
    expect(happy.entries.map((entry) => entry.key)).toEqual(["recommend"]);
    expect(happy.counts).toEqual({ ...noCounts, answered: 1, notApplicable: 1 });
    // After a 3 it does, and the answer is checked against the score kept before it.
    const unhappy = fill(["Three.", "The coffee was cold."], [answered("why_low", null, "The coffee was cold"), answered("recommend", 3, "Three")]);
    expect(unhappy.entries.map((entry) => [entry.key, entry.value])).toEqual([["recommend", 3], ["why_low", "The coffee was cold"]]);
    // A score that wasn't kept leaves the follow-up without a question to follow.
    const unsaid = fill(["The coffee was cold."], [answered("recommend", 3, "A three"), answered("why_low", null, "The coffee was cold")]);
    expect(unsaid.entries).toEqual([]);
    expect(unsaid.counts).toEqual({ ...noCounts, unverified: 1, notApplicable: 1 });
  });

  it("counts a question the survey doesn't have, takes the last word on one named twice, and reads no endless list", () => {
    const result = fill(["Nine.", "Actually, make it an eight."], [
      answered("recommend", 9, "Nine"),
      answered("tip", 5, "Nine"),
      answered("recommend", 8, "make it an eight"),
    ]);
    expect(result.entries).toEqual([{ key: "recommend", status: "answered", value: 8, quote: "make it an eight", source: "voice" }]);
    expect(result.counts).toEqual({ ...noCounts, answered: 1, unknown: 1 });
    const many = [...Array.from({ length: 40 }, () => answered("tip", 1, "Nine")), answered("recommend", 9, "Nine")];
    expect(fill(["Nine."], many)).toMatchObject({ entries: [], counts: { unknown: 40 } });
  });

  it("has nothing to read when the caller said and pressed nothing", () => {
    for (const said of [[], [""], ["  ", "…"], ["?!", "—"]]) expect(surveySaidAnything(said)).toBe(false);
    for (const said of [["Hello?"], ["", "[pressed 1]"], ["9"], ["はい"], ["[pressed a key]"]]) expect(surveySaidAnything(said)).toBe(true);
  });

  it("says how far the response got", () => {
    expect(fill([], []).status).toBe("declined");
    expect(fill(["No thanks, not today."], [{ key: "recommend", status: "not_asked", value: null, quote: null }]).status).toBe("declined");
    expect(fill(["Nine."], [answered("recommend", 9, "Nine")]).status).toBe("partial");
    // Skipped and unclear questions have come up too, so a response can be complete without an answer.
    const skipped = survey.questions.filter((question) => question.key !== "why_low").map((question): SurveyFillProposal => ({ key: question.key, status: "declined", quote: "Skip" }));
    expect(fill(["Skip."], skipped)).toMatchObject({ status: "completed", counts: { declined: 8 } });
    // An unhappy caller is asked one question more, so the same answers without it are not the whole survey.
    const low = happyReading.map((proposal) => (proposal.key === "recommend" ? answered("recommend", 2, "a two") : proposal));
    expect(fill([...happyCall, "Maybe a two."], low).status).toBe("partial");
    expect(fill([...happyCall, "Maybe a two.", "It was cold."], [...low, answered("why_low", null, "It was cold")]).status).toBe("completed");
  });
});

describe("an answer the caller pressed on the keypad", () => {
  it("is worked out from the keys, whatever the model read in them", () => {
    const result = fill(["[pressed 9]", "[pressed 4]", "[pressed 2]", "[pressed 2]", "Hmm. [pressed 1] [pressed 2] [pressed #]"], [
      answered("recommend", "8", "[pressed 9]"),
      answered("service", null, "[pressed 4]"),
      answered("first_visit", "yes", "[pressed 2]"),
      answered("order", "Eat in", "[pressed 2]"),
      answered("party", "12", "[pressed 1] [pressed 2] [pressed #]"),
    ]);
    expect(result.entries).toEqual([
      { key: "recommend", status: "answered", value: 9, quote: "[pressed 9]", source: "keypad" },
      { key: "service", status: "answered", value: 4, quote: "[pressed 4]", source: "keypad" },
      { key: "first_visit", status: "answered", value: false, quote: "[pressed 2]", source: "keypad" },
      { key: "order", status: "answered", value: "take_away", quote: "[pressed 2]", source: "keypad" },
      { key: "party", status: "answered", value: 12, quote: "[pressed 1] [pressed 2] [pressed #]", source: "keypad" },
    ]);
  });

  it("is the whole run of presses around the quote, as a call takes them", () => {
    const pressed = (said: string, quote: string, key = "recommend") => fill([said], [answered(key, null, quote)]).entries[0];
    // The 1 of a 10 is not an answer, and neither is its 0.
    expect(pressed("[pressed 1] [pressed 0]", "[pressed 1]")).toMatchObject({ value: 10, quote: "[pressed 1] [pressed 0]", source: "keypad" });
    expect(pressed("Okay [pressed 1] [pressed 0] there.", "[pressed 0]")).toMatchObject({ value: 10, quote: "[pressed 1] [pressed 0]" });
    // The star key starts the answer over, and the pound key ends it.
    expect(pressed("[pressed 7] [pressed *] [pressed 8]", "[pressed 8]")).toMatchObject({ value: 8, quote: "[pressed 7] [pressed *] [pressed 8]" });
    expect(pressed("[pressed 2] [pressed 5] [pressed #]", "[pressed 2][pressed 5]", "party")).toMatchObject({ value: 25 });
    // An answer that follows another one replaces it.
    expect(pressed("[pressed 5] [pressed #] [pressed 3]", "[pressed 5] [pressed #]", "party")).toMatchObject({ value: 3 });
    expect(pressed("[pressed 5] [pressed #] [pressed *]", "[pressed 5]", "party")).toMatchObject({ value: 5 });
    // A key a call takes no answer from is left out.
    expect(pressed("[pressed A] [pressed 6]", "[pressed 6]")).toMatchObject({ value: 6 });
    // Presses in two of the caller's turns had the receptionist's words between them: they are two answers.
    expect(fill(["[pressed 1]", "[pressed 0]"], [answered("recommend", null, "[pressed 1]")]).entries[0]).toMatchObject({ value: 1, quote: "[pressed 1]" });
  });

  it("ends where the call ended it: at a key no other key could add to, so the same key pressed twice is one answer given twice", () => {
    const pressed = (said: string, key: string, definition: SurveyDefinition = survey) => fill([said], [answered(key, null, said)], definition).entries[0];
    // No answer of this survey starts with a 5, so the call took each 5 as it came. It never heard a 55.
    expect(pressed("[pressed 5] [pressed 5]", "recommend")).toEqual({ key: "recommend", status: "answered", value: 5, quote: "[pressed 5] [pressed 5]", source: "keypad" });
    expect(pressed("[pressed 5] [pressed 5]", "service")).toMatchObject({ status: "answered", value: 5 });
    // The caller changed their mind before the receptionist spoke: the last answer counts, as on the call.
    expect(pressed("[pressed 9] [pressed 6]", "recommend")).toMatchObject({ status: "answered", value: 6 });
    // A zero is an answer at once, since no number starts with one: the key after it is another answer.
    expect(pressed("[pressed 0] [pressed 7]", "recommend")).toMatchObject({ status: "answered", value: 7 });
    expect(pressed("[pressed 7] [pressed 0]", "recommend")).toMatchObject({ status: "answered", value: 0 });
    // A key that could still grow into an answer of some question waits for the next one, as the call did:
    // a group of up to 30 can be 25, so a 2 and a 1 are a 21, which is no choice.
    expect(pressed("[pressed 2] [pressed 5]", "party")).toMatchObject({ value: 25 });
    expect(pressed("[pressed 2] [pressed 5] [pressed 5]", "party")).toMatchObject({ value: 5 });
    expect(pressed("[pressed 2] [pressed 1]", "order")).toMatchObject({ status: "unclear" });
    // On a survey whose keypad answers are one key each, every key is an answer: a 1 and a 0 are no 10 there.
    const oneKey = { ...survey, questions: survey.questions.filter((question) => question.key === "service" || question.key === "first_visit") };
    expect(pressed("[pressed 1] [pressed 2]", "first_visit", oneKey)).toMatchObject({ status: "answered", value: false });
    expect(pressed("[pressed 4] [pressed 4]", "service", oneKey)).toMatchObject({ status: "answered", value: 4 });
    // The pound and star keys do what they did: one ends an answer, the other starts it over.
    expect(pressed("[pressed 5] [pressed #] [pressed 5] [pressed #]", "service")).toMatchObject({ value: 5 });
    expect(pressed("[pressed 5] [pressed *] [pressed 4]", "service")).toMatchObject({ value: 4 });
  });

  it("is taken where its keys are an answer of their own, when the same keys were pressed for more than one question", () => {
    // A 10 for the score, then a 1 for the service, a 1 for yes and a 1 for eating in: none of them is the 1 of the 10.
    const result = fill(["[pressed 1] [pressed 0]", "[pressed 1]", "[pressed 1]", "[pressed 1]"], [
      answered("recommend", "10", "[pressed 1] [pressed 0]"),
      answered("service", "1", "[pressed 1]"),
      answered("first_visit", "yes", "[pressed 1]"),
      answered("order", "Eat in", "[pressed 1]"),
    ]);
    expect(result.entries).toEqual([
      { key: "recommend", status: "answered", value: 10, quote: "[pressed 1] [pressed 0]", source: "keypad" },
      { key: "service", status: "answered", value: 1, quote: "[pressed 1]", source: "keypad" },
      { key: "first_visit", status: "answered", value: true, quote: "[pressed 1]", source: "keypad" },
      { key: "order", status: "answered", value: "eat_in", quote: "[pressed 1]", source: "keypad" },
    ]);
    expect(result.counts).toEqual({ ...noCounts, answered: 4 });
    // The same when the keys' own place comes first in the call, or the reading gave no answer with its quote.
    expect(fill(["[pressed 2]", "[pressed 2] [pressed 5]"], [answered("first_visit", "no", "[pressed 2]"), answered("party", "25", "[pressed 2] [pressed 5]")]).entries.map((entry) => entry.value)).toEqual([false, 25]);
    expect(fill(["[pressed 1] [pressed 0]", "[pressed 1]"], [answered("first_visit", null, "[pressed 1]")]).entries[0]).toMatchObject({ value: true, quote: "[pressed 1]" });
    // A question kept as unclear has no answer to tell its place by.
    expect(fill(["[pressed 9] [pressed 9]", "[pressed 9]"], [{ key: "recommend", status: "unclear", quote: "[pressed 9]" }]).entries).toEqual([{ key: "recommend", status: "unclear", quote: "[pressed 9]", source: "keypad" }]);
  });

  it("is taken where its keys give the answer the model read, when it quoted only some of them", () => {
    const call = ["[pressed 1] [pressed 0]", "[pressed 1]"];
    // The reading quoted the 1 of the 10 and read a 10: the lone 1, pressed for the service, is not what it meant.
    expect(fill(call, [answered("recommend", "10", "[pressed 1]"), answered("service", "1", "[pressed 1]")]).entries).toEqual([
      { key: "recommend", status: "answered", value: 10, quote: "[pressed 1] [pressed 0]", source: "keypad" },
      { key: "service", status: "answered", value: 1, quote: "[pressed 1]", source: "keypad" },
    ]);
    // Keys that are nowhere an answer of their own are the first run they are in, unless the model read another run's answer.
    const group = (value: unknown) => fill(["[pressed 2] [pressed 5]", "[pressed 1] [pressed 5]"], [answered("party", value, "[pressed 5]")]).entries[0];
    expect(group(null)).toMatchObject({ value: 25, quote: "[pressed 2] [pressed 5]" });
    expect(group("15")).toMatchObject({ value: 15, quote: "[pressed 1] [pressed 5]" });
    // What the model read only chooses between places the caller pressed the keys. It is never the answer: nobody pressed a 7.
    expect(fill(call, [answered("recommend", "7", "[pressed 1]")]).entries).toEqual([{ key: "recommend", status: "answered", value: 1, quote: "[pressed 1]", source: "keypad" }]);
    expect(fill(call, [answered("recommend", "7", "[pressed 0]")]).entries).toEqual([{ key: "recommend", status: "answered", value: 10, quote: "[pressed 1] [pressed 0]", source: "keypad" }]);
  });

  it("is unclear when its keys are no answer to the question", () => {
    const unclear = (said: string, key: string) => {
      const result = fill([said], [answered(key, "1", said)]);
      expect(result.entries).toEqual([{ key, status: "unclear", quote: said, source: "keypad" }]);
      expect(result.counts).toMatchObject({ unclear: 1, unfit: 1 });
    };
    // No score is 11, no service rating 9, no yes or no 3, and no choice 0 or 4.
    unclear("[pressed 1] [pressed 1]", "recommend");
    unclear("[pressed 9]", "service");
    unclear("[pressed 3]", "first_visit");
    unclear("[pressed 0]", "order");
    unclear("[pressed 4]", "order");
    // A number typed with a leading zero was not meant as that number, where no call split the keys.
    const spokenOnly = { ...survey, questions: survey.questions.map((question) => ({ ...question, keypad: false })) };
    expect(fill(["[pressed 0] [pressed 7]"], [answered("recommend", "7", "[pressed 0] [pressed 7]")], spokenOnly).entries).toEqual([{ key: "recommend", status: "unclear", quote: "[pressed 0] [pressed 7]", source: "keypad" }]);
    // Only the star key, or only keys a call takes no answer from.
    unclear("[pressed *]", "recommend");
    unclear("[pressed B]", "recommend");
    // On a call whose presses are masked, the keys can't be read.
    unclear("[pressed a key]", "recommend");
    unclear("[pressed a key] [pressed 7]", "recommend");
  });

  it("counts as said on a question that doesn't offer the keypad, where keys can say a number and nothing else", () => {
    const spokenOnly = { ...survey, questions: survey.questions.map((question) => ({ ...question, keypad: false })) };
    const pressed = (key: string, said: string) => fill([said], [answered(key, "yes", said)], spokenOnly).entries[0];
    expect(pressed("recommend", "[pressed 1] [pressed 0]")).toEqual({ key: "recommend", status: "answered", value: 10, quote: "[pressed 1] [pressed 0]", source: "keypad" });
    expect(fill(["[pressed 7]", "[pressed 4]", "[pressed 1] [pressed 2]"], [answered("recommend", null, "[pressed 7]"), answered("service", null, "[pressed 4]"), answered("party", null, "[pressed 1] [pressed 2]")], spokenOnly).entries.map((entry) => entry.value)).toEqual([7, 4, 12]);
    expect(pressed("recommend", "[pressed 0] [pressed 7]")).toMatchObject({ status: "unclear" });
    // 1 was never offered as a yes, as a choice or as someone's own words.
    const afterScore = (key: string) => fill(["[pressed 3]", "[pressed 1]"], [answered("recommend", null, "[pressed 3]"), answered(key, "yes", "[pressed 1]")], spokenOnly).entries[1];
    for (const key of ["why_low", "first_visit", "order", "liked", "next_visit", "follow_up"]) expect(afterScore(key)).toEqual({ key, status: "unclear", quote: "[pressed 1]", source: "keypad" });
  });

  it("is told from what the caller said: a press is no word, and words are no press", () => {
    // The caller pressed 7 and never said it, or said it and never pressed it.
    expect(fill(["[pressed 7]"], [answered("recommend", 7, "7")]).counts.unverified).toBe(1);
    expect(fill(["[pressed 7]"], [answered("recommend", 7, "pressed 7")]).counts.unverified).toBe(1);
    expect(fill(["I pressed 7."], [answered("recommend", 7, "[pressed 7]")]).counts.unverified).toBe(1);
    expect(fill(["I pressed 7."], [answered("recommend", 7, "I pressed 7")]).entries[0]).toMatchObject({ value: 7, source: "voice" });
    // Words beside a press make a spoken answer, which the model's reading gives.
    expect(fill(["Seven. [pressed 7]"], [answered("recommend", "7", "Seven. [pressed 7]")]).entries[0]).toEqual({ key: "recommend", status: "answered", value: 7, quote: "Seven. [pressed 7]", source: "voice" });
    // A note that the caller typed a PIN is neither.
    expect(fill(["[typed a PIN] Nine."], [answered("recommend", 9, "Nine")]).entries[0]).toMatchObject({ value: 9, quote: "Nine" });
  });

  it("doesn't hide words said around it: a quote that leaves the press out is still found, and kept as the transcript has it", () => {
    // The caller pressed a key in the middle of a sentence, and the reading quoted the sentence.
    expect(fill(["Honestly it was [pressed 4] great, really."], [answered("recommend", "9", "it was great")]).entries).toEqual([
      { key: "recommend", status: "answered", value: 9, quote: "it was [pressed 4] great", source: "voice" },
    ]);
    // Across two of the caller's turns as well, and for a question that takes their own words.
    const low = fill(["[pressed 3]", "The wait [pressed #]", "was far too long."], [answered("recommend", null, "[pressed 3]"), answered("why_low", null, "The wait was far too long.")]);
    expect(low.entries[1]).toEqual({ key: "why_low", status: "answered", value: "The wait [pressed #] was far too long", quote: "The wait [pressed #] was far too long", source: "voice" });
    // Words in their own order only, and never words the caller didn't say.
    expect(fill(["It was [pressed 4] great."], [answered("recommend", "9", "great it was")]).counts.unverified).toBe(1);
    expect(fill(["It was [pressed 4] great."], [answered("recommend", "9", "it was not great")]).counts.unverified).toBe(1);
    // A quote that has a press in it is looked up as it is.
    expect(fill(["It was [pressed 4] great."], [answered("recommend", "9", "was [pressed 5] great")]).counts.unverified).toBe(1);
  });

  it("keeps a skipped or unclear question as the model read it, with the presses as its words", () => {
    const result = fill(["[pressed 9] [pressed 9]", "[pressed #]"], [{ key: "recommend", status: "unclear", quote: "[pressed 9]" }, { key: "service", status: "declined", quote: "[pressed #]" }]);
    expect(result.entries).toEqual([
      { key: "recommend", status: "unclear", quote: "[pressed 9] [pressed 9]", source: "keypad" },
      { key: "service", status: "declined", quote: "[pressed #]", source: "keypad" },
    ]);
    expect(result.counts).toEqual({ ...noCounts, unclear: 1, declined: 1 });
  });
});

describe("the survey's questions as the model that reads a call is given them", () => {
  const questions = surveyFillQuestions(survey);
  const takes = (key: string, definition = survey) => surveyFillQuestions(definition).find((question) => question.key === key)!.takes;

  it("are all of them, in the survey's order, each with its key and the words it was asked in", () => {
    expect(questions.map((question) => question.key)).toEqual(survey.questions.map((question) => question.key));
    expect(questions[0]).toEqual({
      key: "recommend",
      asked: "From 0 to 10, how likely are you to recommend us to a friend?",
      takes: "Takes a whole number from 0 to 10. Give it in digits as \"value\". The caller may have pressed it on the keypad.",
    });
    expect(surveyFillQuestions(withQuestion("recommend", { ask: "  How likely,\n from 0 to 10?  " }))[0]!.asked).toBe("How likely, from 0 to 10?");
  });

  it("say what each type of question takes and how to give it", () => {
    expect(takes("why_low")).toBe("Takes the caller's own words. The quote is the answer: quote all of it, and leave \"value\" null.");
    expect(takes("service")).toBe("Takes a whole number from 1 to 5. Give it in digits as \"value\". The caller may have pressed it on the keypad.");
    expect(takes("first_visit")).toBe("Takes a yes or a no. Give \"yes\" or \"no\" as \"value\". On the keypad, 1 is yes and 2 is no.");
    expect(takes("order")).toBe("Takes one of these choices: \"Eat in\" (also \"dine in\", \"stayed\"), \"Take away\" (also \"to go\", \"takeout\"), \"Delivery\". Give the choice as \"value\", written as its first name here whatever language the call was in. On the keypad: 1 for \"Eat in\", 2 for \"Take away\", 3 for \"Delivery\".");
    expect(takes("liked")).toBe("Takes one or more of these choices: \"Coffee\", \"Food\" (also \"the pastries\"), \"Staff\". Give every choice the caller picked in \"values\", each written as its first name here whatever language the call was in.");
    expect(takes("party")).toBe("Takes a number from 1 to 30. Give it in digits as \"value\". The caller may have typed it on the keypad.");
    expect(takes("next_visit")).toBe("Takes a date. Give it as \"value\", written YYYY-MM-DD. Work out a day such as \"next Friday\" from the day of the call.");
    expect(takes("follow_up")).toBe("Takes a yes or a no. Give \"yes\" or \"no\" as \"value\".");
  });

  it("name a number's range as far as it has one, and the keypad only where the question offers it", () => {
    const number = (range: { min?: number; max?: number }, keypad: boolean): SurveyDefinition => ({ ...survey, questions: [{ key: "party", label: "Party size", ask: "How many people were in your group?", type: "number", required: false, keypad, ...range }] });
    expect(takes("party", number({ min: 1 }, false))).toBe("Takes a number of 1 or more. Give it in digits as \"value\".");
    expect(takes("party", number({ max: 30 }, true))).toBe("Takes a number of 30 or less. Give it in digits as \"value\". The caller may have typed it on the keypad.");
    expect(takes("party", number({}, false))).toBe("Takes a number. Give it in digits as \"value\".");
    const spokenOnly = { ...survey, questions: survey.questions.map((question) => ({ ...question, keypad: false })) };
    expect(surveyFillQuestions(spokenOnly).some((question) => /keypad/.test(question.takes))).toBe(false);
  });

  it("carry nothing of which question follows which answer, nor of the survey's opening and closings", () => {
    const text = JSON.stringify(questions);
    expect(text).not.toMatch(/Only|only ask|at_most|sorry|Thank you|two-minute|manager reads/);
    // The names of a scale's ends stay out too: an answer in words is no number.
    expect(text).not.toMatch(/extremely likely|not at all likely/);
  });
});
