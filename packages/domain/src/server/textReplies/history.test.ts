import { describe, expect, it } from "vitest";

import { isFirstTextReply, textReplyHistory, unansweredFileCount, unansweredPictures, unansweredTexts, withEarlierReplies, type TextConversationRow } from "./history";

const now = new Date("2026-12-19T18:00:00Z");
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
let sequence = 0;
const row = (values: Partial<TextConversationRow> & Pick<TextConversationRow, "direction" | "body" | "createdAt">): TextConversationRow => ({ id: `row-${sequence += 1}`, channel: "sms", aiGenerated: false, sentByUserId: null, ...values });
const text = (body: string, at: Date) => row({ direction: "inbound", body, createdAt: at });
const aiReply = (body: string, at: Date) => row({ direction: "outbound", body, aiGenerated: true, createdAt: at });
const teamReply = (body: string, at: Date) => row({ direction: "outbound", body, sentByUserId: "team-member", createdAt: at });
const mediaSid = (seed: string) => `ME${seed.repeat(32).slice(0, 32)}`;
const textSid = (seed: string) => `MM${seed.repeat(32).slice(0, 32)}`;
const picture = (seed: string) => ({ sid: mediaSid(seed), contentType: "image/jpeg" });
/** A customer's text that came with files, as receiveInboundSms saves it. */
const textWith = (body: string, at: Date, media: Array<{ sid: string; contentType: string }>, sid: string | null = textSid(String(at.getTime() % 97))) => row({ direction: "inbound", body, createdAt: at, media, providerMessageId: sid });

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

  it("marks the pictures and files a text came with, so a text of only a picture is in the conversation too", () => {
    const rows = [
      textWith("Is this the right form?", minutesAgo(3), [picture("a1")]),
      textWith("", minutesAgo(2), [picture("b2"), { sid: mediaSid("c3"), contentType: "text/vcard" }]),
      // A file the retention sweep took away leaves a text without words out, as before.
      textWith("", minutesAgo(1), []),
    ];
    expect(textReplyHistory(rows, now)).toEqual([
      { role: "user", content: "Is this the right form? [picture]" },
      { role: "user", content: "[picture] [file]" },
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

describe("withEarlierReplies", () => {
  it("reads a reply saved after the text being answered right after the older text it answered, which leaves only the newer text unanswered", () => {
    const booking = text("Can I book a cleaning Saturday at 10?", minutesAgo(3));
    const newer = textWith("Also, my son at 11?", minutesAgo(2), [picture("a")]);
    // The receptionist booked for the first text while the second came in, so its confirmation went out after it.
    const confirmation = aiReply("You're booked for Saturday at 10.", minutesAgo(1));
    const reading = withEarlierReplies([booking, newer], [{ row: confirmation, textId: booking.id }]);
    expect(reading.map((entry) => entry.id)).toEqual([booking.id, confirmation.id, newer.id]);
    expect(textReplyHistory(reading, now)).toEqual([
      { role: "user", content: "Can I book a cleaning Saturday at 10?" },
      { role: "assistant", content: "You're booked for Saturday at 10." },
      { role: "user", content: "Also, my son at 11? [picture]" },
    ]);
    expect(unansweredTexts(reading)).toEqual(["Also, my son at 11?"]);
    expect(unansweredFileCount(reading)).toBe(1);
    expect(withEarlierReplies([booking, newer], [])).toEqual([booking, newer]);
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

describe("unansweredPictures", () => {
  it("gives the pictures of the customer's texts since the last reply, the newest 3, oldest first, with where Twilio keeps each", () => {
    const rows = [
      textWith("Here's the old one", minutesAgo(30), [picture("a1")], textSid("01")),
      aiReply("Thanks!", minutesAgo(29)),
      textWith("Two more", minutesAgo(3), [picture("b2"), picture("c3")], textSid("02")),
      textWith("", minutesAgo(2), [picture("d4"), { sid: mediaSid("e5"), contentType: "video/mp4" }], textSid("03")),
      textWith("And this", minutesAgo(1), [picture("f6")], textSid("04")),
    ];
    expect(unansweredPictures(rows)).toEqual([
      { messageSid: textSid("02"), mediaSid: mediaSid("c3"), contentType: "image/jpeg" },
      { messageSid: textSid("03"), mediaSid: mediaSid("d4"), contentType: "image/jpeg" },
      { messageSid: textSid("04"), mediaSid: mediaSid("f6"), contentType: "image/jpeg" },
    ]);
  });

  it("gives none once the team or the receptionist answered, nor for a text Twilio's SID isn't kept for, nor a GIF", () => {
    expect(unansweredPictures([textWith("Look", minutesAgo(2), [picture("a1")]), teamReply("Got it.", minutesAgo(1))])).toEqual([]);
    expect(unansweredPictures([textWith("Look", minutesAgo(1), [picture("a1")], null)])).toEqual([]);
    expect(unansweredPictures([text("No pictures", minutesAgo(1))])).toEqual([]);
    // Texts often carry a GIF animated, which a text model takes only still: the team sees it.
    expect(unansweredPictures([textWith("Ha", minutesAgo(1), [{ sid: mediaSid("a1"), contentType: "image/gif" }, { sid: mediaSid("b2"), contentType: "image/png" }])])).toEqual([{ messageSid: expect.any(String), mediaSid: mediaSid("b2"), contentType: "image/png" }]);
  });
});

describe("unansweredFileCount", () => {
  it("counts every file of the customer's texts since the last reply, pictures included, so the reply knows what the receptionist didn't see", () => {
    const rows = [
      textWith("Old", minutesAgo(30), [picture("a1")]),
      aiReply("Thanks!", minutesAgo(29)),
      textWith("", minutesAgo(3), [picture("b2"), { sid: mediaSid("c3"), contentType: "text/vcard" }]),
      text("HELP", minutesAgo(2)),
      textWith("More", minutesAgo(1), [picture("d4")]),
    ];
    expect(unansweredFileCount(rows)).toBe(3);
    expect(unansweredFileCount([text("Hi", minutesAgo(1))])).toBe(0);
  });
});
