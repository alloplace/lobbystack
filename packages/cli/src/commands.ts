import { CONTACT_PASSCODE_DEFAULT_LENGTH, CONTACT_PASSCODE_MAX_LENGTH, CONTACT_PASSCODE_MIN_LENGTH, CONTACT_PASSCODES_MAX_PER_REQUEST, apiKnowledgeSearchSchema, apiOperations, billingProviderNames, formatPublicProfileAddress, isUuid, locationAddress, type ApiPublicProfileUpdate, type BillingProvider } from "@lobbystack/shared";

import { createClient } from "./client";
import { stringValue, type Command, type Group } from "./command";
import { readConfig, resolveConnection, writeConfig } from "./config";
import { CliError, errorJson, exitCodes } from "./errors";
import { defaultSleep, operationCommand, showRecord, waitUntilDone, type Column, type OperationSpec, type Row } from "./operations";
import { formatFields, formatTable, print } from "./output";
import { hoursGet, hoursSet, receptionistHoursGet, receptionistHoursRemove, receptionistHoursSet } from "./hoursCommands";
import { LOG_DIR_VARIABLE, logFolder, saveLog } from "./searchLog";
import { starterRemoved, starterStatus, starterUpgrade, starterWait } from "./starter";
import { readUploadFile, uploadKnowledgeFile } from "./upload";
import { userAgent, version } from "./version";
import { checkoutWait, claimWait, packCheckoutWait, sourceWait, subscriptionChangeWait, topUpCheckoutWait } from "./waits";

/** What a paid pack checkout came to: the business has the pack, unless a plan started first or the payment went back. */
function packPaidSentence(packStatus: unknown): string {
  if (packStatus === "replaced") return "The pack is paid, but a plan the business bought started first, so the pack ended at once. The operator refunds its payment.";
  if (packStatus === "refunded") return "The pack's payment was refunded or charged back before it arrived, so the business doesn't have the pack.";
  return "The pack is paid, and the business has it.";
}

function topUpPaidSentence(topUpStatus: unknown): string {
  if (topUpStatus === "refunded") return "The top-up's payment was refunded or charged back before it arrived, so the business doesn't have the top-up.";
  return "The top-up is paid, and the business has it.";
}

// The command groups. Most commands are specs for operationCommand; the few
// that need more than one call, or a file, are written out below.

type Entry = OperationSpec | ((path: string) => Command);

function group(name: string, summary: string, entries: Record<string, Entry>): [string, Group] {
  const commands = Object.fromEntries(Object.entries(entries).map(([command, entry]) => {
    const path = `${name} ${command}`;
    return [command, typeof entry === "function" ? entry(path) : operationCommand(path, entry)];
  }));
  return [name, { summary, commands }];
}

const columns = (...keys: string[]): Column[] => keys.map((key) => ({ key, label: key.replace(/_/g, " ").replace(/^./, (first) => first.toUpperCase()) }));

const businessUse = (path: string): Command => ({
  summary: "Make a business the one this profile's commands act on.",
  usage: `lobbystack ${path} <business_id> [--profile <name>]`,
  operations: ["getBusiness"],
  async run({ io, output, values, positionals, configPath }) {
    const [id, ...extra] = positionals;
    if (!id || extra.length) throw new CliError(`Usage: lobbystack ${path} <business_id> [--profile <name>]`);
    if (!isUuid(id)) throw new CliError("<business_id> must be a business id, a UUID such as 5d0bd9a4-7e1c-4a51-9a50-8e1b2c3d4e5f.");
    const connection = resolveConnection(await readConfig(configPath), io.env, { profile: stringValue(values, "profile"), business: id });
    const profile = connection.profile;
    if (profile === null) throw new CliError("LOBBYSTACK_URL and LOBBYSTACK_API_KEY are in use, so there's no profile to save the business in. Set LOBBYSTACK_BUSINESS instead.");
    // Checks the key can act on it before saving it.
    const business = (await createClient({ url: connection.url, key: connection.key, business: id, userAgent, ...(io.fetch ? { fetch: io.fetch } : {}) }).call("getBusiness")).data;
    // Read again: another command may have changed the file during the call.
    const config = await readConfig(configPath);
    const saved = config.profiles[profile];
    if (!saved || saved.url !== connection.url || saved.key !== connection.key) throw new CliError(`The ${profile} profile changed while this ran. Run the command again.`);
    config.profiles[profile] = { ...saved, business: id };
    await writeConfig(configPath, config);
    print(output, business, () => `The ${profile} profile now acts on ${business.name} (${id}).`);
  },
});

const knowledgeUpload = (path: string): Command => {
  const usage = `lobbystack ${path} <file> [--title <title>] [--tags <tag,tag>] [--audience chosen --receptionist-ids <id,id>] [--wait]`;
  return {
    summary: "Upload a document the receptionist can answer from: PDF, Word, text, Markdown or an image, up to 25 MB.",
    usage,
    options: {
      title: { type: "string", placeholder: "<title>", description: "Defaults to the file's name." },
      tags: { type: "string", multiple: true, placeholder: "<tag>", description: "Repeat the flag or separate with commas." },
      audience: { type: "string", placeholder: "<everyone|chosen>", description: "Who may use it: everyone, the default, or the receptionists in --receptionist-ids." },
      "receptionist-ids": { type: "string", multiple: true, placeholder: "<id>", description: "With --audience chosen. Repeat the flag or separate with commas." },
      wait: { type: "boolean", description: "Wait until it's read, checking every few seconds. A failure exits with 1." },
    },
    operations: ["createKnowledgeUpload", "completeKnowledgeUpload", "getKnowledgeSource"],
    async run(context) {
      const { io, output, values, positionals } = context;
      const [path, ...extra] = positionals;
      if (!path || extra.length) throw new CliError(`Usage: ${usage}`);
      const file = await readUploadFile(path);
      const { client, connection } = await context.connect();
      const tags = values.tags === undefined ? undefined : (Array.isArray(values.tags) ? values.tags : [String(values.tags)]).flatMap((tag) => tag.split(",")).map((tag) => tag.trim()).filter(Boolean);
      const receptionistIds = values["receptionist-ids"] === undefined ? undefined : (Array.isArray(values["receptionist-ids"]) ? values["receptionist-ids"] : [String(values["receptionist-ids"])]).flatMap((id) => id.split(",")).map((id) => id.trim()).filter(Boolean);
      let source = await uploadKnowledgeFile(client, { baseUrl: connection.url, fetch: io.fetch ?? fetch, file, title: typeof values.title === "string" ? values.title : undefined, tags, audience: typeof values.audience === "string" ? values.audience : undefined, receptionistIds });
      if (values.wait === true) source = await waitUntilDone(client, sourceWait, source, io.sleep ?? defaultSleep);
      print(output, source, () => showRecord(source));
      const failure = values.wait === true ? sourceWait.failed(source) : undefined;
      if (failure) throw new CliError(failure, exitCodes.failed);
    },
  };
};

