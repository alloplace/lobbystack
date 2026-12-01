import { describe, expect, it } from "vitest";

import { emptySurveyDefinition, validateSurveyDefinition, type SurveyDefinition, type SurveyQuestion } from "./definition";
import {
  newSurveyChoice,
  newSurveyQuestion,
  rekeySurveyChoice,
  rekeySurveyQuestion,
  relabelSurveyChoice,
  relabelSurveyQuestion,
  surveyChoiceIsPublished,
  surveyChoiceKeyFor,
  surveyConditionOn,
  surveyConditionWithOperator,
  surveyQuestionAs,
  surveyQuestionIsPublished,
  surveyQuestionKeyFor,
} from "./editing";
import { visitSurvey } from "./testing";

const question = (definition: SurveyDefinition, key: string): SurveyQuestion => definition.questions.find((entry) => entry.key === key)!;
const indexOf = (definition: SurveyDefinition, key: string): number => definition.questions.findIndex((entry) => entry.key === key);

describe("a new question", () => {
  it("has a key of its own and nothing written", () => {
    const empty = emptySurveyDefinition();
    const first = newSurveyQuestion(empty, "text");
    expect(first).toEqual({ key: "question", label: "", ask: "", type: "text", required: false });
    const second = newSurveyQuestion({ ...empty, questions: [first] }, "yes_no");
    expect(second.key).toBe("question_2");
  });

  it("starts required when it is a score, and with two choices when it offers them", () => {
    const empty = emptySurveyDefinition();
    expect(newSurveyQuestion(empty, "nps").required).toBe(true);
    expect(newSurveyQuestion(empty, "rating").required).toBe(true);
    expect(newSurveyQuestion(empty, "number").required).toBe(false);
    const choice = newSurveyQuestion(empty, "single_choice");
    expect(choice.choices).toEqual([{ key: "choice", label: "", synonyms: [] }, { key: "choice_2", label: "", synonyms: [] }]);
    expect(newSurveyQuestion(empty, "multiple_choice").choices).toHaveLength(2);
    expect(newSurveyQuestion(empty, "date").choices).toBeUndefined();
  });

  it("never takes a key the published version uses, even for a question the draft dropped", () => {
    const published = { ...emptySurveyDefinition(), questions: [newSurveyQuestion(emptySurveyDefinition(), "text")] };
    expect(newSurveyQuestion(emptySurveyDefinition(), "text", published).key).toBe("question_2");
  });

  it("gives a new choice a key unlike the others", () => {
    expect(newSurveyChoice({})).toEqual({ key: "choice", label: "", synonyms: [] });
    expect(newSurveyChoice(question(visitSurvey(), "order")).key).toBe("choice");
    expect(newSurveyChoice({ choices: [{ key: "choice", label: "", synonyms: [] }, { key: "choice_2", label: "", synonyms: [] }] }).key).toBe("choice_3");
  });
});

describe("a question as another type", () => {
  const survey = visitSurvey();

  it("is the same question when the type is the one it has", () => {
    const recommend = question(survey, "recommend");
    expect(surveyQuestionAs(recommend, "nps")).toBe(recommend);
  });

  it("keeps its key, name, wording and condition, and drops what the new type has no use for", () => {
    const whyLow = { ...question(survey, "why_low"), sensitive: true };
    expect(surveyQuestionAs(whyLow, "yes_no")).toEqual({ key: "why_low", label: "What went wrong", ask: "What could we have done better?", type: "yes_no", required: false, sensitive: true, onlyIf: { question: "recommend", operator: "at_most", value: 6 } });
    // A score's ends and its keypad mean nothing to an open question.
    expect(surveyQuestionAs(question(survey, "recommend"), "text")).toEqual({ key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "text", required: true });
    // A rating names its ends as a 0 to 10 score does, and takes the keypad too.
    expect(surveyQuestionAs(question(survey, "recommend"), "rating")).toMatchObject({ type: "rating", keypad: true, lowLabel: "not at all likely", highLabel: "extremely likely" });
    // A number's range goes with the type.
    const party = surveyQuestionAs(question(survey, "party"), "rating");
    expect(party.min).toBeUndefined();
    expect(party.max).toBeUndefined();
    expect(party.keypad).toBe(true);
  });

  it("keeps the choices between one choice and several, and starts with two when there were none", () => {
    const order = question(survey, "order");
    const several = surveyQuestionAs(order, "multiple_choice");
    expect(several.choices).toBe(order.choices);
    expect(several.rotateChoices).toBe(true);
    // Several choices can't be pressed on a keypad.
    expect(several.keypad).toBeUndefined();
    expect(surveyQuestionAs(order, "text").choices).toBeUndefined();
    expect(surveyQuestionAs(question(survey, "service"), "single_choice").choices).toEqual([{ key: "choice", label: "", synonyms: [] }, { key: "choice_2", label: "", synonyms: [] }]);
  });

  it("keeps the consent role only on a yes or no question", () => {
    const followUp = question(survey, "follow_up");
    expect(surveyQuestionAs(followUp, "text").role).toBeUndefined();
    expect(surveyQuestionAs({ ...followUp, type: "text" }, "yes_no").role).toBe("follow_up_consent");
  });

  it("leaves every result publishable when nothing else compares its answer", () => {
    for (const type of ["text", "number", "yes_no", "rating", "nps", "date"] as const) {
      const changed = { ...survey, questions: survey.questions.map((entry) => (entry.key === "first_visit" ? surveyQuestionAs(entry, type) : entry)) };
      expect(validateSurveyDefinition(changed)).toEqual([]);
    }
  });
});

