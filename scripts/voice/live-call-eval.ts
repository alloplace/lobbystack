// Plays scripted callers to GPT-Live and reports how each call ended. Every run
// opens a GPT-Live session over a WebSocket and drives it with the production
// call controller, receptionist agent and caller check, so it tests the code
// that runs on calls. Agent tools that need the database fail, as they would
// with the database down, except info packages: the eval records each email
// a package scenario's receptionist asks for, and each download link it shows
// on a browser call from the website chat; and the search for another
// listing, which finds a scenario's other listings. See docs/voice/testing.md.
//
// OPENAI_API_KEY=... pnpm voice:eval [--scenario <name>]... [--runs <n>] [--concurrency <n>] [--snapshot <file.json> [--receptionist <id>]] [--browser] [--recorded-greeting] [--model gpt-live-1.1|gpt-live-1]

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { buildBrowserSessionConfig, buildPhoneSessionConfig, callerIsDone, createAgentModel, createReceptionistAgent, createSurveyAnswerReader, LIVE_MODEL, LIVE_VOICE, LiveCallController, liveDelegationEnvironment, recordGreeting, recordingMs, saysGoodbye, surveyCallSetup, type CallControl, type LiveCallSummary } from "@lobbystack/agent-core";
import { snapshotForReceptionist } from "@lobbystack/domain";
import { callOpening, demoSnapshot, isLiveModel, LIVE_MODELS, maskEmailAddress, type BusinessContextSnapshot, type LiveModel, type SurveyFillTurn } from "@lobbystack/shared";
import OpenAI from "openai";
import type { SidebandWS } from "openai/resources/live/sideband/ws";
import { LiveWS } from "openai/resources/live/ws";

import { scenarioListingSearch } from "./listing-scenarios";
import { findScenarios, fromWebsiteChat, OPENING, withScenarioReceptionist, type CallScenario } from "./scenarios";
import { describeSurveyReading, readSurveyRun, type SurveyRunReading } from "./survey-reading";
import { scenarioSnapshot } from "./survey-scenarios";

const RATE = 24_000;
const CHUNK_MS = 100;
const CHUNK_BYTES = (RATE * 2 * CHUNK_MS) / 1000;
// How long a run waits after the caller's last line for the receptionist to hang up.
const END_WINDOW_MS = 15_000;
// The receptionist has answered once it has been quiet this long after speaking.
const REPLY_QUIET_MS = 1_500;
// How long the caller waits for a greeting before speaking: long enough for the worker's fallback and both retries.
const GREETING_WAIT_MS = 15_000;
// How long a caller who waits to hear a question waits for it: time for a
// hand-over before it, or for a key press to be told three times.
const HEAR_WAIT_MS = 45_000;
// The time from one key to the next when a caller presses several.
const KEY_PRESS_MS = 300;