function generatedPinsText(path: string, given: readonly Row[], remaining: number): string {
  const pins = given.length ? `${formatTable(given, columns("id", "name", "phone", "new_passcode"))}\n\nThese PINs aren't shown again, so give each customer theirs.` : "No contact got a new PIN.";
  const rest = remaining === 0 ? "Every contact with a phone number has a PIN." : `${remaining === 1 ? "1 contact with a phone number still has" : `${remaining} contacts with a phone number still have`} no PIN. To give them one, run lobbystack ${path} --all.`;
  return `${pins}\n\n${rest}`;
}

const contactsGeneratePins = (path: string): Command => {
  const usage = `lobbystack ${path} [<contact_id>...] [--length <digits>] [--all]`;
  return {
    summary: "Give contacts a random keypad PIN, and show each PIN this once.",
    usage,
    arguments: [{ name: "contact_id...", description: `Contacts to give a new PIN, replacing any PIN they have. Leave them out for contacts that have a phone number and no PIN, ${CONTACT_PASSCODES_MAX_PER_REQUEST} at a time.` }],
    options: {
      length: { type: "string", placeholder: "<digits>", description: `Digits in each PIN, ${CONTACT_PASSCODE_MIN_LENGTH} to ${CONTACT_PASSCODE_MAX_LENGTH}. Defaults to ${CONTACT_PASSCODE_DEFAULT_LENGTH}.` },
      all: { type: "boolean", description: "Keep going until every contact with a phone number has a PIN." },
    },
    notes: "Only a hash of each PIN is kept, so this is the only time the PINs are shown. Keep the output safe until every customer has theirs.",
    operations: ["generateContactPasscodes"],
    async run({ output, values, positionals, connect }) {
      const digits = stringValue(values, "length");
      const length = digits === undefined ? undefined : Number(digits);
      if (length !== undefined && (!/^\d+$/.test(digits!) || length < CONTACT_PASSCODE_MIN_LENGTH || length > CONTACT_PASSCODE_MAX_LENGTH)) throw new CliError(`--length takes ${CONTACT_PASSCODE_MIN_LENGTH} to ${CONTACT_PASSCODE_MAX_LENGTH}.`);
      if (values.all === true && positionals.length) throw new CliError(`--all gives a PIN to the contacts without one, so it takes no contact ids.\nUsage: ${usage}`);
      const body = { ...(positionals.length ? { contact_ids: positionals } : {}), ...(length !== undefined ? { length } : {}) };
      const { client } = await connect();
      const given: Row[] = [];
      let remaining = 0;
      const show = () => print(output, { contacts: given, remaining }, () => generatedPinsText(path, given, remaining));
      try {
        for (;;) {
          const batch = (await client.call("generateContactPasscodes", { body })).data;
          given.push(...batch.contacts);
          remaining = batch.remaining;
          // A request that gave no PIN stops the loop rather than repeating it.
          if (values.all !== true || remaining === 0 || !batch.contacts.length) break;
        }
      } catch (error) {
        // The PINs given so far exist nowhere else, so they're shown before the error.
        if (given.length) show();
        throw error;
      }
      show();
    },
  };
};

function teamTables(data: Row): string {
  const members = data.members as Row[];
  const invitations = data.invitations as Row[];
  return [`Members\n${formatTable(members, columns("id", "name", "email", "role", "joined_at"))}`, `Invitations\n${formatTable(invitations, columns("id", "email", "role", "status", "transfers_ownership", "expires_at"))}`].join("\n\n");
}

function onboardingTable(data: Row): string {
  const checklist = data.checklist as Row[];
  const missing = data.missing as string[];
  return `${formatTable(checklist.map((item) => ({ ...item, required: item.required ? "yes" : "" })), columns("id", "status", "required"))}\n\nStage: ${String(data.stage)}. ${data.complete ? "Onboarding is complete." : missing.length ? `Still needed to finish: ${missing.join(", ")}.` : "Ready to finish with lobbystack onboarding complete."}`;
}

/** "4900 cad monthly" as "49.00 CAD a month". */
function priceText(price: Row): string {
  return `${(Number(price.cents) / 100).toFixed(2)} ${String(price.currency).toUpperCase()} ${price.period === "annual" ? "a year" : "a month"}`;
}

/** The standard plans with their allowances and prices, and whether checkout can sell each price here; the receptionist's replies to texts only where the deployment answers texts. */
function planTable(data: Row): string {
  const currency = String(data.currency).toUpperCase();
  const amount = (cents: unknown) => cents === null || cents === undefined ? "custom" : (Number(cents) / 100).toFixed(2);
  const count = (value: unknown) => value === null || value === undefined ? "custom" : String(value);
  const plans = (data.plans as Row[]).map((plan) => {
    const included = plan.included as Row;
    const rates = plan.overage_rates as Row;
    const prices = plan.prices as Row[];
    return {
      slug: plan.slug,
      voice_minutes: included.voice_seconds === null ? "custom" : String(Math.floor(Number(included.voice_seconds) / 60)),
      alert_sms: count(included.alert_sms_segments),
      ai_replies: count(included.ai_sms_segments),
      transfers: count(included.outbound_call_attempts),
      numbers: count(included.business_numbers),
      receptionists: count(included.receptionists),
      overage_per_minute: plan.overage_billable && rates.voice_minute_cents !== null ? amount(rates.voice_minute_cents) : "",
      prices: plan.custom ? "custom" : prices.length ? prices.map((price) => `${amount(price.amount_cents)} ${price.interval === "annual" ? "a year" : "a month"}${price.checkout_available ? "" : " (not sold here)"}`).join(", ") : "free",
    };
  });
  const replies = data.text_replies_enabled === true ? ["ai_replies"] : [];
  return `${formatTable(plans, columns("slug", "voice_minutes", "alert_sms", ...replies, "transfers", "numbers", "receptionists", "overage_per_minute", "prices"))}\n\nPrices in ${currency}, ${data.source === "catalog" ? "from the billing catalog" : "built into the running code until a billing.json is applied"}.`;
}