describe("a condition to start from", () => {
  const survey = visitSurvey();

  it("asks for a low score first, and a high one for at least", () => {
    expect(surveyConditionOn(question(survey, "recommend"))).toEqual({ question: "recommend", operator: "at_most", value: 6 });
    expect(surveyConditionOn(question(survey, "recommend"), "at_least")).toEqual({ question: "recommend", operator: "at_least", value: 9 });
    expect(surveyConditionOn(question(survey, "service"))).toEqual({ question: "service", operator: "at_most", value: 2 });
    expect(surveyConditionOn(question(survey, "service"), "at_least")).toEqual({ question: "service", operator: "at_least", value: 4 });
  });

  it("starts from yes, from the first choice, or from a week", () => {
    expect(surveyConditionOn(question(survey, "first_visit"))).toEqual({ question: "first_visit", operator: "equals", value: true });
    expect(surveyConditionOn(question(survey, "order"))).toEqual({ question: "order", operator: "equals", value: "eat_in" });
    expect(surveyConditionOn(question(survey, "liked"))).toEqual({ question: "liked", operator: "includes", value: "coffee" });
    expect(surveyConditionOn(question(survey, "next_visit"), "within_days")).toEqual({ question: "next_visit", operator: "within_days", value: 7 });
  });

  it("leaves the value out where there is nothing obvious, and for a comparison that takes none", () => {
    expect(surveyConditionOn(question(survey, "party"))).toEqual({ question: "party", operator: "equals" });
    expect(surveyConditionOn(question(survey, "next_visit"))).toEqual({ question: "next_visit", operator: "at_least" });
    expect(surveyConditionOn(question(survey, "why_low"))).toEqual({ question: "why_low", operator: "answered" });
    expect(surveyConditionOn(question(survey, "recommend"), "not_answered")).toEqual({ question: "recommend", operator: "not_answered" });
  });

  it("takes the type's own comparison when the one asked for doesn't fit it", () => {
    expect(surveyConditionOn(question(survey, "why_low"), "at_most")).toEqual({ question: "why_low", operator: "answered" });
    expect(surveyConditionOn(question(survey, "liked"), "equals")).toEqual({ question: "liked", operator: "includes", value: "coffee" });
  });

  it("gives conditions the checks accept, for every type that has a value to start from", () => {
    for (const key of ["recommend", "service", "first_visit", "order", "liked"]) {
      const closings = [{ when: surveyConditionOn(question(survey, key)), say: "Thank you." }];
      expect(validateSurveyDefinition({ ...survey, closings })).toEqual([]);
    }
  });
});

describe("another comparison", () => {
  const survey = visitSurvey();

  it("keeps the value it compared with where the new comparison can use it", () => {
    const recommend = question(survey, "recommend");
    expect(surveyConditionWithOperator(recommend, { question: "recommend", operator: "at_most", value: 4 }, "equals")).toEqual({ question: "recommend", operator: "equals", value: 4 });
    expect(surveyConditionWithOperator(question(survey, "order"), { question: "order", operator: "equals", value: "delivery" }, "not_equals")).toEqual({ question: "order", operator: "not_equals", value: "delivery" });
    expect(surveyConditionWithOperator(question(survey, "next_visit"), { question: "next_visit", operator: "at_least", value: "2027-01-15" }, "at_most")).toEqual({ question: "next_visit", operator: "at_most", value: "2027-01-15" });
  });

  it("starts afresh from a comparison without a value, and between days and a date", () => {
    const recommend = question(survey, "recommend");
    expect(surveyConditionWithOperator(recommend, { question: "recommend", operator: "answered" }, "at_least")).toEqual({ question: "recommend", operator: "at_least", value: 9 });
    expect(surveyConditionWithOperator(recommend, { question: "recommend", operator: "at_most", value: 4 }, "not_answered")).toEqual({ question: "recommend", operator: "not_answered" });
    const nextVisit = question(survey, "next_visit");
    expect(surveyConditionWithOperator(nextVisit, { question: "next_visit", operator: "at_least", value: "2027-01-15" }, "within_days")).toEqual({ question: "next_visit", operator: "within_days", value: 7 });
    expect(surveyConditionWithOperator(nextVisit, { question: "next_visit", operator: "within_days", value: 30 }, "at_most")).toEqual({ question: "next_visit", operator: "at_most" });
  });

  it("starts afresh on another question, and takes that question's own comparison when the one asked for doesn't fit", () => {
    expect(surveyConditionWithOperator(question(survey, "service"), { question: "recommend", operator: "at_most", value: 6 }, "at_most")).toEqual({ question: "service", operator: "at_most", value: 2 });
    expect(surveyConditionWithOperator(question(survey, "liked"), { question: "liked", operator: "includes", value: "food" }, "at_least")).toEqual({ question: "liked", operator: "includes", value: "food" });
  });
});

