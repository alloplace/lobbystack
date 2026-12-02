import { STARTER_UPGRADE_MAX_LIMIT } from "@lobbystack/shared";

import type { Client } from "./client";
import { stringValue, type Command } from "./command";
import { ApiError, CliError } from "./errors";
import type { Manifest } from "./manifest";
import type { Row, WaitSpec } from "./operations";
import { formatFields, formatTable, print } from "./output";

// lobbystack starter and the manifest's starter: key: industry starter
// knowledge (docs/features/starter-knowledge.md). The worker adds it after the
// call answers, so apply --wait follows GET /starter-knowledge until it's done.

const list = (value: unknown): Row[] => (Array.isArray(value) ? value as Row[] : []);
const loadOf = (data: Row): Row | null => (data.load && typeof data.load === "object" ? data.load as Row : null);
const text = (value: unknown) => String(value ?? "");
const column = (key: string, label: string) => ({ key, label });

/** "key: reason" for each item a load couldn't add. */
const failedItems = (load: Row) => list(load.failed).map((item) => `${text(item.key)} (${text(item.reason)})`).join(", ");

export const starterWait: WaitSpec = {
  operation: "getStarterKnowledge",
  done: (data) => !["queued", "loading"].includes(text(loadOf(data)?.status)),
  failed: (data) => {
    const load = loadOf(data);
    if (!load) return "The starter knowledge was removed before it was all added.";
    if (load.status === "failed") {
      // A load fails when the worker gives up partway: what it added before stays.
      const why = text(load.error) || (failedItems(load) ? `Couldn't add: ${failedItems(load)}.` : "");
      return `Adding it stopped before the end.${why ? ` ${why}` : ""} What was added stays: run the same command again to add the rest.`;
    }
    if (load.status === "partial") return `Some items couldn't be added: ${failedItems(load)}. Run the same command again to try them again.`;
    return undefined;
  },
};

const statusText: Record<string, string> = {
  queued: "queued: the worker adds it within a minute or two",
  loading: "being added",
  loaded: "in place",
  partial: "partly in place: some items couldn't be added",
  failed: "stopped before it was all added",
};

/** A business's starter knowledge, for people: what it is, how it went, and each item. */
export function starterStatus(data: Row): string {
  const load = loadOf(data);
  if (!load) return data.industry ? `The industry is ${text(data.industry)}, without starter knowledge. Add it with lobbystack starter apply ${text(data.industry)}.` : "No industry is picked yet. lobbystack starter industries lists them.";
  const newer = typeof load.latest_version === "number" && load.latest_version > Number(load.version) ? `, and version ${load.latest_version} is out` : "";
  const sections = [formatFields([
    ["Industry", load.industry],
    ["Version", `${text(load.version)}${newer}`],
    ["Language", load.language],
    ["Status", statusText[text(load.status)] ?? load.status],
    ["Added from", load.origin],
    ["Reviewed", load.reviewed_at ?? "not yet"],
    ...(load.error ? [["Why", load.error] as const] : []),
  ])];
  if (list(load.failed).length) sections.push(`Couldn't add:\n${formatTable(list(load.failed), [column("key", "Item"), column("reason", "Reason")])}`);
  if (list(load.skipped).length) sections.push(`Left out, as the business already has one like it:\n${formatTable(list(load.skipped), [column("key", "Item"), column("reason", "Reason")])}`);
  if (list(load.owner_kept).length) sections.push(`Left as someone changed them: ${list(load.owner_kept).join(", ")}`);
  sections.push(formatTable(list(load.items), [column("kind", "Kind"), column("title", "Title"), column("changed", "Changed"), column("id", "Id")]));
  return sections.join("\n\n");
}

export function starterRemoved(data: Row): string {
  const kept = list(data.owner_kept);
  return `Deleted ${text(data.deleted)} starter items nobody had changed.${kept.length ? ` These stay as the business's own, since someone changed them: ${kept.join(", ")}.` : ""}`;
}

function upgradeText(data: Row): string {
  const businesses = list(data.businesses);
  if (!businesses.length) return `Every business with ${text(data.industry)} starter knowledge is on version ${text(data.version)}, in its calls' language. Nothing to do.`;
  const rows = businesses.map((business) => {
    const changes = (business.changes ?? {}) as Row;
    return {
      ...business,
      from: `${text(business.from_version)} ${text(business.from_language)}`,
      to: `${text(data.version)} ${text(business.to_language)}`,
      status: business.reason ? `${text(business.status)}: ${text(business.reason)}` : business.status,
      changes: `${text(changes.add)} added, ${text(changes.update)} rewritten, ${text(changes.remove)} deleted, ${text(changes.owner_keeps)} kept`,
    };
  });
  const sections = [formatTable(rows, [column("name", "Business"), column("from", "From"), column("to", "To"), column("status", "Status"), column("changes", "Changes"), column("available_at", "Starts")])];
  const kept = businesses.filter((business) => list(business.owner_kept).length);
  if (kept.length) sections.push(`Left as someone changed them:\n${kept.map((business) => `- ${text(business.name)}: ${list(business.owner_kept).join(", ")}`).join("\n")}`);
  const counted = (status: string) => businesses.filter((business) => business.status === status).length;
  sections.push(data.dry_run
    ? `Nothing was changed. Without --plan, ${counted("would_queue")} of these would be queued.${data.has_more ? " More businesses wait beyond --limit." : ""}`
    : `Queued ${counted("queued")}. The worker starts them at the times shown.${data.has_more ? " More businesses wait: run it again for the next ones." : ""}`);
  return sections.join("\n\n");
}

