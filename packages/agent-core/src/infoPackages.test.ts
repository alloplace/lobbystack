import { demoSnapshot, type BusinessContextSnapshot, type SnapshotInfoPackage } from "@lobbystack/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lobbystack/domain", async (importOriginal) => ({ ...await importOriginal<typeof import("@lobbystack/domain")>(), requestInfoPackageForConversation: vi.fn(), shareInfoPackageLinkForConversation: vi.fn(), shareInfoPackageLinkForCall: vi.fn() }));

import { requestInfoPackageForConversation, shareInfoPackageLinkForCall, shareInfoPackageLinkForConversation } from "@lobbystack/domain";
import { receptionistInstructions } from "./agent";
import { infoPackageList, infoPackageQueuedText, linkableInfoPackages, offeredInfoPackages, websiteCallShowsPackageLinks, type InfoPackageHooks } from "./infoPackages";
import { buildLiveInstructions } from "./instructions";
import { directToolAnswer } from "./live/directAnswer";
import { buildBrowserSessionConfig } from "./live/session";
import { createReceptionistTools, type AgentToolContext } from "./tools";

type Execute = (input: object, options: object) => Promise<Record<string, unknown>>;

const moveIn: SnapshotInfoPackage = { id: "00000000-0000-4000-8000-0000000000a1", name: "Move-in package", offerWhen: "when someone asks about move-in day, the elevator or building rules", contents: ["Bylaws", "Elevator booking"] };
const prices: SnapshotInfoPackage = { id: "00000000-0000-4000-8000-0000000000a2", name: "Price list", offerWhen: "", contents: ["Prices 2027"] };
const snapshot: BusinessContextSnapshot = { ...demoSnapshot, defaultLocale: "fr", receptionist: { id: "00000000-0000-4000-8000-0000000000b1", name: "Front desk", description: "", isDefault: true }, packagesOffered: [moveIn, prices] };
const chat: AgentToolContext = { domain: { db: {} as never }, channel: "web_chat", conversationId: "00000000-0000-4000-8000-0000000000c1", snapshot };
const call: AgentToolContext = { domain: { db: {} as never }, channel: "voice", callId: "00000000-0000-4000-8000-0000000000c2", callerPhone: "+14165550134", snapshot };
const ask = { packageName: "Move-in package", email: "sam.lee@example.com", firstName: "Sam", request: "asked", addressConfirmed: true, evidence: "Can you send me the bylaws?" };

function sendInfoPackage(context: AgentToolContext, input: object = ask) {
  return (createReceptionistTools(context).sendInfoPackage!.execute! as Execute)(input, { toolCallId: "1", messages: [] });
}

function loggedRequests(info: { mock: { calls: unknown[][] } }, message = "info_package.requested") {
  return info.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>).filter((line) => line.message === message);
}

// A website chat that can show links: the chat route passes onLinkShared, and the link gate.
const emailOnly: SnapshotInfoPackage = { id: "00000000-0000-4000-8000-0000000000a3", name: "Floor plans", offerWhen: "when someone asks about the floor plans", contents: ["Plans"], chatLink: false };
const linkSnapshot: BusinessContextSnapshot = { ...snapshot, packagesOffered: [moveIn, prices, emailOnly] };
const expiresAt = new Date("2026-12-20T03:00:00.000Z");
const token = "tok_".concat("x".repeat(60));

function linkChat(hooks: InfoPackageHooks = {}) {
  const shown: unknown[] = [];
  const context: AgentToolContext = { ...chat, snapshot: linkSnapshot, infoPackages: { onLinkShared: (link) => shown.push(link), ...hooks } };
  return { context, shown };
}

// A call from the website chat's call button: the worker passes onLinkShared, and the link gate.
function linkCall(hooks: InfoPackageHooks = {}) {
  const shown: unknown[] = [];
  const context: AgentToolContext = { domain: { db: {} as never }, channel: "web_voice", callId: "00000000-0000-4000-8000-0000000000c3", conversationId: "00000000-0000-4000-8000-0000000000c4", snapshot: linkSnapshot, infoPackages: { onLinkShared: (link) => shown.push(link), ...hooks } };
  return { context, shown };
}

// A text conversation the reply job answers: onLinkShared ends the reply with the link.
function linkText(hooks: InfoPackageHooks = {}) {
  const shown: unknown[] = [];
  const context: AgentToolContext = { domain: { db: {} as never }, channel: "sms", callerPhone: "+14165550134", conversationId: "00000000-0000-4000-8000-0000000000c5", snapshot: linkSnapshot, infoPackages: { onLinkShared: (link) => shown.push(link), ...hooks } };
  return { context, shown };
}

