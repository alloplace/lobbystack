import { countKnowledgeTokens, requestInfoPackageForConversation, shareInfoPackageLinkForCall, shareInfoPackageLinkForConversation, type DomainContext, type InfoPackageCallLinkRequest, type InfoPackageChatLinkOutcome, type InfoPackageChatLinkRequest, type InfoPackageConversationRequest, type InfoPackageSendOutcome } from "@lobbystack/domain";
import { infoPackagesEnabled, infoPackageSharesChatLink, normalizeEmailAddress, type BusinessContextSnapshot, type InfoPackageLinkRefusal, type InfoPackageSendRefusal, type SnapshotInfoPackage } from "@lobbystack/shared";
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
//
// A website chat shows a package's download link right in the chat instead
// (docs/features/info-packages.md#share-a-link-in-a-chat): shareInfoPackageLink
// takes the package by name, the domain saves the link, and the chat route
// hears it through onLinkShared and puts it under the reply. The model never
// sees the link, so it can't change a letter of it, and it never writes one.
// The visitor gets the email instead when they ask for it, or when the
// package goes by email only.
//
// A call from the website chat's call button shows the link in the chat
// window too, under the call's captions
// (docs/features/info-packages.md#show-a-link-during-a-website-call): the
// worker passes onLinkShared for such a call, the domain saves the link under
// the call, and the chat window reads the call's links from the server.
// GPT-Live offers the link (websiteCallShowsPackageLinks, `links` on its
// LiveOffer), takes an address only for an email, and never says a link. A
// phone call has no screen, so it only emails.
//
// A text conversation gets packages too
// (docs/features/info-packages.md#give-a-package-by-text): the reply job
// passes onLinkShared, the domain saves the link under the conversation, and
// the job ends the reply with the link's line, which the model never writes.
// The customer types an address for an email, which the receptionist repeats
// back as the chat does. Without onLinkShared, as with no APP_BASE_URL for
// the download page, a text only emails.

/** Asks for a package email, as the domain does; the voice eval passes one that records the request instead. */
export type InfoPackageSender = (request: InfoPackageConversationRequest) => Promise<InfoPackageSendOutcome>;

/** Shares a package's download link in a website chat, or on a call from it (`callId`), as the domain does; a test or the voice eval passes one that records the request instead. */
export type InfoPackageLinkSharer = (request: InfoPackageChatLinkRequest | InfoPackageCallLinkRequest) => Promise<InfoPackageChatLinkOutcome>;

/** A link a website chat shows under the receptionist's reply, or a website call in its chat window: the download page's token, which the model never sees, and until when it works. */
export type SharedInfoPackageLink = { packageName: string; token: string; expiresAt: Date };

/** What a conversation's info packages depend on, besides its receptionist's view of the snapshot. */
export type InfoPackageHooks = {
  /** A website chat counts a request against the visitor's and the IP address's hourly limits, and says whether it may go (widget-policy.ts). */
  gate?: () => Promise<boolean>;
  /** Sends in place of the domain. */
  send?: InfoPackageSender;
  /**
   * Where a website chat's links go, to be shown under the reply. On a call
   * from the website chat, it says the call's chat window shows links, which
   * it reads from the server. Without it the chat or call shares no link, and
   * only emails packages.
   */
  onLinkShared?: (link: SharedInfoPackageLink) => void;
  /** A website chat or call counts a link request against the visitor's and the IP address's hourly limits for links, and says whether it may go (widget-policy.ts, the worker's infoPackageGate.ts). */
  linkGate?: () => Promise<boolean>;
  /** Shares in place of the domain. */
  share?: InfoPackageLinkSharer;
};

type Offer = { snapshot: BusinessContextSnapshot; intakeOnly?: boolean | undefined; surveyChat?: unknown };
type ChatOffer = Offer & { channel: AgentChannel; conversationId?: string | undefined; callId?: string | undefined; infoPackages?: InfoPackageHooks | undefined };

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

/**
 * The offered packages whose download link this conversation may show: only
 * a saved website chat's or text conversation's, or a recorded call's from
 * the website chat, with somewhere to show it (onLinkShared), and only the
 * packages that don't go by email only.
 */
