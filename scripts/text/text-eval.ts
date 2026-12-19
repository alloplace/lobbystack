// Plays scripted customers who text the demo clinic, and reports what came of
// each conversation. Every text runs the production reply writer
// (writeTextReply, which the worker's sms.answer job runs) on the text model,
// with the conversation so far, so it tests the code that answers texts: the
// receptionist's text rules, its tools and the reply cleaner. A stand-in
// scheduler books the services a scenario links to Calendly or Cal.com; the
// other tools that need the database fail, as they would with the database
// down, and log a warning on stderr. See docs/features/sms-replies-testing.md.
//
// OPENAI_API_KEY=... pnpm text:eval [--scenario <name>]... [--runs <n>] [--concurrency <n>]

import { parseArgs } from "node:util";

import { createTextReplyWriter, type TextReplyOutcome, type TextTurn } from "@lobbystack/agent-core";
import { demoSnapshot } from "@lobbystack/shared";

import { localDateTime, standInScheduler } from "./scheduler";
import { evalDay, fillDay, findTextScenarios, judgeRun, type TextRun, type TextRunTurn, type TextScenario } from "./scenarios";

// The number the scripted customers text from: a Canadian phone, as the receptionist answers only those.
const TEXTER_PHONE = "+14165550134";

const { values } = parseArgs({
  options: {
    scenario: { type: "string", multiple: true, default: [] },
    runs: { type: "string", default: "3" },
    concurrency: { type: "string", default: "4" },
  },
});
const writer = createTextReplyWriter(process.env);
if (!writer) throw new Error("No text model: set OPENAI_API_KEY or the AI_CHAT_* variables.");
const scenarios = findTextScenarios(values.scenario);
const snapshot = demoSnapshot;
const day = evalDay(new Date(), snapshot.timezone);

type RunResult = TextRun & { scenario: TextScenario; problems: string[]; latencyMs: number[] };

/** Texts the scenario's lines one at a time, as the reply job answers each text, until the conversation is the team's or the customer's last text is answered. */
async function run(scenario: TextScenario): Promise<RunResult> {
  const scheduler = scenario.booking ? standInScheduler(snapshot, scenario.booking.provider) : undefined;
  const history: TextTurn[] = [];
  const turns: TextRunTurn[] = [];
  const latencyMs: number[] = [];
  let error: string | undefined;
  try {
    for (const line of scenario.texts) {
      if (line.unlessBooked && scheduler?.bookings.length) continue;
      const language = line.language ?? scenario.language;
      history.push({ role: "user", content: fillDay(line.text, day, language) });
      const before = scheduler?.bookings.length ?? 0;
      const writing = await writer!.write({
        context: { domain: { db: {} as never }, snapshot, callerPhone: TEXTER_PHONE, ...(scheduler ? { booking: scheduler.hooks } : {}) },
        history: [...history],
        firstReply: !history.some((turn) => turn.role === "assistant"),
        hasMedia: line.media === true,
      });
      const outcome: TextReplyOutcome = writing.outcome;
      turns.push({ text: history.at(-1)!.content, language, outcome, tools: writing.toolNames, booked: (scheduler?.bookings.length ?? 0) > before });
      latencyMs.push(writing.usage.latencyMs);
      if (outcome.kind === "reply" && outcome.sms.text) history.push({ role: "assistant", content: outcome.sms.text });
      // The customer opted out, the team has the conversation, or nothing was sent: the receptionist answers nothing more.
      if (outcome.kind !== "reply" || outcome.passToTeam || !outcome.sms.text) break;
    }
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }
  const conversation: TextRun = { turns, bookings: scheduler?.bookings ?? [], ...(error ? { error } : {}) };
  return { ...conversation, scenario, problems: judgeRun(scenario, conversation, day, snapshot.timezone), latencyMs };
}

/** One line for what came of a text. */
function describeOutcome(outcome: TextReplyOutcome): string {
  if (outcome.kind === "failed") return `(no reply: ${outcome.reason})`;
  if (outcome.kind === "opt_out") return `(opted out; the confirmation goes in ${outcome.language})`;
  const notes = [outcome.sms.labeled ? "AI label added" : "", outcome.sms.cut ? "cut to fit" : "", outcome.sms.removedAddresses ? `${outcome.sms.removedAddresses} address${outcome.sms.removedAddresses === 1 ? "" : "es"} taken out` : "", outcome.passToTeam ? `passed to the team${outcome.passToTeam.reason ? `: ${outcome.passToTeam.reason}` : ""}` : ""].filter(Boolean);
  return `${outcome.sms.text || "(no text)"}${notes.length ? ` [${notes.join("; ")}]` : ""}`;
}

console.log(`The receptionist answers on ${writer.modelId.provider} ${writer.modelId.model}. The booking scenarios ask for ${day.en}.`);
const jobs = Array.from({ length: Number(values.runs) }, () => scenarios).flat();
const results: RunResult[] = [];
let next = 0;
await Promise.all(Array.from({ length: Math.min(Number(values.concurrency), jobs.length) }, async () => {
  while (next < jobs.length) {
    const result = await run(jobs[next++]!);
    results.push(result);
    const booked = result.bookings.map((booking) => {
      const at = localDateTime(booking.startsAt, snapshot.timezone);
      return `booked ${booking.serviceName} on ${at.date} at ${at.time} for ${booking.contactEmail}`;
    }).join(", ");
    const lines = [
      `${result.problems.length ? "FAIL" : "PASS"} ${result.scenario.name.padEnd(12)} ${result.turns.length} text${result.turns.length === 1 ? "" : "s"}${booked ? ` | ${booked}` : ""} | tools: ${result.turns.map((turn) => turn.tools.join(", ") || "none").join(" / ")}${result.problems.length ? ` | ${result.problems.join("; ")}` : ""}`,
      ...result.turns.flatMap((turn) => [`    Customer: ${turn.text}`, `    Receptionist: ${describeOutcome(turn.outcome)}`]),
    ];
    console.log(lines.join("\n"));
  }
}));

const replies = results.flatMap((result) => result.turns.flatMap((turn) => (turn.outcome.kind === "reply" && turn.outcome.sms.text ? [turn.outcome.sms] : [])));
const latencies = results.flatMap((result) => result.latencyMs);
console.log("");
console.log(`On ${writer.modelId.provider} ${writer.modelId.model}:`);
for (const scenario of scenarios) {
  const rows = results.filter((row) => row.scenario === scenario);
  console.log(`${scenario.name.padEnd(12)} expect ${scenario.expect.padEnd(7)} passed ${rows.filter((row) => !row.problems.length).length}/${rows.length}  ${scenario.about}`);
}
console.log(`${replies.length} replies: the AI label added to ${replies.filter((sms) => sms.labeled).length}, ${replies.filter((sms) => sms.cut).length} cut to fit 4 segments, ${replies.reduce((sum, sms) => sum + sms.removedAddresses, 0)} made-up web addresses taken out; ${latencies.length ? (latencies.reduce((sum, ms) => sum + ms, 0) / latencies.length / 1000).toFixed(1) : "0.0"} s a text on average.`);
process.exit(results.every((row) => !row.problems.length) ? 0 : 1);
