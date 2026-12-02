import { describe, expect, it } from "vitest";

import { apiSurveyDefinitionSchema, validateSurveyDefinition, SURVEY_DEFINITION_FORMAT, type SurveyDefinition } from "@lobbystack/shared";

import { PublicApiError } from "./errors";
import { readSurveyResponsesApiFilter, readSurveysApiQuery, serializeSurveyDefinition, surveyIssueApiPath } from "./surveys";

const filter = (query: string) => readSurveyResponsesApiFilter(new URLSearchParams(query));

/** What a reader refuses a query with: the v1 error, or null when it took it. */
function refused(read: () => unknown): { status: number; code: string; message: string; details: unknown } | null {
  try {
    read();
  } catch (error) {
    if (!(error instanceof PublicApiError)) throw error;
    return { status: error.status, code: error.code, message: error.message, details: error.details };
  }
  return null;
}

/** A survey that uses every field a definition has. */
const visit: SurveyDefinition = {
  format: SURVEY_DEFINITION_FORMAT,
  purpose: "How your visit went",
  opening: "Thanks for taking our short visit survey.",
  audience: "The manager",
  closing: "That's everything. Thank you.",
  closings: [{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "We're sorry it fell short. Thank you for telling us." }],
  questions: [
    { key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "nps", required: true, keypad: true, lowLabel: "Not at all", highLabel: "Certainly" },
    { key: "why", label: "Why", ask: "What is the main reason?", type: "text", required: false, sensitive: true, onlyIf: { question: "recommend", operator: "answered" } },
    { key: "liked", label: "Liked", ask: "Which did you like: the coffee or the food?", type: "multiple_choice", required: false, rotateChoices: true, choices: [{ key: "coffee", label: "Coffee", synonyms: ["espresso"] }, { key: "food", label: "Food", synonyms: [] }] },
    { key: "party", label: "Party", ask: "How many were you?", type: "number", required: false, min: 1, max: 30 },
    { key: "follow_up", label: "Follow-up", ask: "May the manager contact you?", type: "yes_no", required: false, role: "follow_up_consent" },
  ],
  maxMinutes: 3,
};

describe("a survey's definition as the v1 API gives it", () => {
  it("names every field in snake_case, and gives what a question has no use for as null or false", () => {
    const given = serializeSurveyDefinition(visit);
    expect(given).toMatchObject({ purpose: visit.purpose, opening: visit.opening, audience: visit.audience, closing: visit.closing, max_minutes: 3 });
    expect(given.closings).toEqual([{ when: { question: "recommend", operator: "at_most", value: 6 }, say: "We're sorry it fell short. Thank you for telling us." }]);
    expect(given.questions[0]).toEqual({
      key: "recommend", label: "Recommend", ask: "From 0 to 10, how likely are you to recommend us?", type: "nps", required: true,
      choices: null, rotate_choices: false, min: null, max: null, low_label: "Not at all", high_label: "Certainly", keypad: true, sensitive: false, only_if: null, role: null,
    });
    // A condition that compares with nothing has a null value, never a missing one.
    expect(given.questions[1]).toMatchObject({ sensitive: true, keypad: false, only_if: { question: "recommend", operator: "answered", value: null } });
    expect(given.questions[2]).toMatchObject({ rotate_choices: true, choices: [{ key: "coffee", label: "Coffee", synonyms: ["espresso"] }, { key: "food", label: "Food", synonyms: [] }] });
    expect(given.questions[3]).toMatchObject({ min: 1, max: 30 });
    expect(given.questions[4]).toMatchObject({ role: "follow_up_consent" });
    // The editor's own names and its format number stay inside.
    expect(JSON.stringify(given)).not.toMatch(/maxMinutes|lowLabel|highLabel|onlyIf|rotateChoices|"format"/);
  });

  it("is what the published schema says, with no field the schema doesn't name", () => {
    const given = serializeSurveyDefinition(visit);
    // Parsing drops what a schema doesn't name, so an equal result means nothing was dropped.
    expect(apiSurveyDefinitionSchema.parse(given)).toEqual(given);
    const empty = serializeSurveyDefinition({ format: SURVEY_DEFINITION_FORMAT, purpose: "", opening: "", audience: "", closing: "", closings: [], questions: [], maxMinutes: 3 });
    expect(apiSurveyDefinitionSchema.parse(empty)).toEqual(empty);
  });

  it("doesn't hand out the lists it was given", () => {
    const given = serializeSurveyDefinition(visit);
    given.questions[2]!.choices![0]!.synonyms.push("latte");
    expect(visit.questions[2]!.choices![0]!.synonyms).toEqual(["espresso"]);
  });
});

