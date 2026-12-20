import { ENTRY_LINK_LABEL_MAX_LENGTH } from "@lobbystack/shared";
import { describe, expect, it } from "vitest";

import { externalLinkUrl, readEntryLinkCreateInput, readEntryLinkPatch } from "./entryLinks";

// What the QR links section sends. The dashboard shows these messages and codes.

/** The error a reader throws, or a failed test when it accepts the value. */
function refusal(read: () => unknown): Error & { status?: unknown; code?: unknown } {
  try {
    read();
  } catch (error) {
    return error as Error & { status?: unknown; code?: unknown };
  }
  throw new Error("The reader accepted the value.");
}

const id = "0b0e7a52-8f5d-4c47-9a39-1f1d3c8a2b6e";

describe("readEntryLinkCreateInput", () => {
  it("lower-cases the receptionist and tidies the label, which may be left out", () => {
    expect(readEntryLinkCreateInput({ receptionistId: id.toUpperCase(), label: "  Front\n  window " })).toEqual({ receptionistId: id, label: "Front window" });
    expect(readEntryLinkCreateInput({ receptionistId: id })).toEqual({ receptionistId: id, label: "" });
    expect(readEntryLinkCreateInput({ receptionistId: id, label: "l".repeat(ENTRY_LINK_LABEL_MAX_LENGTH) }).label).toHaveLength(ENTRY_LINK_LABEL_MAX_LENGTH);
  });

  it("reads an external link: its web address as sent, for externalLinkUrl to check where the request came in", () => {
    expect(readEntryLinkCreateInput({ externalUrl: " example.com/menu ", label: " Menu " })).toEqual({ externalUrl: " example.com/menu ", label: "Menu" });
    expect(readEntryLinkCreateInput({ externalUrl: "https://example.com/" })).toEqual({ externalUrl: "https://example.com/", label: "" });
  });

  it.each([
    ["no body", null, "invalid_body", "A QR link object is required."],
    ["no receptionist", { label: "Door" }, "invalid_receptionist", "receptionistId must name a receptionist."],
    ["a receptionist that isn't an id", { receptionistId: "front-desk" }, "invalid_receptionist", "receptionistId must name a receptionist."],
    ["a label that isn't text", { receptionistId: id, label: 4 }, "invalid_label", "label must be a string."],
    ["a label past the limit", { receptionistId: id, label: "l".repeat(ENTRY_LINK_LABEL_MAX_LENGTH + 1) }, "invalid_label", `Labels can be up to ${ENTRY_LINK_LABEL_MAX_LENGTH} characters.`],
    ["a receptionist and a web address together", { receptionistId: id, externalUrl: "https://example.com/" }, "invalid_body", "Send receptionistId or externalUrl, not both."],
    ["a web address that isn't text", { externalUrl: 4 }, "invalid_external_url", "externalUrl must be a web address."],
    ["a null web address", { externalUrl: null }, "invalid_external_url", "externalUrl must be a web address."],
  ])("refuses %s", (_case, body, code, message) => {
    expect(refusal(() => readEntryLinkCreateInput(body))).toMatchObject({ status: 400, code, message });
  });
});

describe("readEntryLinkPatch", () => {
  it("keeps only the fields sent; a null label clears it", () => {
    expect(readEntryLinkPatch({ status: "paused" })).toEqual({ status: "paused" });
    expect(readEntryLinkPatch({ receptionistId: id.toUpperCase(), label: null })).toEqual({ receptionistId: id, label: "" });
    expect(readEntryLinkPatch({ externalUrl: "example.com/new" })).toEqual({ externalUrl: "example.com/new" });
  });

  it.each([
    ["no body", [], "invalid_body", "A QR link object is required."],
    ["nothing to change", {}, "invalid_body", "Change the receptionist or the web address, the label or the status."],
    ["a receptionist and a web address together", { receptionistId: id, externalUrl: "https://example.com/" }, "invalid_body", "Send receptionistId or externalUrl, not both."],
    ["a web address that isn't text", { externalUrl: false }, "invalid_external_url", "externalUrl must be a web address."],
    ["an unknown status", { status: "archived" }, "invalid_status", "status must be active or paused."],
    ["a null receptionist", { receptionistId: null }, "invalid_receptionist", "receptionistId must name a receptionist."],
  ])("refuses %s", (_case, body, code, message) => {
    expect(refusal(() => readEntryLinkPatch(body))).toMatchObject({ status: 400, code, message });
  });
});

describe("externalLinkUrl", () => {
  it("gives the web address as it is stored", () => {
    expect(externalLinkUrl(" Example.com/menu ")).toBe("https://example.com/menu");
    expect(externalLinkUrl("https://shop.example.com/", ["dev3.example.org"])).toBe("https://shop.example.com/");
  });

  it.each([
    ["nothing", "  ", "invalid_external_url", "Give the web address the link opens."],
    ["text that isn't an address", "our menu.com", "invalid_external_url", "The web address isn't one, such as https://example.com/menu."],
    ["http", "http://example.com/", "invalid_external_url", "The web address must start with https://."],
    ["a user name", "https://bank.example.com@example.org/", "invalid_external_url", "The web address can't hold a user name or a password."],
    ["an IP address", "https://10.0.0.1/", "invalid_external_url", "The web address must be on a public domain name, not an IP address or a private name."],
    ["an address past the limit", `https://example.com/${"a".repeat(2_000)}`, "invalid_external_url", "The web address can be up to 2,000 characters."],
    ["the dashboard's own domain", "https://DEV3.example.org/q/abc123", "external_url_own_site", "The web address is on this dashboard's own domain. Make a link to a receptionist's page instead."],
  ])("refuses %s", (_case, value, code, message) => {
    expect(refusal(() => externalLinkUrl(value, ["dev3.example.org"]))).toMatchObject({ status: 400, code, message });
  });
});
