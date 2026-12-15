// @vitest-environment jsdom
import { expect, it } from "vitest";
import { renderSafeMarkdown } from "./widget-markdown";

it("does not turn quotes in an untrusted Markdown URL into executable attributes", () => {
  const element = document.createElement("div");
  element.innerHTML = renderSafeMarkdown('[Website](https://example.invalid"onmouseover="window.parityXss=1)');
  expect(element.querySelector("[onmouseover]")).toBeNull();
  expect(element.querySelector("script")).toBeNull();
});
it("keeps HTML and non-http links inert while retaining supported formatting", () => {
  const element = document.createElement("div");
  element.innerHTML = renderSafeMarkdown('<img src=x onerror=alert(1)> **Hours** `9–5`\n[Website](https://example.invalid) [bad](javascript:alert(1))');
  expect(element.querySelector("img")).toBeNull();
  expect(element.querySelector("strong")?.textContent).toBe("Hours");
  expect(element.querySelector("code")?.textContent).toBe("9–5");
  expect(element.querySelectorAll("a")).toHaveLength(1);
  expect(element.querySelector("a")?.getAttribute("rel")).toBe("noreferrer noopener");
});

function links(markdown: string) {
  const element = document.createElement("div");
  element.innerHTML = renderSafeMarkdown(markdown);
  return { text: element.textContent, links: [...element.querySelectorAll("a")].map((anchor) => ({ text: anchor.textContent, href: anchor.getAttribute("href"), target: anchor.getAttribute("target") })) };
}

it("links a plain web address and leaves the punctuation around it out", () => {
  const rendered = links('Book at https://acme.example/book. (Or see https://acme.example/a), "https://acme.example/b" and \'https://acme.example/c\'!');
  expect(rendered.links).toEqual(["book", "a", "b", "c"].map((path) => ({ text: `https://acme.example/${path}`, href: `https://acme.example/${path}`, target: "_blank" })));
  expect(rendered.text).toBe('Book at https://acme.example/book. (Or see https://acme.example/a), "https://acme.example/b" and \'https://acme.example/c\'!');
});

it("keeps a web address's query string, and links one on its own line, in bold or in code", () => {
  expect(links("Book here:\nhttps://acme.example/book?service=cut&day=mon\n**https://acme.example/menu** `https://acme.example/map`").links.map((link) => link.href)).toEqual([
    "https://acme.example/book?service=cut&day=mon",
    "https://acme.example/menu",
    "https://acme.example/map",
  ]);
});

it("links a Markdown link once, with its own text", () => {
  expect(links("[https://acme.example/book](https://acme.example/book) or [our booking page](https://acme.example/book)").links).toEqual([
    { text: "https://acme.example/book", href: "https://acme.example/book", target: "_blank" },
    { text: "our booking page", href: "https://acme.example/book", target: "_blank" },
  ]);
});

