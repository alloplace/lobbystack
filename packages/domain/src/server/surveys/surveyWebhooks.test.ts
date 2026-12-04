import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DatabaseTransaction } from "@lobbystack/db";

const mocks = vi.hoisted(() => ({ emitWebhookEventInTransaction: vi.fn(async () => null) }));
vi.mock("../publicApi/webhooks", () => ({ emitWebhookEventInTransaction: mocks.emitWebhookEventInTransaction }));

import { emitSurveyResponseEventsInTransaction } from "./surveyWebhooks";

const tx = {} as DatabaseTransaction;
const businessId = "b0000000-0000-4000-8000-000000000001";
const responseId = "a0000000-0000-4000-8000-000000000001";
const low = "c0000000-0000-4000-8000-000000000001";
const high = "c0000000-0000-4000-8000-000000000002";

/** What was recorded, in order: each event's type and the cohort it is about. */
const recorded = () => mocks.emitWebhookEventInTransaction.mock.calls.map((call) => {
  const [given, input] = call as unknown as [DatabaseTransaction, { businessId: string; type: string; resourceId: string; cohortId?: string }];
  expect(given).toBe(tx);
  expect(input).toMatchObject({ businessId, resourceId: responseId });
  return input.cohortId ? `${input.type} ${input.cohortId}` : input.type;
});

describe("the events of a write that settled a survey response", () => {
  beforeEach(() => { mocks.emitWebhookEventInTransaction.mockClear(); });

  it("records the end first, then each cohort the response joined, in the order the sorting gave them", async () => {
    await emitSurveyResponseEventsInTransaction(tx, { businessId, responseId, ended: true, joins: [{ responseId, cohortId: high, reason: "recommend >= 9" }, { responseId, cohortId: low, reason: "waited = yes" }] });
    expect(recorded()).toEqual(["survey_response.completed", `survey_response.cohort_assigned ${high}`, `survey_response.cohort_assigned ${low}`]);
  });

  it("records only the joins of a response that was over already", async () => {
    await emitSurveyResponseEventsInTransaction(tx, { businessId, responseId, ended: false, joins: [{ responseId, cohortId: low, reason: "recommend <= 6" }] });
    expect(recorded()).toEqual([`survey_response.cohort_assigned ${low}`]);
  });

  it("records only the end of a response that joined no cohort, and nothing for a write that did neither", async () => {
    await emitSurveyResponseEventsInTransaction(tx, { businessId, responseId, ended: true, joins: [] });
    expect(recorded()).toEqual(["survey_response.completed"]);
    mocks.emitWebhookEventInTransaction.mockClear();
    await emitSurveyResponseEventsInTransaction(tx, { businessId, responseId, ended: false, joins: [] });
    expect(recorded()).toEqual([]);
  });

  it("records a cohort once, and never another response's place", async () => {
    const other = "a0000000-0000-4000-8000-000000000002";
    await emitSurveyResponseEventsInTransaction(tx, { businessId, responseId, ended: false, joins: [{ responseId, cohortId: low, reason: "a" }, { responseId: other, cohortId: high, reason: "b" }, { responseId, cohortId: low, reason: "a" }] });
    expect(recorded()).toEqual([`survey_response.cohort_assigned ${low}`]);
  });
});
