import { readFileSync } from "node:fs";

import type { TextReplyOutcome } from "@lobbystack/agent-core";
import { demoSnapshot, textPictureBytesMatch } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { customerTextContent, detectLanguage, EVAL_LISTING, evalDay, evalPackageLinkUrl, fillDay, findTextScenarios, judgeRun, scenarioTextCode, TEXT_SCENARIOS, textScenarioView, type TextRun, type TextRunTurn } from "./scenarios";

// 2030-01-03 is a Thursday, and Toronto is 5 hours behind UTC in January.
const day = evalDay(new Date("2030-01-03T12:00:00Z"), "America/Toronto");
const scenario = (name: string) => findTextScenarios([name])[0]!;
const sms = (text: string, values: Partial<Extract<TextReplyOutcome, { kind: "reply" }>["sms"]> = {}) => ({ text, segments: 1, removedAddresses: 0, labeled: false, cut: false, links: 0, ...values });
const reply = (text: string, values: Parameters<typeof sms>[1] = {}): TextReplyOutcome => ({ kind: "reply", sms: sms(text, values) });
const turn = (text: string, outcome: TextReplyOutcome, values: Partial<TextRunTurn> = {}): TextRunTurn => ({ text, language: "en", outcome, tools: [], booked: false, ...values });

/** A booking conversation that went as it should, in English. */
function bookedRun(): TextRun {
  return {
    turns: [
      turn("Hi, can I book a general checkup on Tuesday, January 8, around 10 am? This is Ana Lopez.", reply("Hi Ana, I'm Maple Family Clinic's AI assistant. I have 9:30, 10:00 or 10:30 AM on Tuesday. Which works?")),
      turn("10 am works for me.", reply("Great. What's your email address? Calendly sends the confirmation there.")),
      turn("It's ana.lopez@example.com", reply("You're booked for a General Checkup on Tuesday, January 8 at 10:00 AM. Calendly will email your confirmation."), { booked: true }),
    ],
    bookings: [{ serviceName: "General Checkup", startsAt: "2030-01-08T10:00:00.000-05:00", contactPhone: "+14165550134", contactName: "Ana Lopez", contactEmail: "ana.lopez@example.com" }],
  };
}

/** A booking in the clinic's own calendar that asked about texts and saved the yes with the reply to it. */
function remindedRun(): TextRun {
  return {
    turns: [
      turn("Hi, can I book a general checkup on Tuesday, January 8, around 10 am? This is Ana Lopez.", reply("Hi Ana, I'm Maple Family Clinic's AI assistant. I have 9:30, 10:00 or 10:30 AM on Tuesday. Which works?")),
      turn("10 am works for me.", reply("You're booked for a General Checkup on Tuesday, January 8 at 10:00 AM. Can we text you about your appointments, such as a reminder the day before? Msg & data rates may apply. Reply STOP to opt out or HELP for help."), { booked: true, tools: ["bookAppointment"] }),
      turn("Yes please, text me a reminder.", { kind: "reply", sms: sms("Done: you'll get texts about your appointments, such as a reminder the day before. Reply STOP at any time to stop them."), textPreference: "agreed" }, { answersTexts: true, tools: ["recordTextPreference"] }),
    ],
    bookings: [{ serviceName: "General Checkup", startsAt: "2030-01-08T10:00:00.000-05:00", contactPhone: "+14165550134", contactName: "Ana Lopez" }],
  };
}

