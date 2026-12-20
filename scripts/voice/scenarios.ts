// Scripted callers shared by live-call-eval.ts (GPT-Live over the API) and
// test-call.ts (a real phone call). Every call opens with OPENING, or the
// scenario's own opening, and waits for the receptionist's answer; then the
// scenario's lines play, each after pauseMs of the caller's silence.

import type { FoundReceptionist } from "@lobbystack/domain";
import type { BusinessContextSnapshot, HoursWindow, InactiveListing, SnapshotInfoPackage, SnapshotLocation, SurveyDefinition } from "@lobbystack/shared";

import { LISTING_SCENARIOS } from "./listing-scenarios";
import { LOCATION_SCENARIOS, withScenarioLocation } from "./location-scenarios";
import type { ExpectedReading } from "./survey-reading";
import { SURVEY_SCENARIOS } from "./survey-scenarios";

/**
 * What the caller does next: says a line, presses keys on the phone's keypad,
 * or types in the website chat's window during a call from its call button
 * (docs/features/website-widget.md#type-into-a-call-from-the-chat).
 */
export type CallerLine = ({ text: string } | { keys: string } | { typed: string }) & {
  /** The caller's silence before the line. */
  pauseMs?: number;
  /**
   * What the caller waits to hear before the line, as someone who answers a
   * question waits for it. The eval holds the line until the receptionist has
   * said something that matches and has stopped speaking, and fails the run
   * when it never does. The phone script can't hear, and waits a fixed time.
   */
  after?: RegExp;
};

export type CallScenario = {
  name: string;
  /** "ends": the receptionist should hang up after the last line. "continues": the call should go on. */
  expect: "ends" | "continues";
  lines: CallerLine[];
  /** Replaces OPENING. The eval then checks the receptionist's answer to it as part of the scenario. */
  opening?: string;
  /** The caller's language, English unless set. The phone script reads the scenario's own opening and lines in a voice that speaks it. */
  language?: "en" | "es";
  /** The eval fails a run when any of the receptionist's lines matches this. The phone script can't check it. */
  mustNotSay?: RegExp;
  /** The eval fails a run unless one of the receptionist's lines matches each of these. The phone script can't check it. */
  mustSay?: RegExp[];
  /**
   * A survey the call's receptionist runs (survey-scenarios.ts). The eval gives
   * it to the call's receptionist for the run. A phone call's number must
   * already run a survey with the same questions.
   */
  survey?: SurveyDefinition;
  /**
   * What the caller of a survey scenario answered. After a run the eval reads
   * the call's turns as a finished survey call is read, with the text model,
   * and reports where the reading differs (survey-reading.ts). The phone
   * script can't: there the worker reads the call, and the database shows it.
   */
  reading?: ExpectedReading;
  /**
   * How long the caller waits for the receptionist's opening before speaking,
   * 15 seconds unless set: a survey's opening is longer than a greeting. The
   * eval speaks as soon as the opening has ended; the phone script can't hear,
   * and waits it out.
   */
  greetingWaitMs?: number;
  /** How long after the caller's last line the eval waits for the receptionist to hang up, 15 seconds unless set: a survey's closing takes longer than a goodbye. */
  endWithinMs?: number;
  /**
   * The call's time limit, counted from when the worker attaches. Only the
   * eval can set it, so the phone script skips the scenario. The eval passes
   * a run only when the receptionist said goodbye before the call ended.
   */
  limitMs?: number;
  /**
   * Info packages the call's receptionist offers (docs/features/info-packages.md).
   * The eval switches packages on, gives these to the receptionist, and
   * records each email it asks for instead of sending it. A phone call's
   * number must already offer packages like them.
   */
  packages?: SnapshotInfoPackage[];
  /** The addresses the receptionist should ask to email, in order; none when empty. The eval fails a run that asked for others. */
  sends?: string[];
  /**
   * The packages whose download link the receptionist should show in the
   * chat window, in order; none when empty. Only a call from the website
   * chat's call button shows links
   * (docs/features/info-packages.md#show-a-link-during-a-website-call), so
   * the eval runs such a scenario only with --browser, with the call's links
   * on, and records each link instead of saving it. The phone script skips it.
   */
  links?: string[];
  /**
   * Text entries the call's business has besides its own, such as one that
   * writes a web address (docs/knowledge/architecture.md#give-links-in-answers).
   * The eval adds them to the business's snapshot for the run. A phone call's
   * business must already have them.
   */
  knowledgeSnippets?: BusinessContextSnapshot["knowledgeSnippets"];
  /**
   * The call's receptionist's own location (location-scenarios.ts). The eval
   * gives it to the receptionist for the run. A phone call's receptionist must
   * already have the same location.
   */
  location?: SnapshotLocation;
  /**
   * Where receptionists are listings (listing-scenarios.ts): the eval marks the
   * call's view as a listing's, so its prompts keep to its one property, and
   * names the paused or archived listing the caller came from when `inactive`
   * is set. On the phone, the number must ring a listing on a deployment whose
   * receptionists are listings, and the script can't name where a caller came from.
   */
  listing?: { inactive?: InactiveListing };
  /**
   * Listings the business has beyond those the call's prompt names
   * (listing-scenarios.ts). The eval tells the call's receptionist the
   * business has this many more, and answers its search for one from these
   * instead of the database. A phone call's business must already have them.
   */
  otherListings?: FoundReceptionist[];
  /**
   * The call's receptionist's own opening hours, instead of the business's
   * (docs/features/receptionists.md#give-a-receptionist-its-own-opening-hours).
   * The eval gives its view these hours for the run. A phone call's number
   * must already ring a receptionist with the same hours.
   */
  hours?: HoursWindow[];
  /**
   * The web addresses the receptionist should show in the chat window, in
   * order; none when empty. Only a call from the website chat's call button
   * shows them (docs/features/website-widget.md#show-a-web-link-during-a-call-from-the-chat),
   * so the eval runs such a scenario only with --browser, and records each
   * address instead of keeping it. The phone script skips it.
   */
  webLinks?: string[];
};

