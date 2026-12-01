import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { readManifest, readManifestFiles } from "../packages/cli/src/manifest";
import { renderStarterText, type StarterFacts } from "../packages/starter-knowledge/src/render";
import { STARTER_TEMPLATE_LOCALES, type StarterTemplate, type StarterTemplateLocale } from "../packages/starter-knowledge/src/types";
import { checkStarterTemplates, nextLock, readStarterTemplates, starterDrift, templatesRoot } from "./starter-knowledge";

const loaded = readStarterTemplates();
const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function scratch(): string {
  const folder = mkdtempSync(join(tmpdir(), "starter-knowledge-"));
  folders.push(folder);
  return folder;
}

// The four businesses every template is rendered for: every fact, no number,
// no hours, and nothing but a name.
const businesses: Array<[string, StarterFacts]> = [
  ["every fact", { name: "Harbour & Main {Co}", phone: "+1 604-555-0100", email: "office@example.com", website: "https://example.com", city: "Vancouver", hours: "Monday to Friday, 9:00 AM to 5:00 PM. Closed Saturday and Sunday." }],
  ["no number", { name: "Northside", email: "hello@example.com", city: "Toronto", hours: "Monday, 8:00 AM to 4:00 PM." }],
  ["no hours", { name: "Westend", phone: "+1 416-555-0199", website: "https://westend.example" }],
  ["nothing but a name", { name: "Solo" }],
];

/** A template rendered for a business as the manifest lobbystack onboard reads, with its guides beside it. */
function writeManifest(folder: string, template: StarterTemplate, facts: StarterFacts, phrase: string, locale: StarterTemplateLocale): string {
  for (const file of template.files) {
    mkdirSync(dirname(join(folder, file.path)), { recursive: true });
    writeFileSync(join(folder, file.path), file.content);
  }
  const render = (value: string) => renderStarterText(value, facts, phrase, locale);
  const entries = (kind: "faq" | "text") => template.entries.filter((entry) => entry.kind === kind);
  const manifest = {
    business: { name: facts.name, timezone: "America/Vancouver" },
    rules: template.rules.map((rule) => ({ title: rule.title, content: rule.content })),
    services: template.services.map((service) => ({ name: service.name, description: service.description, duration_minutes: service.durationMinutes, active: false })),
    knowledge: {
      files: template.files.map((file) => ({ path: file.path, title: file.title, tags: ["starter"] })),
      faqs: entries("faq").map((entry) => ({ question: render(entry.title), answer: render(entry.content), priority: entry.priority, tags: ["starter"] })),
      texts: entries("text").map((entry) => ({ title: render(entry.title), content: render(entry.content), priority: entry.priority, tags: ["starter"] })),
    },
  };
  const path = join(folder, "manifest.json");
  writeFileSync(path, JSON.stringify(manifest));
  return path;
}