function wholeNumber(raw: string | undefined, flag: string, max: number): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw.trim()) || Number(raw) < 1 || Number(raw) > max) throw new CliError(`--${flag} takes a whole number from 1 to ${max}.`);
  return Number(raw);
}

export const starterUpgrade = (path: string): Command => {
  const usage = `lobbystack ${path} --industry <key> [--plan] [--limit <number>] [--per-hour <number>]`;
  return {
    summary: "With an operator key: move the businesses whose starter knowledge for an industry is on an older version, or in another language than their calls, to the current one. What someone changed stays as it is.",
    usage,
    options: {
      industry: { type: "string", placeholder: "<key>", description: "Required. The industry, as lobbystack starter industries lists them." },
      plan: { type: "boolean", description: "Show what each business would get, and change nothing." },
      limit: { type: "string", placeholder: "<number>", description: `How many businesses this run takes, oldest first: 1 to ${STARTER_UPGRADE_MAX_LIMIT}, 100 when left out.` },
      "per-hour": { type: "string", placeholder: "<number>", description: "How many of them the worker starts an hour, spread evenly: 1 to 1000, 60 when left out." },
    },
    operations: ["upgradeStarterKnowledge"],
    async run({ output, values, positionals, connect }) {
      const industry = stringValue(values, "industry")?.trim();
      if (positionals.length || !industry) throw new CliError(`${industry ? "Too many arguments." : "Name the industry with --industry."}\nUsage: ${usage}`);
      const limit = wholeNumber(stringValue(values, "limit"), "limit", STARTER_UPGRADE_MAX_LIMIT);
      const perHour = wholeNumber(stringValue(values, "per-hour"), "per-hour", 1000);
      const { client } = await connect();
      const data = (await client.call("upgradeStarterKnowledge", { body: { industry, dry_run: values.plan === true, ...(limit ? { limit } : {}), ...(perHour ? { per_hour: perHour } : {}) } })).data as Row;
      print(output, data, () => upgradeText(data));
    },
  };
};

/** What onboard's starter step uses of its run. */
export type StarterRun = {
  manifest: Manifest;
  plan: boolean;
  client: Client;
  notes: string[];
  failed: string[];
  log(change: { step: string; action: string; detail: string }): void;
};

function starterFailed(run: StarterRun, reason: string): void {
  if (!run.failed.includes(reason)) run.failed.push(reason);
  run.log({ step: "starter", action: "failed", detail: reason });
}

/**
 * The manifest's starter: { industry }. A business without starter knowledge,
 * or with another industry's, gets this one's, and a failed or partial one is
 * tried again. One on an older version stays as it is, with a note: an
 * operator's lobbystack starter upgrade moves it, or lobbystack starter apply.
 */
export async function syncStarter(run: StarterRun): Promise<void> {
  const wanted = run.manifest.starter;
  if (!wanted) return;
  let load: Row | null;
  try {
    load = loadOf((await run.client.call("getStarterKnowledge")).data as Row);
  } catch (error) {
    // A deployment without it: the rest of the manifest still applies.
    if (error instanceof ApiError && error.code === "forbidden") return starterFailed(run, error.message);
    throw error;
  }
  const same = load?.industry === wanted.industry;
  if (load && same && load.status !== "failed" && load.status !== "partial") {
    if (typeof load.latest_version === "number" && load.latest_version > Number(load.version)) run.notes.push(`Starter knowledge for ${wanted.industry} is on version ${text(load.version)}, and version ${load.latest_version} is out. lobbystack starter apply ${wanted.industry} moves this business to it.`);
    return run.log({ step: "starter", action: "unchanged", detail: wanted.industry });
  }
  const detail = load && !same ? `${text(load.industry)} to ${wanted.industry}` : wanted.industry;
  const [action, done] = same ? ["retry", "retried"] : load ? ["change", "changed"] : ["add", "added"];
  if (run.plan) return run.log({ step: "starter", action: `would ${action}`, detail });
  try {
    await run.client.call("applyStarterKnowledge", { body: { industry: wanted.industry } });
  } catch (error) {
    if (error instanceof ApiError && error.status === 400) return starterFailed(run, `${wanted.industry}: ${error.message}`);
    throw error;
  }
  run.log({ step: "starter", action: done, detail });
}
