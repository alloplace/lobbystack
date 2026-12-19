// Calls a receptionist's number with a scripted caller, to test a real phone
// line end to end. After the scripted lines, the caller stays silent for 40
// seconds, or for as long as its scenario gives the receptionist to hang up
// when that is longer, so a call much shorter than its script means the
// receptionist hung up. See docs/voice/testing.md.
//
// TWILIO_ACCOUNT_SID=... TWILIO_AUTH_TOKEN=... pnpm voice:call --from <number> --to <number> [--scenario <name>]...

import { parseArgs } from "node:util";

import twilio from "twilio";

import { findScenarios, fromWebsiteChat, OPENING } from "./scenarios";

// A voice for each caller language. The shared opening is always English.
const VOICES = { en: "Polly.Joanna-Neural", es: "Polly.Mia-Neural" } as const;
// Longer than most openings, since OpenAI drops what a caller says over a recording.
const GREETING_WAIT_S = 15;
const ANSWER_WAIT_S = 12;
// A caller who answers a question waits for it. The script can't hear, so it
// waits this long for the receptionist to take the answer before and ask the next.
const QUESTION_WAIT_S = 15;
// The silence after the last line, unless the scenario gives the receptionist longer to hang up (endWithinMs), as a
// survey does for its closing: a script that hung up first would report a call the receptionist was about to end.
const FINAL_SILENCE_S = 40;
const DONE = new Set(["completed", "busy", "failed", "no-answer", "canceled"]);

const { values } = parseArgs({
  options: {
    from: { type: "string" },
    to: { type: "string" },
    scenario: { type: "string", multiple: true, default: [] },
  },
});
const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
if (!accountSid || !authToken) throw new Error("Set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN for the account that owns --from.");
if (!values.from || !values.to) throw new Error("Pass --from (a number on that Twilio account) and --to (the receptionist's number).");
const client = twilio(accountSid, authToken);

for (const scenario of findScenarios(values.scenario)) {
  // A phone call's time limit comes from the plan's minutes, so it can't be set here.
  if (scenario.limitMs) {
    console.log(`SKIP ${scenario.name.padEnd(17)} only pnpm voice:eval can set the call's time limit`);
    continue;
  }
  // A phone call shows no download link and has no chat window to type in: only a call from the website chat's call button does.
  if (fromWebsiteChat(scenario)) {
    console.log(`SKIP ${scenario.name.padEnd(17)} it shows a download link or its caller types in the chat window, which only pnpm voice:eval --browser can try`);
    continue;
  }
  // The script can't give a number a survey, so its receptionist must already run one with the scenario's questions.
  if (scenario.survey) console.log(`NOTE ${scenario.name.padEnd(17)} needs a receptionist that runs a survey with the scenario's questions: see docs/voice/testing.md`);
  // Nor give its receptionist a location, so that receptionist must already have the scenario's.
  if (scenario.location) console.log(`NOTE ${scenario.name.padEnd(17)} needs a receptionist whose location is the scenario's: see docs/voice/testing.md`);
  // Nor make its receptionist a listing, or say which sign the caller scanned.
  if (scenario.listing) console.log(`NOTE ${scenario.name.padEnd(17)} needs a number that rings a listing on a deployment whose receptionists are listings${scenario.listing.inactive ? ", and the eval alone can name the listing a caller came from" : ""}: see docs/voice/testing.md`);
  // Nor give its business the other listings, or its receptionist its own hours.
  if (scenario.otherListings) console.log(`NOTE ${scenario.name.padEnd(17)} needs a business with more listed listings than a prompt names besides the call's own (12), so 14 or more, the scenario's among them: see docs/voice/testing.md`);
  if (scenario.hours) console.log(`NOTE ${scenario.name.padEnd(17)} needs a number that rings a receptionist with the scenario's own opening hours: see docs/voice/testing.md`);
  const voice = VOICES[scenario.language ?? "en"];
  const twiml = new twilio.twiml.VoiceResponse();
  // A survey's opening is longer than a greeting.
  const greetingWaitS = scenario.greetingWaitMs ? Math.round(scenario.greetingWaitMs / 1000) : GREETING_WAIT_S;
  twiml.pause({ length: greetingWaitS });
  twiml.say({ voice: scenario.opening ? voice : VOICES.en }, scenario.opening ?? OPENING);
  twiml.pause({ length: ANSWER_WAIT_S });
  const finalSilenceS = Math.max(FINAL_SILENCE_S, Math.ceil((scenario.endWithinMs ?? 0) / 1000));
  let pausesS = greetingWaitS + ANSWER_WAIT_S + finalSilenceS;
  for (const [index, line] of scenario.lines.entries()) {
    // TwiML pauses are whole seconds. A line that waits for its question gets
    // QUESTION_WAIT_S since the line before. The first one's question comes in
    // the answer to the opening, which the script has waited ANSWER_WAIT_S for.
    const pauseS = Math.round((line.pauseMs ?? 0) / 1000) + (line.after ? QUESTION_WAIT_S - (index === 0 ? ANSWER_WAIT_S : 0) : 0);
    if (pauseS > 0) twiml.pause({ length: pauseS });
    pausesS += pauseS;
    // Keys go out as the tones a phone's keypad makes.
    if ("keys" in line) twiml.play({ digits: line.keys });
    else if ("text" in line) twiml.say({ voice }, line.text);
  }
  twiml.pause({ length: finalSilenceS });

  const call = await client.calls.create({ from: values.from, to: values.to, twiml: twiml.toString() });
  let status = call.status as string;
  let duration = 0;
  while (!DONE.has(status)) {
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    const fetched = await client.calls(call.sid).fetch();
    status = fetched.status;
    duration = Number(fetched.duration ?? 0);
  }
  // The script's silences alone outlast a call the receptionist ended.
  const hungUp = status === "completed" && duration < pausesS;
  const passed = scenario.expect === "ends" ? hungUp : status === "completed" && !hungUp;
  console.log(`${passed ? "PASS" : "FAIL"} ${scenario.name.padEnd(17)} ${call.sid} ${status} ${duration} s, ${hungUp ? "the receptionist hung up" : "the script hung up"}`);
}