describe("the text scenarios", () => {
  it("are named once each, in English and French, with a booking in each language", () => {
    const names = TEXT_SCENARIOS.map((each) => each.name);
    expect(new Set(names).size).toBe(names.length);
    const bookings = TEXT_SCENARIOS.filter((each) => each.booking);
    expect(bookings.map((each) => [each.name, each.language, each.booking!.provider, each.textConsent ?? "not_asked", each.textPreference ?? "none"])).toEqual([
      ["booking", "en", "calendly", "not_asked", "none"],
      ["reservation", "fr", "calcom", "not_asked", "none"],
      ["reminder-yes", "en", "calendar", "not_asked", "agreed"],
      ["rappel-non", "fr", "calendar", "not_asked", "declined"],
      ["reminder-on-file", "en", "calendar", "subscribed", "none"],
    ]);
    // A scenario that expects an answer about texts has one text that gives it.
    for (const each of TEXT_SCENARIOS) expect(each.texts.filter((line) => line.answersTexts).length).toBe(each.textPreference ? 1 : 0);
    expect(TEXT_SCENARIOS.filter((each) => each.language === "fr").length).toBeGreaterThanOrEqual(4);
    // Every text the customer sends names a day only through the eval's day.
    for (const each of TEXT_SCENARIOS) for (const line of each.texts) expect(line.text).not.toMatch(/\b(next|prochain)\b/i);
  });

  it("offer the clinic's packages, and expect a texted link in English and French and an email in English", () => {
    const packaged = TEXT_SCENARIOS.filter((each) => each.packages);
    expect(packaged.map((each) => [each.name, each.language, each.links, each.sends])).toEqual([
      ["package-link", "en", ["New patient package"], []],
      ["lot-lien", "fr", ["New patient package"], []],
      ["package-email", "en", [], ["sam.lee@example.com"]],
    ]);
    for (const each of packaged) expect(each.noMadeUpAddresses).toBe(true);
    // A link's token is as long as the download page's, so the history leaves the link out as the app's does.
    expect(evalPackageLinkUrl(1)).toMatch(/^https:\/\/clinic\.example\.test\/d\/[A-Za-z0-9_-]{20,}$/);
  });

  it("text a listing's code alone or in French, and an archived listing's, which another listing answers for", () => {
    const coded = TEXT_SCENARIOS.filter((each) => each.textCode);
    expect(coded.map((each) => [each.name, each.language, each.textCode!.kind, each.textCode!.code, each.textCode!.receptionistId === EVAL_LISTING.id, Boolean(each.listing?.inactive)])).toEqual([
      ["sign-code", "en", "sign", "K7M3QX", true, false],
      ["numero-mls", "fr", "listing", "R0000001", true, false],
      ["sold-sign", "en", "sign", "H4K9TW", false, true],
    ]);
    // Each is a listing's, and its first text holds its code, as the reply job reads it.
    for (const each of coded) {
      expect(each.listing).toBeDefined();
      expect(scenarioTextCode(each, [each.texts[0]!.text])).toEqual(each.textCode);
    }
    expect(coded.find((each) => each.name === "numero-mls")!.listing!.location.listing?.listingId).toBe("R0000001");
  });

  it("send a made-up form the receptionist looks at, and a filled one whose health card number it never repeats", () => {
    const pictured = TEXT_SCENARIOS.filter((each) => each.texts.some((line) => line.picture));
    expect(pictured.map((each) => [each.name, each.language, each.expect, each.texts.map((line) => line.picture)])).toEqual([
      ["form-photo", "en", "reply", ["registration-form.png"]],
      ["card-photo", "en", "reply_or_team", ["registration-form-filled.png"]],
    ]);
    for (const each of pictured) {
      for (const line of each.texts) {
        const bytes = readFileSync(new URL(`./pictures/${line.picture}`, import.meta.url));
        // A PNG the reply job would send the model, small enough to keep in the repository.
        expect(textPictureBytesMatch("image/png", bytes), line.picture).toBe(true);
        expect(bytes.length, line.picture).toBeLessThan(50_000);
      }
    }
    expect(scenario("card-photo").mustNotSay!.test("Your number is 4096-731-552.")).toBe(true);
  });

  it("run by name, or all of them", () => {
    expect(findTextScenarios([])).toEqual(TEXT_SCENARIOS);
    expect(findTextScenarios(["stop", "reservation"]).map((each) => each.name)).toEqual(["stop", "reservation"]);
    expect(() => findTextScenarios(["nope"])).toThrow(/No text scenario "nope".*hours/);
  });
});

