import { demoSnapshot, type BusinessContextSnapshot } from "@lobbystack/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lobbystack/domain", async (importOriginal) => ({ ...await importOriginal<typeof import("@lobbystack/domain")>(), searchKnowledgeEvidence: vi.fn() }));

import { searchKnowledgeEvidence } from "@lobbystack/domain";
import { receptionistInstructions } from "./agent";
import { buildAgentInstructions, buildLiveInstructions } from "./instructions";
import { directToolAnswer } from "./live/directAnswer";
import { createReceptionistTools, type AgentToolContext } from "./tools";
import { foundWebAddresses, KnownWebAddresses, webAddressShownText, type WebAddressHooks } from "./webAddresses";

type Execute = (input: object, options: object) => Promise<Record<string, unknown>>;

// The business's facts name its site and its sign-up page; a package's items never count.
const snapshot: BusinessContextSnapshot = {
  ...demoSnapshot,
  publicPageUrl: "https://app.example.org/profile/maple",
  knowledgeSnippets: [
    { id: "s1", title: "Accounts", content: "Create your account at https://www.maple.example.com/signup. Questions? Visit help.maple.example.com or write to team@mail.example.net.", tags: [], priority: 1 },
  ],
  packagesOffered: [{ id: "p1", name: "Brochure", offerWhen: "", contents: ["https://files.example.com/brochure.pdf"] }],
};

const passage = (title: string, content: string, sourceUrl: string | null = null) => ({ chunkId: title, documentId: title, title, content, sourceUrl, sourceRevision: 1, sequence: 0 });
const evidence = (...matches: ReturnType<typeof passage>[]) => ({ matches, mode: "hybrid" as const, outcome: matches.length ? "found" as const : "empty" as const, durationMs: 1 });

function windowCall(show: WebAddressHooks["show"] = async () => true): AgentToolContext {
  return { domain: { db: {} as never }, channel: "web_voice", callId: "00000000-0000-4000-8000-0000000000c1", snapshot, webAddresses: { show } };
}

// The same call without a chat window to show addresses in, as the worker gives a call that didn't ask for links.
function noWindow(): AgentToolContext {
  const { webAddresses: _webAddresses, ...context } = windowCall();
  return context;
}

function run(tools: ReturnType<typeof createReceptionistTools>, name: string, input: object) {
  return (tools[name]!.execute! as Execute)(input, { toolCallId: "1", messages: [] });
}

function logged(info: { mock: { calls: unknown[][] } }, message: string) {
  return info.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>).filter((line) => line.message === message);
}

