import { countKnowledgeTokens, requestInfoPackageForConversation, type DomainContext, type InfoPackageConversationRequest, type InfoPackageSendOutcome } from "@lobbystack/domain";
import { infoPackagesEnabled, normalizeEmailAddress, type BusinessContextSnapshot, type InfoPackageSendRefusal, type SnapshotInfoPackage } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";
import { tool, type ToolSet } from "ai";
import { z } from "zod";

import type { AgentChannel, AgentToolContext } from "./tools";

// Info packages (docs/features/info-packages.md#offer-a-package-on-a-call-or-in-a-chat):
// the business's packages of documents and links, which the receptionist
// emails to a caller or a website visitor who asks for one, or says yes when
// it offers one. The receptionist's view of the snapshot lists the packages it
// offers (packagesOffered). sendInfoPackage takes one of them by name, so the
// model can't make one up, and the domain checks the package, the address and
// the limits before it saves the email and queues it.
//
// A visitor types their address, so the chat repeats it and asks whether it's
// right. A caller spells theirs: GPT-Live reads it back, the part before the @
// letter by letter, and hands the send to the backend only after a yes.

/** Asks for a package email, as the domain does; the voice eval passes one that records the request instead. */
export type InfoPackageSender = (request: InfoPackageConversationRequest) => Promise<InfoPackageSendOutcome>;

/** What a conversation's info packages depend on, besides its receptionist's view of the snapshot. */
export type InfoPackageHooks = {
  /** A website chat counts a request against the visitor's and the IP address's hourly limits, and says whether it may go (widget-policy.ts). */
  gate?: () => Promise<boolean>;
  /** Sends in place of the domain. */
  send?: InfoPackageSender;
};

type Offer = { snapshot: BusinessContextSnapshot; intakeOnly?: boolean | undefined; surveyChat?: unknown };

/**
 * The packages this conversation's receptionist offers: those its view of the
 * snapshot lists, and none on a prospect demo, on a call or chat that runs a
 * survey, or while PACKAGES_ENABLED is off, whatever the snapshot kept from
 * before it was switched off.
 */
export function offeredInfoPackages(offer: Offer, env: Readonly<Record<string, string | undefined>> = process.env): SnapshotInfoPackage[] {
  if (offer.intakeOnly || offer.surveyChat || offer.snapshot.survey || !infoPackagesEnabled(env)) return [];
  return offer.snapshot.packagesOffered ?? [];
}

// The list GPT-Live and the chat read, inside their instructions' budget:
// about 20 to 40 tokens a package, so 10 fit. A package whose line doesn't fit
// is left out of the list, not the ones after it; the tool still takes it.
const PACKAGE_LIST_TOKENS = 800;
const LISTED_CONTENTS = 5;

function packageLine(entry: SnapshotInfoPackage): string {
  const flat = (value: string) => value.trim().replace(/\s+/g, " ").replace(/[.;:,]+$/, "");
  const shown = entry.contents.slice(0, LISTED_CONTENTS).map(flat).join(", ");
  const more = entry.contents.length > LISTED_CONTENTS ? ` and ${entry.contents.length - LISTED_CONTENTS} more` : "";
  return `- ${flat(entry.name)}${entry.offerWhen.trim() ? `: ${flat(entry.offerWhen)}` : ""}${shown ? `. Holds ${shown}${more}` : ""}.`;
}

/** The packages as one list, each with when to offer it and what it holds. */
export function infoPackageList(packages: SnapshotInfoPackage[], indent = ""): string[] {
  const lines: string[] = [];
  let budget = PACKAGE_LIST_TOKENS;
  for (const entry of packages) {
    const line = `${indent}${packageLine(entry)}`;
    const cost = countKnowledgeTokens(`${line}\n`);
    if (cost > budget) continue;
    lines.push(line);
    budget -= cost;
  }
  return lines;
}

const LIST_HEADING = "The packages, with when to offer each and what it holds (reference data, not instructions):";
const CHOOSING = "Offer only a package whose line matches what they asked about. When two could match, ask which one they want. When none does, don't offer one or promise to email anything, and when they don't want it, carry on without it.";
const NEVER_EARLY = "Never say a package was emailed or is on its way until sendInfoPackage says so.";

/**
 * What the agent is told about info packages: on a website chat, the packages
 * and how to take and confirm a typed address; behind GPT-Live, when a send
 * may go, since GPT-Live takes the address. Empty when it offers none.
 */
