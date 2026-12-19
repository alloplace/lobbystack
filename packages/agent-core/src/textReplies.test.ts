import { estimateSmsSegments } from "@lobbystack/domain";
import { demoSnapshot, type BusinessContextSnapshot } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { TEXT_REPLY_MAX_SEGMENTS, textAiRule, toSmsText } from "./textReplies";
import { KnownWebAddresses } from "./webAddresses";

// What a reply to a text becomes before the reply job saves and sends it
// (docs/roadmap/sms-ai-replies.md#build-it-this-way).

const snapshot: BusinessContextSnapshot = {
  ...demoSnapshot,
  knowledgeSnippets: [{ id: "booking", title: "Booking online", content: "Book online at https://maple-clinic.ca/book. Our website is maple-clinic.ca.", tags: [], priority: 10 }],
};
const known = new KnownWebAddresses(snapshot);
const label = (locale: "en" | "fr" | "es" | "sr") => ({ businessName: "Maple Family Clinic", locale });

describe("toSmsText", () => {
  it("takes Markdown out and keeps the words", () => {
    const reply = "## Hours\n**Open** today from *9* to 5.\n- Monday: 9 to 5\n* Tuesday: 9 to 5\n```\ncode\n```\nSee [our booking page](https://maple-clinic.ca/book) or `call us`.\n> Quoted\n---\n[https://maple-clinic.ca/book](https://maple-clinic.ca/book)";
    expect(toSmsText(reply, { known }).text).toBe("Hours\nOpen today from 9 to 5.\nMonday: 9 to 5\nTuesday: 9 to 5\ncode\nSee our booking page https://maple-clinic.ca/book or call us.\nQuoted\nhttps://maple-clinic.ca/book");
  });

  it("keeps to the GSM-7 alphabet where it can, and never touches an accented letter", () => {
    const plain = toSmsText("We\u2019re open \u2014 see you soon\u2026 \u{1F60A} \u201CThanks!\u201D\u00A0Bye \u{1F44B}\u{1F3FD}");
    expect(plain.text).toBe("We're open - see you soon... \"Thanks!\" Bye");
    expect(plain.segments).toBe(1);
    expect(toSmsText("R\u00E9serv\u00E9 pour vous, \u00E0 bient\u00F4t. La fen\u00EAtre est ferm\u00E9e.").text).toBe("R\u00E9serv\u00E9 pour vous, \u00E0 bient\u00F4t. La fen\u00EAtre est ferm\u00E9e.");
  });

  it("keeps the addresses the business gave, as it wrote them, and takes the others out", () => {
    const cleaned = toSmsText("Book at https://maple-clinic.ca/book or maple-clinic.ca. Deals at https://made-up.example/deals today, or fake-clinic.ca. Email info@maple-clinic.ca and ask for Mr.Smith.", { known });
    expect(cleaned.text).toBe("Book at https://maple-clinic.ca/book or https://maple-clinic.ca. Deals at today, or. Email info@maple-clinic.ca and ask for Mr.Smith.");
    expect(cleaned.removedAddresses).toBe(2);
  });

  it("leaves every address without a list of the business's", () => {
    expect(toSmsText("See https://made-up.example/deals.").text).toBe("See https://made-up.example/deals.");
  });

  it("names the business's AI assistant at the start of a first reply that didn't, in the customer's interface language", () => {
    expect(toSmsText("Hi! We're open until 5.", { aiLabel: label("en") })).toMatchObject({ text: "Maple Family Clinic's AI assistant: Hi! We're open until 5.", labeled: true });
    expect(toSmsText("Bonjour, j'ai une place demain.", { aiLabel: label("fr") }).text).toBe("Assistant IA de Maple Family Clinic : Bonjour, j'ai une place demain.");
    expect(toSmsText("Hola, tenemos citas ma\u00F1ana.", { aiLabel: label("es") }).text).toBe("Asistente de IA de Maple Family Clinic: Hola, tenemos citas ma\u00F1ana.");
    expect(toSmsText("Zdravo, imamo termin sutra.", { aiLabel: label("sr") }).text).toBe("AI asistent firme Maple Family Clinic: Zdravo, imamo termin sutra.");
  });

  it("leaves a first reply that already says it's an AI as it is", () => {
    for (const reply of ["Hi, I'm Maple Family Clinic's AI assistant. We're open until 5.", "Bonjour, ici l'assistant IA de la clinique.", "Hola, soy el asistente virtual de la cl\u00EDnica."]) {
      expect(toSmsText(reply, { aiLabel: label("en") })).toMatchObject({ text: reply, labeled: false });
    }
  });

  it("cuts a long reply at the end of the last sentence that fits in 4 segments", () => {
    const sentences = Array.from({ length: 20 }, (_, index) => `This is sentence number ${index + 1} of the reply.`).join(" ");
    const gsm = toSmsText(sentences);
    expect(gsm.cut).toBe(true);
    expect(gsm.text.endsWith(".")).toBe(true);
    expect(gsm.text.length).toBeLessThanOrEqual(612);
    expect(estimateSmsSegments(gsm.text)).toBeLessThanOrEqual(TEXT_REPLY_MAX_SEGMENTS);
    expect(gsm.segments).toBe(estimateSmsSegments(gsm.text));
    // One letter outside GSM-7 puts the whole text in UCS-2, at 67 characters a segment.
    const ucs2 = toSmsText(sentences.replace("reply", "fen\u00EAtre"));
    expect(ucs2.text.length).toBeLessThanOrEqual(268);
    expect(ucs2.text.endsWith(".")).toBe(true);
    expect(ucs2.segments).toBeLessThanOrEqual(TEXT_REPLY_MAX_SEGMENTS);
  });

  it("cuts a sentence too long to fit at its last word that does", () => {
    const cut = toSmsText(Array.from({ length: 200 }, () => "word").join(" "));
    expect(cut.text.endsWith("word...")).toBe(true);
    expect(cut.segments).toBeLessThanOrEqual(TEXT_REPLY_MAX_SEGMENTS);
  });

  it("leaves a short reply whole", () => {
    expect(toSmsText("We're open until 5 today.")).toEqual({ text: "We're open until 5 today.", segments: 1, removedAddresses: 0, labeled: false, cut: false });
  });

  it("gives nothing for a reply with no words, and labels nothing", () => {
    expect(toSmsText("  \u{1F60A}  ", { aiLabel: label("en") })).toEqual({ text: "", segments: 0, removedAddresses: 0, labeled: false, cut: false });
  });
});

describe("textAiRule", () => {
  it("has the first reply say it's the business's AI assistant, and any reply when asked", () => {
    expect(textAiRule(demoSnapshot, true)).toContain("This is your first reply in this conversation: begin it by saying you're Maple Family Clinic's AI assistant");
    expect(textAiRule(demoSnapshot, false)).not.toContain("first reply");
    expect(textAiRule(demoSnapshot, false)).toContain("Whenever the customer asks whether they're texting with a person or a machine, say you're Maple Family Clinic's AI assistant.");
  });
});