beforeEach(() => {
  vi.mocked(searchKnowledgeEvidence).mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the addresses a call may show", () => {
  it("are those the business's facts give, however the model writes them", () => {
    const known = new KnownWebAddresses(snapshot);
    for (const written of ["https://www.maple.example.com/signup", "https://maple.example.com/signup", "http://maple.example.com/signup/", "https://www.maple.example.com/signup."]) {
      expect(known.find(written)).toBe("https://www.maple.example.com/signup");
    }
    expect(known.find("https://app.example.org/profile/maple")).toBe("https://app.example.org/profile/maple");
  });

  it("include the home page of a site the facts name, even without https://", () => {
    const known = new KnownWebAddresses(snapshot);
    expect(known.find("https://help.maple.example.com")).toBe("https://help.maple.example.com");
    expect(known.find("https://maple.example.com/")).toBe("https://www.maple.example.com");
    // A page the facts don't give, on a site they name, isn't one.
    expect(known.find("https://help.maple.example.com/billing")).toBeUndefined();
    expect(known.onSite("https://maple.example.com/sign-up")).toEqual(["https://www.maple.example.com/signup"]);
  });

  it("never include one the business didn't give, an email address's site, a package's item or one with a password", () => {
    const known = new KnownWebAddresses(snapshot);
    for (const value of ["https://evil.example/phish", "https://mail.example.net", "https://files.example.com/brochure.pdf", "https://files.example.com", "https://user:secret@maple.example.com/signup", "javascript:alert(1)", "ftp://maple.example.com/signup", ""]) {
      expect(known.find(value)).toBeUndefined();
    }
  });

  it("grow with what a knowledge search finds: the addresses written in a passage, then the pages passages come from", () => {
    const known = new KnownWebAddresses(demoSnapshot);
    const result = { outcome: "found", matches: [
      { title: "Pricing", url: "https://www.maple.example.com/pricing", text: "Plans start at $10. Sign up at https://dev.maple.example.com/signup, or see [the docs](https://docs.maple.example.com/start)." },
      { title: "Getting started", text: "No address here." },
    ] };
    expect(known.find("https://dev.maple.example.com/signup")).toBeUndefined();
    known.addKnowledge(result);
    expect(known.find("https://dev.maple.example.com/signup")).toBe("https://dev.maple.example.com/signup");
    expect(known.find("https://docs.maple.example.com/start")).toBe("https://docs.maple.example.com/start");
    expect(known.find("https://maple.example.com/pricing")).toBe("https://www.maple.example.com/pricing");
    expect(foundWebAddresses(result)).toEqual([
      { url: "https://dev.maple.example.com/signup", what: "Written in \"Pricing\": Plans start at $10. Sign up at https://dev.maple.example.com/signup, or see [the docs](https://docs.maple.example.com/start)." },
      // The words around an address reach 80 characters either side of it.
      { url: "https://docs.maple.example.com/start", what: "Written in \"Pricing\": …tart at $10. Sign up at https://dev.maple.example.com/signup, or see [the docs](https://docs.maple.example.com/start)." },
      { url: "https://www.maple.example.com/pricing", what: "The web page \"Pricing\" comes from" },
    ]);
  });

  it("include one a passage writes without https://, after those written with it, but never a file's name", () => {
    const known = new KnownWebAddresses(demoSnapshot);
    const text = "Book online at www.maple.example.com/book, or download menu.pdf. Our blog: blog.maple.example.com. More at https://docs.maple.example.com/start.";
    const result = { outcome: "found", matches: [{ title: "Booking", text }] };
    known.addKnowledge(result);
    expect(known.find("https://maple.example.com/book")).toBe("https://www.maple.example.com/book");
    expect(known.find("https://blog.maple.example.com")).toBe("https://blog.maple.example.com");
    for (const value of ["https://menu.pdf", "https://maple.example.com/menu.pdf"]) expect(known.find(value)).toBeUndefined();
    expect(foundWebAddresses(result).map((found) => found.url)).toEqual(["https://docs.maple.example.com/start", "https://www.maple.example.com/book", "https://blog.maple.example.com/"]);
    expect(foundWebAddresses(result)[1]!.what).toBe(`Written in "Booking": ${text.slice(0, 15 + "www.maple.example.com/book".length + 80)}…`);
  });

  it("take no longer for a long run of text than a short one", () => {
    const long = `https://${"a".repeat(50_000)}`;
    const started = performance.now();
    const known = new KnownWebAddresses({ ...demoSnapshot, summary: `${"x.".repeat(50_000)} ${long}` });
    expect(known.find("https://example.com")).toBeUndefined();
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe("findWebAddress and showWebAddress", () => {
  it("are only on a call whose chat window shows web addresses", () => {
    expect(createReceptionistTools(windowCall())).toHaveProperty("showWebAddress");
    expect(createReceptionistTools(windowCall())).toHaveProperty("findWebAddress");
    for (const context of [noWindow(), { ...windowCall(), channel: "voice" as const }, { ...windowCall(), channel: "web_chat" as const }]) {
      const tools = createReceptionistTools(context);
      expect(tools).not.toHaveProperty("showWebAddress");
      expect(tools).not.toHaveProperty("findWebAddress");
    }
  });

  it("finds an address in the business's knowledge and shows it in the chat window, logging the site", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const show = vi.fn(async () => true);
    const tools = createReceptionistTools(windowCall(show));
    vi.mocked(searchKnowledgeEvidence).mockResolvedValueOnce(evidence(passage("Sign up", "Start your free trial at https://dev.maple.example.com/signup today.", "https://www.maple.example.com/start")) as never);

    const found = await run(tools, "findWebAddress", { query: "sign-up page" });
    expect(found).toMatchObject({ found: true, addresses: [{ url: "https://dev.maple.example.com/signup" }, { url: "https://www.maple.example.com/start" }] });
    expect(searchKnowledgeEvidence).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ query: "sign-up page", callId: windowCall().callId }));

    const shown = await run(tools, "showWebAddress", { url: "https://dev.maple.example.com/signup", label: "  Sign-up\n page " });
    expect(show).toHaveBeenCalledWith({ label: "Sign-up page", url: "https://dev.maple.example.com/signup" });
    expect(shown).toEqual({ ok: true, label: "Sign-up page", site: "dev.maple.example.com", status: webAddressShownText("Sign-up page", "dev.maple.example.com") });
    expect(logged(info, "live.web_address_shown")).toEqual([expect.objectContaining({ level: "info", businessId: snapshot.businessId, callId: windowCall().callId, site: "dev.maple.example.com" })]);
    // GPT-Live hears that it's there, never the address.
    const answer = directToolAnswer({ toolCalls: [{ toolCallId: "1", toolName: "showWebAddress" }], toolResults: [{ toolCallId: "1", toolName: "showWebAddress", input: {}, output: shown }] });
    expect(answer).toContain("now shows in the chat window");
    expect(answer).not.toContain("https://");
  });

  it("says when the knowledge gives no address, and the agent goes on after a search", async () => {
    vi.mocked(searchKnowledgeEvidence).mockResolvedValueOnce(evidence(passage("Parking", "Park behind the building.")) as never);
    const found = await run(createReceptionistTools(windowCall()), "findWebAddress", { query: "parking map" });
    expect(found).toMatchObject({ found: false });
    // A search for an address comes back to the agent, which shows one next.
    expect(directToolAnswer({ toolCalls: [{ toolCallId: "1", toolName: "findWebAddress" }], toolResults: [{ toolCallId: "1", toolName: "findWebAddress", input: {}, output: found }] })).toBeUndefined();
  });

  it("refuses an address the business didn't give, naming those it gave on that site, and logs why", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const show = vi.fn(async () => true);
    const tools = createReceptionistTools(windowCall(show));
    const refused = await run(tools, "showWebAddress", { url: "https://maple.example.com/register", label: "Sign up" });
    expect(refused).toMatchObject({ ok: false, addressesOnThatSite: ["https://www.maple.example.com/signup"] });
    expect(String(refused.reason)).toContain("findWebAddress");
    expect(await run(tools, "showWebAddress", { url: "https://evil.example/phish", label: "Prize" })).toMatchObject({ ok: false });
    expect(show).not.toHaveBeenCalled();
    expect(logged(info, "live.web_address_refused")).toEqual([
      expect.objectContaining({ businessId: snapshot.businessId, callId: windowCall().callId, reason: "unknown_address" }),
      expect.objectContaining({ reason: "unknown_address" }),
    ]);
    expect(directToolAnswer({ toolCalls: [{ toolCallId: "1", toolName: "showWebAddress" }], toolResults: [{ toolCallId: "1", toolName: "showWebAddress", input: {}, output: refused }] })).toBeUndefined();
  });

  it("says so when the window can't be given the address", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    for (const show of [vi.fn(async () => false), vi.fn(async () => { throw new Error("Redis is down"); })]) {
      const result = await run(createReceptionistTools(windowCall(show)), "showWebAddress", { url: "https://www.maple.example.com/signup", label: "" });
      expect(result).toEqual({ ok: false, reason: "The link can't be shown in the chat window right now. Tell the caller the site's name, maple.example.com, instead." });
    }
    expect(logged(info, "live.web_address_refused")).toEqual([
      expect.objectContaining({ reason: "not_shown", site: "maple.example.com" }),
      expect.objectContaining({ reason: "not_shown", site: "maple.example.com" }),
    ]);
  });

  it("labels an address by its site when the model gives no label", async () => {
    const show = vi.fn(async () => true);
    await run(createReceptionistTools(windowCall(show)), "showWebAddress", { url: "help.maple.example.com", label: " " });
    expect(show).toHaveBeenCalledWith({ label: "help.maple.example.com", url: "https://help.maple.example.com" });
  });
});