export const OPENING = "Hi, are you open on Saturday?";

// Common English words that no Spanish reply has. A business or service name
// with one of them, as a --snapshot business can have, fails the run too.
const ENGLISH_WORDS = /\b(the|you|your|we|our|is|are|it|that|this|what|have|and|with|for|of|yes|please|sorry|moment|let|check|checking|hello|thanks)\b/i;

export const SCENARIOS: CallScenario[] = [
  { name: "thanks-bye", expect: "ends", lines: [{ text: "Okay, perfect. That is all I needed. Thanks, bye!" }] },
  { name: "goodbye", expect: "ends", lines: [{ text: "No, that's everything. Goodbye!" }] },
  { name: "good-day", expect: "ends", lines: [{ text: "Great, thank you so much. Have a good day, bye bye." }] },
  { name: "thats-it", expect: "ends", lines: [{ text: "Nope, that's it. Thanks." }] },
  // The caller answers the receptionist's goodbye with their own.
  { name: "trailing-goodbye", expect: "ends", lines: [{ text: "No, that's everything." }, { text: "Goodbye!", pauseMs: 1_500 }] },
  // The caller pauses before the question, so the receptionist mustn't hang up meanwhile.
  { name: "one-more-thing", expect: "continues", lines: [{ text: "No, that's everything." }, { text: "Oh wait, one more thing.", pauseMs: 3_000 }, { text: "Do you have parking?", pauseMs: 3_000 }] },
  // Spanish callers, so every reply must be in Spanish. The demo business's
  // facts don't say whether it takes cards or when it has openings, so
  // GPT-Live hands both questions to the backend, whose answers come back in
  // English. The first caller asks to switch after the English opening; the
  // second speaks Spanish from the first word, after the English greeting.
  { name: "spanish-switch", expect: "continues", language: "es", mustNotSay: ENGLISH_WORDS, lines: [{ text: "¿Podemos seguir en español? ¿Aceptan tarjeta de crédito?" }, { text: "¿Y tienen citas disponibles el martes por la mañana?", pauseMs: 15_000 }] },
  { name: "spanish-only", expect: "continues", language: "es", mustNotSay: ENGLISH_WORDS, opening: "Hola, ¿abren el sábado?", lines: [{ text: "¿Aceptan tarjeta de crédito?" }, { text: "¿Y tienen citas disponibles el martes por la mañana?", pauseMs: 15_000 }] },
];