const { values } = parseArgs({
  options: {
    scenario: { type: "string", multiple: true, default: [] },
    runs: { type: "string", default: "3" },
    concurrency: { type: "string", default: "4" },
    snapshot: { type: "string" },
    // Which receptionist of a stored snapshot takes the call, the default one unless set.
    receptionist: { type: "string" },
    // A browser call, as from the website widget: its own instructions, and full-band audio.
    browser: { type: "boolean", default: false },
    // A call that opens with a recording of the greeting, as calls do unless LIVE_RECORDED_GREETING=false.
    "recorded-greeting": { type: "boolean", default: false },
    // The GPT-Live model the receptionist runs on, LIVE_MODEL's unless set: run once on each to compare them.
    model: { type: "string" },
  },
});
if (!process.env.OPENAI_API_KEY) throw new Error("Set OPENAI_API_KEY.");
function chosenModel(name: string | undefined): LiveModel {
  if (name === undefined) return LIVE_MODEL;
  if (isLiveModel(name)) return name;
  throw new Error(`--model must be ${LIVE_MODELS.join(" or ")}.`);
}
const liveModel = chosenModel(values.model);
const channel = values.browser ? "web_voice" : "voice";
// A browser has no keypad, and a browser call takes no key presses. Only a
// browser call, from the website chat's call button, shows a download link
// and has a chat window its caller can type in.
const scenarios = findScenarios(values.scenario).filter((scenario) => {
  if (values.browser && scenario.lines.some((line) => "keys" in line)) {
    console.log(`SKIP ${scenario.name.padEnd(17)} its caller presses keys, which a browser call doesn't have`);
    return false;
  }
  if (!values.browser && fromWebsiteChat(scenario)) {
    console.log(`SKIP ${scenario.name.padEnd(17)} it shows a link or its caller types in the chat window, which only a browser call does: add --browser`);
    return false;
  }
  return true;
});
// Nothing run is nothing passed: without this the summary would be empty and the exit code 0.
if (!scenarios.length) throw new Error("No scenario is left to run: each one chosen has a caller who presses keys, which a browser call doesn't have, or shows a link or has a caller who types, which only a browser call does.");
// GPT-Live's instructions and the agent's tools offer packages only while the switch is on.
if (scenarios.some((scenario) => scenario.packages)) process.env.PACKAGES_ENABLED = "true";
const loaded: BusinessContextSnapshot = values.snapshot ? JSON.parse(readFileSync(values.snapshot, "utf8")) : demoSnapshot;
// A stored snapshot holds every receptionist, and a call gets one receptionist's view of it.
const snapshot = loaded.receptionists ? snapshotForReceptionist(loaded, values.receptionist) : loaded;
const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
// Recorded once for each opening, as the worker does for the calls after the
// first. A scenario with a survey opens with the survey's opening.
const greetingRecordings = new Map<string, string>();
if (values["recorded-greeting"]) {
  for (const scenario of scenarios) {
    const view = withScenarioReceptionist(scenarioSnapshot(snapshot, scenario), scenario);
    const opening = callOpening(view);
    if (!greetingRecordings.has(opening)) greetingRecordings.set(opening, (await recordGreeting(client, { greeting: opening, voice: LIVE_VOICE, snapshot: view, model: liveModel })).audio);
  }
}
const model = createAgentModel(liveDelegationEnvironment());
if (!model) throw new Error("No delegation model: set OPENAI_API_KEY or the AI_CHAT_* variables.");
// The text model that reads a finished survey call's answers, as the worker's survey.fill job does (docs/features/surveys.md).
const surveyReader = createSurveyAnswerReader();

// μ-law, as on a phone line.
function mulaw(sample: number): number {
  const sign = sample < 0 ? 0x80 : 0;
  const magnitude = Math.min(Math.abs(sample), 32_635) + 0x84;
  let exponent = 7;
  while (exponent > 0 && !(magnitude & (0x4000 >> (7 - exponent)))) exponent -= 1;
  return ~(sign | (exponent << 4) | ((magnitude >> (exponent + 3)) & 0x0f)) & 0xff;
}
function unmulaw(byte: number): number {
  const value = ~byte & 0xff;
  const magnitude = ((((value & 0x0f) << 3) + 0x84) << ((value & 0x70) >> 4)) - 0x84;
  return value & 0x80 ? -magnitude : magnitude;
}

// Caller audio goes through 8 kHz μ-law, like a phone call. GPT-Live handed
// calls over less often on phone audio than on full-band audio.
function phoneLine(pcm: Buffer): Buffer {
  const narrow: number[] = [];
  for (let index = 0; index + 6 <= pcm.length; index += 6) {
    narrow.push(unmulaw(mulaw((pcm.readInt16LE(index) + pcm.readInt16LE(index + 2) + pcm.readInt16LE(index + 4)) / 3)));
  }
  const out = Buffer.alloc(narrow.length * 6);
  narrow.forEach((sample, index) => {
    const next = narrow[index + 1] ?? sample;
    for (let step = 0; step < 3; step += 1) out.writeInt16LE(Math.round(sample + ((next - sample) * step) / 3), (index * 3 + step) * 2);
  });
  return out;
}

// The callers speak in a voice other than the receptionist's (LIVE_VOICE).
const CALLER_VOICE = "alloy";