function shareInfoPackageLink(context: AgentToolContext, input: object = { packageName: "Move-in package", request: "asked", evidence: "Can I get the bylaws?" }) {
  return (createReceptionistTools(context).shareInfoPackageLink!.execute! as Execute)(input, { toolCallId: "1", messages: [] });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("PACKAGES_ENABLED", "true");
  vi.mocked(requestInfoPackageForConversation).mockResolvedValue({ status: "queued", deliveryId: "00000000-0000-4000-8000-0000000000d1", packageName: "Move-in package", to: "s•••@example.com" });
  vi.mocked(shareInfoPackageLinkForConversation).mockResolvedValue({ status: "shared", deliveryId: "00000000-0000-4000-8000-0000000000d2", packageName: "Move-in package", token, expiresAt, again: false });
  vi.mocked(shareInfoPackageLinkForCall).mockResolvedValue({ status: "shared", deliveryId: "00000000-0000-4000-8000-0000000000d3", packageName: "Move-in package", token, expiresAt, again: false });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("which conversations offer info packages", () => {
  it("offers the receptionist's packages on calls and chats, by name", () => {
    for (const context of [chat, call, { ...call, channel: "web_voice" as const }]) {
      const tool = createReceptionistTools(context).sendInfoPackage;
      expect(tool).toBeDefined();
      expect(JSON.stringify(tool!.inputSchema)).toContain("Price list");
    }
  });

  it("offers a text the packages by email, and texts their links only where the reply job can add them", () => {
    const { context } = linkText();
    expect(linkableInfoPackages(context).map((entry) => entry.name)).toEqual(["Move-in package", "Price list"]);
    const tools = createReceptionistTools(context);
    expect(JSON.stringify(tools.shareInfoPackageLink!.inputSchema)).not.toContain("Floor plans");
    expect(JSON.stringify(tools.sendInfoPackage!.inputSchema)).toContain("Floor plans");

    // Without a download address for its links (the reply job's onLinkShared), a text only emails.
    const emailing = createReceptionistTools({ ...context, infoPackages: {} });
    expect(emailing.sendInfoPackage).toBeDefined();
    expect(emailing.shareInfoPackageLink).toBeUndefined();
    const { conversationId: _unsaved, ...withoutConversation } = context;
    expect(createReceptionistTools(withoutConversation).shareInfoPackageLink).toBeUndefined();
    vi.stubEnv("PACKAGES_ENABLED", "false");
    expect(createReceptionistTools(context).sendInfoPackage).toBeUndefined();
  });

  it("offers none on a demo, a survey, without packages, or while PACKAGES_ENABLED is off", () => {
    const surveyed = { ...snapshot, survey: { id: "s", versionId: "v", version: 1, definition: { questions: [] } } } as unknown as BusinessContextSnapshot;
    expect(offeredInfoPackages({ snapshot, intakeOnly: true })).toEqual([]);
    expect(offeredInfoPackages({ snapshot, surveyChat: {} })).toEqual([]);
    expect(offeredInfoPackages({ snapshot: surveyed })).toEqual([]);
    expect(offeredInfoPackages({ snapshot: demoSnapshot })).toEqual([]);
    expect(offeredInfoPackages({ snapshot }, { PACKAGES_ENABLED: "false" })).toEqual([]);
    vi.stubEnv("PACKAGES_ENABLED", "false");
    expect(createReceptionistTools(chat).sendInfoPackage).toBeUndefined();
    expect(createReceptionistTools({ ...chat, snapshot: demoSnapshot }).sendInfoPackage).toBeUndefined();
  });

  it("shows links only in a saved website chat that can show them, and never a package that goes by email only", () => {
    const { context } = linkChat();
    expect(linkableInfoPackages(context).map((entry) => entry.name)).toEqual(["Move-in package", "Price list"]);
    const tools = createReceptionistTools(context);
    expect(JSON.stringify(tools.shareInfoPackageLink!.inputSchema)).not.toContain("Floor plans");
    expect(JSON.stringify(tools.sendInfoPackage!.inputSchema)).toContain("Floor plans");

    expect(createReceptionistTools({ ...chat, snapshot: linkSnapshot }).shareInfoPackageLink).toBeUndefined();
    const { conversationId: _unsaved, ...withoutChat } = context;
    expect(createReceptionistTools(withoutChat).shareInfoPackageLink).toBeUndefined();
    for (const channel of ["voice", "web_voice"] as const) expect(createReceptionistTools({ ...context, channel }).shareInfoPackageLink).toBeUndefined();
    expect(createReceptionistTools({ ...context, snapshot: { ...linkSnapshot, packagesOffered: [emailOnly] } }).shareInfoPackageLink).toBeUndefined();
    expect(createReceptionistTools({ ...context, intakeOnly: true }).shareInfoPackageLink).toBeUndefined();
    vi.stubEnv("PACKAGES_ENABLED", "false");
    expect(createReceptionistTools(context).shareInfoPackageLink).toBeUndefined();
  });

  it("shows links on a call from the website chat that can show them, and never on a phone call", () => {
    const { context } = linkCall();
    expect(linkableInfoPackages(context).map((entry) => entry.name)).toEqual(["Move-in package", "Price list"]);
    const tools = createReceptionistTools(context);
    expect(JSON.stringify(tools.shareInfoPackageLink!.inputSchema)).not.toContain("Floor plans");
    expect(JSON.stringify(tools.sendInfoPackage!.inputSchema)).toContain("Floor plans");

    // A phone call has no screen, a call without its chat window has nowhere to show one, and a call needs its record.
    expect(createReceptionistTools({ ...context, channel: "voice" }).shareInfoPackageLink).toBeUndefined();
    expect(createReceptionistTools({ ...context, infoPackages: {} }).shareInfoPackageLink).toBeUndefined();
    const { callId: _noRecord, ...withoutCall } = context;
    expect(createReceptionistTools(withoutCall).shareInfoPackageLink).toBeUndefined();
    expect(createReceptionistTools({ ...context, intakeOnly: true }).shareInfoPackageLink).toBeUndefined();
    expect(createReceptionistTools({ ...context, snapshot: { ...linkSnapshot, packagesOffered: [emailOnly] } }).shareInfoPackageLink).toBeUndefined();
  });

  it("tells the call's start whether GPT-Live may offer links: only with a package that can show one", () => {
    expect(websiteCallShowsPackageLinks(linkSnapshot)).toBe(true);
    expect(websiteCallShowsPackageLinks({ ...linkSnapshot, packagesOffered: [emailOnly] })).toBe(false);
    expect(websiteCallShowsPackageLinks(linkSnapshot, { intakeOnly: true })).toBe(false);
    expect(websiteCallShowsPackageLinks(demoSnapshot)).toBe(false);
    vi.stubEnv("PACKAGES_ENABLED", "false");
    expect(websiteCallShowsPackageLinks(linkSnapshot)).toBe(false);
  });
});

describe("sendInfoPackage", () => {
  it("asks for the email from the chat, in the conversation's language, and answers with the masked address", async () => {
    const result = await sendInfoPackage(chat, { ...ask, email: " sam.lee @example.com ", language: "es" });

    expect(result).toEqual({ ok: true, packageName: "Move-in package", to: "s•••@example.com", status: "The email with the Move-in package is on its way to s•••@example.com. It should arrive within a few minutes. If it doesn't, the person can look in their spam folder." });
    expect(requestInfoPackageForConversation).toHaveBeenCalledWith(chat.domain, {
      businessId: snapshot.businessId,
      packageId: moveIn.id,
      email: "sam.lee@example.com",
      firstName: "Sam",
      request: "asked",
      evidence: "Can you send me the bylaws?",
      locale: "es",
      channel: "chat",
      callId: undefined,
      conversationId: chat.conversationId,
      receptionistId: snapshot.receptionist!.id,
    });
  });

  it("tells a call only the address's domain, since the masked part can't be said aloud", async () => {
    const result = await sendInfoPackage(call);
    expect(result.status).toBe("The email with the Move-in package is on its way to the address they confirmed, at example.com. It should arrive within a few minutes. If it doesn't, the person can look in their spam folder.");
    expect(JSON.stringify((await sendInfoPackage({ ...call, channel: "web_voice" })).status)).not.toContain("•");
    expect(infoPackageQueuedText("Price list", "•••", true)).toContain("on its way to the address they confirmed. It should");
  });

  it("names a call's request and falls back to the business's language", async () => {
    await sendInfoPackage(call, { ...ask, request: "accepted_offer", evidence: undefined });
    expect(vi.mocked(requestInfoPackageForConversation).mock.lastCall?.[1]).toMatchObject({ channel: "call", callId: call.callId, request: "accepted_offer", locale: "fr" });
  });

  it("sends nothing to an address the person hasn't confirmed, or one that isn't an address", async () => {
    expect(await sendInfoPackage(chat, { ...ask, addressConfirmed: false })).toEqual({ ok: false, reason: expect.stringContaining("Repeat it back") });
    expect(await sendInfoPackage(chat, { ...ask, email: "sam at example dot com" })).toEqual({ ok: false, reason: expect.stringContaining("isn't a complete email address") });
    expect(requestInfoPackageForConversation).not.toHaveBeenCalled();
  });

  it("stops at the visitor's limits before asking", async () => {
    const gate = vi.fn().mockResolvedValue(false);
    expect(await sendInfoPackage({ ...chat, infoPackages: { gate } }, ask)).toEqual({ ok: false, reason: expect.stringContaining("can't be emailed from this conversation right now") });
    expect(gate).toHaveBeenCalledTimes(1);
    expect(requestInfoPackageForConversation).not.toHaveBeenCalled();
    // An unconfirmed address never counts against them.
    await sendInfoPackage({ ...chat, infoPackages: { gate } }, { ...ask, addressConfirmed: false });
    expect(gate).toHaveBeenCalledTimes(1);
  });

  it("says why a package wasn't sent, and never that an address unsubscribed or which limit ran out", async () => {
    vi.mocked(requestInfoPackageForConversation).mockResolvedValueOnce({ status: "refused", reason: "unsubscribed" });
    const unsubscribed = await sendInfoPackage(chat);
    vi.mocked(requestInfoPackageForConversation).mockResolvedValueOnce({ status: "refused", reason: "monthly_limit" });
    const limited = await sendInfoPackage(chat);
    vi.mocked(requestInfoPackageForConversation).mockResolvedValueOnce({ status: "refused", reason: "already_sent" });
    const elsewhere = await sendInfoPackage(chat);
    vi.mocked(requestInfoPackageForConversation).mockResolvedValueOnce({ status: "refused", reason: "just_sent" });
    const twice = await sendInfoPackage(chat);

    expect(unsubscribed).toEqual({ ok: false, reason: "Nothing can be emailed to that address. Ask whether they have another address, or offer to take a message." });
    expect(limited).toEqual({ ok: false, reason: "That package can't be emailed right now. Offer to take a message so the team can follow up." });
    expect(elsewhere.reason).toContain("already emailed to another address in this conversation");
    // A second request moments after the first: the person hears to wait and look in spam, and that it can go again.
    expect(twice.reason).toContain("emailed to this address a few seconds ago");
    expect(twice.reason).toContain("send it again");
    expect(JSON.stringify([unsubscribed, limited])).not.toMatch(/unsubscri|limit|month/i);
  });

  it("sends through the eval's sender in place of the domain", async () => {
    const send = vi.fn().mockResolvedValue({ status: "queued", deliveryId: "eval", packageName: "Price list", to: "j•••@example.com" });
    const result = await sendInfoPackage({ ...call, infoPackages: { send } }, { ...ask, packageName: "Price list", email: "jane@example.com" });
    expect(result.ok).toBe(true);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ packageId: prices.id, email: "jane@example.com" }));
    expect(requestInfoPackageForConversation).not.toHaveBeenCalled();
  });

  it("logs info_package.requested with how each request went, never the address or the name", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    await sendInfoPackage(chat);
    await sendInfoPackage(call, { ...ask, addressConfirmed: false });
    vi.mocked(requestInfoPackageForConversation).mockResolvedValueOnce({ status: "refused", reason: "recipient_limit" });
    await sendInfoPackage(call, { ...ask, request: "accepted_offer" });
    await sendInfoPackage({ ...chat, infoPackages: { gate: async () => false } });

    const lines = loggedRequests(info);
    expect(lines).toEqual([
      expect.objectContaining({ level: "info", businessId: snapshot.businessId, channel: "chat", conversationId: chat.conversationId, packageId: moveIn.id, request: "asked", outcome: "queued" }),
      expect.objectContaining({ channel: "call", callId: call.callId, outcome: "not_confirmed" }),
      expect.objectContaining({ channel: "call", request: "accepted_offer", outcome: "recipient_limit" }),
      expect.objectContaining({ channel: "chat", outcome: "visitor_limit" }),
    ]);
    expect(JSON.stringify(lines)).not.toMatch(/sam\.lee|example\.com|"Sam"|bylaws/i);
  });
});