it("ends a plain web address at a quote or angle bracket, so it can't add attributes or tags", () => {
  const element = document.createElement("div");
  element.innerHTML = renderSafeMarkdown('https://acme.example/"onmouseover="alert(1) https://acme.example/\'onfocus=\'alert(1) https://acme.example/<script>alert(1)</script> <a href="https://acme.example/x">x</a>');
  expect(element.querySelector("[onmouseover], [onfocus], script")).toBeNull();
  expect([...element.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"))).toEqual(["https://acme.example/", "https://acme.example/", "https://acme.example/", "https://acme.example/x"]);
});

it("keeps a plain address's own parentheses, and leaves out a closing one it didn't open", () => {
  const text = "See https://en.wikipedia.org/wiki/Mercury_(planet) for details (or https://en.wikipedia.org/wiki/Venus_(planet)), (https://acme.example/a) and https://acme.example/b).";
  const rendered = links(text);
  expect(rendered.links.map((link) => link.href)).toEqual([
    "https://en.wikipedia.org/wiki/Mercury_(planet)",
    "https://en.wikipedia.org/wiki/Venus_(planet)",
    "https://acme.example/a",
    "https://acme.example/b",
  ]);
  expect(rendered.links.every((link) => link.text === link.href)).toBe(true);
  // Nothing goes missing or shows twice around the links.
  expect(rendered.text).toBe(text);
});

it("keeps a Markdown link's parentheses in its address, without a stray one after it", () => {
  const rendered = links("[Mercury](https://en.wikipedia.org/wiki/Mercury_(planet)) or ([Venus](https://en.wikipedia.org/wiki/Venus_(planet))).");
  expect(rendered.links).toEqual([
    { text: "Mercury", href: "https://en.wikipedia.org/wiki/Mercury_(planet)", target: "_blank" },
    { text: "Venus", href: "https://en.wikipedia.org/wiki/Venus_(planet)", target: "_blank" },
  ]);
  expect(rendered.text).toBe("Mercury or (Venus).");
});

it.each([".", ",", ":", ";", "!", "?", "!?", "].", ")."])("leaves %s out of an address that ends in parentheses", (punctuation) => {
  const rendered = links(`https://en.wikipedia.org/wiki/Mercury_(planet)${punctuation}`);
  expect(rendered.links.map((link) => link.href)).toEqual(["https://en.wikipedia.org/wiki/Mercury_(planet)"]);
  expect(rendered.text).toBe(`https://en.wikipedia.org/wiki/Mercury_(planet)${punctuation}`);
});

it("leaves a long run of closing parentheses out of an address", () => {
  const text = `https://acme.example/a${")".repeat(4_000)}`;
  const rendered = links(text);
  expect(rendered.links.map((link) => link.href)).toEqual(["https://acme.example/a"]);
  expect(rendered.text).toBe(text);
});

it("keeps quotes in an address with parentheses inert", () => {
  const element = document.createElement("div");
  element.innerHTML = renderSafeMarkdown('[x](https://acme.example/(b"onfocus="alert(1))) https://acme.example/(a"onmouseover="alert(1)) [y](https://acme.example/(c"onblur="d))');
  expect(element.querySelector("[onfocus], [onmouseover], [onblur], script")).toBeNull();
  expect([...element.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"))).toEqual([
    "https://acme.example/(b",
    "https://acme.example/(a",
    'https://acme.example/(c"onblur="d)',
  ]);
  expect(element.querySelectorAll("a[href]:not([rel='noreferrer noopener'])")).toHaveLength(0);
});

it("doesn't link addresses with other schemes or without one", () => {
  expect(links("javascript:alert(1) data:text/html,hi mailto:hello@acme.example www.acme.example ftp://acme.example").links).toEqual([]);
});

// A web address the receptionist gives from the business's knowledge
// (docs/knowledge/architecture.md#give-links-in-answers) is a link in the
// reply's own text, never a card, and opens in a new tab.
it("makes a web address in a reply a link in its text that opens in a new tab, with a note only a screen reader hears", () => {
  const element = document.createElement("div");
  element.innerHTML = renderSafeMarkdown("Our API documentation is at https://docs.acme.example/api/start. See also [the changelog](https://docs.acme.example/changes).", { newTabNote: "opens in a new tab" });
  const anchors = [...element.querySelectorAll("a")];
  expect(anchors.map((anchor) => ({ href: anchor.getAttribute("href"), target: anchor.getAttribute("target"), rel: anchor.getAttribute("rel"), note: anchor.querySelector(".sr-only")?.textContent }))).toEqual([
    { href: "https://docs.acme.example/api/start", target: "_blank", rel: "noreferrer noopener", note: " (opens in a new tab)" },
    { href: "https://docs.acme.example/changes", target: "_blank", rel: "noreferrer noopener", note: " (opens in a new tab)" },
  ]);
  // What everyone sees is the reply's words, with the addresses where it put them.
  element.querySelectorAll(".sr-only").forEach((note) => note.remove());
  expect(element.textContent).toBe("Our API documentation is at https://docs.acme.example/api/start. See also the changelog.");
});

it("keeps the screen reader note's own words inert", () => {
  const element = document.createElement("div");
  element.innerHTML = renderSafeMarkdown("https://acme.example/a", { newTabNote: '<img src=x onerror="alert(1)"> "new" tab' });
  expect(element.querySelector("img, [onerror]")).toBeNull();
  expect(element.querySelector("a .sr-only")?.textContent).toBe(' (<img src=x onerror="alert(1)"> "new" tab)');
});

it("links an address in angle brackets without its brackets, and keeps a bracket that isn't closed", () => {
  const rendered = links("See <https://acme.example/docs>, <https://acme.example/book?service=cut&day=mon> or <https://acme.example/menu and <b>.");
  expect(rendered.links.map((link) => link.href)).toEqual(["https://acme.example/docs", "https://acme.example/book?service=cut&day=mon", "https://acme.example/menu"]);
  expect(rendered.links.every((link) => link.text === link.href && link.target === "_blank")).toBe(true);
  expect(rendered.text).toBe("See https://acme.example/docs, https://acme.example/book?service=cut&day=mon or <https://acme.example/menu and <b>.");
});

it("keeps an address in angle brackets that holds a quote or a tag inert", () => {
  const element = document.createElement("div");
  element.innerHTML = renderSafeMarkdown('<https://acme.example/"onmouseover="alert(1)> <https://acme.example/<script>alert(1)</script>>');
  expect(element.querySelector("[onmouseover], script")).toBeNull();
  expect([...element.querySelectorAll("a")].map((anchor) => anchor.getAttribute("href"))).toEqual(["https://acme.example/", "https://acme.example/"]);
});