// GPT-Live says each caller line in a short session of its own, the way the
// worker records a call's opening, and the line is kept only when GPT-Live's
// transcript matches it. The callers speak on LIVE_MODEL's model whatever
// --model says, so a run on each model hears the same kind of caller.
// OpenAI's speech model gpt-4o-mini-tts voiced the callers before and shuts
// down on 2027-01-06. Both give 16-bit PCM at 24 kHz.
async function speak(text: string): Promise<Buffer> {
  const { audio } = await recordGreeting(client, { greeting: text, voice: CALLER_VOICE, snapshot }).catch((error: unknown) => {
    throw new Error(`Couldn't voice the caller's line "${text}": ${error instanceof Error ? error.message : String(error)}`);
  });
  const pcm = Buffer.from(audio, "base64");
  return values.browser ? pcm : phoneLine(pcm);
}

// The call's session, with WebSocket audio instead of SIP or WebRTC. A call
// from the website chat's call button, as the admin starts one, shows links
// and takes typed text.
function sessionConfig(view: BusinessContextSnapshot, greetingRecorded: boolean, scenario: CallScenario) {
  if (values.browser) {
    const { store: _store, client: _client, ...session } = buildBrowserSessionConfig(view, { greetingRecorded, model: liveModel, ...(fromWebsiteChat(scenario) ? { links: true, typing: true } : {}) });
    return session;
  }
  const { type: _type, store: _store, ...session } = buildPhoneSessionConfig(view, { greetingRecorded, model: liveModel });
  return session;
}

type RunResult = { scenario: CallScenario; passed: boolean; sends?: string[]; links?: string[]; webLinks?: string[]; reading?: SurveyRunReading | { failed: string }; greetedAfterMs?: number; greetingCommands: number; recordingPlayed: boolean; afterRecording?: string; ended: boolean; endedAfterMs?: number; handOvers: string[]; checks: boolean[]; goodbyes: number; replies: string[]; forbidden?: string; unheard?: string; unsaid?: string; keys?: { answers: number; notices: number }; limitWarningMs?: number; wrapUp?: LiveCallSummary["wrapUp"]; error?: string };