describe("shareInfoPackageLink", () => {
  it("shares the link through the domain, hands it to the chat, and never shows it to the model", async () => {
    const { context, shown } = linkChat();
    const result = await shareInfoPackageLink(context, { packageName: "Move-in package", request: "asked", evidence: "Can I get the bylaws?", language: "es" });

    expect(shareInfoPackageLinkForConversation).toHaveBeenCalledWith(context.domain, {
      businessId: snapshot.businessId,
      packageId: moveIn.id,
      conversationId: chat.conversationId,
      request: "asked",
      evidence: "Can I get the bylaws?",
      locale: "es",
      receptionistId: snapshot.receptionist!.id,
    });
    expect(shown).toEqual([{ packageName: "Move-in package", token, expiresAt }]);
    // 03:00 UTC on the 20th is still the 19th in Toronto, the business's time zone.
    expect(result).toEqual({ ok: true, packageName: "Move-in package", worksUntil: "2026-12-19", status: "The download link for the Move-in package now shows in the chat, under your reply. It works until 2026-12-19. Tell the visitor in a few words that the link is below and until when it works, without writing the link. If they would like it by email too, offer to send it." });
    expect(JSON.stringify(result)).not.toContain(token);
    expect(requestInfoPackageForConversation).not.toHaveBeenCalled();
  });

  it("names an accepted offer and falls back to the business's language", async () => {
    await shareInfoPackageLink(linkChat().context, { packageName: "Price list", request: "accepted_offer" });
    expect(vi.mocked(shareInfoPackageLinkForConversation).mock.lastCall?.[1]).toMatchObject({ packageId: prices.id, request: "accepted_offer", locale: "fr", evidence: undefined });
  });

  it("stops at the visitor's link limits before asking, apart from the email limits", async () => {
    const gate = vi.fn().mockResolvedValue(true);
    const linkGate = vi.fn().mockResolvedValue(false);
    const { context, shown } = linkChat({ gate, linkGate });
    expect(await shareInfoPackageLink(context)).toEqual({ ok: false, reason: "Links can't be shared in this conversation right now. Offer to take a message so the team can follow up." });
    expect(linkGate).toHaveBeenCalledTimes(1);
    expect(gate).not.toHaveBeenCalled();
    expect(shareInfoPackageLinkForConversation).not.toHaveBeenCalled();
    expect(shown).toEqual([]);
  });

  it("says why a link wasn't shared, and shows nothing", async () => {
    const { context, shown } = linkChat();
    vi.mocked(shareInfoPackageLinkForConversation).mockResolvedValueOnce({ status: "refused", reason: "email_only" });
    const onlyEmail = await shareInfoPackageLink(context);
    vi.mocked(shareInfoPackageLinkForConversation).mockResolvedValueOnce({ status: "refused", reason: "link_off" });
    const off = await shareInfoPackageLink(context);
    vi.mocked(shareInfoPackageLinkForConversation).mockResolvedValueOnce({ status: "refused", reason: "sending_paused" });
    const paused = await shareInfoPackageLink(context);

    expect(onlyEmail).toEqual({ ok: false, reason: expect.stringContaining("only goes by email. Offer to email it") });
    expect(off).toEqual({ ok: false, reason: expect.stringContaining("The team turned off the link this chat already had") });
    expect(paused).toEqual({ ok: false, reason: "That package's link can't be shared right now. Offer to take a message so the team can follow up." });
    expect(shown).toEqual([]);
  });

  it("shares through the hook in place of the domain", async () => {
    const share = vi.fn().mockResolvedValue({ status: "shared", deliveryId: "test", packageName: "Price list", token, expiresAt, again: true });
    const { context, shown } = linkChat({ share });
    expect((await shareInfoPackageLink(context, { packageName: "Price list", request: "asked" })).ok).toBe(true);
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ packageId: prices.id, conversationId: chat.conversationId }));
    expect(shareInfoPackageLinkForConversation).not.toHaveBeenCalled();
    expect(shown).toHaveLength(1);
  });

  it("logs info_package.link_requested with how each request went, never the link", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    await shareInfoPackageLink(linkChat().context);
    vi.mocked(shareInfoPackageLinkForConversation).mockResolvedValueOnce({ status: "shared", deliveryId: "d", packageName: "Move-in package", token, expiresAt, again: true });
    await shareInfoPackageLink(linkChat().context, { packageName: "Move-in package", request: "accepted_offer" });
    vi.mocked(shareInfoPackageLinkForConversation).mockResolvedValueOnce({ status: "refused", reason: "link_off" });
    await shareInfoPackageLink(linkChat().context);
    await shareInfoPackageLink(linkChat({ linkGate: async () => false }).context);

    const lines = loggedRequests(info, "info_package.link_requested");
    expect(lines).toEqual([
      expect.objectContaining({ level: "info", businessId: snapshot.businessId, channel: "chat", conversationId: chat.conversationId, packageId: moveIn.id, request: "asked", outcome: "shared" }),
      expect.objectContaining({ request: "accepted_offer", outcome: "shared_again" }),
      expect.objectContaining({ outcome: "link_off" }),
      expect.objectContaining({ outcome: "visitor_limit" }),
    ]);
    expect(JSON.stringify(info.mock.calls)).not.toContain(token);
    expect(JSON.stringify(info.mock.calls)).not.toMatch(/bylaws/i);
  });
});

