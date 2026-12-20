// Plays scripted customers who text the demo clinic, and reports what came of
// each conversation. Every text runs the production reply writer
// (writeTextReply, which the worker's sms.answer job runs) on the text model,
// with the conversation so far and the customer's answer on file about texts
// about their appointments, so it tests the code that answers texts: the
// receptionist's text rules, its tools and the reply cleaner. A stand-in
// scheduler books the services a scenario links to Calendly, Cal.com or the
// clinic's own calendar, and a stand-in records the info packages a
// scenario's receptionist texts the link of or emails; the other tools that
// need the database fail, as they would with the database down, and log a
// warning on stderr. A listing scenario answers as a listing's receptionist,
// told about the code the texts since the last reply hold, as the reply job
// tells it. A picture scenario sends the receptionist its picture with the
// text, as the reply job does where the worker's AI_TEXT_REPLIES_PICTURES is
// on, so its model has to read pictures. See
// docs/features/sms-replies-testing.md.
//
// OPENAI_API_KEY=... pnpm text:eval [--scenario <name>]... [--runs <n>] [--concurrency <n>]

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { createTextReplyWriter, type TextReplyOutcome, type TextReplyWritingInput, type TextTurn } from "@lobbystack/agent-core";
import type { SmsConsentOnFile } from "@lobbystack/domain";
import { demoSnapshot, maskEmailAddress, withoutTextPackageLinks } from "@lobbystack/shared";

import { localDateTime, standInScheduler } from "./scheduler";
import { customerTextContent, evalDay, evalDownloadPage, evalPackageLinkToken, fillDay, findTextScenarios, judgeRun, scenarioTextCode, textScenarioView, type TextRun, type TextRunTurn, type TextScenario } from "./scenarios";

// The number the scripted customers text from: a Canadian phone, as the receptionist answers only those.
const TEXTER_PHONE = "+14165550134";
// The conversation a package scenario's links are shared in: the stand-in saves nothing, but a text shares links only in a saved conversation.
const EVAL_CONVERSATION_ID = "00000000-0000-4000-8000-00000000e001";
const LINK_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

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
// The receptionist offers packages only where the app does, as the voice eval switches it on for its package scenarios.
if (scenarios.some((scenario) => scenario.packages)) process.env.PACKAGES_ENABLED = "true";
const snapshot = demoSnapshot;
const day = evalDay(new Date(), snapshot.timezone);

type RunResult = TextRun & { scenario: TextScenario; problems: string[]; latencyMs: number[] };

/** Records the packages a scenario's receptionist texts the link of or emails, in place of the database, answering as the domain does. */
function standInPackages(scenario: TextScenario): { hooks: Required<NonNullable<TextReplyWritingInput["infoPackages"]>>; links: string[]; sends: string[] } {
  const links: string[] = [];
  const sends: string[] = [];
  const packageName = (packageId: string) => scenario.packages?.find((entry) => entry.id === packageId)?.name ?? "Unknown package";
  return {
    links,
    sends,
    hooks: {
      send: async (request) => {
        sends.push(request.email.toLowerCase());
        return { status: "queued", deliveryId: "eval", packageName: packageName(request.packageId), to: maskEmailAddress(request.email) };
      },
      share: async (request) => {
        const name = packageName(request.packageId);
        const again = links.includes(name);
        if (!again) links.push(name);
        return { status: "shared", deliveryId: "eval", packageName: name, token: evalPackageLinkToken(links.indexOf(name) + 1), expiresAt: new Date(Date.now() + LINK_DAYS_MS), again };
      },
    },
  };
}

