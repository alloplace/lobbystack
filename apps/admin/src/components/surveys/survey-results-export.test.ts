import { afterEach, describe, expect, it, vi } from "vitest";

import { SURVEY_DEFINITION_FORMAT, type SurveyDefinition } from "@lobbystack/shared";

import { readSurveyExport, SURVEY_EXPORT_MAX_RESPONSES, surveyExportFileName, surveyExportRows, type SurveyExportWords } from "./survey-results-export";
import { questionResults, SURVEY_LINE, visitResponse, visitResponsePage, visitResults, VISIT_VERSION, WAITING_ROOM_SIGN } from "./survey-results-testing";
import { surveyId, visitDraft } from "./survey-testing";

afterEach(() => {
  vi.unstubAllGlobals();
});

// The headings of a survey without cohorts, in the file's order.
const fixed = { response: "Response", started: "Started (America/Regina)", startedUtc: "Started (UTC)", status: "Status", channel: "Channel", language: "Language", version: "Version", receptionist: "Receptionist", sign: "QR sign", test: "Test", repeat: "Repeat", followUp: "May follow up", contactName: "Contact name", contactPhone: "Contact phone", contactEmail: "Contact email" };
const columns = { ...fixed, cohorts: "Cohorts" };
const words: SurveyExportWords = {
  columns,
  yes: "Yes",
  no: "No",
  status: (status) => `status:${status}`,
  channel: (channel) => `channel:${channel}`,
  language: (code) => `language:${code}`,
  started: (moment) => `at ${moment}`,
};
const FIXED = Object.values(fixed).length;

const visitRows = (responses: Parameters<typeof surveyExportRows>[0]["responses"]) => surveyExportRows({ questions: visitResults().questions, versions: visitResponsePage([]).versions, responses, words });