/** The plan in force, then each prepaid pack with its minutes left and when it ends, then each top-up; no table for a business without packs or top-ups, or an older server. */
function billingStatus(data: Row): string {
  const { packs, top_ups: topUps, ...plan } = data;
  const held = (packs as Row[] | undefined) ?? [];
  const extra = (topUps as Row[] | undefined) ?? [];
  const minutes = (seconds: unknown) => Math.floor(Number(seconds) / 60);
  const tables = [showRecord(plan)];
  if (held.length) {
    const rows = held.map((pack) => ({ pack: pack.pack, status: pack.status, minutes_left: minutes(pack.seconds_left), of: minutes(pack.seconds_total), paid_at: pack.paid_at, ends_at: pack.ends_at ?? "never ends" }));
    tables.push(formatTable(rows, columns("pack", "status", "minutes_left", "of", "paid_at", "ends_at")));
  }
  if (extra.length) tables.push(`Top-ups\n${topUpTable(extra)}`);
  return tables.join("\n\n");
}

/** Each top-up: where it came from (its code, the top-up on sale it was bought as, or a grant), what it has left of what it gave, and when it starts and ends. */
function topUpTable(topUps: Row[]): string {
  const left = (topUp: Row, kind: string, per = 1) => {
    const gives = Number((topUp.gives as Row)[kind] ?? 0);
    const used = Number((topUp.used as Row)[kind] ?? 0);
    return gives > 0 ? `${Math.floor(Math.max(0, gives - used) / per)}/${Math.floor(gives / per)}` : "";
  };
  const rows = topUps.map((topUp) => ({ id: topUp.id, source: topUp.code ?? (topUp.top_up ? `bought ${String(topUp.top_up)}` : topUp.source), status: topUp.status, minutes: left(topUp, "voice_seconds", 60), texts: left(topUp, "alert_sms_segments"), transfers: left(topUp, "outbound_call_attempts"), chats: left(topUp, "chat_units"), starts_at: topUp.starts_at, ends_at: topUp.ends_at ?? "never ends", note: topUp.note }));
  return formatTable(rows, columns("id", "source", "status", "minutes", "texts", "transfers", "chats", "starts_at", "ends_at", "note"));
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const indent = (text: string) => text.split("\n").map((line) => (line ? `   ${line}` : line)).join("\n");

/**
 * One knowledge search, as the receptionist runs it: the passages it handed over in
 * full, the candidates it didn't keep and why, and what a call's voice model hears.
 * --json shows every stage.
 */
function knowledgeSearchText(data: Row): string {
  const evidence = data.evidence as Row[];
  const trace = data.trace as Row;
  const lexical = trace.lexical as Row;
  const semantic = trace.semantic as Row;
  const searched = data.mode === "hybrid" ? "keyword and semantic search" : "keyword search only";
  const lines = [data.outcome === "found" ? `Found ${plural(evidence.length, "passage")} in ${String(data.duration_ms)} ms, ${searched}.` : data.outcome === "empty" ? `Found nothing in ${String(data.duration_ms)} ms, ${searched}.` : `The search was unavailable after ${String(data.duration_ms)} ms.`];
  const terms = trace.terms as string[];
  lines.push(terms.length ? `Terms: ${terms.join(", ")}` : "No terms to look for, so the keyword search was skipped.");
  if (lexical.error) lines.push(`The keyword search failed: ${String(lexical.error)}.`);
  if (semantic.error) lines.push(`The semantic search failed: ${String(semantic.error)}.`);
  if (trace.revision_check === "failed") lines.push("The revision check failed, so the search kept nothing.");
  evidence.forEach((passage, index) => {
    const ranks = [passage.lexical_rank ? `keyword #${String(passage.lexical_rank)}` : "", passage.semantic_rank ? `semantic #${String(passage.semantic_rank)}` : ""].filter(Boolean).join(", ");
    lines.push("", `${index + 1}. ${String(passage.title)}, chunk ${String(passage.sequence)} (rank ${String(passage.rank)}: ${ranks}; ${String(passage.tokens)} tokens)`);
    if (passage.source_url) lines.push(`   ${String(passage.source_url)}`);
    lines.push(indent(String(passage.content)));
  });
  const dropped = (trace.candidates as Row[]).filter((candidate) => candidate.fate !== "evidence");
  if (dropped.length) {
    const rows = dropped.map((candidate) => ({ rank: candidate.rank, fate: candidate.fate, keyword: candidate.lexical_rank, semantic: candidate.semantic_rank, chunk: candidate.sequence, title: candidate.title }));
    lines.push("", `Not handed over: ${plural(dropped.length, "candidate")}`, formatTable(rows, columns("rank", "fate", "keyword", "semantic", "chunk", "title")));
  }
  const matches = (data.receptionist_result as Row).matches as Row[];
  const entries = matches.length - evidence.length;
  lines.push("", `The receptionist's model gets ${plural(matches.length, "match", "matches")}${entries > 0 ? `, ${plural(entries, "text entry or FAQ", "text entries or FAQs")} among them` : ""}.`);
  if (typeof data.call_answer === "string") lines.push("On a call, the voice model hears:", indent(data.call_answer));
  lines.push("", "--json shows every stage: each candidate's text and scores, and the result the model receives.");
  return lines.join("\n");
}

const knowledgeSearch = (path: string): Command => {
  const operation = apiOperations.searchKnowledge;
  const usage = `lobbystack ${path} <query> [--log-dir <folder>]`;
  return {
    summary: operation.summary,
    usage,
    arguments: [{ name: "query", description: apiKnowledgeSearchSchema.shape.query.description ?? "" }],
    options: {
      "log-dir": { type: "string", placeholder: "<folder>", description: `Also save the API's answer in this folder, one JSON file per search, named by when it was asked and what. Made when it's missing. Defaults to ${LOG_DIR_VARIABLE}; an empty value saves nothing.` },
    },
    notes: "A saved file holds when the search was asked, the CLI's version, the request without the API key, and the API's answer as it came, or the error it gave.",
    operations: ["searchKnowledge"],
    async run({ io, output, values, positionals, connect }) {
      const [query, ...extra] = positionals;
      if (!query?.trim() || extra.length) throw new CliError(`Usage: ${usage}`);
      const folder = await logFolder(stringValue(values, "log-dir"), io.env);
      const { client, connection } = await connect();
      const at = new Date();
      const asked = { requested_at: at.toISOString(), cli_version: version, request: { method: operation.method, url: `${connection.url}/api/v1${operation.path}`, business_id: connection.business ?? null, body: { query } } };
      const answer = await client.call("searchKnowledge", { body: { query } }).catch(async (error: unknown) => {
        // A failed search is saved too, so a run's folder shows every question it asked.
        if (folder && error instanceof CliError) {
          await saveLog(folder, query, at, { ...asked, error: errorJson(error) }).catch((failure: unknown) => {
            error.message = `${error.message}\n${failure instanceof Error ? failure.message : String(failure)}`;
          });
        }
        throw error;
      });
      const saved = folder ? await saveLog(folder, query, at, { ...asked, response: answer }) : undefined;
      print(output, answer.data, () => `${knowledgeSearchText(answer.data)}${saved ? `\n\nSaved to ${saved}` : ""}`);
    },
  };
};

const providerName = (id: unknown) => billingProviderNames[id as BillingProvider] ?? String(id);

/** Where a link run went: Polar's organization as before, or another provider's account. */
function linkTarget(run: Row): string {
  if (run.provider === undefined || run.provider === null || run.provider === "polar") return `Polar ${String(run.polar_env)} organization ${String(run.polar_org)}`;
  return `${providerName(run.provider)} ${String(run.provider_env)} account ${String(run.provider_account)}`;
}

/** The catalog's provider account and its latest link: Polar's lines as before, any other provider's from the provider block. */
function providerLine(data: Row): string {
  const polar = data.polar as Row | null | undefined;
  if (polar) {
    const link = polar.last_link as Row | null | undefined;
    return polar.org === null ? "\nPOLAR_ORGANIZATION_ID isn't set, so nothing links Polar's products yet." : link ? `\nLinked to Polar ${String(link.polar_env)} organization ${String(link.polar_org)} ${String(link.started_at)}.` : `\nPolar ${String(polar.env)} organization ${String(polar.org)}, not linked yet: run pnpm billing apply.`;
  }
  const provider = data.provider as Row | undefined;
  if (!provider) return "";
  const name = providerName(provider.id);
  const link = provider.last_link as Row | null;
  if (provider.account === null) return `\nThe deployment has no ${name} account set, so nothing links ${name}'s objects yet.`;
  return link ? `\nLinked to ${linkTarget(link)} ${String(link.started_at)}.` : `\n${name} ${String(provider.env)} account ${String(provider.account)}, not linked yet: run pnpm billing apply.`;
}

/** The prepaid packs with their minutes, length, live price and whether the provider's object is linked; nothing on a deployment without packs, or older than them. */
function packTable(data: Row): string {
  const packs = (data.packs as Row[] | undefined) ?? [];
  if (!packs.length) return "";
  const rows = packs.map((pack) => {
    const live = (pack.prices as Row[]).find((price) => price.retired_at === null);
    return {
      code: pack.code,
      status: pack.status,
      minutes: Math.round(Number(pack.voice_sec) / 60),
      days: pack.days ?? "never ends",
      price: live ? `${(Number(live.cents) / 100).toFixed(2)} ${String(live.currency).toUpperCase()} once` : "",
      linked: live ? ((live.provider_ref ?? null) === null ? "no" : "yes") : "",
    };
  });
  return `\n\n${formatTable(rows, columns("code", "status", "minutes", "days", "price", "linked"))}`;
}

/** Every plan the deployment holds with its live prices and how many the billing provider sells, its packs, whether the applied file is the deployed one, and the provider account it's linked to. */
function catalogTables(data: Row): string {
  const plans = (data.plans as Row[]).map((plan) => {
    const live = (plan.prices as Row[]).filter((price) => price.retired_at === null);
    // provider_ref, or polar_id from a deployment older than it.
    const linked = live.filter((price) => (price.provider_ref ?? price.polar_id ?? null) !== null).length;
    return { ...plan, prices: live.map(priceText).join(", "), provider: plan.sold && live.length ? `${linked} of ${live.length} linked` : "" };
  });
  const run = data.last_run as Row | null;
  if (!run) return `Nothing applied yet for ${String(data.brand)}. See what applying its file would change with lobbystack billing catalog-preview ${String(data.brand)} --billing-file @brands/${String(data.brand)}/billing.json.`;
  const matches = data.matches_code ? "the file the running code was built with" : data.code_hash ? "not the file the running code was built with: apply the deployed one" : "and the running code has no billing.json for this brand";
  return `${formatTable(plans, columns("code", "tier", "status", "access", "sold", "prices", "provider"))}${packTable(data)}\n\nApplied ${String(run.started_at)} from file ${String(data.hash).slice(0, 12)}, ${matches}.${providerLine(data)}`;
}

const changeTable = (changes: Row[]) => changes.length ? `${formatTable(changes.map((change) => ({ ...change, fields: Object.keys(change.fields as Row).join(", "), warns: [change.lowers_allowance ? "lowers an allowance" : "", change.raises_price ? "raises a price" : ""].filter(Boolean).join(", ") })), columns("action", "table", "key", "fields", "warns"))}\n\n` : "";
const changeCount = (changes: Row[]) => `${changes.length} ${changes.length === 1 ? "change" : "changes"}`;
const refusalLines = (blocked: Row[]) => blocked.map((refusal) => `  ${String(refusal.code)} (${String(refusal.path)}): ${String(refusal.message)}`).join("\n");

/**
 * The catalog commands' body without billing.json's accounts and display
 * sections: they hold the business limit and the plan screens' words, which
 * sell nothing and reach a deployment through its build, never the catalog,
 * so a deployment built before either section existed takes the file too.
 */
function withoutBuildSections(body: Row): Row {
  const file = body.billing_file;
  if (!file || typeof file !== "object" || Array.isArray(file) || !("display" in file || "accounts" in file)) return body;
  const { accounts: _accounts, display: _screens, ...rest } = file as Row;
  return { ...body, billing_file: rest };
}

/** What an apply changed, or with a preview would change, and anything that stops it. */
function catalogChanges(data: Row): string {
  const changes = data.changes as Row[];
  const blocked = data.blocked_by as Row[];
  const table = changeTable(changes);
  if (data.status === "preview") {
    if (blocked.length) return `${table}Applying would be refused, and nothing would change:\n${refusalLines(blocked)}`;
    return `${table}${changes.length ? `Applying would make these ${changeCount(changes)}` : "The tables already match this file"}. Nothing was written. Apply it with lobbystack billing catalog-apply ${String(data.brand)} --billing-file <the same file>${data.prev_hash ? ` --replaces-hash ${String(data.prev_hash)}` : ""}.`;
  }
  return `${table}${data.status === "unchanged" ? "The tables already matched this file" : `Applied ${changeCount(changes)}`} in run ${String(data.id)}.`;
}

/** What a link of the provider's objects changed, or with a dry run would change, and anything that stops it. */
function linkChanges(data: Row): string {
  const changes = data.changes as Row[];
  const blocked = data.blocked_by as Row[];
  const table = changeTable(changes);
  const objects = data.provider === undefined || data.provider === null || data.provider === "polar" ? "products" : "objects";
  if (data.status === "preview") {
    if (blocked.length) return `${table}Linking would be refused, and nothing would change:\n${refusalLines(blocked)}`;
    return `${table}${changes.length ? `Linking would make these ${changeCount(changes)}` : `The tables already have these ${objects}`}. Nothing was written.`;
  }
  return `${table}${data.status === "unchanged" ? `The tables already had these ${objects}` : `Linked ${linkTarget(data)} with ${changeCount(changes)}`} in run ${String(data.id)}.`;
}

/** The page's settings, with the address on one line. */
function publicProfileText(data: Row): string {
  const address = data.address as Row;
  const line = formatPublicProfileAddress({ line1: address.line1 as string | null, line2: address.line2 as string | null, city: address.city as string | null, region: address.region as string | null, postalCode: address.postal_code as string | null, countryCode: address.country_code as string | null });
  const record = showRecord({ ...data, address: line || null });
  return data.published ? record : `${record}\n\nThe page isn't published, so its address answers 404. Publish it with lobbystack public-profile publish.`;
}

/** A receptionist's location: its address on one line, as its page shows it, then About this location and the listing details that are set. */
function receptionistLocationText(data: Row): string {
  const text = (key: string) => (typeof data[key] === "string" && data[key] ? data[key] as string : null);
  const number = (key: string) => (typeof data[key] === "number" ? data[key] as number : null);
  const address = locationAddress({ unitNumber: text("unit_number"), streetNumber: text("street_number"), streetName: text("street_name"), city: text("city"), stateOrProvince: text("state_or_province"), postalCode: text("postal_code"), countryCode: String(data.country_code) });
  const grouped = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const price = number("list_price");
  const area = number("living_area");
  const details: Array<readonly [string, unknown]> = [
    ["Status", text("standard_status")],
    ["Asking price", price === null ? null : `${text("list_price_currency") ?? ""} ${grouped(price)}`.trim()],
    ["Bedrooms", number("bedrooms_total")],
    ["Bathrooms", number("bathrooms_total_integer")],
    ["Living area", area === null ? null : `${grouped(area)} ${data.living_area_units === "square_meters" ? "square metres" : "square feet"}`],
    ["Year built", number("year_built")],
    ["Listing number", text("listing_id")],
  ];
  return formatFields([["Address", formatPublicProfileAddress(address)], ["About this location", text("summary")], ...details.filter(([, value]) => value !== null), ["Updated at", data.updated_at]]);
}

const addressFlags = { line1: "line1", line2: "line2", city: "city", region: "region", "postal-code": "postal_code", "country-code": "country_code" } as const;

const publicProfileAddress = (path: string): Command => {
  const usage = `lobbystack ${path} [--line1 <text>] [--line2 <text>] [--city <text>] [--region <text>] [--postal-code <text>] [--country-code <code>]`;
  return {
    summary: "Change the parts of the page's address named. The other parts keep theirs.",
    usage,
    options: {
      line1: { type: "string", placeholder: "<text>", description: "The street address." },
      line2: { type: "string", placeholder: "<text>", description: "More of it, such as a suite." },
      city: { type: "string", placeholder: "<text>" },
      region: { type: "string", placeholder: "<text>", description: "Province or state." },
      "postal-code": { type: "string", placeholder: "<text>" },
      "country-code": { type: "string", placeholder: "<code>", description: "Two letters, such as CA." },
    },
    notes: "null removes a part.",
    operations: ["updatePublicProfile"],
    async run({ output, values, positionals, connect }) {
      if (positionals.length) throw new CliError(`Usage: ${usage}`);
      const address = Object.fromEntries(Object.entries(addressFlags).flatMap(([flag, field]) => {
        const raw = stringValue(values, flag);
        return raw === undefined ? [] : [[field, raw === "null" ? null : raw]];
      })) as NonNullable<ApiPublicProfileUpdate["address"]>;
      if (!Object.keys(address).length) throw new CliError(`Name at least one part of the address.\nUsage: ${usage}`);
      const { client } = await connect();
      const profile = (await client.call("updatePublicProfile", { body: { address } })).data;
      print(output, profile, () => publicProfileText(profile));
    },
  };
};

/**
 * Answer texts in a sentence or two: who answers the business's texts, and
 * what keeps the receptionist from them. Each receptionist's own switch gets
 * a line, with its id for --receptionists, where there are several or one is
 * off.
 */
function textRepliesText(data: Row): string {
  const on = data.mode === "always";
  const lines = [on ? "The receptionist answers texts from Canadian phones (mode always)." : "The team answers every text (mode off)."];
  if (on && data.canadian_number === false) lines.push("It stays quiet until the business texts from a Canadian local number of its own.");
  const receptionists = Array.isArray(data.receptionists) ? data.receptionists as Row[] : [];
  if (receptionists.length > 1 || receptionists.some((receptionist) => receptionist.answers === false)) {
    for (const receptionist of receptionists) {
      lines.push(`${String(receptionist.name)}${receptionist.is_default === true ? " (default)" : ""} ${receptionist.answers === false ? "leaves its texts to the team" : "answers its texts"}. Its id: ${String(receptionist.receptionist_id)}`);
    }
  }
  const kept = typeof data.kept_with_team === "number" ? data.kept_with_team : 0;
  if (kept > 0) lines.push(`${kept} text ${kept === 1 ? "conversation" : "conversations"} the team answered in the last 12 hours ${kept === 1 ? "stays" : "stay"} with it until someone selects Resume AI in Messages.`);
  return lines.join("\n");
}

export const groups: Record<string, Group> = Object.fromEntries([
  group("business", "Create, list and pick businesses, and change their details.", {
    list: { operation: "listBusinesses", columns: columns("id", "name", "timezone", "onboarding_stage", "created_at") },
    create: { operation: "createBusiness", args: ["name"] },
    get: { operation: "getBusiness" },
    update: { operation: "updateBusiness" },
    use: businessUse,
  }),
  group("users", "Make dashboard accounts for owners who have none yet, with a platform key.", {
    create: { operation: "createUser", args: ["email"] },
  }),
  group("hours", "See and change the opening hours.", { get: hoursGet, set: hoursSet }),
  group("receptionist", "See and change how the receptionist greets, answers and books.", {
    get: { operation: "getReceptionist" },
    set: { operation: "updateReceptionist", files: ["summary", "booking_policy", "voice_instructions", "sms_instructions", "chat_instructions"] },
  }),
  group("receptionists", "The business's receptionists: add, change, pause, archive and order them.", {
    list: { operation: "listReceptionists", columns: columns("id", "name", "status", "is_default", "listed", "handle") },
    get: { operation: "getReceptionistProfile" },
    add: { operation: "createReceptionist", args: ["name"] },
    update: { operation: "updateReceptionistProfile" },
    pause: { operation: "pauseReceptionist" },
    resume: { operation: "resumeReceptionist" },
    archive: { operation: "archiveReceptionist" },
    restore: { operation: "restoreReceptionist" },
    "make-default": { operation: "makeDefaultReceptionist" },
    reorder: { operation: "reorderReceptionists", args: ["...receptionist_ids"], columns: columns("id", "name", "status", "is_default") },
    location: { operation: "getReceptionistLocation", show: receptionistLocationText },
    "set-location": { operation: "updateReceptionistLocation", files: ["summary"], show: receptionistLocationText },
    "remove-location": { operation: "deleteReceptionistLocation", show: (data) => `Removed the location of ${String(data.id)}, if it had one. Without one it gives the business page's address while the page is published, and where receptionists are listings, none.` },
    hours: receptionistHoursGet,
    "set-hours": receptionistHoursSet,
    "remove-hours": receptionistHoursRemove,
  }),
  group("text-replies", "Whether the receptionist answers the texts people send the business's number, where the deployment answers texts.", {
    get: { operation: "getTextReplySettings", show: textRepliesText },
    set: { operation: "updateTextReplySettings", show: textRepliesText },
  }),
  group("qr-links", "QR short links for printed signs, to a receptionist's page or a web address on another website.", {
    list: { operation: "listQrLinks", columns: columns("id", "label", "status", "receptionist_id", "external_url", "url", "scans_last_30_days") },
    get: { operation: "getQrLink" },
    create: { operation: "createQrLink", show: (data) => `Made ${String(data.url)}. Print its QR code from Settings > QR code.` },
    update: { operation: "updateQrLink" },
  }),
  group("services", "The services customers can book.", {
    list: { operation: "listServices", columns: columns("id", "name", "duration_minutes", "active", "staff_ids") },
    add: { operation: "createService", args: ["name"] },
    update: { operation: "updateService" },
    remove: { operation: "deleteService" },
  }),
  group("staff", "The people who take appointments.", { list: { operation: "listStaff", columns: columns("id", "name", "active", "timezone", "service_ids") } }),
  group("rules", "The instructions the receptionist follows.", {
    list: { operation: "listRules", columns: columns("id", "title", "active", "updated_at") },
    add: { operation: "createRule", files: ["content"] },
    update: { operation: "updateRule", files: ["content"] },
    remove: { operation: "deleteRule" },
    reorder: { operation: "reorderRules", args: ["...rule_ids"], columns: columns("id", "title", "active") },
  }),
  group("knowledge", "What the receptionists answer from: text, FAQs, websites and documents, who each is for, and the questions they couldn't answer.", {
    list: { operation: "listKnowledgeEntries", columns: columns("id", "type", "title", "active", "audience", "updated_at") },
    get: { operation: "getKnowledgeEntry" },
    "add-text": { operation: "createKnowledgeEntry", summary: "Add text the receptionist can answer from.", fixed: { type: "text" }, files: ["content"] },
    "add-faq": { operation: "createKnowledgeEntry", summary: "Add a question and its answer.", fixed: { type: "faq" }, files: ["answer"] },
    update: { operation: "updateKnowledgeEntry", files: ["content"] },
    remove: { operation: "deleteKnowledgeEntry" },
    "add-website": { operation: "createKnowledgeSource", args: ["url"], fixed: { type: "website" }, wait: sourceWait },
    upload: knowledgeUpload,
    sources: { operation: "listKnowledgeSources", columns: columns("id", "type", "title", "status", "active", "audience", "url") },
    source: { operation: "getKnowledgeSource" },
    "source-update": { operation: "updateKnowledgeSource" },
    "source-remove": { operation: "deleteKnowledgeSource" },
    expand: { operation: "expandKnowledgeSource", wait: sourceWait },
    retry: { operation: "retryKnowledgeSource", wait: sourceWait },
    cancel: { operation: "cancelKnowledgeSource" },
    search: knowledgeSearch,
    audience: { operation: "changeKnowledgeAudience", show: (data) => `Changed ${String(data.entries)} entries and ${String(data.sources)} sources.` },
    questions: { operation: "listUnansweredQuestions", columns: columns("id", "question", "times_asked", "last_asked_at") },
    answer: { operation: "answerUnansweredQuestion", files: ["answer"], show: (data) => `Saved the answer as text entry ${String(data.id)}.` },
    dismiss: { operation: "dismissUnansweredQuestion", show: (data) => `Dismissed question ${String(data.id)}.` },
    rules: { operation: "listWebsiteRules", columns: columns("id", "site_url", "path_prefix", "receptionist_id", "pages") },
    "add-rule": { operation: "createWebsiteRule" },
    "remove-rule": { operation: "deleteWebsiteRule" },
  }),
  group("starter", "Industry starter knowledge: the industries on offer, the business's starter knowledge, and with an operator key moving businesses to an industry's new version.", {
    industries: { operation: "listStarterIndustries", columns: columns("key", "name", "group", "version", "languages") },
    status: { operation: "getStarterKnowledge", show: starterStatus },
    apply: { operation: "applyStarterKnowledge", args: ["industry"], wait: starterWait, show: starterStatus },
    remove: { operation: "removeStarterKnowledge", show: starterRemoved },
    upgrade: starterUpgrade,
  }),
  group("billing", "The plan, its checkout, prepaid packs, top-ups on sale, cancelling and the spending cap, and with an operator key the deployment's billing catalog, promo codes and top-up grants.", {
    status: { operation: "getBilling", show: billingStatus },
    plans: { operation: "listBillingPlans", show: planTable },
    cap: { operation: "updateBilling", args: ["spending_cap_cents"] },
    checkout: { operation: "createCheckout", wait: checkoutWait, show: (data) => data.checkout_url ? `Send this page to whoever pays: ${String(data.checkout_url)}` : data.status === "changed" ? `The business already paid for a plan, so Polar moved that subscription to ${String(data.plan)} ${String(data.interval)} and charged any difference to the saved payment method. No page is needed.` : `${showRecord(data)}\n\nThe page isn't ready yet. Wait for it with --wait, or check with lobbystack billing checkout-status ${String(data.id)}.` },
    "checkout-status": { operation: "getCheckout" },
    "buy-pack": { operation: "createPackCheckout", args: ["pack"], wait: packCheckoutWait, show: (data) => data.checkout_url ? `Send this page to whoever pays for the pack: ${String(data.checkout_url)}` : data.status === "paid" ? packPaidSentence(data.pack_status) : `${showRecord(data)}\n\nThe page isn't ready yet. Wait for it with --wait, or check with lobbystack billing pack-status ${String(data.id)}.` },
    "pack-status": { operation: "getPackCheckout" },
    "buy-top-up": { operation: "createTopUpCheckout", args: ["top_up"], wait: topUpCheckoutWait, show: (data) => data.checkout_url ? `Send this page to whoever pays for the top-up: ${String(data.checkout_url)}` : data.status === "paid" ? topUpPaidSentence(data.top_up_status) : `${showRecord(data)}\n\nThe page isn't ready yet. Wait for it with --wait, or check with lobbystack billing top-up-status ${String(data.id)}.` },
    "top-up-status": { operation: "getTopUpCheckout" },
    cancel: { operation: "cancelBillingPlan", wait: subscriptionChangeWait },
    resume: { operation: "resumeBillingPlan", wait: subscriptionChangeWait },
    "keep-plan": { operation: "keepBillingPlan", wait: subscriptionChangeWait },
    "change-status": { operation: "getSubscriptionChange" },
    "managed-plan": { operation: "setManagedPlan", fixed: { plan: "enterprise" } },
    "end-managed-plan": { operation: "endManagedPlan" },
    "end-promo-plan": { operation: "endPromoPlan" },
    catalog: { operation: "getBillingCatalog", show: catalogTables },
    "catalog-preview": { operation: "applyBillingCatalog", summary: "Show what applying a billing.json would change. Nothing is written.", args: ["brand"], fixed: { dry_run: true }, prepare: withoutBuildSections, show: catalogChanges },
    "catalog-apply": { operation: "applyBillingCatalog", args: ["brand"], fixed: { dry_run: false }, prepare: withoutBuildSections, show: catalogChanges },
    "catalog-link": { operation: "linkBillingCatalog", summary: "Record the billing provider's objects that sell the catalog: Polar's products and discounts, or Stripe's prices and coupons. pnpm billing apply sends this for you.", args: ["brand"], show: linkChanges },
    "catalog-runs": { operation: "listBillingCatalogRuns", columns: columns("id", "kind", "status", "brand", "hash", "provider_account", "started_at") },
    codes: { operation: "listBillingCodes", columns: columns("id", "code", "plan", "business_id", "uses", "max_uses", "expires_at", "status") },
    "code-create": { operation: "createBillingCode", args: ["plan"], show: (data) => `${showRecord(data)}\n\nSend this link, or the code ${String(data.code)} for Settings > Plan: ${String(data.link)}` },
    "code-revoke": { operation: "revokeBillingCode" },
    "top-up": { operation: "createTopUp", summary: "Grant the business a top-up: extra voice seconds, alert texts, transfers or website chats on top of its plan, which stays as it is.", show: (data) => `${topUpTable([data])}\n\nUses draw on it once the plan's own allowance is used up. Revoke it with lobbystack billing top-up-revoke ${String(data.id)}.` },
    "top-up-revoke": { operation: "revokeTopUp" },
    "top-up-code": { operation: "createBillingCode", summary: "Issue a top-up code: whoever enters it under Have a promo code? adds the top-up in --top-up to their business, once per business and once per person.", show: (data) => `${showRecord(data)}\n\nSend this link, or the code ${String(data.code)} for Settings > Plan: ${String(data.link)}` },
  }),
  group("numbers", "Find, claim, replace and release phone numbers.", {
    list: { operation: "listPhoneNumbers", columns: columns("id", "phone_number", "status", "receptionist_id", "release_scheduled_at") },
    update: { operation: "updatePhoneNumber" },
    search: { operation: "searchPhoneNumbers", columns: columns("phone_number", "locality", "region", "kind", "expires_at", "offer_token") },
    claim: { operation: "createPhoneNumberClaim", args: ["offer_token"], wait: claimWait },
    "claim-status": { operation: "getPhoneNumberClaim" },
    replace: { operation: "replacePhoneNumber", args: ["offer_token"], wait: claimWait },
    release: { operation: "releasePhoneNumber" },
  }),
  group("onboarding", "How far setup is, and finishing it.", {
    status: { operation: "getOnboarding", show: onboardingTable },
    skip: { operation: "updateOnboarding", args: ["...skip_steps"], show: onboardingTable },
    complete: { operation: "completeOnboarding", show: onboardingTable },
  }),
  group("team", "Who can sign in to the business, and handing it over.", {
    list: { operation: "getTeam", show: teamTables },
    invite: { operation: "createTeamInvitation", args: ["email"] },
    revoke: { operation: "revokeTeamInvitation" },
    role: { operation: "updateTeamMember", args: ["role"] },
    remove: { operation: "removeTeamMember" },
    "transfer-owner": { operation: "createClaimLink", args: ["email"], show: (data) => `Sent ${String((data.invitation as Row).email)} a link to claim the business. You can also send it yourself:\n${String(data.url)}` },
  }),
  group("widget", "The chat widget on the business's websites.", {
    list: { operation: "listWidgetKeys", columns: columns("id", "label", "status", "key", "allowed_origins", "last_used_at") },
    create: { operation: "createWidgetKey", show: (data) => `Key: ${String(data.key)}\n\nPaste this into the website's HTML:\n${String(data.embed_snippet)}` },
    update: { operation: "updateWidgetKey" },
  }),
  group("public-profile", "The business's public page at /profile/<slug>, and publishing it.", {
    get: { operation: "getPublicProfile", show: publicProfileText },
    set: { operation: "updatePublicProfile", files: ["description"], show: publicProfileText },
    address: publicProfileAddress,
    publish: { operation: "updatePublicProfile", summary: "Publish the page, so anyone can open it.", fixed: { published: true }, show: (data) => `Published. Anyone can open ${String(data.url)}.` },
    unpublish: { operation: "updatePublicProfile", summary: "Take the page down. Its address answers 404 until it's published again.", fixed: { published: false }, show: (data) => `Taken down. ${String(data.url)} answers 404 until the page is published again.` },
  }),
  group("calendar", "Google Calendar and Outlook Calendar connections.", {
    connect: { operation: "createCalendarConnectLink", show: (data) => `Send this link to whoever owns the Google Calendar. It works until ${String(data.expires_at)}:\n${String(data.url)}` },
    "connect-outlook": { operation: "createOutlookCalendarConnectLink", show: (data) => `Send this link to whoever owns the Outlook calendar. It works until ${String(data.expires_at)}:\n${String(data.url)}` },
    list: { operation: "listCalendarConnections", columns: columns("id", "account_id", "calendar_id", "staff_id", "status", "last_synced_at") },
    calendars: { operation: "listAccountCalendars", columns: columns("id", "name", "primary", "writable", "selected") },
    set: { operation: "updateCalendarConnection" },
    disconnect: { operation: "deleteCalendarConnection" },
  }),
  group("alerts", "The alerts the key's account gets about the business.", {
    get: { operation: "getNotificationPreferences" },
    set: { operation: "updateNotificationPreferences" },
  }),
  group("webhooks", "Endpoints that receive events.", {
    list: { operation: "listWebhooks", columns: columns("id", "url", "status", "events") },
    add: { operation: "createWebhook", args: ["url"] },
    get: { operation: "getWebhook" },
    update: { operation: "updateWebhook" },
    remove: { operation: "deleteWebhook" },
    test: { operation: "testWebhook" },
  }),
  group("contacts", "The business's contacts.", {
    list: { operation: "listContacts", columns: columns("id", "name", "phone", "email", "created_at") },
    get: { operation: "getContact" },
    add: { operation: "createContact" },
    update: { operation: "updateContact" },
    "set-pins": { operation: "setContactPasscodes", columns: columns("id", "name", "phone", "passcode") },
    "generate-pins": contactsGeneratePins,
  }),
  group("appointments", "Appointments and open times.", {
    list: { operation: "listAppointments", columns: columns("id", "starts_at", "status", "service_name", "staff_name", "contact_name") },
    get: { operation: "getAppointment" },
    availability: { operation: "getAvailability", columns: columns("starts_at", "ends_at") },
    book: { operation: "createAppointment" },
    cancel: { operation: "cancelAppointment" },
    reschedule: { operation: "rescheduleAppointment" },
  }),
  group("calls", "Calls the receptionist took.", {
    list: { operation: "listCalls", columns: columns("id", "started_at", "caller_phone", "outcome", "duration_seconds") },
    get: { operation: "getCall" },
    // AI debug traces (ADR 0009): what the models were given and did on a call or website chat.
    traces: { operation: "listAiTraces", columns: columns("id", "created_at", "kind", "channel", "direct_answer", "failed") },
    trace: { operation: "getAiTrace" },
  }),
  group("messages", "Messages the receptionist took for the team.", {
    list: { operation: "listMessages", columns: columns("id", "created_at", "status", "urgency", "caller_name", "title") },
  }),
  // The text a text.received or text.sent webhook event names (docs/features/api-cli-integrations.md#read-texts).
  group("texts", "Texts between customers and the business, either way, with who wrote each one.", {
    get: { operation: "getText" },
  }),
  group("surveys", "The surveys receptionists run on calls and in chats, and the responses to them: add, change, publish, pause and archive them.", {
    list: { operation: "listSurveys", columns: columns("id", "name", "status", "question_count", "repeat_days", "updated_at") },
    get: { operation: "getSurvey" },
    add: { operation: "createSurvey", args: ["name"] },
    update: { operation: "updateSurvey" },
    publish: { operation: "publishSurvey" },
    pause: { operation: "pauseSurvey" },
    resume: { operation: "resumeSurvey" },
    archive: { operation: "archiveSurvey" },
    restore: { operation: "restoreSurvey" },
    remove: { operation: "deleteSurvey" },
    responses: { operation: "listSurveyResponses", columns: columns("id", "started_at", "status", "channel", "language", "test") },
    response: { operation: "getSurveyResponse" },
  }),
  group("packages", "Info packages the receptionist emails to people who ask for them, their emails, and sending one as the team does.", {
    list: { operation: "listPackages", columns: columns("id", "name", "status", "audience", "item_count", "emails_this_month") },
    get: { operation: "getPackage" },
    send: { operation: "sendPackage", args: ["email"], show: (data) => `Queued ${String(data.package_name)} for ${String(data.email)}. See whether it arrived with lobbystack packages email ${String(data.id)}.` },
    emails: { operation: "listPackageEmails", columns: columns("id", "created_at", "package_name", "email", "status", "channel") },
    email: { operation: "getPackageEmail" },
  }),
]);
