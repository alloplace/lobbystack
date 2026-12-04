import { describe, expect, it } from "vitest";

import { SURVEY_COHORT_ALERT_KIND } from "@lobbystack/shared";

import { defaultOperatorNotificationEventPreferences, operatorAlertEventKeys } from "../notifications";
import { surveyCohortAlertText, type SurveyCohortAlertFacts } from "./surveyCohortAlerts";

const facts: SurveyCohortAlertFacts = { survey: "Visit feedback", cohort: "Detractors", description: "", channel: "voice", test: false };

describe("the alert for a response that joins a cohort", () => {
  it("is one of the alerts a person takes or not, by email until they say otherwise", () => {
    expect(operatorAlertEventKeys).toContain(SURVEY_COHORT_ALERT_KIND);
    expect(defaultOperatorNotificationEventPreferences()[SURVEY_COHORT_ALERT_KIND]).toEqual({ email: true, sms: false });
  });

  it("names the survey and the cohort in its message, which a text is all of", () => {
    expect(surveyCohortAlertText(facts)).toEqual({
      subject: "New survey response in Detractors",
      body: 'A response to the survey "Visit feedback" joined the cohort "Detractors". It came from a phone call.\n\nTo read it, open the survey\'s results in Surveys and choose the cohort.',
    });
  });

  it("says where the response came from, in the dashboard's names for the channels", () => {
    const cameFrom = (channel: SurveyCohortAlertFacts["channel"]) => /It came from (.+?)\./.exec(surveyCohortAlertText({ ...facts, channel }).body)?.[1];
    expect([cameFrom("voice"), cameFrom("web_voice"), cameFrom("web_chat")]).toEqual(["a phone call", "a web call", "a website chat"]);
  });

  it("adds the cohort's line on what it is for, as a paragraph of its own", () => {
    expect(surveyCohortAlertText({ ...facts, description: "Call them back within a day" }).body.split("\n\n")).toEqual([
      'A response to the survey "Visit feedback" joined the cohort "Detractors". It came from a phone call.',
      "About the cohort: Call them back within a day",
      "To read it, open the survey's results in Surveys and choose the cohort.",
    ]);
  });

  it("says that a repeat is one, and where the results keep it", () => {
    expect(surveyCohortAlertText({ ...facts, description: "Call them back within a day", repeat: true })).toEqual({
      subject: "Repeat survey response in Detractors",
      body: [
        'A repeat response to the survey "Visit feedback" joined the cohort "Detractors". It came from a phone call, from a person who had already answered this survey.',
        "About the cohort: Call them back within a day",
        "To read it, open the survey's results in Surveys and turn on the switch that counts repeat responses.",
      ].join("\n\n"),
    });
    // A response that isn't a repeat says nothing of it.
    expect(surveyCohortAlertText({ ...facts, repeat: false })).toEqual(surveyCohortAlertText(facts));
  });

  it("says that a test call's response is one, and where the results keep it", () => {
    expect(surveyCohortAlertText({ ...facts, channel: "web_voice", test: true })).toEqual({
      subject: "Test survey response in Detractors",
      body: 'A test response to the survey "Visit feedback" joined the cohort "Detractors". It came from a test call that someone on your team started from the dashboard.\n\nTo read it, open the survey\'s results in Surveys and turn on the switch that counts test conversations.',
    });
  });
});