/** Texts the scenario's lines one at a time, as the reply job answers each text, until the conversation is the team's or the customer's last text is answered. */
async function run(scenario: TextScenario): Promise<RunResult> {
  const scheduler = scenario.booking ? standInScheduler(snapshot, scenario.booking.provider) : undefined;
  const packages = scenario.packages ? standInPackages(scenario) : undefined;
  const view = textScenarioView(snapshot, scenario);
  const history: TextTurn[] = [];
  // The texts since the last reply, newest first, which the reply job reads a code from.
  let unanswered: string[] = [];
  const turns: TextRunTurn[] = [];
  const latencyMs: number[] = [];
  // The answer on file, as the reply job reads it for each text: an answer saved with a reply is on file for the next.
  let textConsent: SmsConsentOnFile = scenario.textConsent ?? "not_asked";
  let error: string | undefined;
  try {
    for (const line of scenario.texts) {
      if (line.unlessBooked && scheduler?.bookings.length) continue;
      if (line.unlessSent && packages?.sends.length) continue;
      const language = line.language ?? scenario.language;
      const words = fillDay(line.text, day, language);
      history.push({ role: "user", content: customerTextContent(line, words) });
      // The reply job reads a code from the texts' words, never their marks.
      unanswered = [words, ...unanswered];
      const textCode = scenarioTextCode(scenario, unanswered);
      const before = scheduler?.bookings.length ?? 0;
      const sentBefore = packages?.sends.length ?? 0;
      const writing = await writer!.write({
        context: { domain: { db: {} as never }, snapshot: view, callerPhone: TEXTER_PHONE, ...(packages ? { conversationId: EVAL_CONVERSATION_ID } : {}), ...(scheduler ? { booking: scheduler.hooks } : {}) },
        history: [...history],
        firstReply: !history.some((turn) => turn.role === "assistant"),
        hasMedia: line.media === true,
        // Each picture is answered as it comes, so those since the last reply are this text's.
        ...(line.picture ? { pictures: [{ data: readFileSync(new URL(`./pictures/${line.picture}`, import.meta.url)), mediaType: "image/png" }] } : {}),
        ...(packages ? { infoPackages: packages.hooks, packageLinkUrl: evalDownloadPage } : {}),
        ...(textCode ? { textCode } : {}),
        textConsent,
      });
      const outcome: TextReplyOutcome = writing.outcome;
      turns.push({ text: history.at(-1)!.content, language, outcome, tools: writing.toolNames, booked: (scheduler?.bookings.length ?? 0) > before, emailed: (packages?.sends.length ?? 0) > sentBefore, ...(line.answersTexts ? { answersTexts: true as const } : {}) });
      latencyMs.push(writing.usage.latencyMs);
      // The conversation so far as the reply job reads it: a texted link is a note, never the link (textReplyHistory).
      if (outcome.kind === "reply" && outcome.sms.text) {
        history.push({ role: "assistant", content: withoutTextPackageLinks(outcome.sms.text) });
        unanswered = [];
      }
      // Saved only with a reply that goes, as saveTextReply saves it.
      if (outcome.kind === "reply" && outcome.sms.text && outcome.textPreference) textConsent = outcome.textPreference === "agreed" ? "subscribed" : "declined";
      // The customer opted out, the team has the conversation, or nothing was sent: the receptionist answers nothing more.
      if (outcome.kind !== "reply" || outcome.passToTeam || !outcome.sms.text) break;
    }
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }
  const conversation: TextRun = { turns, bookings: scheduler?.bookings ?? [], ...(packages ? { links: packages.links, sends: packages.sends } : {}), ...(error ? { error } : {}) };
  return { ...conversation, scenario, problems: judgeRun(scenario, conversation, day, snapshot.timezone), latencyMs };
}

/** One line for what came of a text. */
function describeOutcome(outcome: TextReplyOutcome): string {
  if (outcome.kind === "failed") return `(no reply: ${outcome.reason})`;
  if (outcome.kind === "opt_out") return `(opted out; the confirmation goes in ${outcome.language})`;
  const notes = [
    outcome.sms.labeled ? "AI label added" : "",
    outcome.sms.links ? `${outcome.sms.links} package link${outcome.sms.links === 1 ? "" : "s"}` : "",
    outcome.sms.cut ? "cut to fit" : "",
    outcome.sms.removedAddresses ? `${outcome.sms.removedAddresses} address${outcome.sms.removedAddresses === 1 ? "" : "es"} taken out` : "",
    outcome.textPreference ? `saved: ${outcome.textPreference === "agreed" ? "texts about appointments" : "no texts about appointments"}` : "",
    outcome.passToTeam ? `passed to the team${outcome.passToTeam.reason ? `: ${outcome.passToTeam.reason}` : ""}` : "",
  ].filter(Boolean);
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
    const booked = [
      ...result.bookings.map((booking) => {
        const at = localDateTime(booking.startsAt, snapshot.timezone);
        return `booked ${booking.serviceName} on ${at.date} at ${at.time}${booking.contactEmail ? ` for ${booking.contactEmail}` : ""}`;
      }),
      ...(result.links?.length ? [`texted the link of ${result.links.join(", ")}`] : []),
      ...(result.sends?.length ? [`emailed ${result.sends.join(", ")}`] : []),
    ].join(", ");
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
const answers = results.flatMap((result) => result.turns.flatMap((turn) => (turn.outcome.kind === "reply" && turn.outcome.textPreference ? [turn.outcome.textPreference] : [])));
console.log(`${replies.length} replies: the AI label added to ${replies.filter((sms) => sms.labeled).length}, ${replies.reduce((sum, sms) => sum + sms.links, 0)} package links texted, ${replies.filter((sms) => sms.cut).length} cut to fit 4 segments, ${replies.reduce((sum, sms) => sum + sms.removedAddresses, 0)} made-up web addresses taken out, ${answers.length} answer${answers.length === 1 ? "" : "s"} about texts saved; ${latencies.length ? (latencies.reduce((sum, ms) => sum + ms, 0) / latencies.length / 1000).toFixed(1) : "0.0"} s a text on average.`);
process.exit(results.every((row) => !row.problems.length) ? 0 : 1);
