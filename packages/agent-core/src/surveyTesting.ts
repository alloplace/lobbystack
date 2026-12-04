import { emptySurveyDefinition, type BusinessContextSnapshot, type SnapshotSurvey, type SurveyDefinition } from "@lobbystack/shared";

// For this package's tests of calls that run a survey.

/** A café's short visit survey: a score, an open question, a follow-up asked only after a low score, and a consent question. */
export function visitSurvey(change: Partial<SurveyDefinition> = {}): SurveyDefinition {
  return {
    ...emptySurveyDefinition(),
    purpose: "How your visit went, so we can do better",
    opening: "Thanks for taking our short visit survey.",
    audience: "the café's manager",
    closing: "That's everything. Thank you for your time.",
    closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "I'm sorry we fell short. The manager reads every answer." }],
    maxMinutes: 2,
    questions: [
      { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, keypad: true },
      { key: "why", label: "Why", ask: "What is the main reason for your score?", type: "text", required: false },
      {
        key: "wrong",
        label: "What went wrong",
        ask: "What let you down the most?",
        type: "single_choice",
        required: false,
        keypad: true,
        rotateChoices: true,
        onlyIf: { question: "recommend", operator: "at_most", value: 6 },
        choices: [
          { key: "price", label: "The price", synonyms: [] },
          { key: "wait", label: "The wait", synonyms: [] },
          { key: "food", label: "The food or drinks", synonyms: [] },
          { key: "other", label: "Something else", synonyms: [] },
        ],
      },
      { key: "call_back", label: "Call back", ask: "May the manager call you back about your visit?", type: "yes_no", required: false, role: "follow_up_consent" },
    ],
    ...change,
  };
}

/** A running survey as a snapshot keeps it. */
export function runningSurvey(definition: SurveyDefinition = visitSurvey()): SnapshotSurvey {
  return { id: "00000000-0000-4000-8000-0000000000c1", versionId: "00000000-0000-4000-8000-0000000000c2", version: 1, definition };
}

/**
 * The view a call works from when its receptionist runs `definition`, as
 * snapshotForReceptionist cuts it: the survey, and the recording notice on
 * whatever the business chose.
 */
export function surveyCallView(business: BusinessContextSnapshot, definition: SurveyDefinition = visitSurvey()): BusinessContextSnapshot {
  return { ...business, recordingNotice: true, survey: runningSurvey(definition) };
}