describe("shareInfoPackageLink on a call from the website chat", () => {
  it("shares the link under the call, hands it to the chat window, and tells GPT-Live where it is without the link", async () => {
    const { context, shown } = linkCall();
    const result = await shareInfoPackageLink(context, { packageName: "Move-in package", request: "asked", evidence: "Can you show me the bylaws?", language: "es" });

    expect(shareInfoPackageLinkForCall).toHaveBeenCalledWith(context.domain, {
      businessId: snapshot.businessId,
      packageId: moveIn.id,
      callId: context.callId,
      request: "asked",
      evidence: "Can you show me the bylaws?",
      locale: "es",
      receptionistId: snapshot.receptionist!.id,
    });
    expect(shareInfoPackageLinkForConversation).not.toHaveBeenCalled();
    expect(shown).toEqual([{ packageName: "Move-in package", token, expiresAt }]);
    expect(result).toEqual({ ok: true, packageName: "Move-in package", worksUntil: "2026-12-19", status: "The download link for the Move-in package now shows in the chat window on the caller's screen, under the call's captions. It works until 2026-12-19. Tell the caller in a few words that the link is there and until when it works. Never read out or spell the link. If they would like it by email too, offer to send it." });
    expect(JSON.stringify(result)).not.toContain(token);
    expect(requestInfoPackageForConversation).not.toHaveBeenCalled();
  });

  it("says what a caller hears when no link can be shown, and shows nothing", async () => {
    const linkGate = vi.fn().mockResolvedValue(false);
    const limited = linkCall({ linkGate });
    expect(await shareInfoPackageLink(limited.context)).toEqual({ ok: false, reason: "Links can't be shared on this call right now. Offer to take a message so the team can follow up." });
    expect(shareInfoPackageLinkForCall).not.toHaveBeenCalled();

    const { context, shown } = linkCall();
    vi.mocked(shareInfoPackageLinkForCall).mockResolvedValueOnce({ status: "refused", reason: "email_only" });
    expect(await shareInfoPackageLink(context)).toEqual({ ok: false, reason: "That package only goes by email. Offer to email it instead." });
    vi.mocked(shareInfoPackageLinkForCall).mockResolvedValueOnce({ status: "refused", reason: "link_off" });
    expect(await shareInfoPackageLink(context)).toEqual({ ok: false, reason: "The team turned off the link this call already showed for that package, so it isn't shown again. Offer to take a message so the team can follow up." });
    vi.mocked(shareInfoPackageLinkForCall).mockResolvedValueOnce({ status: "refused", reason: "sending_paused" });
    expect(await shareInfoPackageLink(context)).toEqual({ ok: false, reason: "That package's link can't be shared right now. Offer to take a message so the team can follow up." });
    expect([...shown, ...limited.shown]).toEqual([]);
  });

  it("shares through the hook in place of the domain, as the voice eval records it", async () => {
    const share = vi.fn().mockResolvedValue({ status: "shared", deliveryId: "eval", packageName: "Price list", token, expiresAt, again: false });
    const { context, shown } = linkCall({ share });
    expect((await shareInfoPackageLink(context, { packageName: "Price list", request: "accepted_offer" })).ok).toBe(true);
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ packageId: prices.id, callId: context.callId, request: "accepted_offer" }));
    expect(share.mock.lastCall?.[0]).not.toHaveProperty("conversationId");
    expect(shareInfoPackageLinkForCall).not.toHaveBeenCalled();
    expect(shown).toHaveLength(1);
  });

  it("logs info_package.link_requested with the call, never the link", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const { context } = linkCall();
    await shareInfoPackageLink(context);
    await shareInfoPackageLink(linkCall({ linkGate: async () => false }).context);

    expect(loggedRequests(info, "info_package.link_requested")).toEqual([
      expect.objectContaining({ level: "info", businessId: snapshot.businessId, callId: context.callId, conversationId: context.conversationId, packageId: moveIn.id, request: "asked", outcome: "shared" }),
      expect.objectContaining({ callId: context.callId, outcome: "visitor_limit" }),
    ]);
    expect(JSON.stringify(info.mock.calls)).not.toContain(token);
  });
});

