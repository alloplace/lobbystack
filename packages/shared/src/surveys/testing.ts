import { SURVEY_DEFINITION_FORMAT, type SurveyDefinition } from "./definition";

/**
 * A café's visit survey, for this package's tests: one question of every
 * type, a follow-up asked only after a low score, a consent question and a
 * closing for unhappy visitors.
 */
export function visitSurvey(): SurveyDefinition {
  return {
    format: SURVEY_DEFINITION_FORMAT,
    purpose: "How your visit went, so we can do better",
    opening: "Thanks for taking our two-minute visit survey.",
    audience: "the café's manager",
    closing: "That's everything. Thank you for your time.",
    closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "I'm sorry we fell short. The manager reads every answer." }],
    maxMinutes: 2,
    questions: [
      { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us to a friend?", type: "nps", required: true, keypad: true, lowLabel: "not at all likely", highLabel: "extremely likely" },
      { key: "why_low", label: "What went wrong", ask: "What could we have done better?", type: "text", required: false, onlyIf: { question: "recommend", operator: "at_most", value: 6 } },
      { key: "service", label: "Service", ask: "How would you rate the service, from 1 to 5?", type: "rating", required: false, keypad: true },
      { key: "first_visit", label: "First visit", ask: "Was this your first visit?", type: "yes_no", required: false, keypad: true },
      {
        key: "order",
        label: "Order type",
        ask: "Did you eat in, take away, or order delivery?",
        type: "single_choice",
        required: false,
        keypad: true,
        rotateChoices: true,
        choices: [
          { key: "eat_in", label: "Eat in", synonyms: ["dine in", "stayed"] },
          { key: "take_away", label: "Take away", synonyms: ["to go", "takeout"] },
          { key: "delivery", label: "Delivery", synonyms: [] },
        ],
      },
      {
        key: "liked",
        label: "Liked",
        ask: "Which of these did you like: the coffee, the food, or the staff?",
        type: "multiple_choice",
        required: false,
        choices: [
          { key: "coffee", label: "Coffee", synonyms: [] },
          { key: "food", label: "Food", synonyms: ["the pastries"] },
          { key: "staff", label: "Staff", synonyms: [] },
        ],
      },
      { key: "party", label: "Party size", ask: "How many people were in your group?", type: "number", required: false, min: 1, max: 30, keypad: true },
      { key: "next_visit", label: "Next visit", ask: "When do you think you'll visit again?", type: "date", required: false },
      { key: "follow_up", label: "Follow-up", ask: "May the manager contact you about your answers?", type: "yes_no", required: false, role: "follow_up_consent" },
    ],
  };
}