export function linkableInfoPackages(offer: ChatOffer, env: Readonly<Record<string, string | undefined>> = process.env): SnapshotInfoPackage[] {
  const where = offer.channel === "web_chat" || offer.channel === "sms" ? offer.conversationId : offer.channel === "web_voice" ? offer.callId : undefined;
  if (!where || !offer.infoPackages?.onLinkShared) return [];
  return offeredInfoPackages(offer, env).filter(infoPackageSharesChatLink);
}

/**
 * Whether a call from the website chat, whose chat window can show links, has
 * a package to show one of: then GPT-Live offers links (`links` on its
 * LiveOffer) and the worker lets the call share them.
 */
export function websiteCallShowsPackageLinks(snapshot: BusinessContextSnapshot, call: LiveOffer = {}, env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return offeredInfoPackages({ snapshot, intakeOnly: call.intakeOnly }, env).some(infoPackageSharesChatLink);
}

// The list GPT-Live and the chat read, inside their instructions' budget:
// about 20 to 40 tokens a package, so 10 fit. A package whose line doesn't fit
// is left out of the list, not the ones after it; the tool still takes it.
const PACKAGE_LIST_TOKENS = 800;
const LISTED_CONTENTS = 5;

// A package's words on one line, without the punctuation that closes them,
// which the list adds itself. A loop rather than /[.;:,]+$/, which backtracks
// over a long run of commas that doesn't end the words.
function flat(value: string): string {
  const line = value.trim().replace(/\s+/g, " ");
  let end = line.length;
  while (end > 0 && ".;:,".includes(line[end - 1]!)) end -= 1;
  return line.slice(0, end);
}

function packageLine(entry: SnapshotInfoPackage, markEmailOnly: boolean): string {
  const shown = entry.contents.slice(0, LISTED_CONTENTS).map(flat).join(", ");
  const more = entry.contents.length > LISTED_CONTENTS ? ` and ${entry.contents.length - LISTED_CONTENTS} more` : "";
  const emailOnly = markEmailOnly && !infoPackageSharesChatLink(entry) ? " (by email only)" : "";
  return `- ${flat(entry.name)}${emailOnly}${entry.offerWhen.trim() ? `: ${flat(entry.offerWhen)}` : ""}${shown ? `. Holds ${shown}${more}` : ""}.`;
}

