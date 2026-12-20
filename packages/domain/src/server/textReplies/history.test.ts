import { describe, expect, it } from "vitest";

import { isFirstTextReply, textReplyHistory, unansweredTexts, type TextConversationRow } from "./history";

const now = new Date("2026-12-19T18:00:00Z");
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
let sequence = 0;
const row = (values: Partial<TextConversationRow> & Pick<TextConversationRow, "direction" | "body" | "createdAt">): TextConversationRow => ({ id: `row-${sequence += 1}`, channel: "sms", aiGenerated: false, sentByUserId: null, ...values });
const text = (body: string, at: Date) => row({ direction: "inbound", body, createdAt: at });
const aiReply = (body: string, at: Date) => row({ direction: "outbound", body, aiGenerated: true, createdAt: at });
const teamReply = (body: string, at: Date) => row({ direction: "outbound", body, sentByUserId: "team-member", createdAt: at });

describe("textReplyHistory", () => {
  it("gives the customer's texts and the replies from the team and the receptionist, oldest first", () => {
    const rows = [
      text("Do you do cleanings?", minutesAgo(30)),
      aiReply("Yes, we do.", minutesAgo(29)),
      teamReply("Hi, it's the front desk.", minutesAgo(20)),
      text("Great, Saturday?", minutesAgo(1)),
    ];
    expect(textReplyHistory(rows, now)).toEqual([
      { role: "user", content: "Do you do cleanings?" },
      { role: "assistant", content: "Yes, we do." },
      { role: "assistant", content: "Hi, it's the front desk." },
      { role: "user", content: "Great, Saturday?" },
    ]);
  });

  it("leaves out keywords, their automatic replies, dashboard notes, empty texts and anything older than 30 days", () => {
    const rows = [
      text("Old question", minutesAgo(31 * 24 * 60)),
      text("STOP", minutesAgo(10)),
      row({ direction: "outbound", body: "You won't get texts. Reply START to get them again.", createdAt: minutesAgo(10) }),
      text("start", minutesAgo(9)),
      row({ direction: "inbound", channel: "dashboard", body: "Note: call back", createdAt: minutesAgo(8) }),
      text("   ", minutesAgo(7)),
      text("Hello again", minutesAgo(1)),
    ];
    expect(textReplyHistory(rows, now)).toEqual([{ role: "user", content: "Hello again" }]);
  });

  it("gives the receptionist a note where a reply texted a package's link, so it never copies one", () => {
    const url = `https://app.example.test/d/${"a".repeat(70)}`;
    const rows = [
      text("Do you have the new patient forms?", minutesAgo(5)),
      aiReply(`Here they are. The link works until January 19.\n\nNew patient package: ${url}`, minutesAgo(4)),
      text(`Thanks! Is this right? ${url}`, minutesAgo(1)),
    ];
    expect(textReplyHistory(rows, now)).toEqual([
      { role: "user", content: "Do you have the new patient forms?" },
      { role: "assistant", content: "Here they are. The link works until January 19.\n\n(The download link for New patient package was texted here.)" },
      // The customer's own words stay as they wrote them.
      { role: "user", content: `Thanks! Is this right? ${url}` },
    ]);
  });

  it("keeps the last 20", () => {
    const rows = Array.from({ length: 25 }, (_, index) => text(`Text ${index}`, minutesAgo(25 - index)));
    const history = textReplyHistory(rows, now);
    expect(history).toHaveLength(20);
    expect(history[0]).toEqual({ role: "user", content: "Text 5" });
    expect(history.at(-1)).toEqual({ role: "user", content: "Text 24" });
  });
});

describe("isFirstTextReply", () => {
  it("starts a conversation when the receptionist never answered, or not in the past day", () => {
    expect(isFirstTextReply([text("Hi", minutesAgo(1))], now)).toBe(true);
    expect(isFirstTextReply([aiReply("Hello!", minutesAgo(24 * 60)), text("Hi again", minutesAgo(1))], now)).toBe(true);
    expect(isFirstTextReply([aiReply("Hello!", minutesAgo(60)), text("Thanks", minutesAgo(1))], now)).toBe(false);
  });

  it("starts again when the team wrote since the receptionist's last reply", () => {
    expect(isFirstTextReply([aiReply("Hello!", minutesAgo(60)), teamReply("Sam here.", minutesAgo(30)), text("Thanks", minutesAgo(1))], now)).toBe(true);
    expect(isFirstTextReply([teamReply("Sam here.", minutesAgo(90)), aiReply("Hello!", minutesAgo(60)), text("Thanks", minutesAgo(1))], now)).toBe(false);
  });
});

describe("unansweredTexts", () => {
  it("gives the customer's texts since the receptionist or the team last texted them, newest first, without keywords", () => {
    const rows = [text("K7M3QX", minutesAgo(30)), aiReply("Hello!", minutesAgo(29)), text("HELP", minutesAgo(20)), row({ direction: "outbound", body: "Reply STOP to opt out.", createdAt: minutesAgo(20) }), text("R2891234", minutesAgo(3)), text("HELP", minutesAgo(2)), text("Is it still for sale?", minutesAgo(1))];
    expect(unansweredTexts(rows)).toEqual(["Is it still for sale?", "R2891234"]);
    expect(unansweredTexts([text("Hi", minutesAgo(2)), teamReply("Sam here.", minutesAgo(1))])).toEqual([]);
    // A keyword's automatic reply answers nothing they asked.
    expect(unansweredTexts([text("K7M3QX", minutesAgo(5)), text("HELP", minutesAgo(4)), row({ direction: "outbound", body: "Reply STOP to opt out.", createdAt: minutesAgo(4) }), text("Price?", minutesAgo(1))])).toEqual(["Price?", "K7M3QX"]);
    expect(unansweredTexts([])).toEqual([]);
  });
});
