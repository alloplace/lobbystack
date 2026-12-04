import { describe, expect, it } from "vitest";

import { SURVEY_BURST_ALERT_KIND } from "@lobbystack/shared";

import { defaultOperatorNotificationEventPreferences, operatorAlertEventKeys } from "../notifications";
import { SURVEY_BURST, surveyBurstAlertText, type SurveyBurstAlertFacts } from "./surveyBursts";

const facts: SurveyBurstAlertFacts = { survey: "Visit feedback", sign: "Front window", code: "tst2a3", ...SURVEY_BURST };

describe("the alert for many responses from one QR sign", () => {
  it("is one of the alerts a person takes or not, by email until they say otherwise", () => {
    expect(operatorAlertEventKeys).toContain(SURVEY_BURST_ALERT_KIND);
    expect(defaultOperatorNotificationEventPreferences()[SURVEY_BURST_ALERT_KIND]).toEqual({ email: true, sms: false });
  });

  it("takes ten responses within an hour for a burst", () => {
    expect(SURVEY_BURST).toEqual({ responses: 10, minutes: 60 });
  });

  it("names the survey and the sign in its message, which a text is all of, and says how many came in how long", () => {
    expect(surveyBurstAlertText(facts)).toEqual({
      subject: 'Many survey responses from the QR sign "Front window"',
      body: [
        'The QR sign "Front window" brought 10 responses to the survey "Visit feedback" within an hour, which is many for one sign.',
        "If you expected that, as at an event, there is nothing to do. If not, someone may be answering again and again: read these responses before you trust the survey's numbers.",
        "To read them, open the survey's results in Surveys and choose the sign. This alert comes once a day for a sign.",
      ].join("\n\n"),
    });
  });

  it("names a sign that has no label by its code, and leaves it out of the subject", () => {
    const { subject, body } = surveyBurstAlertText({ ...facts, sign: "" });
    expect(subject).toBe("Many survey responses from one QR sign");
    expect(body.split("\n\n")[0]).toBe('The QR sign with the code tst2a3 brought 10 responses to the survey "Visit feedback" within an hour, which is many for one sign.');
  });

  it("says the numbers it is given, so the words follow the rule when the rule changes", () => {
    expect(surveyBurstAlertText({ ...facts, responses: 25, minutes: 30 }).body).toContain("brought 25 responses to the survey \"Visit feedback\" within 30 minutes,");
  });

  it("carries nothing of what anyone answered", () => {
    const { subject, body } = surveyBurstAlertText(facts);
    // The only number is how many responses came.
    expect(`${subject} ${body}`.match(/\d+/g)).toEqual(["10"]);
  });
});
