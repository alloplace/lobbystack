import { describe, expect, it } from "vitest";

import { isReadableTextPicture, isTextPicture, textMediaList, textMediaMarks, textPictureBytesMatch } from "./textMedia";

const sid = (seed: string) => `ME${seed.repeat(32).slice(0, 32)}`;

describe("textMediaList", () => {
  it("reads a text's files in order", () => {
    expect(textMediaList([{ sid: sid("a1"), contentType: "image/jpeg" }, { sid: sid("b2"), contentType: "video/mp4" }])).toEqual([{ sid: sid("a1"), contentType: "image/jpeg" }, { sid: sid("b2"), contentType: "video/mp4" }]);
  });

  it("gives none for a text without files or whose content expired, and skips an entry that isn't a Twilio file", () => {
    expect(textMediaList(null)).toEqual([]);
    expect(textMediaList({ sid: sid("a1"), contentType: "image/jpeg" })).toEqual([]);
    // An address, as older rows held, a SID of another kind, or no type.
    expect(textMediaList([{ url: "https://example.invalid/test" }, { sid: `MM${"a1".repeat(16)}`, contentType: "image/jpeg" }, { sid: sid("c3"), contentType: "" }, null, "ME", { sid: sid("d4"), contentType: "image/png" }])).toEqual([{ sid: sid("d4"), contentType: "image/png" }]);
  });
});

describe("isTextPicture", () => {
  it("shows the pictures every browser draws, and offers anything else as a file", () => {
    for (const type of ["image/jpeg", "image/png", "image/gif", "image/webp"]) expect(isTextPicture(type), type).toBe(true);
    // An SVG can carry script, and a HEIC picture draws only in Safari.
    for (const type of ["image/svg+xml", "image/heic", "video/mp4", "text/html", "application/octet-stream", "IMAGE/JPEG"]) expect(isTextPicture(type), type).toBe(false);
  });
});

describe("textMediaMarks", () => {
  it("marks each picture and each other file a text came with, in order, for the conversation the receptionist reads", () => {
    expect(textMediaMarks([])).toBe("");
    expect(textMediaMarks([{ sid: sid("a1"), contentType: "image/jpeg" }])).toBe("[picture]");
    expect(textMediaMarks([{ sid: sid("a1"), contentType: "image/png" }, { sid: sid("b2"), contentType: "text/vcard" }, { sid: sid("c3"), contentType: "image/heic" }])).toBe("[picture] [file] [file]");
  });
});

describe("isReadableTextPicture", () => {
  it("lets the receptionist look at the pictures a text model takes, and leaves a GIF, often animated, to the team", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) expect(isReadableTextPicture(type), type).toBe(true);
    for (const type of ["image/gif", "image/heic", "image/svg+xml", "video/mp4", "IMAGE/JPEG"]) expect(isReadableTextPicture(type), type).toBe(false);
  });
});

describe("textPictureBytesMatch", () => {
  const bytes = (...values: Array<number | string>) => new Uint8Array(values.flatMap((value) => typeof value === "string" ? [...value].map((character) => character.charCodeAt(0)) : [value]));

  it("takes a picture whose first bytes are its type's", () => {
    expect(textPictureBytesMatch("image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10))).toBe(true);
    expect(textPictureBytesMatch("image/png", bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a, 0, 0))).toBe(true);
    expect(textPictureBytesMatch("image/webp", bytes("RIFF", 0x24, 0, 0, 0, "WEBPVP8 "))).toBe(true);
  });

  it("refuses one that is something else under a picture's type, or too short to tell", () => {
    expect(textPictureBytesMatch("image/jpeg", bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a))).toBe(false);
    expect(textPictureBytesMatch("image/png", bytes("<html>"))).toBe(false);
    expect(textPictureBytesMatch("image/webp", bytes("RIFF", 0x24, 0, 0, 0, "WAVEfmt "))).toBe(false);
    expect(textPictureBytesMatch("image/jpeg", bytes(0xff, 0xd8))).toBe(false);
    expect(textPictureBytesMatch("image/gif", bytes("GIF89a", 1, 0, 1, 0))).toBe(false);
  });
});