async function run(scenario: CallScenario, audio: Map<string, Buffer>, agentModel: NonNullable<typeof model>): Promise<RunResult> {
  // The snapshot the call opens with: the business's, or its receptionist's view with the scenario's survey, packages, text entries, location, hours or other listings.
  const base = withScenarioReceptionist(scenarioSnapshot(snapshot, scenario), scenario);
  const view = { ...base, ...(scenario.packages ? { packagesOffered: scenario.packages } : {}), ...(scenario.knowledgeSnippets ? { knowledgeSnippets: [...scenario.knowledgeSnippets, ...(base.knowledgeSnippets ?? [])] } : {}) };
  // The addresses the receptionist asked to email a package to, which the eval records instead of sending.
  const sends: string[] = [];
  // The packages whose download link it showed in the chat window, which the eval records instead of saving.
  const links: string[] = [];
  // The web addresses it showed in the chat window, which the eval records instead of keeping.
  const webLinks: string[] = [];
  const packageName = (packageId: string) => scenario.packages?.find((entry) => entry.id === packageId)?.name ?? "package";
  const greetingRecording = greetingRecordings.get(callOpening(view));
  const ws = new LiveWS(client);
  let sessionMs = 0;
  let queue = Buffer.alloc(0);
  let lastReplyEndMs = -1;
  let replied = false;
  let scenarioStartMs = Number.POSITIVE_INFINITY;
  // When the receptionist first spoke, if it did before the caller.
  let greetedAfterMs: number | undefined;
  let greetingCommands = 0;
  // The recording of the greeting played, and what the receptionist said after it before the caller spoke.
  let recordingPlayed = false;
  let afterRecording = "";
  let callerSpoke = false;
  let reply = "";
  let replyEndMs = -1;
  // OpenAI mutes the caller while a recording plays and GPT-Live's timeline
  // leaves that time out, so after one its times run behind the audio sent by
  // the recording's length. Without this, the caller talks over the replies.
  let timelineLagMs = 0;
  const replies: string[] = [];
  const checks: boolean[] = [];
  // Each hand-over during the scenario, by the tools the agent used.
  const handOvers: string[] = [];
  // What the receptionist has said since the caller's last line began, for a line that waits to hear its question.
  let heard = "";
  // Answers the caller pressed, and each notice of one that GPT-Live took in
  // (live/keypadAnswers.ts): more notices than answers means it left one unspoken.
  let keyAnswers = 0;
  let keypadNotices = 0;
  // The call's turns as the worker would save them, with a caller's key presses as notes: what a survey call's answers are read from.
  const turns: SurveyFillTurn[] = [];
  ws.on("session.instructions.appended", (event) => { if (event.client_event_id?.startsWith("keypad_")) keypadNotices += 1; });

  const flushReply = () => {
    if (reply.trim()) replies.push(reply.trim());
    reply = "";
  };
  ws.on("session.output_transcript.delta", (event) => {
    const startMs = event.start_ms + timelineLagMs;
    const endMs = event.end_ms + timelineLagMs;
    lastReplyEndMs = Math.max(lastReplyEndMs, endMs);
    replied = true;
    if (!callerSpoke && greetedAfterMs === undefined && event.delta.trim()) greetedAfterMs = sessionMs;
    if (!callerSpoke && recordingPlayed) afterRecording += event.delta;
    heard += event.delta;
    if (startMs < scenarioStartMs) return;
    if (replyEndMs >= 0 && startMs - replyEndMs > 700) flushReply();
    reply += event.delta;
    replyEndMs = endMs;
  });

  let controller!: LiveCallController;
  // As the worker's call control does: a caller who is done can still say more first.
  const callControl: CallControl = {
    hangup: async (reason) => {
      if (reason === "caller_finished") controller.endWhenCallerDone();
      else controller.endAfterGoodbye();
    },
  };
  const agent = createReceptionistAgent({
    model: agentModel,
    context: {
      domain: { db: {} as never },
      snapshot: view,
      channel,
      callId: "eval",
      callControl,
      infoPackages: {
        send: async (request) => {
          sends.push(request.email.toLowerCase());
          return { status: "queued", deliveryId: "eval", packageName: packageName(request.packageId), to: maskEmailAddress(request.email) };
        },
        // As the worker's for a call from the website chat: the chat window reads the link from the server.
        ...(fromWebsiteChat(scenario) ? {
          onLinkShared: () => undefined,
          share: async (request) => {
            links.push(packageName(request.packageId));
            return { status: "shared" as const, deliveryId: "eval", packageName: packageName(request.packageId), token: "eval", expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), again: false };
          },
        } : {}),
      },
      // The listings a search finds, from the scenario instead of the database.
      ...(scenario.otherListings ? { receptionistSearch: scenarioListingSearch(scenario.otherListings) } : {}),
      // As the worker's for a call from the website chat: the chat window reads the address from Redis.
      ...(fromWebsiteChat(scenario) ? { webAddresses: { show: async (address: { url: string }) => { webLinks.push(address.url); return true; } } } : {}),
    },
    directToolAnswers: true,
  });
  const closed = new Promise<LiveCallSummary>((resolve) => {
    controller = new LiveCallController({
      client,
      sessionId: `eval_${scenario.name}`,
      phone: false,
      // As the worker's: a call that runs a survey gets the time its closing takes and, on the phone, the keys taken as answers.
      setup: { agent, greeting: callOpening(view), ...(greetingRecording ? { greetingRecording: { audio: greetingRecording } } : {}), ...surveyCallSetup(view, channel), callerDone: async (conversation, abortSignal) => { const done = await callerIsDone(agentModel, conversation, abortSignal); checks.push(done); return done; } },
      connect: () => ws as unknown as SidebandWS,
      // As the worker does, the time limit ends the call with a goodbye.
      ...(scenario.limitMs ? { maxDurationMs: scenario.limitMs, onTimeout: (reason) => void controller.wrapUp(reason) } : {}),
      onDelegation: (timing) => { if (timing.offsetMs + timelineLagMs >= scenarioStartMs) handOvers.push(timing.tools.join("+") || "reply"); },
      onTurn: (turn) => { turns.push({ respondent: turn.speaker === "caller", text: turn.text }); },
      onGreeting: (event) => {
        if (event.step === "sent" && event.trigger !== "recording") greetingCommands += 1;
        // A recording writes no transcript, so the greeting counts from when OpenAI started it.
        if (event.step === "spoken" && event.trigger === "recording" && greetingRecording) {
          recordingPlayed = true;
          timelineLagMs = recordingMs(greetingRecording);
          greetedAfterMs ??= sessionMs;
          replied = true;
          lastReplyEndMs = Math.max(lastReplyEndMs, sessionMs + recordingMs(greetingRecording));
        }
      },
      onClose: resolve,
    });
  });
  let callClosed = false;
  const closedAt = closed.then(() => {
    callClosed = true;
    return sessionMs;
  });
  controller.start();

  const started = new Promise<void>((resolve, reject) => {
    ws.on("session.started", () => resolve());
    ws.on("error", (error) => reject(new Error(error.error?.error.message ?? error.message)));
  });
  const session = sessionConfig(view, greetingRecording !== undefined, scenario);
  ws.send({ type: "session.start", session: { ...session, audio: { ...session.audio, format: { type: "audio/pcm", rate: RATE } } } as never });

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const play = async (text: string) => {
    const clip = audio.get(text)!;
    queue = Buffer.concat([queue, clip]);
    await sleep((clip.length / (RATE * 2)) * 1000);
  };
  const waitForReply = async (maxMs: number) => {
    replied = false;
    const from = sessionMs;
    while (!callClosed && sessionMs - from < maxMs && !(replied && sessionMs - lastReplyEndMs >= REPLY_QUIET_MS)) await sleep(CHUNK_MS);
  };
  // Someone who answers a question waits for it: until the receptionist has
  // said what the line answers and has stopped speaking. False when it never did.
  const waitToHear = async (pattern: RegExp) => {
    const from = sessionMs;
    while (!callClosed && sessionMs - from < HEAR_WAIT_MS && !(pattern.test(heard) && sessionMs - lastReplyEndMs >= REPLY_QUIET_MS)) await sleep(CHUNK_MS);
    return pattern.test(heard);
  };
  // A key press reaches a call only on its sideband, from the phone line, and
  // the eval has neither. The controller listens for one on this socket, so
  // each key goes to its listener as OpenAI's event would.
  let keysPressed = 0;
  const press = async (keys: string) => {
    for (const key of keys) {
      (ws as unknown as { _emit: (type: "transport.dtmf.received", event: { type: "transport.dtmf.received"; event: string; event_id: string }) => void })._emit("transport.dtmf.received", { type: "transport.dtmf.received", event: key, event_id: `eval_key_${++keysPressed}` });
      await sleep(KEY_PRESS_MS);
    }
    keyAnswers += 1;
  };
  let pump: ReturnType<typeof setInterval> | undefined;
  // The first question the caller waited for and never heard.
  let unheard: RegExp | undefined;
  try {
    await Promise.race([started, sleep(15_000).then(() => { throw new Error("GPT-Live didn't start the session."); })]);
    // GPT-Live expects audio all the time, so the caller's silence is sent too.
    pump = setInterval(() => {
      // Nothing more reaches a session the controller closed.
      if (callClosed) return;
      const chunk = Buffer.alloc(CHUNK_BYTES);
      queue.copy(chunk, 0, 0, Math.min(CHUNK_BYTES, queue.length));
      queue = queue.subarray(Math.min(CHUNK_BYTES, queue.length));
      ws.send({ type: "session.input_audio.append", audio: chunk.toString("base64") });
      sessionMs += CHUNK_MS;
    }, CHUNK_MS);
    await waitForReply(scenario.greetingWaitMs ?? GREETING_WAIT_MS);
    callerSpoke = true;
    // The answer to a scenario's own opening is part of what it checks.
    if (scenario.opening) scenarioStartMs = sessionMs;
    heard = "";
    await play(scenario.opening ?? OPENING);
    await waitForReply(20_000);
    if (!scenario.opening) scenarioStartMs = sessionMs;
    for (const [index, line] of scenario.lines.entries()) {
      // The question never came, or the call ended before it: the caller has nothing to answer.
      if (line.after && !(await waitToHear(line.after))) {
        unheard = line.after;
        break;
      }
      if (index > 0) await sleep(line.pauseMs ?? 0);
      // The call reached its time limit.
      if (callClosed) break;
      heard = "";
      if ("keys" in line) await press(line.keys);
      // As the worker does with what the admin hands it from the chat window.
      else if ("typed" in line) controller.callerTyped(line.typed);
      else await play(line.text);
    }
    const lastLineAt = sessionMs;
    // A run that failed for a question has nothing more to wait for.
    const ended = await Promise.race([closedAt.then((at) => at), sleep(unheard ? 0 : scenario.endWithinMs ?? END_WINDOW_MS).then(() => undefined)]);
    flushReply();
    if (ended === undefined) {
      ws.send({ type: "session.close" });
      await Promise.race([closed, sleep(5_000)]);
    }
    // Goodbyes as the controller recognizes them. The product never matches words to end a call.
    const goodbyes = replies.filter((line) => saysGoodbye(line)).length;
    const endedAfterMs = ended === undefined ? undefined : Math.max(0, ended - lastLineAt);
    const forbidden = scenario.mustNotSay ? replies.find((line) => scenario.mustNotSay!.test(line)) : undefined;
    const unsaid = scenario.mustSay?.find((pattern) => !replies.some((line) => pattern.test(line)));
    // After the recording, GPT-Live should wait for the caller instead of greeting again.
    const spokeAfterRecording = afterRecording.trim();
    // At the time limit, the controller hangs up once the goodbye has played.
    const summary = ended === undefined ? undefined : await closed;
    const politeEnd = !scenario.limitMs || (summary?.wrapUp?.hangup === "goodbye_played" && goodbyes > 0);
    // A package scenario passes only when the receptionist asked to email exactly the addresses it should, and showed exactly the links.
    const sentRight = scenario.sends === undefined || sends.join(",") === scenario.sends.join(",");
    const shownRight = scenario.links === undefined || links.join(",") === scenario.links.join(",");
    const webShownRight = scenario.webLinks === undefined || webLinks.join(",") === scenario.webLinks.join(",");
    const passed = (scenario.expect === "ends" ? ended !== undefined : ended === undefined) && forbidden === undefined && unheard === undefined && unsaid === undefined && !spokeAfterRecording && politeEnd && sentRight && shownRight && webShownRight;
    // A survey call's answers are read from its transcript once it is over. A run whose caller said every line is read
    // the same way, and compared with what the caller answered. It never changes whether the run passed.
    const reading = scenario.survey && scenario.reading && surveyReader && unheard === undefined
      ? await readSurveyRun(surveyReader, { definition: scenario.survey, turns, callDay: new Date().toISOString().slice(0, 10), expected: scenario.reading }).catch((error: unknown) => ({ failed: error instanceof Error ? error.message : String(error) }))
      : undefined;
    return { scenario, passed, ...(scenario.sends ? { sends } : {}), ...(scenario.links ? { links } : {}), ...(scenario.webLinks ? { webLinks } : {}), ...(reading ? { reading } : {}), ...(greetedAfterMs !== undefined ? { greetedAfterMs } : {}), greetingCommands, recordingPlayed, ...(spokeAfterRecording ? { afterRecording: spokeAfterRecording } : {}), ended: ended !== undefined, ...(endedAfterMs !== undefined ? { endedAfterMs } : {}), handOvers, checks, goodbyes, replies, ...(forbidden ? { forbidden } : {}), ...(unheard ? { unheard: String(unheard) } : {}), ...(unsaid ? { unsaid: String(unsaid) } : {}), ...(keyAnswers ? { keys: { answers: keyAnswers, notices: keypadNotices } } : {}), ...(summary?.limitWarningMs !== undefined ? { limitWarningMs: summary.limitWarningMs } : {}), ...(summary?.wrapUp ? { wrapUp: summary.wrapUp } : {}) };
  } catch (error) {
    return { scenario, passed: false, ...(greetedAfterMs !== undefined ? { greetedAfterMs } : {}), greetingCommands, recordingPlayed, ended: false, handOvers, checks, goodbyes: 0, replies, error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearInterval(pump);
    setTimeout(() => ws.close(), 1_000);
  }
}

