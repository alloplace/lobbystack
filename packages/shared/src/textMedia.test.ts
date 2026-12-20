import { describe, expect, it } from "vitest";

import { isTextPicture, textMediaList } from "./textMedia";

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