/** The packages as one list, each with when to offer it and what it holds; `markEmailOnly` names the ones a chat only emails. */
export function infoPackageList(packages: SnapshotInfoPackage[], indent = "", markEmailOnly = false): string[] {
  const lines: string[] = [];
  let budget = PACKAGE_LIST_TOKENS;
  for (const entry of packages) {
    const line = `${indent}${packageLine(entry, markEmailOnly)}`;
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

const CONFIRM_ADDRESS = "Before sending, repeat the address back and ask whether it's right, such as: \"I'll send it to jane@example.com. Is that right?\" Send only after they say yes, with addressConfirmed set to true.";

/** How the agent behind GPT-Live takes a call's email: GPT-Live has the address spelled and read back first. */
const CALL_ADDRESS = "The voice model takes the address: it has the caller spell it and reads it back. Set addressConfirmed to true only when the request says the caller confirmed the address after it was read back to them. When it doesn't say so, don't send: answer that the address has to be read back to the caller and confirmed first. Set request to asked when the caller asked for the information, and to accepted_offer when they said yes to the offer.";

/** How a written conversation names the person and where a package's link goes: a website chat shows it under the reply, a text ends with it. */
type WrittenPlace = { person: string; shows: string; share: string; after: string; there: string };

const CHAT_PLACE: WrittenPlace = {
  person: "visitor",
  shows: "shows its download link right here in the chat",
  share: "share its link in the chat",
  after: "the chat shows the link under your reply",
  there: "it's there",
};

const TEXT_PLACE: WrittenPlace = {
  person: "customer",
  shows: "texts its download link at the end of your reply",
  share: "text its link",
  after: "the link goes at the end of your reply",
  there: "it's below",
};

/** The packages, and how a website chat or a text gives them: the link first where it can show one, an email on request after a typed address is repeated back. */
function writtenGuidance(packages: SnapshotInfoPackage[], links: boolean, place: WrittenPlace): string {
  if (links) {
    return [
      `You can give the ${place.person} one of the business's info packages in two ways: shareInfoPackageLink ${place.shows}, and sendInfoPackage emails it. ${LIST_HEADING}`,
      ...infoPackageList(packages, "", true),
      `When the ${place.person} asks about something a package covers, offer it. When they ask for a package or say yes to it, ${place.share} with shareInfoPackageLink: no email address is needed. ${CHOOSING}`,
      "Email it with sendInfoPackage instead when they ask for it by email, or for both, or when the package is marked by email only. Then ask for their email address, saying you'll only use it to send this package.",
      CONFIRM_ADDRESS,
      `Never write a package's link or web address yourself: ${place.after} once shareInfoPackageLink says it's shared. Tell the ${place.person} ${place.there} and until when it works. ${NEVER_EARLY} When it can't be shared or sent, tell them why in a few words and offer to take a message so the team can follow up.`,
    ].join("\n");
  }
  return [
    `You can email the ${place.person} one of the business's info packages with sendInfoPackage. ${LIST_HEADING}`,
    ...infoPackageList(packages),
    `When the ${place.person} asks about something a package covers, offer to email it and ask for their email address, saying you'll only use it to send this package. ${CHOOSING}`,
    CONFIRM_ADDRESS,
    `${NEVER_EARLY} When it can't be sent, tell them why in a few words and offer to take a message so the team can follow up.`,
  ].join("\n");
}

/**
 * What the agent is told about info packages: on a website chat or a text,
 * the packages, how it gives a package's link, and how to take and confirm a
 * typed address for an email; behind GPT-Live, when a send may go, since
 * GPT-Live takes the address, and on a call from the website chat, to show the
 * link unless the caller asks for an email. Empty when it offers none.
 */
export function infoPackageGuidance(offer: ChatOffer): string {
  const packages = offeredInfoPackages(offer);
  if (!packages.length) return "";
  if (offer.channel === "web_chat" || offer.channel === "sms") return writtenGuidance(packages, linkableInfoPackages(offer).length > 0, offer.channel === "sms" ? TEXT_PLACE : CHAT_PLACE);
  if (!linkableInfoPackages(offer).length) return `You can email the caller an info package with sendInfoPackage. ${CALL_ADDRESS}`;
  return [
    "You can give the caller one of the business's info packages in two ways: shareInfoPackageLink shows its download link in the chat window on the caller's screen, and sendInfoPackage emails it.",
    "When the request asks for a package or its link and not for an email, share the link with shareInfoPackageLink: no email address is needed.",
    "Email it with sendInfoPackage when the request asks for an email, or when shareInfoPackageLink says the package only goes by email.",
    CALL_ADDRESS,
    "Never say or spell a package's link: once shareInfoPackageLink says it shows, say it's in the chat window.",
  ].join(" ");
}

/**
 * What GPT-Live's instructions know of a browser call besides the snapshot:
 * `intakeOnly`, a prospect demo, whose backend sends no package; `links`, a
 * call from the website chat, whose chat window shows a web link
 * (webAddresses.ts) and a package's download link, which GPT-Live offers when
 * a package can show one (websiteCallShowsPackageLinks); and `typing`, text
 * the caller types in that window, which the worker tells GPT-Live of
 * (live/typedMessages.ts).
 */
export type LiveOffer = { intakeOnly?: boolean | undefined; links?: boolean | undefined; typing?: boolean | undefined };

/** Whether GPT-Live offers packages as links on this call: a call from the website chat with a package that can show one. */
function offersLinks(snapshot: BusinessContextSnapshot, call: LiveOffer): boolean {
  return call.links === true && websiteCallShowsPackageLinks(snapshot, call);
}

/** GPT-Live's line among the backend's capabilities, with the packages listed under it. */
export function infoPackageCapability(snapshot: BusinessContextSnapshot, call: LiveOffer = {}): string[] {
  const packages = offeredInfoPackages({ snapshot, intakeOnly: call.intakeOnly });
  if (!packages.length) return [];
  if (offersLinks(snapshot, call)) return [`- Info packages: show the caller one of the business's info packages as a download link in the chat window on their screen, or email it to them. ${LIST_HEADING}`, ...infoPackageList(packages, "  ", true)];
  return [`- Info packages: email the caller one of the business's info packages, with links to its documents. ${LIST_HEADING}`, ...infoPackageList(packages, "  ")];
}

/** When GPT-Live hands a package to the backend. */
export function infoPackageDelegateWhen(snapshot: BusinessContextSnapshot, call: LiveOffer = {}): string[] {
  if (!offeredInfoPackages({ snapshot, intakeOnly: call.intakeOnly }).length) return [];
  if (offersLinks(snapshot, call)) return ["- The caller asks for one of the info packages, or says yes when you offer one: to show its download link in the chat window, or to email it once they confirmed their address as the info package rules say."];
  return ["- The caller asks for one of the info packages, or says yes when you offer one, and has confirmed their email address as the info package rules say."];
}

// A caller on a call from the website chat can type the address in its window
// instead. A typed address is read back too: the backend sends only to one the
// caller confirmed after the read-back.
const spellAddress = (call: LiveOffer) => call.typing
  ? "- Ask the caller to spell the address, or to type it in the chat window on their screen if that's easier. Then read it back in two parts, even when they typed it: the part before the @ letter by letter, then the part after the @. Use the caller's corrections, and read back the part they corrected."
  : "- Ask the caller to spell the address. Then read it back in two parts: the part before the @ letter by letter, then the part after the @. Use the caller's corrections, and read back the part they corrected.";
const DELEGATE_SEND = "- Only after the caller says the address is right, delegate the send with the package's name, the address written out as an email address (such as jane.doe@example.com), the caller's first name if they gave it, and that the caller confirmed the address after you read it back.";
const UNCLEAR_ADDRESS = "- If the address is still unclear after two tries, don't send anything: offer to take a message so the team can follow up.";

/**
 * How GPT-Live offers a package and takes a spoken address: spelled, read
 * back in two parts, and confirmed before the send. On a call from the
 * website chat it offers the link in the chat window first, which needs no
 * address, and never says a link.
 */
export function infoPackageLiveRules(snapshot: BusinessContextSnapshot, call: LiveOffer = {}): string {
  if (!offeredInfoPackages({ snapshot, intakeOnly: call.intakeOnly }).length) return "";
  const neverEarly = `- ${NEVER_EARLY.replace("sendInfoPackage says", "a backend result says")}`;
  if (offersLinks(snapshot, call)) {
    return [
      "Info package rules:",
      `- When the caller asks about something one of the info packages covers, offer to show it on their screen: "I can put the download link for our [package name] in the chat window on your screen. Would you like that?" ${CHOOSING}`,
      "- When they ask for it or say yes, delegate showing its link, with the package's name. No email address is needed for the link.",
      "- Offer to email it instead only when the caller asks for an email, or for both, or when the package is marked by email only. Then ask for the address, saying what it's for: \"What's the best email address for it? We'll only use it to send this package.\"",
      spellAddress(call),
      DELEGATE_SEND,
      UNCLEAR_ADDRESS,
      "- Never read out, spell or make up a package's link. When a backend result says the link is in the chat window, tell the caller it's there and until when it works.",
      neverEarly,
    ].join("\n");
  }
  return [
    "Info package rules:",
    `- When the caller asks about something one of the info packages covers, offer to email it, saying what the address is for: "I can email you our [package name]. What's the best email address for it? We'll only use it to send this package." ${CHOOSING}`,
    spellAddress(call),
    DELEGATE_SEND,
    UNCLEAR_ADDRESS,
    neverEarly,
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
  already_sent: "That package was already emailed to another address in this conversation, so it isn't sent to a second one. If they say that address was wrong, offer to take a message so the team can send it to the right one.",
  just_sent: "That package was emailed to this address a few seconds ago, so it isn't sent twice. Tell the person it can take a few minutes to arrive and to look in their spam folder too, and that you can send it again if it still doesn't come.",
  conversation_limit: `This conversation already emailed as many packages as it can. ${TAKE_MESSAGE}`,
  recipient_limit: `That address already got as many package emails as it can today. ${TAKE_MESSAGE}`,
  daily_limit: NOT_NOW,
  monthly_limit: NOT_NOW,
  test_limit: NOT_NOW,
  deployment_limit: NOT_NOW,
  visitor_limit: `Packages can't be emailed from this conversation right now. ${TAKE_MESSAGE}`,
};

const NOT_CONFIRMED = "The address hasn't been confirmed. Repeat it back to the person and ask whether it's right, then send it once they say yes.";

const LINK_NOT_NOW = `That package's link can't be shared right now. ${TAKE_MESSAGE}`;

/** Why a chat's link wasn't shared, as facts with the next step, the way REFUSED words an email's. */
const LINK_REFUSED: Record<InfoPackageLinkRefusal | "visitor_limit", string> = {
  packages_off: LINK_NOT_NOW,
  package_unavailable: LINK_NOT_NOW,
  not_ready: LINK_NOT_NOW,
  sending_paused: LINK_NOT_NOW,
  blocked: "Packages can't be shared in this conversation.",
  email_only: "That package only goes by email. Offer to email it: ask for their email address, saying you'll only use it to send this package.",
  link_off: `The team turned off the link this chat already had for that package, so it isn't shown again. ${TAKE_MESSAGE}`,
  visitor_limit: `Links can't be shared in this conversation right now. ${TAKE_MESSAGE}`,
};

/** The same on a text, whose link goes at the end of the reply. */
const TEXT_LINK_REFUSED: Record<InfoPackageLinkRefusal | "visitor_limit", string> = {
  ...LINK_REFUSED,
  link_off: `The team turned off the link this conversation already had for that package, so it isn't texted again. ${TAKE_MESSAGE}`,
};

/** The same on a call from the website chat, where GPT-Live hears them and takes an address itself. */
const CALL_LINK_REFUSED: Record<InfoPackageLinkRefusal | "visitor_limit", string> = {
  ...LINK_REFUSED,
  email_only: "That package only goes by email. Offer to email it instead.",
  link_off: `The team turned off the link this call already showed for that package, so it isn't shown again. ${TAKE_MESSAGE}`,
  visitor_limit: `Links can't be shared on this call right now. ${TAKE_MESSAGE}`,
};

/** The day a link stops working, as YYYY-MM-DD at the business, or in UTC when its time zone isn't one this runtime knows. */
function dayAt(moment: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(moment);
  } catch {
    return moment.toISOString().slice(0, 10);
  }
}

/** The result a shared link gets: where the visitor finds it and until when it works, and that the model doesn't write it. */
export function infoPackageLinkSharedText(packageName: string, worksUntil: string): string {
  return `The download link for the ${packageName} now shows in the chat, under your reply. It works until ${worksUntil}. Tell the visitor in a few words that the link is below and until when it works, without writing the link. If they would like it by email too, offer to send it.`;
}

/** The result a link texted at the end of the reply gets: where the customer finds it and until when it works, and that the model doesn't write it. */
export function infoPackageLinkTextedText(packageName: string, worksUntil: string): string {
  return `The download link for the ${packageName} goes at the end of your reply. It works until ${worksUntil}. Tell the customer in a few words that the link is below and until when it works, without writing the link. If they would like it by email too, offer to send it.`;
}

/** The result a link shown during a call from the website chat gets, which GPT-Live hears as it is (live/directAnswer.ts). */
export function infoPackageLinkShownOnCallText(packageName: string, worksUntil: string): string {
  return `The download link for the ${packageName} now shows in the chat window on the caller's screen, under the call's captions. It works until ${worksUntil}. Tell the caller in a few words that the link is there and until when it works. Never read out or spell the link. If they would like it by email too, offer to send it.`;
}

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

/** What shareInfoPackageLink does where: on a call from the website chat, in a website chat, and in a text. */
const LINK_TOOL_DESCRIPTIONS: Record<"call" | "chat" | "text", string> = {
  call: "Show the caller the download link of one of the business's info packages in the chat window on their screen, under the call's captions, with no email address needed. Only after they asked for the package or said yes when you offered it. It says whether the link shows and until when it works, or why it can't be shared. Never say or spell the link.",
  chat: "Show the visitor the download link of one of the business's info packages right here in the chat, with no email address needed. Only after they asked for the package or said yes when you offered it. It says whether the link shows under your reply and until when it works, or why it can't be shared. Never write the link yourself.",
  text: "Text the customer the download link of one of the business's info packages: it goes at the end of your reply, with no email address needed. Only after they asked for the package or said yes when you offered it. It says whether the link goes with your reply and until when it works, or why it can't be shared. Never write the link yourself.",
};

/**
 * sendInfoPackage, when the conversation's receptionist offers a package, and
 * on a website chat, a call from it or a text that can show links,
 * shareInfoPackageLink. Each email request logs info_package.requested with
 * how it went, never with the address or the person's name, and each link
 * request info_package.link_requested.
 */
export function createInfoPackageTools(context: Pick<AgentToolContext, "domain" | "snapshot" | "channel" | "callId" | "conversationId" | "intakeOnly" | "surveyChat" | "infoPackages">): ToolSet {
  const packages = offeredInfoPackages(context);
  const [first, ...rest] = packages.map((entry) => entry.name);
  if (first === undefined) return {};
  const { snapshot } = context;
  const businessId = snapshot.businessId;
  const channel = context.channel === "web_chat" ? "chat" as const : context.channel === "sms" ? "text" as const : "call" as const;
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
  const tools: ToolSet = {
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
  const linkable = linkableInfoPackages(context);
  const [firstLink, ...restLinks] = linkable.map((entry) => entry.name);
  const showLink = context.infoPackages?.onLinkShared;
  // A website chat's link goes under the reply in its conversation, a text's at the end of the reply; a call's, in the chat window it was called from, under the call.
  const onCall = context.channel === "web_voice";
  const { conversationId, callId } = context;
  const where = onCall ? (callId ? { callId } : undefined) : (conversationId ? { conversationId } : undefined);
  if (firstLink === undefined || !showLink || !where) return tools;
  const share: InfoPackageLinkSharer = context.infoPackages?.share ?? (async (request) => "callId" in request
    ? await shareInfoPackageLinkForCall(context.domain as DomainContext, request)
    : await shareInfoPackageLinkForConversation(context.domain as DomainContext, request));
  const refusals = onCall ? CALL_LINK_REFUSED : channel === "text" ? TEXT_LINK_REFUSED : LINK_REFUSED;
  const who = onCall ? { person: "caller", words: "said" } : { person: channel === "text" ? "customer" : "visitor", words: "wrote" };
  const logLink = (packageId: string, request: string, outcome: string) => logEvent("info", "info_package.link_requested", { businessId, channel, ...(onCall && callId ? { callId } : {}), ...(conversationId ? { conversationId } : {}), packageId, request, outcome });
  tools.shareInfoPackageLink = tool({
    description: LINK_TOOL_DESCRIPTIONS[channel],
    inputSchema: z.object({
      packageName: z.enum([firstLink, ...restLinks]).describe("The package's name."),
      request: z.enum(["asked", "accepted_offer"]).describe(`asked: the ${who.person} asked for this information. accepted_offer: they said yes when you offered the package.`),
      language: z.string().optional().describe("The language of the conversation as a two-letter code, such as en, fr or es, for the download page's own words."),
      evidence: z.string().optional().describe(`What the ${who.person} ${who.words} when they asked for it or accepted it, in their words, in one short sentence.`),
    }),
    execute: async (input) => {
      const chosen = linkable.find((entry) => entry.name === input.packageName)!;
      if (context.infoPackages?.linkGate && !(await context.infoPackages.linkGate())) {
        logLink(chosen.id, input.request, "visitor_limit");
        return { ok: false, reason: refusals.visitor_limit };
      }
      const outcome = await share({
        businessId,
        packageId: chosen.id,
        ...where,
        request: input.request,
        evidence: input.evidence,
        locale: input.language ?? snapshot.defaultLocale,
        receptionistId: snapshot.receptionist?.id,
      });
      logLink(chosen.id, input.request, outcome.status === "shared" ? (outcome.again ? "shared_again" : "shared") : outcome.reason);
      if (outcome.status !== "shared") return { ok: false, reason: refusals[outcome.reason] };
      // The link itself goes to the chat, never to the model.
      showLink({ packageName: outcome.packageName, token: outcome.token, expiresAt: outcome.expiresAt });
      const worksUntil = dayAt(outcome.expiresAt, snapshot.timezone);
      const status = onCall ? infoPackageLinkShownOnCallText(outcome.packageName, worksUntil) : channel === "text" ? infoPackageLinkTextedText(outcome.packageName, worksUntil) : infoPackageLinkSharedText(outcome.packageName, worksUntil);
      return { ok: true, packageName: outcome.packageName, worksUntil, status };
    },
  });
  return tools;
}
