import { describe, expect, it } from "vitest";

import { callOpening, callRecordingNotices, callTranscriptUnavailableReason, isCallTranscriptContent, isCallTranscriptRecipients, withoutCardAndIdNumbers } from "./callTranscripts";
import { runtimeLocales } from "./locales";
import { surveyStartQuestions } from "./surveys/opening";

describe("the email after each call", () => {
  it("goes to owners and admins, everyone on the team, or nobody, as the business chooses", () => {
    expect(["business_owner", "business_admin", "scheduler", "viewer"].map((role) => callTranscriptUnavailableReason("owners_and_admins", role))).toEqual([null, null, "owners_and_admins_only", "owners_and_admins_only"]);
    expect(["business_owner", "scheduler", "viewer"].map((role) => callTranscriptUnavailableReason("team", role))).toEqual([null, null, null]);
    expect(callTranscriptUnavailableReason("nobody", "business_owner")).toBe("turned_off");
  });

  it("knows the business's choices from anything else", () => {
    expect(isCallTranscriptRecipients("team")).toBe(true);
    expect(isCallTranscriptRecipients("everyone")).toBe(false);
    expect(isCallTranscriptContent("transcript")).toBe(true);
    expect(isCallTranscriptContent(null)).toBe(false);
  });
});

describe("card and ID numbers in the email after a call", () => {
  it("are taken out however the transcription wrote them", () => {
    expect(withoutCardAndIdNumbers("Sure, it's 4111 1111 1111 1111, and the code on the back is 123.")).toBe("Sure, it's [card number removed], and the code on the back is 123.");
    expect(withoutCardAndIdNumbers("5555-5555-5555-4444")).toBe("[card number removed]");
    expect(withoutCardAndIdNumbers("It's 378282246310005.")).toBe("It's [card number removed].");
    expect(withoutCardAndIdNumbers("4,111,111,111,111,111")).toBe("[card number removed]");
    expect(withoutCardAndIdNumbers("6 0 1 1 1 1 1 1 1 1 1 1 1 1 1 7")).toBe("[card number removed]");
    expect(withoutCardAndIdNumbers("Four one one one, one one one one, one one one one, one one one one.")).toBe("[card number removed].");
    expect(withoutCardAndIdNumbers("cuatro uno uno uno uno uno uno uno uno uno uno uno uno uno uno uno")).toBe("[card number removed]");
    // The expiry date can follow without a pause.
    expect(withoutCardAndIdNumbers("4111 1111 1111 1111 12 28")).toBe("[card number removed] 12 28");
    expect(withoutCardAndIdNumbers("My SSN is 123-45-6789.")).toBe("My SSN is [ID number removed].");
    expect(withoutCardAndIdNumbers("My SIN is 046 454 286")).toBe("My SIN is [ID number removed]");
    expect(withoutCardAndIdNumbers("zéro quatre six quatre cinq quatre deux huit six")).toBe("[ID number removed]");
    expect(withoutCardAndIdNumbers("046454286 then 4111111111111111")).toBe("[ID number removed] then [card number removed]");
  });

  it("leave phone numbers, times, prices and other numbers alone", () => {
    for (const text of [
      "Call me back at 416 555 0134.",
      "It's +1 416-555-0134, extension 22.",
      "4 1 6 5 5 5 0 1 3 4",
      "four one six, five five five, oh one three four",
      "Friday at 10:30 for $45.50, or Saturday at 9.",
      "My postal code is 90210-1234.",
      "The order number is 4111 1111 1111 1112.",
      "One moment, I have two questions.",
    ]) expect(withoutCardAndIdNumbers(text)).toBe(text);
  });

  it("say what was taken out in the reader's language", () => {
    expect(withoutCardAndIdNumbers("4111111111111111 et 046 454 286", { card: "[numéro de carte retiré]", id: "[numéro d'identité retiré]" })).toBe("[numéro de carte retiré] et [numéro d'identité retiré]");
  });
});