describe("another key", () => {
  const survey = visitSurvey();

  it("moves every condition that compared the question's answer", () => {
    const changed = rekeySurveyQuestion(survey, indexOf(survey, "recommend"), "likely");
    expect(changed.questions[0]!.key).toBe("likely");
    expect(question(changed, "why_low").onlyIf).toEqual({ question: "likely", operator: "at_most", value: 6 });
    expect(changed.closings[0]!.when).toEqual({ question: "likely", operator: "at_most", value: 6 });
    expect(validateSurveyDefinition(changed)).toEqual([]);
    // The definition it started from is untouched.
    expect(survey.questions[0]!.key).toBe("recommend");
    expect(survey.closings[0]!.when.question).toBe("recommend");
  });

  it("changes nothing for the key the question has, or a place with no question", () => {
    expect(rekeySurveyQuestion(survey, 0, "recommend")).toBe(survey);
    expect(rekeySurveyQuestion(survey, 99, "likely")).toBe(survey);
    expect(rekeySurveyQuestion(survey, -1, "likely")).toBe(survey);
  });

  it("leaves conditions alone when two questions share the key, or the question had none", () => {
    const doubled = { ...survey, questions: survey.questions.map((entry) => (entry.key === "service" ? { ...entry, key: "recommend" } : entry)) };
    const changed = rekeySurveyQuestion(doubled, 2, "service");
    expect(changed.questions[2]!.key).toBe("service");
    expect(changed.closings[0]!.when.question).toBe("recommend");
    const unnamed = { ...survey, questions: survey.questions.map((entry) => (entry.key === "service" ? { ...entry, key: "" } : entry)), closings: [{ when: { question: "", operator: "answered" as const }, say: "Thanks." }] };
    expect(rekeySurveyQuestion(unnamed, 2, "service").closings[0]!.when.question).toBe("");
  });

  it("moves the conditions that compared the question's answer to a choice", () => {
    const withConditions: SurveyDefinition = {
      ...survey,
      questions: survey.questions.map((entry) => (entry.key === "party" ? { ...entry, onlyIf: { question: "order", operator: "equals", value: "eat_in" } } : entry)),
      closings: [{ when: { question: "order", operator: "not_equals", value: "eat_in" }, say: "See you soon." }, { when: { question: "liked", operator: "includes", value: "eat_in" }, say: "Glad you liked it." }],
    };
    const order = indexOf(withConditions, "order");
    const changed = rekeySurveyChoice(withConditions, order, 0, "dine_in");
    expect(question(changed, "order").choices!.map((choice) => choice.key)).toEqual(["dine_in", "take_away", "delivery"]);
    expect(question(changed, "party").onlyIf).toEqual({ question: "order", operator: "equals", value: "dine_in" });
    expect(changed.closings[0]!.when.value).toBe("dine_in");
    // Another question's condition on the same word is about its own choices.
    expect(changed.closings[1]!.when.value).toBe("eat_in");
    expect(rekeySurveyChoice(withConditions, order, 0, "eat_in")).toBe(withConditions);
    expect(rekeySurveyChoice(withConditions, order, 9, "dine_in")).toBe(withConditions);
    expect(rekeySurveyChoice(withConditions, indexOf(withConditions, "service"), 0, "dine_in")).toBe(withConditions);
  });
});

