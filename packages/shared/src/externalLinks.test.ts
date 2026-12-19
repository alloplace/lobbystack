import { describe, expect, it } from "vitest";

import { ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH, externalLinkDisplay, hostnamesOf, readExternalLinkUrl } from "./externalLinks";

describe("an external link's web address", () => {
  it("adds https:// when no scheme was typed, and keeps the address as the browser writes it", () => {
    expect(readExternalLinkUrl("example.com/menu")).toEqual({ url: "https://example.com/menu" });
    expect(readExternalLinkUrl("  www.example.com  ")).toEqual({ url: "https://www.example.com/" });
    expect(readExternalLinkUrl("//example.com/menu")).toEqual({ url: "https://example.com/menu" });
    expect(readExternalLinkUrl("HTTPS://Example.COM/Menu?table=4#drinks")).toEqual({ url: "https://example.com/Menu?table=4#drinks" });
    expect(readExternalLinkUrl("example.com:443/menu")).toEqual({ url: "https://example.com/menu" });
  });

  it("writes an internationalized domain in its xn-- form and encodes spaces in the path", () => {
    expect(readExternalLinkUrl("https://bücher.de/neu")).toEqual({ url: "https://xn--bcher-kva.de/neu" });
    expect(readExternalLinkUrl("https://example.com/spring menu")).toEqual({ url: "https://example.com/spring%20menu" });
  });

  it("asks for an address when none was typed", () => {
    expect(readExternalLinkUrl("")).toEqual({ problem: "missing" });
    expect(readExternalLinkUrl("   ")).toEqual({ problem: "missing" });
    expect(readExternalLinkUrl(null)).toEqual({ problem: "missing" });
    expect(readExternalLinkUrl(undefined)).toEqual({ problem: "missing" });
  });

  it("refuses text that isn't a web address", () => {
    expect(readExternalLinkUrl("https://")).toEqual({ problem: "invalid" });
    expect(readExternalLinkUrl("our menu.com")).toEqual({ problem: "invalid" });
  });

  it("refuses every scheme but https, rather than rewriting it", () => {
    for (const typed of ["http://example.com", "http:example.com", "ftp://example.com/file", "javascript:alert(1)", "data:text/html,<p>hi</p>", "mailto:hello@example.com", "tel:+16045550100", "file:///etc/passwd"]) {
      expect(readExternalLinkUrl(typed), typed).toEqual({ problem: "notHttps" });
    }
  });

  it("refuses a user name or a password before the host, which can disguise where the code goes", () => {
    expect(readExternalLinkUrl("https://bank.example.com@example.org/login")).toEqual({ problem: "credentials" });
    expect(readExternalLinkUrl("https://user:secret@example.com/")).toEqual({ problem: "credentials" });
  });

  it("refuses an IP address and names that never reach the public internet", () => {
    for (const typed of ["https://192.168.1.10/admin", "https://8.8.8.8", "https://[::1]/", "https://localhost:3000", "https://intranet/wiki", "https://printer.local", "https://shop.test", "https://site.example", "https://router.lan", "https://nas.home", "https://x.internal", "https://example..com/", "https://abc.onion"]) {
      expect(readExternalLinkUrl(typed), typed).toEqual({ problem: "host" });
    }
  });

  it("accepts a name with a dot at its end and an internationalized top-level name", () => {
    expect(readExternalLinkUrl("https://example.com./menu")).toEqual({ url: "https://example.com./menu" });
    expect(readExternalLinkUrl("https://example.xn--p1ai/")).toEqual({ url: "https://example.xn--p1ai/" });
  });

  it("refuses the deployment's own host names, whatever their case or closing dot", () => {
    const ownHosts = ["dev3.alloplace.com", "admin.example.org"];
    expect(readExternalLinkUrl("https://dev3.alloplace.com/q/abc123", { ownHosts })).toEqual({ problem: "ownSite" });
    expect(readExternalLinkUrl("DEV3.AllOPlace.com./profile/x", { ownHosts })).toEqual({ problem: "ownSite" });
    expect(readExternalLinkUrl("https://admin.example.org:8443/", { ownHosts })).toEqual({ problem: "ownSite" });
    expect(readExternalLinkUrl("https://blog.alloplace.com/", { ownHosts })).toEqual({ url: "https://blog.alloplace.com/" });
  });

  it("refuses an address longer than 2,000 characters once it is tidied", () => {
    const base = "https://example.com/";
    expect(readExternalLinkUrl(base + "a".repeat(ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH - base.length))).toEqual({ url: base + "a".repeat(ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH - base.length) });
    expect(readExternalLinkUrl(base + "a".repeat(ENTRY_LINK_EXTERNAL_URL_MAX_LENGTH - base.length + 1))).toEqual({ problem: "tooLong" });
    // A space inside the path becomes %20, three characters, so the limit counts the tidied address: 1,520 typed, 2,520 kept.
    expect(readExternalLinkUrl(base + "a b".repeat(500))).toEqual({ problem: "tooLong" });
  });
});

describe("the deployment's own host names", () => {
  it("takes each origin's host name, lower-cased, once, and leaves out values that aren't origins", () => {
    expect(hostnamesOf(["https://Dev3.AlloPlace.com", "https://dev3.alloplace.com:443", "http://localhost:3000", "not an origin", ""])).toEqual(["dev3.alloplace.com", "localhost"]);
  });
});

describe("a web address in a narrow column", () => {
  it("shows the host and path without https:// or a bare closing slash", () => {
    expect(externalLinkDisplay("https://example.com/")).toBe("example.com");
    expect(externalLinkDisplay("https://example.com/menu?table=4#drinks")).toBe("example.com/menu?table=4#drinks");
    expect(externalLinkDisplay("https://example.com:8443/menu/")).toBe("example.com:8443/menu/");
  });
});