describe("an export's rows", () => {
  it("start with the headings: what a response is, then one column to a question in the results' order", () => {
    expect(visitRows([])).toEqual([[...Object.values(fixed), "Recommend", "What went wrong", "Visit type"]]);
  });

  it("hold one row to a response, with its answers under their questions", () => {
    const [, row] = visitRows([visitResponse("a1", { sign: WAITING_ROOM_SIGN, channel: "web_voice" })]);
    expect(row).toEqual([surveyId("a1"), "at 2026-11-30T21:15:00.000Z", "2026-11-30T21:15:00.000Z", "status:completed", "channel:web_voice", "language:en", 2, SURVEY_LINE.name, "Waiting room", "No", "No", "", "", "", "", 9, "", "Check-up"]);
  });

  it("keep a number a number, so a spreadsheet can average the column", () => {
    const [, row] = visitRows([visitResponse("a1")]);
    expect(row![FIXED]).toBe(9);
    expect(typeof row![6]).toBe("number");
  });

  it("leave a question empty when it wasn't asked, was skipped or was answered unclearly", () => {
    const [, row] = visitRows([visitResponse("a1", {
      status: "partial",
      answers: [
        { questionKey: "recommend", status: "unclear", value: null, quote: "Depends on the day", source: "voice" },
        { questionKey: "what_went_wrong", status: "declined", value: null, quote: null, source: "voice" },
      ],
    })]);
    expect(row!.slice(FIXED)).toEqual(["", "", ""]);
  });

  it("write the respondent's own words as they are", () => {
    const [, row] = visitRows([visitResponse("a1", { answers: [{ questionKey: "what_went_wrong", status: "answered", value: "=cmd, waited \"ages\"", quote: null, source: "chat" }] })]);
    // The file's writer makes a cell that starts a formula safe (packages/shared/src/csv.ts).
    expect(row![FIXED + 1]).toBe("=cmd, waited \"ages\"");
  });

  it("say whether a respondent agreed to a follow-up, and name the contact only when the list does", () => {
    const [, agreed, refused, unasked] = visitRows([
      visitResponse("a1", { followUp: true, contact: { id: "contact-1", name: "Ada Park", phone: "+13065550100", email: "ada@example.com" } }),
      visitResponse("a2", { followUp: false }),
      visitResponse("a3", { test: true, language: null, receptionist: null, version: null }),
    ]);
    expect(agreed!.slice(11, FIXED)).toEqual(["Yes", "Ada Park", "+13065550100", "ada@example.com"]);
    expect(refused!.slice(11, FIXED)).toEqual(["No", "", "", ""]);
    expect(unasked!.slice(5, FIXED)).toEqual(["", null, "", "", "Yes", "No", "", "", "", ""]);
  });

  it("say whether a response is a repeat of one the same person gave before, beside the test mark", () => {
    const [headings, counted, repeat] = visitRows([visitResponse("a1"), visitResponse("a2", { repeatOf: { id: surveyId("a1"), startedAt: "2026-11-30T21:15:00.000Z" } })]);
    expect(headings!.slice(9, 11)).toEqual(["Test", "Repeat"]);
    expect(counted!.slice(9, 11)).toEqual(["No", "No"]);
    expect(repeat!.slice(9, 11)).toEqual(["No", "Yes"]);
    // The file says that a response is a repeat, and not of which: the response it stands behind may not be in the file.
    expect(repeat).not.toContain(surveyId("a1"));
  });

  describe("of a survey with cohorts", () => {
    const withCohorts = (responses: Parameters<typeof surveyExportRows>[0]["responses"]) => surveyExportRows({ questions: visitResults().questions, versions: visitResponsePage([]).versions, responses, words, cohorts: true });
    const detractors = { id: surveyId("c1"), name: "Detractors", reason: "recommend ≤ 6" };
    const firstVisits = { id: surveyId("c2"), name: "First visits, new patients", reason: "visit_type = new" };

    it("name the cohorts each response is in, in one column between the repeat mark and the follow-up", () => {
      const [headings, both, one, none] = withCohorts([visitResponse("a1", { cohorts: [detractors, firstVisits] }), visitResponse("a2", { cohorts: [detractors] }), visitResponse("a3")]);
      expect(headings).toEqual([...Object.values(fixed).slice(0, 11), "Cohorts", ...Object.values(fixed).slice(11), "Recommend", "What went wrong", "Visit type"]);
      // A name may hold a comma, so the names are set apart by a semicolon.
      expect(both![11]).toBe("Detractors; First visits, new patients");
      expect(one![11]).toBe("Detractors");
      expect(none![11]).toBe("");
      // The columns after it are the same ones, one place on.
      expect(both!.slice(12)).toEqual(["", "", "", "", 9, "", "Check-up"]);
    });

    it("never write why a response is in a cohort", () => {
      const [, row] = withCohorts([visitResponse("a1", { cohorts: [detractors] })]);
      expect(row!.join("|")).not.toContain("recommend");
    });
  });

  it("have no column for cohorts when the survey has none, whatever a response says", () => {
    const [headings, row] = visitRows([visitResponse("a1", { cohorts: [{ id: surveyId("c1"), name: "Detractors", reason: "recommend ≤ 6" }] })]);
    expect(headings).not.toContain("Cohorts");
    expect(row).toHaveLength(headings!.length);
    expect(row).not.toContain("Detractors");
  });

  const everyType: SurveyDefinition = {
    format: SURVEY_DEFINITION_FORMAT,
    purpose: "To hear how your visit went",
    opening: "Thanks for taking our survey.",
    audience: "The manager",
    closing: "Thank you.",
    closings: [],
    maxMinutes: 3,
    questions: [
      { key: "stars", label: "Stars", ask: "From 1 to 5, how was it?", type: "rating", required: false },
      { key: "wait", label: "Wait", ask: "How many minutes did you wait?", type: "number", required: false },
      { key: "again", label: "Again", ask: "Would you come again?", type: "yes_no", required: false },
      { key: "liked", label: "Liked", ask: "What did you like?", type: "multiple_choice", required: false, choices: [{ key: "staff", label: "The staff", synonyms: [] }, { key: "price", label: "The price", synonyms: [] }] },
      { key: "next", label: "Next visit", ask: "When is your next visit?", type: "date", required: false },
    ],
  };

  it("write each type of answer as a spreadsheet reads it", () => {
    const rows = surveyExportRows({
      questions: questionResults(everyType, [], []),
      versions: [{ ...VISIT_VERSION, definition: everyType }],
      responses: [
        visitResponse("a1", {
          answers: [
            { questionKey: "stars", status: "answered", value: 4, quote: null, source: "keypad" },
            { questionKey: "wait", status: "answered", value: 12.5, quote: null, source: "voice" },
            { questionKey: "again", status: "answered", value: true, quote: null, source: "voice" },
            { questionKey: "liked", status: "answered", value: ["staff", "price"], quote: null, source: "voice" },
            { questionKey: "next", status: "answered", value: "2027-02-14", quote: null, source: "voice" },
          ],
        }),
        visitResponse("a2", { answers: [{ questionKey: "again", status: "answered", value: false, quote: null, source: "chat" }] }),
      ],
      words,
    });
    expect(rows[0]!.slice(FIXED)).toEqual(["Stars", "Wait", "Again", "Liked", "Next visit"]);
    expect(rows[1]!.slice(FIXED)).toEqual([4, 12.5, "Yes", "The staff, The price", "2027-02-14"]);
    expect(rows[2]!.slice(FIXED)).toEqual(["", "", "No", "", ""]);
  });

  it("name a choice as the results do, so one that was renamed is one value in its column", () => {
    const renamed = visitDraft();
    renamed.questions[2]!.choices![0]!.label = "Yearly check-up";
    const earlier = { id: surveyId("f1"), version: 1, definition: visitDraft() };
    const rows = surveyExportRows({
      // The results show the question as its newest version has it.
      questions: questionResults(renamed, [], []),
      versions: [{ ...VISIT_VERSION, definition: renamed }, earlier],
      responses: [visitResponse("a1"), visitResponse("a2", { versionId: earlier.id, version: 1 })],
      words,
    });
    expect(rows.slice(1).map((row) => row[FIXED + 2])).toEqual(["Yearly check-up", "Yearly check-up"]);
  });

  it("leave out an answer given while its question took another type of answer", () => {
    const asRating = visitDraft();
    asRating.questions[0] = { key: "recommend", label: "Recommend", ask: "From 1 to 5, how was your visit?", type: "rating", required: true };
    const earlier = { id: surveyId("f1"), version: 1, definition: asRating };
    const rows = surveyExportRows({
      questions: visitResults().questions,
      versions: [...visitResponsePage([]).versions, earlier],
      responses: [visitResponse("a1", { versionId: earlier.id, version: 1, answers: [{ questionKey: "recommend", status: "answered", value: 4, quote: null, source: "voice" }] })],
      words,
    });
    expect(rows[1]![FIXED]).toBe("");
  });

  it("leave a response's answers empty when its version can't be read", () => {
    const [, row] = surveyExportRows({ questions: visitResults().questions, versions: [], responses: [visitResponse("a1")], words });
    expect(row!.slice(FIXED)).toEqual(["", "", ""]);
    expect(row![0]).toBe(surveyId("a1"));
  });

  it("tell two questions with the same name apart by their keys", () => {
    const twice = visitDraft();
    twice.questions[1]!.label = "Recommend";
    const [headings] = surveyExportRows({ questions: questionResults(twice, [], []), versions: [], responses: [], words });
    expect(headings!.slice(FIXED)).toEqual(["Recommend (recommend)", "Recommend (what_went_wrong)", "Visit type"]);
  });
});

