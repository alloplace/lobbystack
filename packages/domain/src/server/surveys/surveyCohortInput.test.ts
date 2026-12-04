import { describe, expect, it } from "vitest";
import { SURVEY_COHORT_DESCRIPTION_MAX_LENGTH, SURVEY_COHORT_NAME_MAX_LENGTH } from "@lobbystack/shared";

import { readSurveyCohortInput, readSurveyCohortPatch } from "./surveyCohortInput";

const rule = { match: "all", conditions: [{ question: "recommend", operator: "at_most", value: 6 }] };

/** The error a reader throws for this body. */
function refusal(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return null;
}

describe("the body that adds a cohort", () => {
  it("takes a name and a rule, tidied, and starts without a description or an alert", () => {
    expect(readSurveyCohortInput({ name: "  Unhappy   visitors ", rule })).toEqual({ name: "Unhappy visitors", description: "", rule, alert: "none" });
  });

  it("takes a description and an alert, and drops what a condition carries beside its own fields", () => {
    const input = readSurveyCohortInput({ name: "Detractors", description: "  Scores of  0 to 6 ", alert: "team", rule: { match: "any", conditions: [{ question: " recommend ", operator: "at_most", value: 6, extra: true }, { question: "why", operator: "answered", value: "ignored" }], types: { recommend: "rating" } }, id: "ignored" });
    expect(input).toEqual({ name: "Detractors", description: "Scores of 0 to 6", alert: "team", rule: { match: "any", conditions: [{ question: "recommend", operator: "at_most", value: 6 }, { question: "why", operator: "answered" }] } });
  });

  it("refuses a body that isn't an object, and a missing, blank or long name", () => {
    expect(refusal(() => readSurveyCohortInput(null))).toMatchObject({ status: 400, code: "invalid_body" });
    expect(refusal(() => readSurveyCohortInput([]))).toMatchObject({ status: 400, code: "invalid_body" });
    expect(refusal(() => readSurveyCohortInput({ rule }))).toMatchObject({ status: 400, code: "invalid_name" });
    expect(refusal(() => readSurveyCohortInput({ name: "   ", rule }))).toMatchObject({ status: 400, code: "invalid_name" });
    expect(refusal(() => readSurveyCohortInput({ name: 7, rule }))).toMatchObject({ status: 400, code: "invalid_name" });
    expect(refusal(() => readSurveyCohortInput({ name: "x".repeat(SURVEY_COHORT_NAME_MAX_LENGTH + 1), rule }))).toMatchObject({ status: 400, code: "invalid_name" });
    expect(readSurveyCohortInput({ name: "x".repeat(SURVEY_COHORT_NAME_MAX_LENGTH), rule }).name).toHaveLength(SURVEY_COHORT_NAME_MAX_LENGTH);
  });

  it("refuses a long description and an alert it doesn't know", () => {
    expect(refusal(() => readSurveyCohortInput({ name: "Detractors", rule, description: "x".repeat(SURVEY_COHORT_DESCRIPTION_MAX_LENGTH + 1) }))).toMatchObject({ status: 400, code: "invalid_description" });
    expect(refusal(() => readSurveyCohortInput({ name: "Detractors", rule, description: 7 }))).toMatchObject({ status: 400, code: "invalid_description" });
    for (const alert of ["inbox", "email", true, null]) expect(refusal(() => readSurveyCohortInput({ name: "Detractors", rule, alert }))).toMatchObject({ status: 400, code: "invalid_alert" });
  });

  it("refuses a rule it can't read as written, so a cohort never means something its owner didn't write", () => {
    for (const broken of [
      undefined,
      "recommend <= 6",
      { conditions: rule.conditions },
      { match: "most", conditions: rule.conditions },
      { match: "all", conditions: "recommend" },
      // Read leniently, as a stored rule is, these two would become "answered" and a dropped condition.
      { match: "all", conditions: [{ question: "recommend", operator: "atmost", value: 6 }] },
      { match: "all", conditions: [rule.conditions[0], "nonsense"] },
      { match: "all", conditions: [{ operator: "answered" }] },
      { match: "all", conditions: Array.from({ length: 80 }, () => ({ question: "recommend_us_to_a_friend_or_colleague", operator: "at_most", value: 6 })) },
    ]) {
      expect(refusal(() => readSurveyCohortInput({ name: "Detractors", rule: broken }))).toMatchObject({ status: 400, code: "invalid_rule" });
    }
    // Whether the conditions fit the survey's questions is the survey's to say: none at all is read, and refused there.
    expect(readSurveyCohortInput({ name: "Detractors", rule: { match: "all", conditions: [] } }).rule).toEqual({ match: "all", conditions: [] });
  });
});

describe("the body that changes a cohort", () => {
  it("takes any of the name, the description, the rule and the alert", () => {
    expect(readSurveyCohortPatch({ name: " Promoters " })).toEqual({ name: "Promoters" });
    expect(readSurveyCohortPatch({ description: "" })).toEqual({ description: "" });
    expect(readSurveyCohortPatch({ alert: "team" })).toEqual({ alert: "team" });
    expect(readSurveyCohortPatch({ rule, alert: "none", unknown: 1 })).toEqual({ rule, alert: "none" });
  });

  it("refuses a body that changes nothing, and each field as the body that adds a cohort does", () => {
    expect(refusal(() => readSurveyCohortPatch({}))).toMatchObject({ status: 400, code: "invalid_body" });
    expect(refusal(() => readSurveyCohortPatch({ unknown: 1 }))).toMatchObject({ status: 400, code: "invalid_body" });
    expect(refusal(() => readSurveyCohortPatch("name"))).toMatchObject({ status: 400, code: "invalid_body" });
    expect(refusal(() => readSurveyCohortPatch({ name: "" }))).toMatchObject({ status: 400, code: "invalid_name" });
    expect(refusal(() => readSurveyCohortPatch({ rule: { match: "all" } }))).toMatchObject({ status: 400, code: "invalid_rule" });
    expect(refusal(() => readSurveyCohortPatch({ alert: "inbox" }))).toMatchObject({ status: 400, code: "invalid_alert" });
  });
});