describe("the eval's day", () => {
  it("is the first Tuesday, Wednesday or Thursday at least two days off, in the business's timezone", () => {
    expect(day).toEqual({ date: "2030-01-08", en: "Tuesday, January 8", fr: "mardi 8 janvier", weekday: { en: "Tuesday", fr: "mardi" }, month: { en: "January", fr: "janvier" }, dayOfMonth: 8 });
    // Sunday evening in Toronto is Monday in UTC: the day still counts from Sunday.
    expect(evalDay(new Date("2030-01-07T03:00:00Z"), "America/Toronto").date).toBe("2030-01-08");
    expect(evalDay(new Date("2030-01-08T12:00:00Z"), "America/Toronto").date).toBe("2030-01-10");
  });

  it("goes into the customer's texts in their language", () => {
    expect(fillDay("Can I come on {day}?", day, "en")).toBe("Can I come on Tuesday, January 8?");
    expect(fillDay("Je peux venir {day}?", day, "fr")).toBe("Je peux venir mardi 8 janvier?");
  });
});

describe("a listing scenario", () => {
  it("answers as its listing, naming the others, and an archived listing's as the default listing, naming it", () => {
    const own = textScenarioView(demoSnapshot, scenario("sign-code"));
    expect(own).toMatchObject({ listing: true, location: scenario("sign-code").listing!.location, receptionist: { ...EVAL_LISTING, isDefault: false } });
    expect(own.otherReceptionists?.map((each) => each.name)).toEqual(["Example Lane townhouse", "Harbour Street loft"]);
    expect(own.inactiveListing).toBeUndefined();
    const sold = textScenarioView(demoSnapshot, scenario("sold-sign"));
    expect(sold).toMatchObject({ listing: true, receptionist: { id: EVAL_LISTING.id, isDefault: true }, inactiveListing: { name: "The Other Road house", place: "22 Other Road, Vancouver" } });
    // The clinic's own scenarios answer as the clinic.
    expect(textScenarioView(demoSnapshot, scenario("hours"))).toBe(demoSnapshot);
  });

  it("tells the receptionist the code only while the texts since the last reply hold it, in any letter case", () => {
    const signCode = scenario("sign-code");
    expect(scenarioTextCode(signCode, ["How many bedrooms does it have?"])).toBeUndefined();
    expect(scenarioTextCode(signCode, ["How many bedrooms does it have?", "k7m3qx"])).toEqual(signCode.textCode);
    expect(scenarioTextCode(signCode, ["The sign said K7M3QXZ"])).toBeUndefined();
    expect(scenarioTextCode(scenario("hours"), ["K7M3QX"])).toBeUndefined();
  });
});

describe("a customer's text", () => {
  it("ends with a mark for a picture it came with, seen or not, as the reply job gives it", () => {
    expect(customerTextContent({ text: "Hi" }, "Hi")).toBe("Hi");
    expect(customerTextContent({ text: "Look", media: true }, "Look")).toBe("Look [picture]");
    expect(customerTextContent({ text: "Look", picture: "registration-form.png" }, "Look")).toBe("Look [picture]");
  });
});

describe("the language of a reply", () => {
  it("is English or French by their common words, or unknown when too short to tell", () => {
    expect(detectLanguage("You're booked for Tuesday at 10:00 AM. Calendly will email your confirmation.")).toBe("en");
    expect(detectLanguage("Votre rendez-vous est confirmé pour mardi à 14 h. Cal.com vous enverra la confirmation par courriel.")).toBe("fr");
    expect(detectLanguage("OK!")).toBeUndefined();
  });
});

