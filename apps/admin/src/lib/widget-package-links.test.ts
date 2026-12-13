import { describe, expect, it } from "vitest";

import { packageLinkLines, packageLinkUrl, readCallPackageLinks, splitPackageLinks, withoutPackageLinks } from "./widget-package-links";

const origin = "https://app.example.test";
const token = "A".repeat(71);
const url = `${origin}/d/${token}`;
const other = `${origin}/d/${"B".repeat(71)}`;

describe("packageLinkUrl", () => {
  it("puts the token under /d/ on the deployment's own address", () => {
    expect(packageLinkUrl(`${origin}/`, token)).toBe(url);
    expect(packageLinkUrl(origin, "a-b_c")).toBe(`${origin}/d/a-b_c`);
  });
});

describe("packageLinkLines", () => {
  it("adds a line for each link under the reply, after a blank line, each once", () => {
    expect(packageLinkLines("The link is below.", [{ packageName: "Move-in package", url }, { packageName: "Price list", url: other }, { packageName: "Move-in package", url }]))
      .toBe(`\n\n[Move-in package](${url})\n[Price list](${other})`);
  });

  it("adds nothing without links, and no blank line under an empty reply", () => {
    expect(packageLinkLines("Hello", [])).toBe("");
    expect(packageLinkLines("  ", [{ packageName: "Move-in package", url }])).toBe(`[Move-in package](${url})`);
  });

  it("leaves out a link the reply already holds", () => {
    expect(packageLinkLines(`Here: ${url}`, [{ packageName: "Move-in package", url }, { packageName: "Price list", url: other }])).toBe(`\n\n[Price list](${other})`);
  });

  it("keeps a package's name on one line, with no square bracket to end the link's text early", () => {
    expect(packageLinkLines("", [{ packageName: " Move-in\n[2027] ", url }])).toBe(`[Move-in (2027)](${url})`);
    expect(packageLinkLines("", [{ packageName: "x".repeat(200), url }])).toBe(`[${"x".repeat(120)}](${url})`);
    expect(packageLinkLines("", [{ packageName: "   ", url }])).toBe(`[Documents](${url})`);
  });
});

describe("withoutPackageLinks", () => {
  it("puts a note in place of each link line, and leaves other links alone", () => {
    expect(withoutPackageLinks(`It's below.\n\n[Move-in package](${url})\n[Price list](${other})`))
      .toBe("It's below.\n\n(The chat showed the download link for Move-in package here.)\n(The chat showed the download link for Price list here.)");
    const inline = `See [the rules](${url}) and [our site](https://maple.example/rules).`;
    expect(withoutPackageLinks(inline)).toBe(inline);
    expect(withoutPackageLinks("[Our site](https://maple.example/d/short)")).toBe("[Our site](https://maple.example/d/short)");
  });
});

describe("splitPackageLinks", () => {
  it("takes the download links that end a reply off its text", () => {
    expect(splitPackageLinks(`The links are below.\n\n[Move-in package](${url})\n[Price list](${other})\n`, origin)).toEqual({
      text: "The links are below.",
      links: [{ packageName: "Move-in package", url }, { packageName: "Price list", url: other }],
    });
    expect(splitPackageLinks(`[Move-in package](${url})`, origin)).toEqual({ text: "", links: [{ packageName: "Move-in package", url }] });
  });

  it("leaves in the text a link to another site, one with more after it, and one in a sentence", () => {
    for (const text of [
      `Below.\n\n[Move-in package](https://elsewhere.example/d/${token})`,
      `Below.\n\n[Move-in package](http://app.example.test/d/${token})`,
      `Below.\n\n[Move-in package](${url}?next=1)`,
      `Below.\n\n[Move-in package](${url}#files)`,
      `Below.\n\n[Move-in package](${origin}/d/${token}/item)`,
      `[Move-in package](${url})\n\nAnything else?`,
      `Open [the package](${url}) to download it.`,
    ]) {
      expect(splitPackageLinks(text, origin)).toEqual({ text, links: [] });
    }
  });

  it("takes only the lines after the last one that isn't a download link", () => {
    expect(splitPackageLinks(`[Price list](${other})\nThat's the price list. Here is the other one:\n[Move-in package](${url})`, origin)).toEqual({
      text: `[Price list](${other})\nThat's the price list. Here is the other one:`,
      links: [{ packageName: "Move-in package", url }],
    });
  });

  it("finds nothing without the widget's own address", () => {
    const text = `Below.\n\n[Move-in package](${url})`;
    expect(splitPackageLinks(text, "")).toEqual({ text, links: [] });
  });
});

// docs/features/info-packages.md#show-a-link-during-a-website-call
describe("readCallPackageLinks", () => {
  it("keeps the links a call showed that lead to the deployment's own download page, each once", () => {
    expect(readCallPackageLinks({ links: [{ packageName: "Move-in package", url }, { packageName: "Price list", url: other }, { packageName: "Move-in package", url }] }, origin))
      .toEqual([{ packageName: "Move-in package", url }, { packageName: "Price list", url: other }]);
    expect(readCallPackageLinks({ links: [] }, origin)).toEqual([]);
  });

  it("leaves out a link to anywhere else, and an entry that isn't a link", () => {
    expect(readCallPackageLinks({ links: [
      { packageName: "Elsewhere", url: `https://evil.example/d/${token}` },
      { packageName: "Not a download page", url: `${origin}/dashboard` },
      { packageName: "With more", url: `${url}?next=https://evil.example` },
      { packageName: "Script", url: `javascript:alert(1)//${origin}/d/${token}` },
      { packageName: 42, url },
      { url },
      null,
      "text",
      { packageName: "Price list", url: other },
    ] }, origin)).toEqual([{ packageName: "Price list", url: other }]);
  });

  it("keeps a package's name on one line", () => {
    expect(readCallPackageLinks({ links: [{ packageName: "Move-in\n package", url }] }, origin)).toEqual([{ packageName: "Move-in package", url }]);
  });

  it("reads nothing from an answer that isn't the route's", () => {
    expect(readCallPackageLinks(null, origin)).toBeUndefined();
    expect(readCallPackageLinks({ error: "Something went wrong." }, origin)).toBeUndefined();
    expect(readCallPackageLinks({ links: "none" }, origin)).toBeUndefined();
  });
});