describe("what a call says when it opens", () => {
  it("is the greeting, then that the caller is speaking with an AI and the call is recorded and transcribed", () => {
    expect(callOpening({ greeting: " Thanks for calling Northside Plumbing. ", defaultLocale: "en" })).toBe("Thanks for calling Northside Plumbing. You're speaking with an AI assistant, and this call is recorded and transcribed.");
    expect(callOpening({ greeting: "Merci d'avoir appelé Plomberie Nord.", defaultLocale: "fr", recordingNotice: true })).toBe("Merci d'avoir appelé Plomberie Nord. Vous parlez avec un assistant IA, et cet appel est enregistré et transcrit.");
  });

  it("is the greeting alone once the business turns the notice off", () => {
    expect(callOpening({ greeting: "Thanks for calling Northside Plumbing.", defaultLocale: "en", recordingNotice: false })).toBe("Thanks for calling Northside Plumbing.");
    expect(callOpening({ greeting: " ", defaultLocale: "en", recordingNotice: false })).toBe("");
  });

  // Without a greeting the call still says it, so no caller misses it.
  it("is the notice alone when the business has no greeting", () => {
    expect(callOpening({ greeting: "", defaultLocale: "es" })).toBe("Está hablando con un asistente de IA, y esta llamada se graba y se transcribe.");
    expect(callOpening({ defaultLocale: "de" })).toBe(callRecordingNotices.de);
  });

  it("has the notice in every language a call can open in", () => {
    expect(Object.keys(callRecordingNotices).sort()).toEqual([...runtimeLocales].sort());
    for (const locale of runtimeLocales) expect(callRecordingNotices[locale].trim().length, locale).toBeGreaterThan(20);
  });
});

describe("what a call that runs a survey says when it opens", () => {
  const survey = { definition: { opening: " Thanks for taking our short visit survey. " } };

  it("is the survey's opening, the notice, then a question that asks the caller to start", () => {
    expect(callOpening({ greeting: "Thanks for calling Kitsilano Coffee.", defaultLocale: "en", survey })).toBe("Thanks for taking our short visit survey. You're speaking with an AI assistant, and this call is recorded and transcribed. Shall we start?");
    expect(callOpening({ defaultLocale: "fr", survey: { definition: { opening: "Merci de répondre à notre sondage." } } })).toBe("Merci de répondre à notre sondage. Vous parlez avec un assistant IA, et cet appel est enregistré et transcrit. Pouvons-nous commencer ?");
  });

  // The receptionist's view sets the notice on for a survey; the opening says it even when handed a snapshot that doesn't.
  it("says the notice whatever the business chose for its own calls", () => {
    expect(callOpening({ defaultLocale: "en", recordingNotice: false, survey })).toContain(callRecordingNotices.en);
  });

  it("says an opening typed on several lines as one", () => {
    expect(callOpening({ defaultLocale: "en", survey: { definition: { opening: "Thanks for taking our survey.\n\nIt is short." } } })).toBe(`Thanks for taking our survey. It is short. ${callRecordingNotices.en} Shall we start?`);
  });

  it("still tells the caller about the AI and asks to start when the survey has no opening of its own", () => {
    expect(callOpening({ greeting: "Thanks for calling.", defaultLocale: "es", survey: { definition: { opening: " " } } })).toBe(`${callRecordingNotices.es} ${surveyStartQuestions.es}`);
  });

  it("has the question in every language a call can open in, each ending as a question does", () => {
    expect(Object.keys(surveyStartQuestions).sort()).toEqual([...runtimeLocales].sort());
    for (const locale of runtimeLocales) {
      expect(surveyStartQuestions[locale].trim().length, locale).toBeGreaterThan(3);
      // Japanese asks with its closing particle and a full stop.
      expect(surveyStartQuestions[locale], locale).toMatch(locale === "ja" ? /か。$/ : /[?？؟]$/);
    }
  });

  it("leaves a call without a survey as it was", () => {
    expect(callOpening({ greeting: "Thanks for calling.", defaultLocale: "en", survey: undefined })).toBe(`Thanks for calling. ${callRecordingNotices.en}`);
  });
});