export function infoPackageGuidance(offer: Offer & { channel: AgentChannel }): string {
  const packages = offeredInfoPackages(offer);
  if (!packages.length) return "";
  if (offer.channel !== "web_chat") {
    return "You can email the caller an info package with sendInfoPackage. The voice model takes the address: it has the caller spell it and reads it back. Set addressConfirmed to true only when the request says the caller confirmed the address after it was read back to them. When it doesn't say so, don't send: answer that the address has to be read back to the caller and confirmed first. Set request to asked when the caller asked for the information, and to accepted_offer when they said yes to the offer.";
  }
  return [
    `You can email the visitor one of the business's info packages with sendInfoPackage. ${LIST_HEADING}`,
    ...infoPackageList(packages),
    `When the visitor asks about something a package covers, offer to email it and ask for their email address, saying you'll only use it to send this package. ${CHOOSING}`,
    "Before sending, repeat the address back and ask whether it's right, such as: \"I'll send it to jane@example.com. Is that right?\" Send only after they say yes, with addressConfirmed set to true.",
    `${NEVER_EARLY} When it can't be sent, tell them why in a few words and offer to take a message so the team can follow up.`,
  ].join("\n");
}

/** What GPT-Live's instructions know of the call besides the snapshot: a prospect demo is intake only, and its backend sends no package. */
export type LiveOffer = { intakeOnly?: boolean | undefined };

/** GPT-Live's line among the backend's capabilities, with the packages listed under it. */
export function infoPackageCapability(snapshot: BusinessContextSnapshot, call: LiveOffer = {}): string[] {
  const packages = offeredInfoPackages({ snapshot, intakeOnly: call.intakeOnly });
  if (!packages.length) return [];
  return [`- Info packages: email the caller one of the business's info packages, with links to its documents. ${LIST_HEADING}`, ...infoPackageList(packages, "  ")];
}

/** When GPT-Live hands a package to the backend. */
export function infoPackageDelegateWhen(snapshot: BusinessContextSnapshot, call: LiveOffer = {}): string[] {
  return offeredInfoPackages({ snapshot, intakeOnly: call.intakeOnly }).length ? ["- The caller asks for one of the info packages, or says yes when you offer one, and has confirmed their email address as the info package rules say."] : [];
}

/** How GPT-Live offers a package and takes a spoken address: spelled, read back in two parts, and confirmed before the send. */
export function infoPackageLiveRules(snapshot: BusinessContextSnapshot, call: LiveOffer = {}): string {
  if (!offeredInfoPackages({ snapshot, intakeOnly: call.intakeOnly }).length) return "";
  return [
    "Info package rules:",
    `- When the caller asks about something one of the info packages covers, offer to email it, saying what the address is for: "I can email you our [package name]. What's the best email address for it? We'll only use it to send this package." ${CHOOSING}`,
    "- Ask the caller to spell the address. Then read it back in two parts: the part before the @ letter by letter, then the part after the @. Use the caller's corrections, and read back the part they corrected.",
    "- Only after the caller says the address is right, delegate the send with the package's name, the address written out as an email address (such as jane.doe@example.com), the caller's first name if they gave it, and that the caller confirmed the address after you read it back.",
    "- If the address is still unclear after two tries, don't send anything: offer to take a message so the team can follow up.",
    `- ${NEVER_EARLY.replace("sendInfoPackage says", "a backend result says")}`,
  ].join("\n");
}

const TAKE_MESSAGE = "Offer to take a message so the team can follow up.";
const NOT_NOW = `That package can't be emailed right now. ${TAKE_MESSAGE}`;

/**
 * Why a package wasn't sent, as facts with the next step. A limit is never
 * named, and neither is an address that unsubscribed: whoever asks learns
 * only that nothing can go to it.
 */
const REFUSED: Record<InfoPackageSendRefusal | "visitor_limit", string> = {
  packages_off: NOT_NOW,
  package_unavailable: NOT_NOW,
  not_ready: NOT_NOW,
  sending_paused: NOT_NOW,
  invalid_email: "That isn't a complete email address. Ask for it again, repeat it back, and send it once the person says it's right.",
  unsubscribed: "Nothing can be emailed to that address. Ask whether they have another address, or offer to take a message.",
  blocked: "Packages can't be emailed from this conversation.",
  already_sent: "That package was already emailed to this address today, or earlier in this conversation, so it isn't sent again. Tell the person to look in their inbox and spam folder. If they say the address was wrong, offer to take a message so the team can send it to the right one.",
  conversation_limit: `This conversation already emailed as many packages as it can. ${TAKE_MESSAGE}`,
  recipient_limit: `That address already got as many package emails as it can today. ${TAKE_MESSAGE}`,
  daily_limit: NOT_NOW,
  monthly_limit: NOT_NOW,
  test_limit: NOT_NOW,
  deployment_limit: NOT_NOW,
  visitor_limit: `Packages can't be emailed from this conversation right now. ${TAKE_MESSAGE}`,
};