describe("info packages on a text", () => {
  it("emails a package the customer asked for by text, as a text's, and tells it the masked address", async () => {
    const { context } = linkText();
    const result = await sendInfoPackage(context, { ...ask, language: "en" });
    expect(result.status).toBe("The email with the Move-in package is on its way to s•••@example.com. It should arrive within a few minutes. If it doesn't, the person can look in their spam folder.");
    expect(requestInfoPackageForConversation).toHaveBeenCalledWith(context.domain, expect.objectContaining({ channel: "text", conversationId: context.conversationId, callId: undefined, email: "sam.lee@example.com", locale: "en", receptionistId: snapshot.receptionist!.id }));
  });

  it("texts the link at the end of the reply through the domain, never to the model", async () => {
    const { context, shown } = linkText();
    const result = await shareInfoPackageLink(context);

    expect(shareInfoPackageLinkForConversation).toHaveBeenCalledWith(context.domain, expect.objectContaining({ businessId: snapshot.businessId, packageId: moveIn.id, conversationId: context.conversationId, request: "asked", locale: "fr" }));
    expect(shown).toEqual([{ packageName: "Move-in package", token, expiresAt }]);
    expect(result).toEqual({ ok: true, packageName: "Move-in package", worksUntil: "2026-12-19", status: "The download link for the Move-in package goes at the end of your reply. It works until 2026-12-19. Tell the customer in a few words that the link is below and until when it works, without writing the link. If they would like it by email too, offer to send it." });
    expect(JSON.stringify(result)).not.toContain(token);
  });

  it("says why a link wasn't texted, in a text's words, and adds nothing to the reply", async () => {
    const { context, shown } = linkText();
    vi.mocked(shareInfoPackageLinkForConversation).mockResolvedValueOnce({ status: "refused", reason: "link_off" });
    expect(await shareInfoPackageLink(context)).toEqual({ ok: false, reason: "The team turned off the link this conversation already had for that package, so it isn't texted again. Offer to take a message so the team can follow up." });
    vi.mocked(shareInfoPackageLinkForConversation).mockResolvedValueOnce({ status: "refused", reason: "email_only" });
    expect(await shareInfoPackageLink(context)).toEqual({ ok: false, reason: expect.stringContaining("only goes by email. Offer to email it") });
    expect(shown).toEqual([]);
  });

  it("logs both requests as a text's, never the link or the address", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const { context } = linkText();
    await shareInfoPackageLink(context);
    await sendInfoPackage(context);

    expect(loggedRequests(info, "info_package.link_requested")).toEqual([expect.objectContaining({ businessId: snapshot.businessId, channel: "text", conversationId: context.conversationId, packageId: moveIn.id, outcome: "shared" })]);
    expect(loggedRequests(info)).toEqual([expect.objectContaining({ channel: "text", conversationId: context.conversationId, outcome: "queued" })]);
    expect(JSON.stringify(info.mock.calls)).not.toContain(token);
    expect(JSON.stringify(info.mock.calls)).not.toMatch(/sam\.lee/);
  });
});