describe("another name", () => {
  const survey = visitSurvey();

  it("gives an unpublished question a key to match, and its conditions follow", () => {
    const changed = relabelSurveyQuestion(survey, 0, "Likely to recommend");
    expect(changed.questions[0]).toMatchObject({ key: "likely_to_recommend", label: "Likely to recommend" });
    expect(question(changed, "why_low").onlyIf!.question).toBe("likely_to_recommend");
    expect(changed.closings[0]!.when.question).toBe("likely_to_recommend");
    expect(validateSurveyDefinition(changed)).toEqual([]);
  });

  it("keeps the key of a question the published version asks", () => {
    const changed = relabelSurveyQuestion(survey, 0, "Likely to recommend", survey);
    expect(changed.questions[0]).toMatchObject({ key: "recommend", label: "Likely to recommend" });
    expect(changed.closings[0]!.when.question).toBe("recommend");
  });

  it("never gives two questions one key, in the draft or against the published version", () => {
    // "Service" is taken by another question of the draft.
    expect(relabelSurveyQuestion(survey, 0, "Service").questions[0]!.key).toBe("service_2");
    // The published version asked "tip", which the draft dropped: a new question by that name is another question.
    const published = { ...survey, questions: [...survey.questions, { key: "tip", label: "Tip", ask: "Did you leave a tip?", type: "yes_no" as const, required: false }] };
    const added = { ...survey, questions: [...survey.questions, newSurveyQuestion(survey, "text", published)] };
    expect(relabelSurveyQuestion(added, added.questions.length - 1, "Tip", published).questions.at(-1)!.key).toBe("tip_2");
    // Its own key is free for it to keep.
    expect(relabelSurveyQuestion(survey, 0, "Recommend!").questions[0]!.key).toBe("recommend");
  });

  it("falls back to a general key while the name has no letters", () => {
    const changed = relabelSurveyQuestion(survey, 0, "");
    expect(changed.questions[0]).toMatchObject({ key: "question", label: "" });
    expect(changed.closings[0]!.when.question).toBe("question");
    expect(relabelSurveyQuestion(survey, 99, "Nothing")).toBe(survey);
  });

  it("gives an unpublished choice a key to match, and keeps a published one's", () => {
    const order = indexOf(survey, "order");
    const closings = [{ when: { question: "order", operator: "equals" as const, value: "delivery" }, say: "Enjoy your meal." }];
    const draft = { ...survey, closings };
    const changed = relabelSurveyChoice(draft, order, 2, "Home delivery");
    expect(question(changed, "order").choices![2]).toEqual({ key: "home_delivery", label: "Home delivery", synonyms: [] });
    expect(changed.closings[0]!.when.value).toBe("home_delivery");
    expect(validateSurveyDefinition(changed)).toEqual([]);

    const kept = relabelSurveyChoice(draft, order, 2, "Home delivery", survey);
    expect(question(kept, "order").choices![2]).toEqual({ key: "delivery", label: "Home delivery", synonyms: [] });
    expect(kept.closings[0]!.when.value).toBe("delivery");

    // Another choice of the question has the key already.
    expect(question(relabelSurveyChoice(draft, order, 2, "Eat in"), "order").choices![2]!.key).toBe("eat_in_2");
    expect(relabelSurveyChoice(draft, order, 9, "Nothing")).toBe(draft);
    expect(relabelSurveyChoice(draft, indexOf(survey, "service"), 0, "Nothing")).toBe(draft);
  });
});

describe("what the published version uses", () => {
  const survey = visitSurvey();

  it("knows its questions and each question's choices", () => {
    expect(surveyQuestionIsPublished(survey, "recommend")).toBe(true);
    expect(surveyQuestionIsPublished(survey, "tip")).toBe(false);
    expect(surveyQuestionIsPublished(survey, "")).toBe(false);
    expect(surveyQuestionIsPublished(null, "recommend")).toBe(false);
    expect(surveyChoiceIsPublished(survey, "order", "delivery")).toBe(true);
    expect(surveyChoiceIsPublished(survey, "order", "coffee")).toBe(false);
    expect(surveyChoiceIsPublished(survey, "liked", "coffee")).toBe(true);
    expect(surveyChoiceIsPublished(survey, "service", "delivery")).toBe(false);
    expect(surveyChoiceIsPublished(undefined, "order", "delivery")).toBe(false);
  });

  it("makes keys from names, with a number when one is taken", () => {
    expect(surveyQuestionKeyFor(survey, "Party size")).toBe("party_size");
    expect(surveyQuestionKeyFor(survey, "Party")).toBe("party_2");
    expect(surveyQuestionKeyFor(survey, "Party", indexOf(survey, "party"))).toBe("party");
    expect(surveyChoiceKeyFor(question(survey, "order"), "Delivery")).toBe("delivery_2");
    expect(surveyChoiceKeyFor(question(survey, "order"), "Delivery", 2)).toBe("delivery");
    expect(surveyChoiceKeyFor({}, "Été")).toBe("ete");
  });
});