describe("an export's file name", () => {
  it("is the survey's name as a file can carry it, with the day at the business", () => {
    expect(surveyExportFileName("Visit survey", "2026-11-30")).toBe("visit-survey-responses-2026-11-30.csv");
    expect(surveyExportFileName("  Q4: after-visit / follow-up?  ", "2026-11-30")).toBe("q4-after-visit-follow-up-responses-2026-11-30.csv");
  });

  it("keeps letters of any script", () => {
    expect(surveyExportFileName("Enquête après visite", "2026-11-30")).toBe("enquête-après-visite-responses-2026-11-30.csv");
    expect(surveyExportFileName("Анкета 2026", "2026-11-30")).toBe("анкета-2026-responses-2026-11-30.csv");
  });

  it("has a name when the survey's has nothing a file can carry", () => {
    expect(surveyExportFileName("???", "2026-11-30")).toBe("survey-responses-2026-11-30.csv");
  });

  it("is cut to a length every file system takes, without a hyphen left at the cut", () => {
    const name = surveyExportFileName(`${"a".repeat(59)} ${"b".repeat(30)}`, "2026-11-30");
    expect(name).toBe(`${"a".repeat(59)}-responses-2026-11-30.csv`);
    expect(surveyExportFileName("x".repeat(200), "2026-11-30")).toBe(`${"x".repeat(60)}-responses-2026-11-30.csv`);
  });
});