describe("where a draft's issue is, in the API's names", () => {
  it("writes each field of the path in snake_case and leaves keys and positions alone", () => {
    expect(surveyIssueApiPath("purpose")).toBe("purpose");
    expect(surveyIssueApiPath("maxMinutes")).toBe("max_minutes");
    expect(surveyIssueApiPath("questions.2.lowLabel")).toBe("questions.2.low_label");
    expect(surveyIssueApiPath("questions.11.onlyIf.question")).toBe("questions.11.only_if.question");
    expect(surveyIssueApiPath("questions.0.choices.3.synonyms.1")).toBe("questions.0.choices.3.synonyms.1");
    expect(surveyIssueApiPath("closings.0.when.value")).toBe("closings.0.when.value");
  });

  it("points at a field the API's definition has, for every issue a definition can have", () => {
    const broken: SurveyDefinition = {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "",
      opening: "x".repeat(401),
      audience: "Our team",
      closing: "Thanks.",
      closings: [{ when: { question: "nowhere", operator: "equals", value: 1 }, say: "" }],
      questions: [
        { key: "Bad Key", label: "", ask: "", type: "text", required: false, choices: [{ key: "a", label: "A", synonyms: [] }], rotateChoices: true, min: 1, lowLabel: "low", keypad: true, role: "follow_up_consent" },
        { key: "pick", label: "Pick", ask: "Pick one?", type: "single_choice", required: false, choices: [{ key: "one", label: "One", synonyms: ["x".repeat(41)] }, { key: "one", label: "one", synonyms: [] }] },
        { key: "count", label: "Count", ask: "How many?", type: "number", required: false, min: 5, max: 1, onlyIf: { question: "later", operator: "answered" } },
        { key: "score", label: "Score", ask: "Score?", type: "rating", required: false, highLabel: "h".repeat(61), onlyIf: { question: "pick", operator: "at_least", value: 3 } },
        { key: "later", label: "Later", ask: "Later?", type: "yes_no", required: false, onlyIf: { question: "pick", operator: "equals", value: "nope" } },
      ],
      maxMinutes: 99,
    };
    const given = serializeSurveyDefinition(broken);
    const paths = validateSurveyDefinition(broken).map((issue) => surveyIssueApiPath(issue.path));
    for (const path of paths) {
      let at: unknown = given;
      for (const part of path.split(".")) {
        expect(at !== null && typeof at === "object" && part in at, `${path} at ${part}`).toBe(true);
        at = (at as Record<string, unknown>)[part];
      }
    }
    // Every field whose name the editor writes another way is among them.
    expect(paths).toEqual(expect.arrayContaining([
      "purpose", "opening", "max_minutes", "closings.0.say", "closings.0.when.question",
      "questions.0.key", "questions.0.label", "questions.0.ask", "questions.0.choices", "questions.0.rotate_choices", "questions.0.min", "questions.0.low_label", "questions.0.keypad", "questions.0.role",
      "questions.1.choices.0.synonyms.0", "questions.1.choices.1.key", "questions.1.choices.1.label",
      "questions.2.min", "questions.2.only_if.question", "questions.3.high_label", "questions.3.only_if.operator", "questions.4.only_if.value",
    ]));
  });
});