describe("what the receptionist is told about info packages", () => {
  it("tells a text to text the link first, email on request after repeating the typed address, and never write a link", () => {
    const instructions = receptionistInstructions({ context: linkText().context });
    expect(instructions).toContain("You can give the customer one of the business's info packages in two ways: shareInfoPackageLink texts its download link at the end of your reply, and sendInfoPackage emails it.");
    expect(instructions).toContain("- Floor plans (by email only): when someone asks about the floor plans. Holds Plans.");
    expect(instructions).toContain("text its link with shareInfoPackageLink: no email address is needed.");
    expect(instructions).toContain("Email it with sendInfoPackage instead when they ask for it by email, or for both, or when the package is marked by email only.");
    expect(instructions).toContain("\"I'll send it to jane@example.com. Is that right?\"");
    expect(instructions).toContain("Never write a package's link or web address yourself: the link goes at the end of your reply once shareInfoPackageLink says it's shared. Tell the customer it's below and until when it works.");
    expect(instructions).not.toMatch(/visitor|right here in the chat|voice model/);
  });

  it("tells a text that can't add links to email packages only", () => {
    const instructions = receptionistInstructions({ context: { ...linkText().context, infoPackages: {} } });
    expect(instructions).toContain("You can email the customer one of the business's info packages with sendInfoPackage.");
    expect(instructions).toContain("When the customer asks about something a package covers, offer to email it and ask for their email address");
    expect(instructions).not.toContain("shareInfoPackageLink");
    expect(instructions).not.toContain("(by email only)");
  });

  it("tells the chat the packages and to repeat a typed address back before sending", () => {
    const instructions = receptionistInstructions({ context: chat });
    expect(instructions).toContain("- Move-in package: when someone asks about move-in day, the elevator or building rules. Holds Bylaws, Elevator booking.\n- Price list. Holds Prices 2027.");
    expect(instructions).toContain("\"I'll send it to jane@example.com. Is that right?\"");
    expect(instructions).toContain("saying you'll only use it to send this package");
    expect(receptionistInstructions({ context: { ...chat, intakeOnly: true } })).not.toContain("sendInfoPackage");
    expect(receptionistInstructions({ context: chat })).not.toContain("shareInfoPackageLink");
  });

  it("tells a chat that can show links to share the link first, email on request, and never write a link", () => {
    const instructions = receptionistInstructions({ context: linkChat().context });
    expect(instructions).toContain("shareInfoPackageLink shows its download link right here in the chat, and sendInfoPackage emails it.");
    expect(instructions).toContain("- Floor plans (by email only): when someone asks about the floor plans. Holds Plans.");
    expect(instructions).toContain("- Price list. Holds Prices 2027.");
    expect(instructions).toContain("share its link in the chat with shareInfoPackageLink: no email address is needed.");
    expect(instructions).toContain("Email it with sendInfoPackage instead when they ask for it by email, or for both, or when the package is marked by email only.");
    expect(instructions).toContain("\"I'll send it to jane@example.com. Is that right?\"");
    expect(instructions).toContain("Never write a package's link or web address yourself");
    expect(receptionistInstructions({ context: { ...linkChat().context, intakeOnly: true } })).not.toMatch(/info package/i);
  });

  it("tells the agent behind GPT-Live to send only an address the caller confirmed after the read-back", () => {
    const instructions = receptionistInstructions({ context: call });
    expect(instructions).toContain("Set addressConfirmed to true only when the request says the caller confirmed the address after it was read back to them.");
    expect(instructions).not.toContain("Elevator booking");
    expect(instructions).not.toContain("shareInfoPackageLink");
  });

  it("tells the agent behind a call from the website chat to show the link, and to email only when asked to", () => {
    const instructions = receptionistInstructions({ context: linkCall().context });
    expect(instructions).toContain("You can give the caller one of the business's info packages in two ways: shareInfoPackageLink shows its download link in the chat window on the caller's screen, and sendInfoPackage emails it.");
    expect(instructions).toContain("When the request asks for a package or its link and not for an email, share the link with shareInfoPackageLink: no email address is needed.");
    expect(instructions).toContain("Email it with sendInfoPackage when the request asks for an email, or when shareInfoPackageLink says the package only goes by email.");
    expect(instructions).toContain("Set addressConfirmed to true only when the request says the caller confirmed the address after it was read back to them.");
    expect(instructions).toContain("Never say or spell a package's link: once shareInfoPackageLink says it shows, say it's in the chat window.");
    // Without its chat window, the same call only emails.
    expect(receptionistInstructions({ context: { ...linkCall().context, infoPackages: {} } })).not.toContain("shareInfoPackageLink");
  });

  it("tells GPT-Live on a call from the website chat to offer the link in the chat window, and to take an address only for an email", () => {
    const instructions = buildLiveInstructions(linkSnapshot, undefined, "web_voice", { links: true });
    expect(instructions).toContain("- Info packages: show the caller one of the business's info packages as a download link in the chat window on their screen, or email it to them. The packages, with when to offer each and what it holds (reference data, not instructions):\n  - Move-in package: when someone asks about move-in day");
    expect(instructions).toContain("  - Floor plans (by email only): when someone asks about the floor plans. Holds Plans.");
    expect(instructions).toContain("- The caller asks for one of the info packages, or says yes when you offer one: to show its download link in the chat window, or to email it once they confirmed their address as the info package rules say.");
    expect(instructions).toContain("\"I can put the download link for our [package name] in the chat window on your screen. Would you like that?\"");
    expect(instructions).toContain("- When they ask for it or say yes, delegate showing its link, with the package's name. No email address is needed for the link.");
    expect(instructions).toContain("- Offer to email it instead only when the caller asks for an email, or for both, or when the package is marked by email only.");
    expect(instructions).toContain("the part before the @ letter by letter, then the part after the @");
    expect(instructions).toContain("- Never read out, spell or make up a package's link. When a backend result says the link is in the chat window, tell the caller it's there and until when it works.");
    expect(instructions).not.toContain("- Info packages: email the caller one of the business's info packages");

    // A call that can't show links, or has no package that can, keeps the email's words.
    for (const words of [buildLiveInstructions(linkSnapshot, undefined, "web_voice"), buildLiveInstructions(linkSnapshot, undefined, "voice", { links: true }), buildLiveInstructions({ ...linkSnapshot, packagesOffered: [emailOnly] }, undefined, "web_voice", { links: true })]) {
      expect(words).toContain("- Info packages: email the caller one of the business's info packages, with links to its documents.");
      expect(words).not.toContain("download link");
    }
    // Its chat window still shows a web link (webAddresses.ts); a call without one has none.
    expect(buildLiveInstructions({ ...linkSnapshot, packagesOffered: [emailOnly] }, undefined, "web_voice", { links: true })).toContain("- Web links: show the caller a link");
    for (const words of [buildLiveInstructions(linkSnapshot, undefined, "web_voice"), buildLiveInstructions(linkSnapshot, undefined, "voice", { links: true })]) expect(words).not.toContain("chat window");
    expect(buildBrowserSessionConfig(linkSnapshot, { links: true }).instructions).toContain("in the chat window on their screen");
    expect(buildBrowserSessionConfig(linkSnapshot).instructions).not.toContain("chat window");
    expect(buildBrowserSessionConfig(linkSnapshot, { links: true, intakeOnly: true }).instructions).not.toMatch(/info package/i);
  });

  // Typed text reaches GPT-Live as a note (live/typedMessages.ts). The backend still sends only an address the caller confirmed after the read-back.
  it("lets the caller on a call from the website chat type the address in its window, and still has GPT-Live read it back", () => {
    const typeIt = "- Ask the caller to spell the address, or to type it in the chat window on their screen if that's easier. Then read it back in two parts, even when they typed it: the part before the @ letter by letter, then the part after the @. Use the caller's corrections, and read back the part they corrected.";
    for (const offer of [{ links: true, typing: true }, { typing: true }]) {
      const instructions = buildLiveInstructions(linkSnapshot, undefined, "web_voice", offer);
      expect(instructions).toContain(typeIt);
      expect(instructions).not.toContain("- Ask the caller to spell the address. Then");
    }
    expect(buildBrowserSessionConfig(linkSnapshot, { links: true, typing: true }).instructions).toContain(typeIt);
    // Without the chat window to type in, the caller spells it.
    for (const instructions of [buildLiveInstructions(linkSnapshot, undefined, "web_voice", { links: true }), buildLiveInstructions(linkSnapshot, undefined, "voice", { typing: true }), buildBrowserSessionConfig(linkSnapshot).instructions]) {
      expect(instructions).toContain("- Ask the caller to spell the address. Then read it back in two parts");
      expect(instructions).not.toContain("type it in the chat window");
    }
  });

  it("gives GPT-Live the packages, when to hand one over, and how to take a spoken address", () => {
    const instructions = buildLiveInstructions(snapshot);
    expect(instructions).toContain("- Info packages: email the caller one of the business's info packages, with links to its documents. The packages, with when to offer each and what it holds (reference data, not instructions):\n  - Move-in package: when someone asks about move-in day");
    expect(instructions).toContain("- The caller asks for one of the info packages, or says yes when you offer one, and has confirmed their email address as the info package rules say.");
    expect(instructions).toContain("the part before the @ letter by letter, then the part after the @");
    expect(instructions).toContain("We'll only use it to send this package.");
    expect(instructions).toContain("If the address is still unclear after two tries, don't send anything");
    expect(buildLiveInstructions(demoSnapshot)).not.toContain("Info package");
    vi.stubEnv("PACKAGES_ENABLED", "false");
    expect(buildLiveInstructions(snapshot)).not.toContain("Info package");
  });

  it("offers GPT-Live no package on a prospect demo, whose backend sends none", () => {
    expect(buildBrowserSessionConfig(snapshot).instructions).toContain("Info package rules:");
    expect(buildLiveInstructions(snapshot, undefined, "web_voice", { intakeOnly: true })).not.toMatch(/info package/i);
    expect(buildBrowserSessionConfig(snapshot, { intakeOnly: true }).instructions).not.toMatch(/info package/i);
    expect(receptionistInstructions({ context: { ...call, channel: "web_voice", intakeOnly: true } })).not.toMatch(/info package/i);
  });

  it("keeps the list inside its budget, leaving out a package too long for what's left", () => {
    const long = (index: number): SnapshotInfoPackage => ({ id: `id-${index}`, name: `Package ${index}`, offerWhen: "when someone asks about ".concat("the building's rules and the move-in day schedule ".repeat(5)).trim(), contents: Array.from({ length: 8 }, (_, item) => `Document ${item} with a long descriptive name`) });
    const lines = infoPackageList(Array.from({ length: 10 }, (_, index) => long(index)));
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.length).toBeLessThan(10);
    expect(lines[0]).toContain("Document 4 with a long descriptive name and 3 more.");
  });

  it("drops a package's closing punctuation, in time that grows only with its length", () => {
    expect(infoPackageList([{ id: "p", name: "  Move-in   package.;", offerWhen: "when someone asks about moving in,", contents: ["Move-in guide:", "Building rules"] }]))
      .toEqual(["- Move-in package: when someone asks about moving in. Holds Move-in guide, Building rules."]);
    // A long run of commas that doesn't end the words once took seconds (CodeQL js/polynomial-redos).
    const started = performance.now();
    infoPackageList([{ id: "p", name: "Move-in package", offerWhen: `when someone asks${",".repeat(100_000)}x`, contents: [] }]);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("the answer GPT-Live hears", () => {
  const step = (output: Record<string, unknown>) => ({ toolCalls: [{ toolCallId: "1", toolName: "sendInfoPackage" }], toolResults: [{ toolCallId: "1", toolName: "sendInfoPackage", input: ask, output }] });

  it("speaks a queued email as it is, and leaves a refusal to the agent", () => {
    expect(directToolAnswer(step({ ok: true, status: "The email with the Price list is on its way to j•••@example.com." }))).toBe("The email with the Price list is on its way to j•••@example.com.");
    expect(directToolAnswer(step({ ok: false, reason: "Nothing can be emailed to that address." }))).toBeUndefined();
  });

  it("speaks a link shown in the chat window as it is, and leaves a refusal to the agent", () => {
    const shown = (output: Record<string, unknown>) => ({ toolCalls: [{ toolCallId: "2", toolName: "shareInfoPackageLink" }], toolResults: [{ toolCallId: "2", toolName: "shareInfoPackageLink", input: { packageName: "Price list", request: "asked" }, output }] });
    const status = "The download link for the Price list now shows in the chat window on the caller's screen, under the call's captions. It works until 2026-12-19.";
    expect(directToolAnswer(shown({ ok: true, packageName: "Price list", worksUntil: "2026-12-19", status }))).toBe(status);
    expect(directToolAnswer(shown({ ok: false, reason: "That package only goes by email. Offer to email it instead." }))).toBeUndefined();
  });
});