describe("the starter knowledge templates", () => {
  it("pass every check, and the generated modules and version lock are up to date: run pnpm starter:build", () => {
    expect(starterDrift(loaded)).toEqual({ problems: [], stale: [] });
  });

  it("have strata property management first and other local business last", () => {
    expect(loaded.industries[0]?.industry.key).toBe("strata_management");
    expect(loaded.industries[loaded.industries.length - 1]?.industry.key).toBe("other");
  });

  describe.each(loaded.industries.flatMap((entry) => entry.industry.locales.map((locale) => [`${entry.industry.key}/${locale}`, entry, locale] as const)))("%s", (_name, entry, locale) => {
    const template: StarterTemplate = {
      files: entry.set.locales[locale]!.files,
      entries: [...loaded.common.locales[locale].entries, ...entry.set.locales[locale]!.entries],
      rules: [...loaded.common.locales[locale].rules, ...entry.set.locales[locale]!.rules],
      services: entry.set.locales[locale]!.services,
    };

    it.each(businesses)("renders for a business with %s as a manifest lobbystack onboard reads", async (_case, facts) => {
      const folder = scratch();
      const path = writeManifest(folder, template, facts, entry.industry.phrases[locale], locale);
      const manifest = await readManifest(path);
      const files = await readManifestFiles(manifest, folder);
      expect(files.map((file) => file.path)).toEqual(template.files.map((file) => file.path));
      for (const faq of manifest.knowledge?.faqs ?? []) expect(faq.question + faq.answer).not.toMatch(/\{\{|\}\}/);
    });

    it("asks each managed answer's question with the spacing of its language", () => {
      for (const managed of template.entries.filter((item) => item.managed)) {
        const question = renderStarterText(managed.title, businesses[0]![1], entry.industry.phrases[locale], locale);
        // French sets a space before the question mark; English doesn't.
        expect(question).toMatch(locale === "fr" ? /\S \?$/ : /\S\?$/);
      }
    });

    it("says the business's name in every managed answer, and no fact it lacks", () => {
      for (const managed of template.entries.filter((item) => item.managed)) {
        const text = renderStarterText(`${managed.title}\n${managed.content}`, { name: "Solo" }, entry.industry.phrases[locale], locale);
        expect(text).toContain("Solo");
        expect(text).not.toMatch(/undefined|null|\{\{/);
      }
    });
  });
});

describe("the checks", () => {
  function fixture(edit: (root: string) => void): string[] {
    const root = scratch();
    cpSync(templatesRoot, root, { recursive: true });
    edit(root);
    return checkStarterTemplates(readStarterTemplates(root));
  }
  const firstGuide = (root: string, locale = "en") => {
    const industry = loaded.industries[0]!;
    return join(root, industry.industry.key, locale, industry.set.locales.en!.files[0]!.path);
  };

  it("refuse a section without an Also asked as line, or that asks two questions", () => {
    const problems = fixture((root) => writeFileSync(firstGuide(root), "# Title\n\nIntro.\n\n## Is this one? Or two?\n\nText.\n"));
    expect(problems.join("\n")).toMatch(/should ask one question/);
    expect(problems.join("\n")).toMatch(/needs an "Also asked as:" line/);
  });

  it("refuse a claim the business never made, but not in a heading or an Also asked as line", () => {
    const problems = fixture((root) => writeFileSync(firstGuide(root), "# Title\n\n## Do you give free estimates?\n\nWe give free estimates and a lifetime guarantee.\n\nAlso asked as: free estimate, guarantee.\n"));
    expect(problems.filter((problem) => /free estimate|guarantee/.test(problem))).toHaveLength(2);
    expect(problems.join("\n")).toMatch(/We give free estimates/);
  });

  it("refuse a placeholder in a guide, which is the same for every business", () => {
    const problems = fixture((root) => writeFileSync(firstGuide(root), "# Title\n\n## Who are you?\n\nWe are {{business.name}}.\n\nAlso asked as: who.\n"));
    expect(problems.join("\n")).toMatch(/a guide holds no placeholders/);
  });

  it("refuse a translation that lacks an item English has", () => {
    const withFrench = loaded.industries.find((entry) => entry.industry.locales.includes("fr"));
    if (!withFrench) return;
    const problems = fixture((root) => {
      const path = join(root, withFrench.industry.key, "fr", "starter.yaml");
      writeFileSync(path, readFileSync(path, "utf8").replace(/\n  services:[\s\S]*$|\nservices:[\s\S]*$/, "\n"));
    });
    expect(problems.join("\n")).toMatch(/missing what English has: service:/);
  });

  it("refuse changed text at a version the lock already has, unless it's relocked", () => {
    const lock = Object.fromEntries(loaded.industries.map((entry) => [entry.industry.key, { [String(entry.industry.version)]: "0".repeat(64) }]));
    expect(nextLock(loaded, lock).problems[0]).toMatch(/changed, but its version is still/);
    const key = loaded.industries[0]!.industry.key;
    expect(nextLock(loaded, lock, new Set(loaded.industries.map((entry) => entry.industry.key))).problems).toEqual([]);
    expect(nextLock(loaded, { ...lock, [key]: { "9": "0".repeat(64) } }, new Set([key])).problems.join("\n")).toMatch(/Versions only go up/);
  });

  it("know every template language", () => {
    expect(STARTER_TEMPLATE_LOCALES).toEqual(["en", "fr"]);
  });
});

describe("the deployment's switch", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));

  it("reaches the admin however a deployment starts it: the env file, the Railway template and Docker Compose, which hands over only the variables it lists", () => {
    for (const path of [".env.example", ".railway/template.ts", "docker-compose.yml"]) expect(readFileSync(join(root, path), "utf8"), path).toContain("STARTER_KNOWLEDGE_ENABLED");
  });

  it("comes with the two lists of industries, which Docker Compose hands over too; on Railway a variable needs no listing, and the template sets neither", () => {
    for (const path of [".env.example", "docker-compose.yml"]) {
      const text = readFileSync(join(root, path), "utf8");
      for (const name of ["STARTER_KNOWLEDGE_INCLUDE", "STARTER_KNOWLEDGE_EXCLUDE"]) expect(text, `${name} in ${path}`).toContain(name);
    }
  });
});