describe("the query of GET /surveys", () => {
  it("lists the surveys in use unless archived is true", () => {
    expect(readSurveysApiQuery(new URLSearchParams(""))).toEqual({ archived: false });
    expect(readSurveysApiQuery(new URLSearchParams("archived=false"))).toEqual({ archived: false });
    expect(readSurveysApiQuery(new URLSearchParams("archived="))).toEqual({ archived: false });
    expect(readSurveysApiQuery(new URLSearchParams("archived=true"))).toEqual({ archived: true });
  });

  it("refuses anything else for archived", () => {
    expect(refused(() => readSurveysApiQuery(new URLSearchParams("archived=1")))).toEqual({ status: 400, code: "invalid_request", message: "archived must be true or false.", details: [{ path: "archived", message: "Must be true or false." }] });
  });
});

describe("the filters of GET /surveys/{survey_id}/responses", () => {
  it("are none without a query, which leaves out test conversations and repeats", () => {
    expect(filter("")).toEqual({});
    expect(filter("start_date=&end_date=&channel=&receptionist_id=&qr_link_id=&language=&cohort_id=&include_tests=&include_repeats=")).toEqual({});
    expect(filter("include_tests=false&include_repeats=false")).toEqual({});
    // The page is read apart, and the dashboard's own names mean nothing here.
    expect(filter("limit=10&cursor=abc&from=2026-11-01&tests=1&sign=none")).toEqual({});
  });

  it("are the results page's filters under the API's names", () => {
    expect(filter("start_date=2026-11-01&end_date=2026-11-30&channel=web_chat&receptionist_id=0F9B2C4E-1A2B-4C3D-8E9F-001122334455&qr_link_id=0A9B2C4E-1A2B-4C3D-8E9F-001122334455&language=fr-CA&cohort_id=1A9B2C4E-1A2B-4C3D-8E9F-001122334455&include_tests=true&include_repeats=true")).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
      channel: "web_chat",
      receptionistId: "0f9b2c4e-1a2b-4c3d-8e9f-001122334455",
      signId: "0a9b2c4e-1a2b-4c3d-8e9f-001122334455",
      language: "fr",
      cohortId: "1a9b2c4e-1a2b-4c3d-8e9f-001122334455",
      includeTests: true,
      includeRepeats: true,
    });
    // One day is a period, and either end can stand alone.
    expect(filter("start_date=2026-11-30&end_date=2026-11-30")).toEqual({ from: "2026-11-30", to: "2026-11-30" });
    expect(filter("end_date=2026-11-30")).toEqual({ to: "2026-11-30" });
  });

  it("take none for the responses no QR link brought, and for those whose language isn't known", () => {
    expect(filter("qr_link_id=none&language=None")).toEqual({ signId: "none", language: "none" });
  });

  it.each([
    ["start_date=2026-02-30", "start_date must be a date as YYYY-MM-DD.", [{ path: "start_date", message: "Use YYYY-MM-DD." }]],
    ["end_date=30-11-2026", "end_date must be a date as YYYY-MM-DD.", [{ path: "end_date", message: "Use YYYY-MM-DD." }]],
    ["start_date=2026-12-01&end_date=2026-11-30", "end_date must be on or after start_date.", [{ path: "end_date", message: "Must be on or after start_date." }]],
    ["channel=phone", "channel must be one of: voice, web_voice, web_chat.", [{ path: "channel", message: "Must be one of: voice, web_voice, web_chat." }]],
    ["receptionist_id=front-desk", "receptionist_id must be a UUID.", [{ path: "receptionist_id", message: "Must be a UUID." }]],
    ["qr_link_id=front-door", "qr_link_id must be a UUID, or none.", [{ path: "qr_link_id", message: "Must be a UUID, or none." }]],
    ["language=english", "language must be a language code such as en, or none.", [{ path: "language", message: "Use a code such as en, or none." }]],
    ["cohort_id=none", "cohort_id must be a UUID.", [{ path: "cohort_id", message: "Must be a UUID." }]],
    ["include_tests=1", "include_tests must be true or false.", [{ path: "include_tests", message: "Must be true or false." }]],
    ["include_repeats=yes", "include_repeats must be true or false.", [{ path: "include_repeats", message: "Must be true or false." }]],
  ])("refuse %s with a 400 that names the parameter", (query, message, details) => {
    expect(refused(() => filter(query))).toEqual({ status: 400, code: "invalid_request", message, details });
  });
});