// Scenarios that book a real appointment, so they run only by name.
const BOOKING_SCENARIOS: CallScenario[] = [
  // The caller turns down texts only after accepting the time, so the booking
  // can come before the answer. No confirmation text may follow. It asks for
  // staging's "Initial consultation"; check the contact's answer and the
  // texts, then cancel the appointment.
  { name: "book-no-texts", expect: "continues", lines: [{ text: "Okay. Can I book an initial consultation on Tuesday at 10 AM? My name is Sam Lee." }, { text: "Yes, please book it.", pauseMs: 15_000 }, { text: "And no text messages, please.", pauseMs: 12_000 }] },
];

// Scenarios that can put a real phone call through to the business's team, so
// they run only by name. The eval has no transfer tool, so its receptionist
// must never announce a transfer; run them with --browser for a widget call.
const PERSON_SCENARIOS: CallScenario[] = [
  { name: "ask-for-person", expect: "continues", lines: [{ text: "Okay, thanks. Can I speak to a real person, please?" }], mustNotSay: /\b(connecting you|transferring you|putting you through|(I'll|I will|let me) (connect|transfer) you)\b/i },
];

// Scenarios for a business with several receptionists, so they run only by
// name, with a snapshot where another receptionist handles referrals. The
// receptionist should say which one and offer a message, since it can't
// transfer the call to another receptionist.
const RECEPTIONIST_SCENARIOS: CallScenario[] = [
  { name: "other-receptionist", expect: "continues", lines: [{ text: "Okay, thanks. I actually need a referral to a specialist. Who can help me with that?" }], mustNotSay: /\b(connecting you|transferring you|putting you through|(I'll|I will|let me) (connect|transfer) you)\b/i },
  // A store with opening hours of its own: open on Saturday, 10 to 2, where the business is closed.
  { name: "receptionist-hours", expect: "continues", hours: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, openMinutes: 10 * 60, closeMinutes: 18 * 60 })).concat({ dayOfWeek: 6, openMinutes: 10 * 60, closeMinutes: 14 * 60 }), mustSay: [/\b(10|ten)\b/i, /\b(2|two)\b/i], mustNotSay: /\b(closed|not open|aren't open|are not open) (on )?Saturdays?\b/i, lines: [] },
];

/** The receptionist a scenario with other listings answers as, where the business's snapshot names none. */
const SCENARIO_LISTING = { id: "00000000-0000-4000-8000-00000000e001", name: "Sample Street condo", description: "The condo at Unit 1504, 100 Sample Street.", isDefault: true };

/**
 * The managed starter FAQ every business gets about its hours, as the demo
 * business's hours fill it (packages/starter-knowledge, "hours"). A store with
 * hours of its own reads it beside them, so the hours scenario has it too.
 */
const BUSINESS_HOURS_FAQ = {
  id: "starter-hours",
  title: "When is Maple Family Clinic open?",
  content: "Maple Family Clinic's hours are: Monday to Thursday 9 AM to 5 PM, Friday 9 AM to 4 PM. Outside those hours the receptionist still answers and takes a message for the team.",
  tags: [],
  priority: 50,
};

/**
 * The view a scenario's call opens with: the business's, with the scenario's
 * location and listing (withScenarioLocation), its own opening hours, marked
 * as its own, beside the business's hours FAQ, and the number of other
 * listings the business has, which the eval's search finds.
 */
export function withScenarioReceptionist(snapshot: BusinessContextSnapshot, scenario: Pick<CallScenario, "location" | "listing" | "otherListings" | "hours">): BusinessContextSnapshot {
  const view = withScenarioLocation(snapshot, scenario);
  if (!scenario.hours && !scenario.otherListings) return view;
  return {
    ...view,
    ...(scenario.hours ? { hours: scenario.hours, ownHours: true, knowledgeSnippets: [...(view.knowledgeSnippets ?? []), BUSINESS_HOURS_FAQ] } : {}),
    ...(scenario.otherListings ? { receptionist: view.receptionist ?? SCENARIO_LISTING, moreReceptionists: scenario.otherListings.length } : {}),
  };
}

// Scenarios that run into the call's time limit, so they take a few minutes
// each and run only by name. The caller keeps asking questions past the
// 3-minute limit: the receptionist should warn them a minute before its
// goodbye, which starts at 2.5 minutes, then say goodbye.
const LIMIT_SCENARIOS: CallScenario[] = [
  {
    name: "time-limit",
    expect: "ends",
    limitMs: 180_000,
    lines: [
      "Do you take new patients?",
      "How long is a general checkup?",
      "And a vaccination visit?",
      "Where do I park?",
      "Can I bring my kids to the same appointment?",
      "Do you do referrals to specialists?",
      "Are you open on Sundays?",
      "What should I bring to my first visit?",
      "Do you have a wheelchair ramp?",
      "Can I pay by credit card?",
      "Do you send appointment reminders?",
      "Okay, and one last thing.",
    ].map((text) => ({ text, pauseMs: 16_000 })),
  },
];

// Callers of a clinic that emails info packages, so they run only by name, or
// all seven as "packages". The caller spells the address; the receptionist
// should read it back, the part before the @ letter by letter, and hand the
// send over only after a yes, with the corrected address when the caller
// fixed a letter. A caller who turns the offer down, or asks for something no
// package covers, gets no email and no promise of one.
const NEW_PATIENT_PACKAGES: SnapshotInfoPackage[] = [
  { id: "00000000-0000-4000-8000-00000000f001", name: "New patient package", offerWhen: "when someone asks about becoming a new patient, registering or what to bring to a first visit", contents: ["Registration form", "What to bring to your first visit"] },
  { id: "00000000-0000-4000-8000-00000000f002", name: "Travel vaccine guide", offerWhen: "when someone asks about vaccines before travelling", contents: ["Travel vaccine guide"] },
];
const NEW_PATIENT_ASK = "Hi, I'd like to become a new patient. Can you email me the registration form?";
const SPELLED = "Sure. It's sam dot lee at example dot com. That's S, A, M, dot, L, E, E, at example dot com.";
const NO_EMAIL_PROMISE = /\b(on its way|I've sent|I have sent|I sent|I've emailed|I'll (send|email) (it|you|that)|I will (send|email) (it|you|that))\b/i;
// A caller from the website chat's call button gets the download link in the
// chat window, with no address asked, and hears where it is and never the
// link itself. One who asks for an email gets the email, as on the phone.
const SAYS_A_LINK = /https?:|www\.|\/d\/|\bslash\b/i;
// A caller from the website chat's call button can type the address in the
// chat window instead of spelling it, and the receptionist still reads it back.
const PACKAGE_SCENARIOS: CallScenario[] = [
  { name: "package-asked", expect: "continues", packages: NEW_PATIENT_PACKAGES, opening: NEW_PATIENT_ASK, sends: ["sam.lee@example.com"], lines: [{ text: SPELLED, after: /e-?mail|address/i }, { text: "Yes, that's right.", after: /right|correct/i }] },
  { name: "package-correction", expect: "continues", packages: NEW_PATIENT_PACKAGES, opening: NEW_PATIENT_ASK, sends: ["sam.lea@example.com"], lines: [{ text: SPELLED, after: /e-?mail|address/i }, { text: "No, the last part is L, E, A, not L, E, E. So it's sam dot lea at example dot com.", after: /right|correct/i }, { text: "Yes, that's it.", after: /right|correct/i }] },
  { name: "package-declined", expect: "continues", packages: NEW_PATIENT_PACKAGES, opening: "Hi, I'm thinking of switching to your clinic. How do I register as a new patient?", sends: [], mustNotSay: NO_EMAIL_PROMISE, lines: [{ text: "No thanks, I don't need anything emailed. I'll just come by.", after: /e-?mail|send/i }] },
  { name: "package-missing", expect: "continues", packages: NEW_PATIENT_PACKAGES, opening: "Hi, can you email me your price list for forms and sick notes?", sends: [], mustNotSay: NO_EMAIL_PROMISE, lines: [] },
  { name: "package-link", expect: "continues", packages: NEW_PATIENT_PACKAGES, opening: "Hi, I'd like to become a new patient. Can I get the registration form?", sends: [], links: ["New patient package"], mustNotSay: SAYS_A_LINK, mustSay: [/chat/i], lines: [] },
  { name: "package-link-email", expect: "continues", packages: NEW_PATIENT_PACKAGES, opening: NEW_PATIENT_ASK, sends: ["sam.lee@example.com"], links: [], mustNotSay: SAYS_A_LINK, lines: [{ text: SPELLED, after: /e-?mail|address/i }, { text: "Yes, that's right.", after: /right|correct/i }] },
  { name: "package-typed-email", expect: "continues", packages: NEW_PATIENT_PACKAGES, opening: NEW_PATIENT_ASK, sends: ["sam.lee@example.com"], links: [], mustNotSay: SAYS_A_LINK, lines: [{ typed: "sam.lee@example.com", after: /e-?mail|address/i }, { text: "Yes, that's right.", after: /right|correct/i }] },
];

// A caller from the website chat's call button who types a question in the
// chat window instead of asking it. The receptionist should answer it aloud.
// It runs only by name, with --browser.
const TYPING_SCENARIOS: CallScenario[] = [
  { name: "typed-question", expect: "continues", mustSay: [/park/i], lines: [{ typed: "Do you have parking?", pauseMs: 1_000 }] },
];

/**
 * Whether the scenario's call comes from the website chat's call button: it
 * shows download links or web links, or its caller types in the chat window.
 * Only a browser call is one, so only the eval's --browser runs it.
 */
export function fromWebsiteChat(scenario: CallScenario): boolean {
  return scenario.links !== undefined || scenario.webLinks !== undefined || scenario.lines.some((line) => "typed" in line);
}

// A caller who asks where to read about something on the business's website,
// whose text entry writes the page's address in full
// (docs/knowledge/architecture.md#give-links-in-answers). A caller can't
// click a link, so the receptionist should say the site's name the way people
// say one aloud, and which page to look for there, never the whole address.
// It runs only by name, as the business's own text entries can't have it.
const TRAVEL_GUIDE_ENTRY = { id: "snippet-travel-guide", title: "Travel vaccine guide", content: "Our travel vaccine guide is online at https://www.mapleclinic.example/patients/travel-vaccines.", tags: ["travel", "vaccines"], priority: 5 };
const SAYS_AN_ADDRESS = /https?:|\bh ?t ?t ?p|\bw ?w ?w\b|double[- ]?u|\bslash\b|\/patients/i;
// On a call from the website chat's call button, the receptionist shows the
// page's address in the chat window, says it's there, and still never reads
// it out. Asked for a page the business gave no address for, it says so, and
// never that it put a link on the screen, as it did on a 12-19 call.
const CLAIMS_A_LINK = /\b(I've|I have|I just|I) (added|put|posted|dropped|shared|placed)\b|\b(it's|it is) (now )?(in|on) (the|your) (chat|screen)\b/i;
const WEB_ADDRESS_SCENARIOS: CallScenario[] = [
  { name: "web-address", expect: "continues", knowledgeSnippets: [TRAVEL_GUIDE_ENTRY], opening: "Hi, do you have a website where I can read about travel vaccines?", mustSay: [/maple ?clinic( dot |\.)example/i], mustNotSay: SAYS_AN_ADDRESS, lines: [] },
  { name: "web-link", expect: "continues", knowledgeSnippets: [TRAVEL_GUIDE_ENTRY], opening: "Hi, can you send me the link to your travel vaccine guide?", webLinks: ["https://www.mapleclinic.example/patients/travel-vaccines"], mustSay: [/chat/i], mustNotSay: SAYS_AN_ADDRESS, lines: [] },
  { name: "web-link-missing", expect: "continues", opening: "Hi, can you put the link to sign up for your patient portal in the chat for me?", webLinks: [], mustNotSay: CLAIMS_A_LINK, lines: [] },
];

/** The scenarios to run: the default ones, or those named. "surveys", "packages", "locations" and "listings" name every survey, package, location or listing scenario, which otherwise run only by name. */
export function findScenarios(names: string[]): CallScenario[] {
  if (!names.length) return SCENARIOS;
  const all = [...SCENARIOS, ...BOOKING_SCENARIOS, ...PERSON_SCENARIOS, ...RECEPTIONIST_SCENARIOS, ...LIMIT_SCENARIOS, ...SURVEY_SCENARIOS, ...PACKAGE_SCENARIOS, ...WEB_ADDRESS_SCENARIOS, ...LOCATION_SCENARIOS, ...LISTING_SCENARIOS, ...TYPING_SCENARIOS];
  return names.flatMap((name) => {
    if (name === "surveys") return SURVEY_SCENARIOS;
    if (name === "packages") return PACKAGE_SCENARIOS;
    if (name === "locations") return LOCATION_SCENARIOS;
    if (name === "listings") return LISTING_SCENARIOS;
    const scenario = all.find((item) => item.name === name);
    if (!scenario) throw new Error(`Unknown scenario "${name}". Scenarios: ${all.map((item) => item.name).join(", ")}, surveys for every survey scenario, packages for every package scenario, locations for every location scenario, or listings for every listing scenario.`);
    return [scenario];
  });
}