describe("reading the responses to export", () => {
  /** Answers each request for a page with what `pages` gives for its cursor, and keeps the requests. */
  function list(pages: (cursor: string | null) => ReturnType<typeof visitResponsePage>) {
    const asked: URLSearchParams[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const { searchParams } = new URL(url, "https://admin.example.invalid");
      asked.push(searchParams);
      return Response.json(pages(searchParams.get("cursor")));
    }));
    return asked;
  }

  it("reads the list to its end, a full page at a time, and says how far it is", async () => {
    const asked = list((cursor) => (cursor === null ? visitResponsePage([visitResponse("a1"), visitResponse("a2")], "second") : cursor === "second" ? visitResponsePage([visitResponse("a3")], "third") : visitResponsePage([visitResponse("a4")])));
    const progress: number[] = [];
    const read = await readSurveyExport("business", surveyId("b1"), new URLSearchParams({ channel: "voice" }), (count) => progress.push(count));

    expect(read.responses.map((response) => response.id)).toEqual([surveyId("a1"), surveyId("a2"), surveyId("a3"), surveyId("a4")]);
    expect(read.complete).toBe(true);
    expect(progress).toEqual([2, 3, 4]);
    expect(asked.map((query) => [query.get("cursor"), query.get("limit"), query.get("channel"), query.get("businessId")])).toEqual([
      [null, "200", "voice", "business"],
      ["second", "200", "voice", "business"],
      ["third", "200", "voice", "business"],
    ]);
  });

  it("keeps each version once, however many pages name it", async () => {
    const earlier = { id: surveyId("f1"), version: 1, definition: visitDraft() };
    list((cursor) => (cursor === null ? visitResponsePage([visitResponse("a1")], "second") : { ...visitResponsePage([visitResponse("a2", { versionId: earlier.id, version: 1 })]), versions: [...visitResponsePage([]).versions, earlier] }));
    const read = await readSurveyExport("business", surveyId("b1"), new URLSearchParams());
    expect(read.versions.map((version) => version.id)).toEqual([VISIT_VERSION.id, earlier.id]);
  });

  it("stops at the most an export holds, and says the file isn't everything", async () => {
    const page = Array.from({ length: 200 }, () => visitResponse("a1"));
    const asked = list(() => visitResponsePage(page, "more"));
    const read = await readSurveyExport("business", surveyId("b1"), new URLSearchParams());
    expect(read.responses).toHaveLength(SURVEY_EXPORT_MAX_RESPONSES);
    expect(read.complete).toBe(false);
    expect(asked).toHaveLength(SURVEY_EXPORT_MAX_RESPONSES / 200);
  });

  it("is everything when the list ends exactly at the most an export holds", async () => {
    const page = Array.from({ length: 200 }, () => visitResponse("a1"));
    let pages = 0;
    list(() => { pages += 1; return visitResponsePage(page, pages < SURVEY_EXPORT_MAX_RESPONSES / 200 ? "more" : null); });
    const read = await readSurveyExport("business", surveyId("b1"), new URLSearchParams());
    expect(read.responses).toHaveLength(SURVEY_EXPORT_MAX_RESPONSES);
    expect(read.complete).toBe(true);
  });

  it("fails when a page can't be read, so no file is made of half the responses", async () => {
    let pages = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      pages += 1;
      return pages === 1 ? Response.json(visitResponsePage([visitResponse("a1")], "second")) : Response.json({ error: "Try again." }, { status: 500 });
    }));
    await expect(readSurveyExport("business", surveyId("b1"), new URLSearchParams())).rejects.toThrow();
  });
});
