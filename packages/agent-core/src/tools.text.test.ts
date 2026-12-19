import { demoSnapshot, type AppointmentChangeVerificationMode, type BusinessContextSnapshot } from "@lobbystack/shared";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lobbystack/domain", async () => ({
  countKnowledgeTokens: (await import("../../domain/src/knowledgeRanking")).countKnowledgeTokens,
  knowledgeToolResult: (await import("../../domain/src/receptionistKnowledge")).knowledgeToolResult,
  matchKnowledgeSnippets: (await import("../../domain/src/receptionistKnowledge")).matchKnowledgeSnippets,
}));

import { createTextTools, type TextReplyHooks } from "./textTools";
import { cancelsDirectly, createReceptionistTools, type AgentToolContext } from "./tools";

// The receptionist on a text conversation (docs/roadmap/sms-ai-replies.md):
// which tools it has, and what the two text tools tell the reply job.

type Execute = (input: object, options: object) => Promise<Record<string, unknown>>;

const hooks = (): TextReplyHooks => ({ firstReply: true, optOut: vi.fn(), passToTeam: vi.fn() });
const text = (snapshot: BusinessContextSnapshot = demoSnapshot, textReply: TextReplyHooks = hooks()): AgentToolContext => ({ domain: { db: {} as never }, channel: "sms", callerPhone: "+14165550134", conversationId: "00000000-0000-4000-8000-0000000000c1", snapshot, textReply });
/** The same conversation without the reply job's hooks, as a chat or a call has. */
const withoutHooks = ({ textReply: _hooks, ...context }: AgentToolContext): AgentToolContext => context;
const withChanges = (verificationMode: AppointmentChangeVerificationMode): BusinessContextSnapshot => ({ ...demoSnapshot, appointmentChangePolicy: { enabled: true, allowCancel: true, allowReschedule: true, verificationMode } });
const run = (context: AgentToolContext, name: string, input: object = {}) => (createReceptionistTools(context)[name]!.execute! as Execute)(input, { toolCallId: "1", messages: [] });

const CHANGE_TOOLS = ["lookupAppointmentForChange", "verifyAppointmentForChange", "cancelAppointment", "rescheduleAppointment"];

beforeEach(() => {
  vi.clearAllMocks();
  // A Thursday at 10:00 in Toronto, when the demo business is open.
  vi.setSystemTime(new Date("2026-10-01T14:00:00Z"));
});

afterAll(() => {
  vi.useRealTimers();
});

describe("the receptionist's tools on a text", () => {
  it("are a written conversation's, with the two text tools and appointment changes the texter's number verifies", () => {
    const names = Object.keys(createReceptionistTools(text()));
    expect(names).toEqual(expect.arrayContaining(["getBusinessHours", "getBusinessServices", "searchKnowledge", "takeMessage", "findAvailability", "bookAppointment", ...CHANGE_TOOLS, "requestAppointmentCancellation", "noteUnansweredQuestion", "optOutOfTexts", "passToTeam"]));
    for (const name of ["recordTextPreference", "requestTeamMember", "transferCall", "endCall", "requestKeypadPasscode", "sendAppointmentChangeOtp", "verifyAppointmentChangeOtp", "showWebAddress", "findWebAddress"]) expect(names).not.toContain(name);
    expect(cancelsDirectly(demoSnapshot, { callerPhone: "+14165550134", text: true })).toBe(true);
  });

  it("pass a change to the team where the business asks for a texted code or a keypad PIN, which a text can't check", () => {
    for (const mode of ["otp_required", "passcode_required"] as const) {
      const names = Object.keys(createReceptionistTools(text(withChanges(mode))));
      for (const name of CHANGE_TOOLS) expect(names).not.toContain(name);
      expect(names).toContain("requestAppointmentCancellation");
      expect(cancelsDirectly(withChanges(mode), { callerPhone: "+14165550134", text: true })).toBe(false);
    }
    // A phone call still verifies with a texted code.
    expect(Object.keys(createReceptionistTools({ ...withoutHooks(text(withChanges("otp_required"))), channel: "voice" }))).toEqual(expect.arrayContaining([...CHANGE_TOOLS, "sendAppointmentChangeOtp"]));
    expect(cancelsDirectly(withChanges("otp_required"), { callerPhone: "+14165550134" })).toBe(true);
  });

  it("leave the text tools to texts the reply job runs", () => {
    expect(createTextTools(withoutHooks(text()))).toEqual({});
    for (const channel of ["web_chat", "voice", "web_voice"] as const) {
      const names = Object.keys(createReceptionistTools({ ...text(), channel }));
      expect(names).not.toContain("optOutOfTexts");
      expect(names).not.toContain("passToTeam");
    }
  });
});

describe("optOutOfTexts", () => {
  it("tells the reply job, which opts the number out and confirms it in place of a reply", async () => {
    const textReply = hooks();
    expect(await run(text(demoSnapshot, textReply), "optOutOfTexts")).toEqual({ ok: true, status: "The customer won't get texts from the business any more. A confirmation goes out by itself, so don't write a reply." });
    expect(textReply.optOut).toHaveBeenCalledTimes(1);
    expect(textReply.optOut).toHaveBeenCalledWith("en");
    expect(textReply.passToTeam).not.toHaveBeenCalled();
  });

  it("names French when the customer writes in French, so the confirmation is in French", async () => {
    const textReply = hooks();
    await run(text(demoSnapshot, textReply), "optOutOfTexts", { language: "fr" });
    expect(textReply.optOut).toHaveBeenCalledWith("fr");
  });
});

describe("passToTeam", () => {
  it("tells the reply job what the customer needs, for the team's alert", async () => {
    const textReply = hooks();
    expect(await run(text(demoSnapshot, textReply), "passToTeam", { reason: "  A question about a bill " })).toEqual({ ok: true, status: "The team was told. Tell the customer someone from the team will text them back here soon." });
    expect(textReply.passToTeam).toHaveBeenCalledWith("A question about a bill");
    await run(text(demoSnapshot, textReply), "passToTeam", { reason: "  " });
    expect(textReply.passToTeam).toHaveBeenLastCalledWith(undefined);
  });

  it("says the team answers once the business is open, outside its opening hours", async () => {
    // A Sunday at 10:00 in Toronto, when the demo business is closed.
    vi.setSystemTime(new Date("2026-10-04T14:00:00Z"));
    expect(await run(text(), "passToTeam")).toMatchObject({ status: "The team was told. It's outside opening hours, so tell the customer someone from the team will text them back here once the business is open." });
    // A business without opening hours answers at any time.
    expect(await run(text({ ...demoSnapshot, hours: [] }), "passToTeam")).toMatchObject({ status: "The team was told. Tell the customer someone from the team will text them back here soon." });
  });
});