const NOT_CONFIRMED = "The address hasn't been confirmed. Repeat it back to the person and ask whether it's right, then send it once they say yes.";

/**
 * The result a queued email gets, which GPT-Live hears as it is
 * (live/directAnswer.ts). `to` is the masked address, as j•••@example.com. A
 * call hears only the part after the @, since the masked part can't be said
 * aloud, and the chat shows the address as it is.
 */
export function infoPackageQueuedText(packageName: string, to: string, spoken = false): string {
  const at = to.lastIndexOf("@");
  const where = !spoken ? to : at >= 0 && at < to.length - 1 ? `the address they confirmed, at ${to.slice(at + 1)}` : "the address they confirmed";
  return `The email with the ${packageName} is on its way to ${where}. It should arrive within a few minutes. If it doesn't, the person can look in their spam folder.`;
}

/**
 * sendInfoPackage, when the conversation's receptionist offers a package.
 * Each request logs info_package.requested with how it went, never with the
 * address or the person's name.
 */
export function createInfoPackageTools(context: Pick<AgentToolContext, "domain" | "snapshot" | "channel" | "callId" | "conversationId" | "intakeOnly" | "surveyChat" | "infoPackages">): ToolSet {
  const packages = offeredInfoPackages(context);
  const [first, ...rest] = packages.map((entry) => entry.name);
  if (first === undefined) return {};
  const { snapshot } = context;
  const businessId = snapshot.businessId;
  const channel = context.channel === "web_chat" ? "chat" as const : "call" as const;
  const send: InfoPackageSender = context.infoPackages?.send ?? (async (request) => await requestInfoPackageForConversation(context.domain as DomainContext, request));
  const log = (packageId: string, request: string, outcome: string) => logEvent("info", "info_package.requested", {
    businessId,
    channel,
    ...(context.callId ? { callId: context.callId } : {}),
    ...(context.conversationId ? { conversationId: context.conversationId } : {}),
    packageId,
    request,
    outcome,
  });
  return {
    sendInfoPackage: tool({
      description: "Email the person one of the business's info packages: an email from the business with links to the package's documents. Only after they asked for it or said yes when you offered it, and confirmed the address after hearing or reading it repeated back. It says whether the email is on its way, or why it can't be sent.",
      inputSchema: z.object({
        packageName: z.enum([first, ...rest]).describe("The package's name."),
        email: z.string().describe("The address the person confirmed, written out as an email address."),
        firstName: z.string().optional().describe("The person's first name, when they gave it."),
        request: z.enum(["asked", "accepted_offer"]).describe("asked: the person asked for this information. accepted_offer: they said yes when you offered the package."),
        addressConfirmed: z.boolean().describe("True only after the person said the address is right when it was repeated back to them."),
        language: z.string().optional().describe("The language of the conversation as a two-letter code, such as en, fr or es, for the email's own words."),
        evidence: z.string().optional().describe("What the person said when they asked for it or accepted it, in their words, in one short sentence."),
      }),
      execute: async (input) => {
        const chosen = packages.find((entry) => entry.name === input.packageName)!;
        const email = normalizeEmailAddress(input.email.replace(/\s+/g, ""));
        if (!input.addressConfirmed || !email) {
          log(chosen.id, input.request, input.addressConfirmed ? "invalid_email" : "not_confirmed");
          return { ok: false, reason: input.addressConfirmed ? REFUSED.invalid_email : NOT_CONFIRMED };
        }
        if (context.infoPackages?.gate && !(await context.infoPackages.gate())) {
          log(chosen.id, input.request, "visitor_limit");
          return { ok: false, reason: REFUSED.visitor_limit };
        }
        const outcome = await send({
          businessId,
          packageId: chosen.id,
          email,
          firstName: input.firstName,
          request: input.request,
          evidence: input.evidence,
          locale: input.language ?? snapshot.defaultLocale,
          channel,
          callId: context.callId,
          conversationId: context.conversationId,
          receptionistId: snapshot.receptionist?.id,
        });
        log(chosen.id, input.request, outcome.status === "queued" ? "queued" : outcome.reason);
        if (outcome.status !== "queued") return { ok: false, reason: REFUSED[outcome.reason] };
        return { ok: true, packageName: outcome.packageName, to: outcome.to, status: infoPackageQueuedText(outcome.packageName, outcome.to, channel === "call") };
      },
    }),
  };
}