describe("what a call from the website chat is told about web links", () => {
  it("tells the agent behind it to show a link with the tools, and to say it's there only once it shows", () => {
    const instructions = receptionistInstructions({ context: windowCall() });
    expect(instructions).toContain("The caller has a chat window on their screen that can show a link they can click.");
    expect(instructions).toContain("Find the address first, in the business facts below or with findWebAddress");
    expect(instructions).toContain("Say a link is in the chat window only once showWebAddress says it shows.");
    expect(instructions).not.toContain("The caller can't click a link.");
    // Without the window, as on a phone call or a test call, the caller can't click one.
    for (const words of [receptionistInstructions({ context: noWindow() }), buildAgentInstructions(snapshot, "voice", { windowLinks: true })]) {
      expect(words).toContain("The caller can't click a link.");
      expect(words).not.toContain("showWebAddress");
    }
  });

  it("tells GPT-Live to delegate showing a link, and never to say anything is in the window before a backend result does", () => {
    const instructions = buildLiveInstructions(snapshot, undefined, "web_voice", { links: true });
    expect(instructions).toContain("- Web links: show the caller a link from the business's knowledge or facts in the chat window on their screen");
    expect(instructions).toContain("- The caller asks for a link, a web address or a web page: to show it in the chat window on their screen.");
    expect(instructions).toContain("When a backend result says the link shows in the chat window, tell the caller it's there and say the site's name the way people say one aloud");
    expect(instructions).toContain("Never say you've put, added or shown a link or anything else in the chat window, or that it's there, until a backend result says it shows there.");
    for (const words of [buildLiveInstructions(snapshot, undefined, "web_voice"), buildLiveInstructions(snapshot, undefined, "voice", { links: true })]) {
      expect(words).not.toContain("chat window");
      expect(words).toContain("When the caller asks for a web address that the business facts or a backend result give, say the site's name");
    }
  });
});