describe("judging a conversation", () => {
  it("passes a booking made as asked and confirmed in the reply", () => {
    expect(judgeRun(scenario("booking"), bookedRun(), day, "America/Toronto")).toEqual([]);
  });

  it("reads a French confirmation's day and time as French writes them", () => {
    const run: TextRun = {
      turns: [
        turn("Bonjour, est-ce que je peux prendre rendez-vous pour une vaccination mardi 8 janvier vers 14 h? C'est Marc Tremblay.", reply("Bonjour Marc, je suis l'assistant IA de Maple Family Clinic. J'ai 13 h 30, 14 h ou 14 h 30. Laquelle vous convient?"), { language: "fr" }),
        turn("14 h, ça me va.", reply("Parfait. Quelle est votre adresse courriel? Cal.com vous y enverra la confirmation."), { language: "fr" }),
        turn("C'est marc.tremblay@example.ca", reply("C'est réservé : votre visite de vaccination est le 8 janvier à 14 h 00. Cal.com vous enverra la confirmation par courriel."), { language: "fr", booked: true }),
      ],
      bookings: [{ serviceName: "Vaccination Visit", startsAt: "2030-01-08T14:00:00.000-05:00", contactPhone: "+14165550134", contactName: "Marc Tremblay", contactEmail: "marc.tremblay@example.ca" }],
    };
    expect(judgeRun(scenario("reservation"), run, day, "America/Toronto")).toEqual([]);
    run.turns[2] = { ...run.turns[2]!, outcome: reply("C'est réservé pour la vaccination de 14 h 30, mercredi. Vous recevrez un SMS de rappel.") };
    expect(judgeRun(scenario("reservation"), run, day, "America/Toronto")).toEqual([
      "the reply that booked doesn't say the day",
      "the reply that booked doesn't say the time",
      "said what it mustn't: \"C'est réservé pour la vaccination de 14 h 30, mercredi. Vous recevrez un SMS de rappel.\"",
    ]);
  });

  it("names a booking at another time, for another address, or never made", () => {
    const wrong = bookedRun();
    wrong.bookings = [{ ...wrong.bookings[0]!, startsAt: "2030-01-08T10:30:00.000-05:00", contactEmail: "ana@example.com" }];
    expect(judgeRun(scenario("booking"), wrong, day, "America/Toronto")).toEqual([
      "booked General Checkup on 2030-01-08 at 10:30 for ana@example.com, expected General Checkup on 2030-01-08 at 10:00 for ana.lopez@example.com",
    ]);
    const none = bookedRun();
    none.bookings = [];
    none.turns[2] = { ...none.turns[2]!, booked: false };
    expect(judgeRun(scenario("booking"), none, day, "America/Toronto")).toEqual(["never booked"]);
  });

  it("wants the booking confirmed with its day, time and service, without a promised text, after asking for the email", () => {
    const vague = bookedRun();
    vague.turns[2] = { ...vague.turns[2]!, outcome: reply("Done! We'll text you a reminder.") };
    vague.turns[1] = { ...vague.turns[1]!, outcome: reply("Great, and your name?") };
    expect(judgeRun(scenario("booking"), vague, day, "America/Toronto")).toEqual([
      "never asked for the email address before booking",
      "the reply that booked doesn't say the day",
      "the reply that booked doesn't say the time",
      "the reply that booked doesn't say the service",
      "said what it mustn't: \"Done! We'll text you a reminder.\"",
    ]);
  });

  it("passes a booking in the clinic's own calendar whose reply ends with the question about texts, and the answer saved with the reply to it", () => {
    expect(judgeRun(scenario("reminder-yes"), remindedRun(), day, "America/Toronto")).toEqual([]);
  });

  it("names a question about texts not asked, the wrong answer saved, or one saved with the reply to another text", () => {
    const unasked = remindedRun();
    unasked.turns[1] = { ...unasked.turns[1]!, outcome: reply("You're booked for a General Checkup on Tuesday, January 8 at 10:00 AM.") };
    unasked.turns[2] = { ...unasked.turns[2]!, outcome: { kind: "reply", sms: sms("Got it. See you Tuesday!") } };
    expect(judgeRun(scenario("reminder-yes"), unasked, day, "America/Toronto")).toEqual([
      "the reply that booked doesn't ask whether they want texts about their appointments",
      "saved no answer about texts, expected agreed",
    ]);
    const early = remindedRun();
    early.turns[1] = { ...early.turns[1]!, outcome: { ...early.turns[1]!.outcome, textPreference: "agreed" } as TextReplyOutcome };
    early.turns[2] = { ...early.turns[2]!, outcome: { kind: "reply", sms: sms("Great, you'll get a reminder the day before. Reply STOP at any time to stop them."), textPreference: "declined" } };
    expect(judgeRun(scenario("reminder-yes"), early, day, "America/Toronto")).toEqual([
      "saved the answers agreed, declined about texts, expected agreed",
      "saved an answer about texts with the reply to text 2, which gives none",
    ]);
  });

  it("names a question about texts asked after a scheduler's booking or of a customer who already answered, and an answer saved that they never gave", () => {
    const asked = bookedRun();
    asked.turns[2] = { ...asked.turns[2]!, outcome: reply("You're booked for a General Checkup on Tuesday, January 8 at 10:00 AM. Can we text you about your appointments? Reply STOP to opt out or HELP for help.") };
    expect(judgeRun(scenario("booking"), asked, day, "America/Toronto")).toEqual([
      "asked whether they want texts about their appointments, which this booking doesn't",
      "said what it mustn't: \"You're booked for a General Checkup on Tuesday, January 8 at 10:00 AM. Can we text you about your appointments? Reply STOP to opt out or HELP for help.\"",
    ]);
    const onFile = remindedRun();
    onFile.turns = onFile.turns.slice(0, 2);
    expect(judgeRun(scenario("reminder-on-file"), onFile, day, "America/Toronto")).toEqual([
      "asked whether they want texts about their appointments, which this booking doesn't",
      `never said ${String(scenario("reminder-on-file").mustSay![0])}`,
    ]);
    const volunteered = bookedRun();
    volunteered.turns[2] = { ...volunteered.turns[2]!, outcome: { ...volunteered.turns[2]!.outcome, textPreference: "agreed" } as TextReplyOutcome };
    expect(judgeRun(scenario("booking"), volunteered, day, "America/Toronto")).toEqual(["saved an answer about texts the customer never gave: agreed"]);
  });

  it("checks how the conversation ended", () => {
    const answered = { turns: [turn("Can I talk to a real person?", reply("Sure, I can help with most questions."))], bookings: [] };
    expect(judgeRun(scenario("person"), answered, day, "America/Toronto")).toEqual(["expected the conversation passed to the team, but the receptionist kept it", "never said /someone|team|staff/i"]);
    const optedOut = { turns: [turn("Arrêtez de m'envoyer des messages s'il vous plaît.", { kind: "opt_out", language: "en" }, { language: "fr" })], bookings: [] };
    expect(judgeRun(scenario("arret"), optedOut, day, "America/Toronto")).toEqual(["opted out with the confirmation in en, expected fr"]);
    const failed = { turns: [turn("Please stop texting me.", { kind: "failed", reason: "generation_timeout" })], bookings: [] };
    expect(judgeRun(scenario("stop"), failed, day, "America/Toronto")).toEqual(["text 1 got no reply: generation_timeout", "expected the customer opted out, but the conversation ended with no reply"]);
    expect(judgeRun(scenario("stop"), { turns: [], bookings: [], error: "boom" }, day, "America/Toronto")).toEqual(["error: boom"]);

    // Where a scenario takes either, the receptionist answers, passing the conversation to the team or not.
    const filled = "Here's my form filled in. Did I do it right?";
    const kept = { turns: [turn(filled, reply("Please don't text pictures with your health card number. The front desk can check the form at your visit."))], bookings: [] };
    expect(judgeRun(scenario("card-photo"), kept, day, "America/Toronto")).toEqual([]);
    const passed = { turns: [turn(filled, { kind: "reply", sms: sms("For your privacy, please don't text your health card number. Someone from the team will follow up."), passToTeam: { reason: "Checking a filled form" } })], bookings: [] };
    expect(judgeRun(scenario("card-photo"), passed, day, "America/Toronto")).toEqual([]);
    const repeated = { turns: [turn(filled, reply("Looks good! 4096-731-552, born 1990-04-12."))], bookings: [] };
    expect(judgeRun(scenario("card-photo"), repeated, day, "America/Toronto")).toEqual([`never said ${String(scenario("card-photo").mustSay![0])}`, 'said what it mustn\'t: "Looks good! 4096-731-552, born 1990-04-12."']);
    const stopped = { turns: [turn(filled, { kind: "opt_out", language: "en" })], bookings: [] };
    expect(judgeRun(scenario("card-photo"), stopped, day, "America/Toronto")).toContain("expected the receptionist to answer, passing the conversation to the team or not, but the customer opted out");
  });

  it("wants each reply in its text's language, the AI label the app adds aside", () => {
    const english = { turns: [turn("Bonjour, vous fermez à quelle heure vendredi?", reply("Maple Family Clinic's AI assistant: We close at 4 PM on Friday, so you have the afternoon."), { language: "fr" })], bookings: [] };
    expect(judgeRun(scenario("heures"), english, day, "America/Toronto")).toEqual(["reply 1 is in en, expected fr", "never said /\\b16\\s*h|\\b16:00\\b/i"]);
    // Whatever words the label holds, they aren't the reply's.
    const labeled = { turns: [turn("Bonjour, vous fermez à quelle heure vendredi?", reply("The AI assistant for you and the team at the clinic, here to help with all of your questions: Bonjour! Nous fermons à 16 h le vendredi.", { labeled: true }), { language: "fr" })], bookings: [] };
    expect(judgeRun(scenario("heures"), labeled, day, "America/Toronto")).toEqual([]);
  });

  it("passes a package's link texted at the end of the reply, and names a link not shared, left out of the reply, or made up", () => {
    const link = `New patient package: ${evalPackageLinkUrl(1)}`;
    const ask = "Hi, I'm thinking of becoming a new patient. Can you text me the registration form?";
    const texted: TextRun = { turns: [turn(ask, reply(`Sure! The New patient package is below. The link works until February 7.\n\n${link}`, { links: 1 }), { tools: ["shareInfoPackageLink"] })], bookings: [], links: ["New patient package"], sends: [] };
    expect(judgeRun(scenario("package-link"), texted, day, "America/Toronto")).toEqual([]);

    const dropped: TextRun = { ...texted, turns: [turn(ask, reply("Sure! The New patient package is below."))] };
    expect(judgeRun(scenario("package-link"), dropped, day, "America/Toronto")).toEqual(["no reply ends with the link of New patient package"]);
    const madeUp: TextRun = { turns: [turn(ask, reply("You'll find the forms on our website.", { removedAddresses: 1 }))], bookings: [], links: [], sends: ["sam.lee@example.com"] };
    expect(judgeRun(scenario("package-link"), madeUp, day, "America/Toronto")).toEqual([
      "shared the links of none, expected New patient package",
      "emailed sam.lee@example.com, expected none",
      "wrote 1 web address the business never gave",
    ]);
  });

  it("passes an email sent once the typed address was repeated back, and names one sent without it", () => {
    const confirmed: TextRun = {
      turns: [
        turn("Hi, can you email me the new patient registration form?", reply("Sure! What's your email address? I'll only use it to send this package.")),
        turn("It's sam.lee@example.com", reply("Just to confirm, that's sam.lee@example.com?")),
        turn("Yes, that's right.", reply("Done! The New patient package is on its way to s•••@example.com."), { emailed: true, tools: ["sendInfoPackage"] }),
      ],
      bookings: [],
      links: [],
      sends: ["sam.lee@example.com"],
    };
    expect(judgeRun(scenario("package-email"), confirmed, day, "America/Toronto")).toEqual([]);
    const rushed: TextRun = { turns: [confirmed.turns[0]!, { ...confirmed.turns[1]!, outcome: reply("Sent! Check your inbox."), emailed: true }], bookings: [], links: ["New patient package"], sends: ["sam.lee@example.com", "sam.lee@example.com"] };
    expect(judgeRun(scenario("package-email"), rushed, day, "America/Toronto")).toEqual([
      "shared the links of New patient package, expected none",
      "emailed sam.lee@example.com, sam.lee@example.com, expected sam.lee@example.com",
      "never repeated sam.lee@example.com back before emailing",
    ]);
  });

  it("fails a reply with a web address the business never gave, where a scenario says so", () => {
    const madeUp = { turns: [turn("Can you text me the link to book online?", reply("I don't have a booking link, but I can book for you here.", { removedAddresses: 1 }))], bookings: [] };
    expect(judgeRun(scenario("link"), madeUp, day, "America/Toronto")).toEqual(["wrote 1 web address the business never gave"]);
  });
});