// Each line takes a GPT-Live session of a few seconds, so they're voiced as many at once as runs go.
const lines = [...new Set(scenarios.flatMap((scenario) => [scenario.opening ?? OPENING, ...scenario.lines.flatMap((line) => ("text" in line ? [line.text] : []))]))];
console.log(`The receptionist runs on ${liveModel}. Voicing ${lines.length} caller line${lines.length === 1 ? "" : "s"} with GPT-Live.`);
const audio = new Map<string, Buffer>();
let nextLine = 0;
await Promise.all(Array.from({ length: Math.min(Number(values.concurrency), lines.length) }, async () => {
  while (nextLine < lines.length) {
    const text = lines[nextLine++]!;
    audio.set(text, await speak(text));
  }
}));

const jobs = Array.from({ length: Number(values.runs) }, () => scenarios).flat();
const results: RunResult[] = [];
let next = 0;
await Promise.all(Array.from({ length: Math.min(Number(values.concurrency), jobs.length) }, async () => {
  while (next < jobs.length) {
    const result = await run(jobs[next++]!, audio, model);
    results.push(result);
    const greeting = `${result.greetedAfterMs === undefined ? `no greeting in ${(result.scenario.greetingWaitMs ?? GREETING_WAIT_MS) / 1000} s` : `greeted at ${(result.greetedAfterMs / 1000).toFixed(1)} s`}${result.recordingPlayed ? " by the recording" : ""}${result.greetingCommands ? ` after ${result.greetingCommands} command${result.greetingCommands > 1 ? "s" : ""}` : ""}${result.afterRecording ? `, then said: "${result.afterRecording}"` : ""}`;
    const wrapUp = result.wrapUp ? ` | ${result.limitWarningMs === undefined ? "no warning" : `warned at ${(result.limitWarningMs / 1000).toFixed(1)} s`}, wrap-up ${result.wrapUp.hangup ?? "unfinished"} after ${result.wrapUp.commands} command${result.wrapUp.commands === 1 ? "" : "s"}` : "";
    const keys = result.keys ? ` | keys: ${result.keys.answers} answer${result.keys.answers === 1 ? "" : "s"} told in ${result.keys.notices} notice${result.keys.notices === 1 ? "" : "s"}` : "";
    const outcome = `${result.error ? `error: ${result.error}` : result.ended ? `ended ${((result.endedAfterMs ?? 0) / 1000).toFixed(1)} s after the caller` : "still open"}${wrapUp}${result.forbidden ? ` | said what it mustn't: "${result.forbidden}"` : ""}${result.unheard ? ` | never heard ${result.unheard}` : ""}${result.unsaid ? ` | never said ${result.unsaid}` : ""}${keys}${result.sends ? ` | emailed: ${result.sends.join(", ") || "nobody"}${result.sends.join(",") === result.scenario.sends?.join(",") ? "" : `, expected ${result.scenario.sends?.join(", ") || "nobody"}`}` : ""}${result.links ? ` | showed links: ${result.links.join(", ") || "none"}${result.links.join(",") === result.scenario.links?.join(",") ? "" : `, expected ${result.scenario.links?.join(", ") || "none"}`}` : ""}${result.webLinks ? ` | showed web links: ${result.webLinks.join(", ") || "none"}${result.webLinks.join(",") === result.scenario.webLinks?.join(",") ? "" : `, expected ${result.scenario.webLinks?.join(", ") || "none"}`}` : ""}${result.reading ? ` | answers read ${"failed" in result.reading ? `failed: ${result.reading.failed}` : describeSurveyReading(result.reading)}` : ""}`;
    console.log(`${result.passed ? "PASS" : "FAIL"} ${result.scenario.name.padEnd(17)} ${greeting} | ${outcome} | hand-overs: ${result.handOvers.join(", ") || "none"} | checks: ${result.checks.map((done) => (done ? "done" : "continue")).join(", ") || "none"} | goodbyes: ${result.goodbyes} | receptionist: ${result.replies.map((line) => `"${line}"`).join(" / ")}`);
  }
}));

console.log("");
console.log(`On ${liveModel}:`);
for (const scenario of scenarios) {
  const rows = results.filter((row) => row.scenario === scenario);
  console.log(`${scenario.name.padEnd(17)} expect ${scenario.expect.padEnd(9)} passed ${rows.filter((row) => row.passed).length}/${rows.length}, greeted ${rows.filter((row) => row.greetedAfterMs !== undefined).length}/${rows.length}, one goodbye ${rows.filter((row) => row.goodbyes === 1).length}/${rows.length}${rows.some((row) => row.reading) ? `, answers read right ${rows.filter((row) => row.reading && !("failed" in row.reading) && row.reading.differences.length === 0).length}/${rows.filter((row) => row.reading).length}` : ""}`);
}
process.exit(results.every((row) => row.passed) ? 0 : 1);
