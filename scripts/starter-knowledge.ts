import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { apiRuleCreateSchema, apiServiceCreateSchema } from "@lobbystack/shared";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

import { invalidStarterPlaceholders } from "../packages/starter-knowledge/src/render";
import {
  STARTER_INDUSTRY_GROUPS,
  STARTER_INDUSTRY_ICONS,
  STARTER_INTERFACE_LOCALES,
  STARTER_TEMPLATE_LOCALES,
  type StarterCommonSet,
  type StarterIndustry,
  type StarterTemplate,
  type StarterTemplateLocale,
  type StarterTemplateSet,
} from "../packages/starter-knowledge/src/types";

// Checks the industry starter knowledge templates and writes them into the
// package as TypeScript (docs/features/starter-knowledge.md), the way
// pnpm help:kb writes the screen guides:
//
//   pnpm starter:build            checks, then writes src/generated and the version lock
//   pnpm starter:build --check    fails when either is behind the templates (CI runs it in pnpm test)
//   pnpm starter:build --relock plumbing
//                                 takes a changed template at the version it has, for a version
//                                 that never shipped; anything that shipped raises its version
//
// The templates use the lobbystack onboard manifest's own field names, and
// every item is checked against the API schema the same item would meet in an
// upload, an FAQ, a rule or a service. scripts/starter-knowledge.test.ts also
// renders each one for sample businesses and reads it with readManifest.

export const repositoryRoot = fileURLToPath(new URL("..", import.meta.url));
export const packageRoot = join(repositoryRoot, "packages", "starter-knowledge");
export const templatesRoot = join(packageRoot, "templates");
const generatedRoot = join(packageRoot, "src", "generated");
const lockPath = join(templatesRoot, "versions.lock.json");

/** Under the knowledge base's 1,800-character passages, so a section stays one passage with its heading, as devops/kb's guides do. */
export const SECTION_MAX_CHARACTERS = 1_500;
export const LIMITS = { minFiles: 3, maxFiles: 6, minFaqs: 8, maxFaqs: 25, maxBytes: 40_000, maxRuleTokens: 250 } as const;
/** A summary stays within three short lines of a picker card, two cards to a row. */
export const SUMMARY_MAX_CHARACTERS = 140;
const FAQ_PRIORITY = -2;
const MANAGED_PRIORITY = -1;

const key = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, digits and single hyphens.");
const industrySchema = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,62}$/, "Use lowercase letters, digits and underscores."),
  version: z.number().int().min(1),
  order: z.number().int().min(1),
  group: z.enum(STARTER_INDUSTRY_GROUPS),
  icon: z.enum(STARTER_INDUSTRY_ICONS, `Use one of the icons the picker draws: ${STARTER_INDUSTRY_ICONS.join(", ")}.`),
  names: z.strictObject(Object.fromEntries(STARTER_INTERFACE_LOCALES.map((locale) => [locale, z.string().trim().min(1).max(80)])) as Record<(typeof STARTER_INTERFACE_LOCALES)[number], z.ZodString>),
  // One line under the name in the picker: what the industry's starter knowledge covers, for the owner choosing.
  summaries: z.strictObject(Object.fromEntries(STARTER_INTERFACE_LOCALES.map((locale) => [locale, z.string().trim().min(20).max(SUMMARY_MAX_CHARACTERS)])) as Record<(typeof STARTER_INTERFACE_LOCALES)[number], z.ZodString>),
  phrases: z.strictObject(Object.fromEntries(STARTER_TEMPLATE_LOCALES.map((locale) => [locale, z.string().trim().min(1).max(120)])) as Record<StarterTemplateLocale, z.ZodString>),
  keywords: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  allowed_claims: z.array(z.strictObject({ text: z.string().trim().min(3), reason: z.string().trim().min(10) })).default([]),
});
const priority = z.number().int().min(-100).max(100);
const starterSchema = z.strictObject({
  knowledge: z.strictObject({
    files: z.array(z.strictObject({ path: z.string().regex(/^guides\/[a-z0-9-]+\.md$/, "Put guides in guides/, named like 01-common-jobs.md."), title: z.string().trim().min(1).max(1_000) })).default([]),
    faqs: z.array(z.strictObject({ key, question: z.string().trim().min(1).max(300), answer: z.string().trim().min(1).max(20_000), priority: priority.optional(), managed: z.boolean().optional() })).default([]),
    texts: z.array(z.strictObject({ key, title: z.string().trim().min(1).max(300), content: z.string().trim().min(1).max(20_000), priority: priority.optional() })).default([]),
  }).default({ files: [], faqs: [], texts: [] }),
  rules: z.array(apiRuleCreateSchema.omit({ active: true }).extend({ key })).default([]),
  services: z.array(apiServiceCreateSchema.omit({ active: true, staff_ids: true, slug: true }).extend({ key, description: z.string().trim().min(1).max(2_000) })).default([]),
});
const questionsSchema = z.array(z.strictObject({ question: z.string().trim().min(1), answered_by: z.array(z.string().trim().min(1)).min(1) }));

export type LoadedIndustry = {
  industry: StarterIndustry;
  allowedClaims: Array<{ text: string; reason: string }>;
  set: StarterTemplateSet;
  questions: Partial<Record<StarterTemplateLocale, Array<{ question: string; answeredBy: string[] }>>>;
  /** The files that make up what it loads, by path under templates/, for the version lock. */
  contentFiles: Map<string, string>;
};
export type LoadedTemplates = { common: StarterCommonSet; commonFiles: Map<string, string>; industries: LoadedIndustry[] };

function readYaml<T>(path: string, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(parseYaml(readFileSync(path, "utf8")));
  if (!parsed.success) throw new Error(`${relative(repositoryRoot, path)} needs changes:\n${parsed.error.issues.map((issue) => `  ${issue.path.join(".") || "(the file)"}: ${issue.message}`).join("\n")}`);
  return parsed.data;
}

const text = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

function readTemplate(folder: string, locale: StarterTemplateLocale, contentFiles: Map<string, string>, managedAllowed: boolean): StarterTemplate {
  const starterPath = join(folder, locale, "starter.yaml");
  contentFiles.set(relative(templatesRoot, starterPath), text(starterPath));
  const starter = readYaml(starterPath, starterSchema);
  const files = starter.knowledge.files.map((file) => {
    const path = join(folder, locale, file.path);
    if (!existsSync(path)) throw new Error(`${relative(repositoryRoot, starterPath)} lists ${file.path}, which isn't there.`);
    const content = text(path).trim() + "\n";
    contentFiles.set(relative(templatesRoot, path), content);
    return { key: `file:${file.path}`, path: file.path, title: file.title, content };
  });
  const guideFolder = join(folder, locale, "guides");
  const unlisted = existsSync(guideFolder) ? readdirSync(guideFolder).filter((name) => !files.some((file) => file.path === `guides/${name}`)) : [];
  if (unlisted.length) throw new Error(`${relative(repositoryRoot, guideFolder)} has guides starter.yaml doesn't list: ${unlisted.join(", ")}.`);
  const faqs = starter.knowledge.faqs.map((faq) => {
    if (faq.managed && !managedAllowed) throw new Error(`${relative(repositoryRoot, starterPath)}: faq ${faq.key} is managed. Only _common's answers are managed, since only they use the business's facts.`);
    return { key: `faq:${faq.key}`, kind: "faq" as const, title: faq.question, content: faq.answer, priority: faq.priority ?? (faq.managed ? MANAGED_PRIORITY : FAQ_PRIORITY), managed: faq.managed === true };
  });
  const texts = starter.knowledge.texts.map((entry) => ({ key: `text:${entry.key}`, kind: "text" as const, title: entry.title, content: entry.content, priority: entry.priority ?? FAQ_PRIORITY, managed: false }));
  return {
    files,
    entries: [...faqs, ...texts],
    rules: starter.rules.map((rule) => ({ key: `rule:${rule.key}`, title: rule.title, content: rule.content })),
    services: starter.services.map((service) => ({ key: `service:${service.key}`, slug: service.key, name: service.name, description: service.description, durationMinutes: service.duration_minutes })),
  };
}

/** Reads every template under templates/, checking each file's shape. */
export function readStarterTemplates(root = templatesRoot): LoadedTemplates {
  const commonFiles = new Map<string, string>();
  const commonFolder = join(root, "_common");
  const common: StarterCommonSet = { locales: Object.fromEntries(STARTER_TEMPLATE_LOCALES.map((locale) => [locale, readTemplate(commonFolder, locale, commonFiles, true)])) as Record<StarterTemplateLocale, StarterTemplate> };
  const folders = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith("_")).map((entry) => entry.name).sort();
  const industries = folders.map((name): LoadedIndustry => {
    const folder = join(root, name);
    const meta = readYaml(join(folder, "industry.yaml"), industrySchema);
    if (meta.key !== name) throw new Error(`templates/${name}/industry.yaml: key is ${meta.key}, but the folder is ${name}. They must match.`);
    const contentFiles = new Map<string, string>();
    const locales = STARTER_TEMPLATE_LOCALES.filter((locale) => existsSync(join(folder, locale, "starter.yaml")));
    if (!locales.includes("en")) throw new Error(`templates/${name} has no en/starter.yaml. Every industry is written in English first.`);
    const set: StarterTemplateSet = { industry: meta.key, version: meta.version, locales: Object.fromEntries(locales.map((locale) => [locale, readTemplate(folder, locale, contentFiles, false)])) };
    const questions = Object.fromEntries(locales.filter((locale) => existsSync(join(folder, locale, "questions.yaml"))).map((locale) => [locale, readYaml(join(folder, locale, "questions.yaml"), questionsSchema).map((entry) => ({ question: entry.question, answeredBy: entry.answered_by }))]));
    const { allowed_claims: allowedClaims, ...industry } = meta;
    return { industry: { ...industry, locales }, allowedClaims, set, questions, contentFiles };
  });
  return { common, commonFiles, industries: industries.sort((left, right) => left.industry.order - right.industry.order) };
}

/** Sections of a guide as the knowledge base cuts them, each with its heading. */
export const guideSections = (markdown: string) => markdown.split(/(?<=\s)(?=#{1,6} )/).map((section) => section.trim()).filter(Boolean);

// What a template must never say on a business's behalf. Headings and FAQ
// questions are callers' words, and "Also asked as" lines are what callers
// search for, so only what the receptionist would say is checked.
const CLAIMS: Array<[RegExp, string]> = [
  [/\$\s?\d|\d\s?\$|€|\bdollars?\b/i, "a price"],
  [/\bfree (?:estimates?|quotes?|inspections?|consultations?|assessments?)\b|\b(?:estimations?|soumissions?|inspections?) gratuites?\b/i, "a free estimate"],
  [/\bguarantee[sd]?\b|\bgaranti(?:e|es|r|t)?\b/i, "a guarantee"],
  [/\bwarrant(?:y|ies)\b/i, "a warranty"],
  [/\b(?:licen[cs]ed|certified|bonded|insured)\b|\b(?:certifiée?s?|agréée?s?|cautionnée?s?)\b/i, "a licence, certification, bond or insurance"],
  [/\b24 ?\/ ?7\b|\b24 hours a day\b|\b24 ?h ?(?:\/|sur) ?24\b|\b7 ?j(?:ours)? ?(?:\/|sur) ?7\b|\bsame[- ]day\b|\ble jour même\b|\bwithin (?:an|one|\d+) (?:hours?|minutes?)\b|\bdans l'heure\b/i, "a response time"],
  [/\bdiscounts?\b|\bcoupons?\b|\brabais\b|\bpromotions?\b/i, "a discount"],
  [/\byears? in business\b|\baward|\b(?:five|5)[- ]star|\bbest in\b|\bmeilleure? (?:de|en)\b/i, "a reputation claim"],
];

function claimLines(content: string): string[] {
  return content.split("\n").filter((line) => !line.trimStart().startsWith("#") && !/^\s*(?:also asked as|aussi demandé comme)\s*:/i.test(line));
}

function claimsIn(content: string, allowed: ReadonlyArray<{ text: string }>): string[] {
  return claimLines(content).flatMap((line) => CLAIMS.filter(([pattern]) => pattern.test(line) && !allowed.some((allow) => line.includes(allow.text))).map(([, what]) => `${what}: "${line.trim().slice(0, 120)}"`));
}

const approximateTokens = (value: string) => Math.ceil(value.length / 4);

function checkGuide(where: string, file: StarterTemplate["files"][number], allowed: LoadedIndustry["allowedClaims"]): string[] {
  const problems: string[] = [];
  if (/\{\{/.test(file.content)) problems.push(`${where} ${file.path}: a guide holds no placeholders, so it's the same for every business.`);
  if (!file.content.startsWith("# ")) problems.push(`${where} ${file.path}: start with a # title.`);
  for (const section of guideSections(file.content).filter((section) => section.startsWith("## "))) {
    const heading = section.split("\n")[0]!;
    if ((heading.match(/\?/g) ?? []).length !== 1 || !heading.trimEnd().endsWith("?")) problems.push(`${where} ${file.path}: "${heading}" should ask one question, as callers ask it.`);
    if (section.length > SECTION_MAX_CHARACTERS) problems.push(`${where} ${file.path}: "${heading}" is ${section.length} characters; keep a section within ${SECTION_MAX_CHARACTERS}.`);
    if (!/^(?:Also asked as|Aussi demandé comme)\s*:/m.test(section)) problems.push(`${where} ${file.path}: "${heading}" needs an "Also asked as:" line.`);
  }
  for (const section of guideSections(file.content).filter((section) => /^#{3,} /.test(section))) problems.push(`${where} ${file.path}: "${section.split("\n")[0]}" is below ##. Use one ## question for each section.`);
  return [...problems, ...claimsIn(file.content, allowed).map((claim) => `${where} ${file.path}: ${claim}`)];
}

function checkTemplate(where: string, template: StarterTemplate, common: StarterTemplate, allowed: LoadedIndustry["allowedClaims"]): string[] {
  const problems: string[] = [];
  const faqs = template.entries.filter((entry) => entry.kind === "faq");
  if (template.files.length < LIMITS.minFiles || template.files.length > LIMITS.maxFiles) problems.push(`${where}: ${template.files.length} guides; write ${LIMITS.minFiles} to ${LIMITS.maxFiles}.`);
  if (faqs.length < LIMITS.minFaqs || faqs.length > LIMITS.maxFaqs) problems.push(`${where}: ${faqs.length} FAQs; write ${LIMITS.minFaqs} to ${LIMITS.maxFaqs}.`);
  const bytes = Buffer.byteLength([...template.files.map((file) => file.content), ...template.entries.map((entry) => entry.title + entry.content)].join(""));
  if (bytes > LIMITS.maxBytes) problems.push(`${where}: ${bytes} bytes of text; keep it within ${LIMITS.maxBytes}.`);
  const ruleTokens = approximateTokens([...common.rules, ...template.rules].map((rule) => `${rule.title}\n${rule.content}`).join("\n"));
  if (ruleTokens > LIMITS.maxRuleTokens) problems.push(`${where}: its rules and _common's come to about ${ruleTokens} tokens; keep them within ${LIMITS.maxRuleTokens}, so a live call always has room for them.`);
  for (const file of template.files) problems.push(...checkGuide(where, file, allowed));
  for (const entry of template.entries) {
    if (/\{\{/.test(entry.title + entry.content)) problems.push(`${where} ${entry.key}: only _common's managed answers hold placeholders.`);
    problems.push(...claimsIn(entry.content, allowed).map((claim) => `${where} ${entry.key}: ${claim}`));
  }
  for (const item of [...template.rules.map((rule) => ({ key: rule.key, content: rule.content })), ...template.services.map((service) => ({ key: service.key, content: service.description }))]) {
    problems.push(...claimsIn(item.content, allowed).map((claim) => `${where} ${item.key}: ${claim}`));
  }
  return problems;
}

function duplicates(values: readonly string[]): string[] {
  return values.filter((value, index) => values.indexOf(value) !== index);
}

const itemKeys = (template: StarterTemplate) => [...template.files, ...template.entries, ...template.rules, ...template.services].map((item) => item.key).sort();

function checkLanguages(where: string, english: StarterTemplate, other: StarterTemplate): string[] {
  const problems: string[] = [];
  const ours = itemKeys(english);
  const theirs = itemKeys(other);
  const missing = ours.filter((item) => !theirs.includes(item));
  const extra = theirs.filter((item) => !ours.includes(item));
  if (missing.length) problems.push(`${where}: missing what English has: ${missing.join(", ")}.`);
  if (extra.length) problems.push(`${where}: has what English doesn't: ${extra.join(", ")}.`);
  for (const service of other.services) {
    const same = english.services.find((candidate) => candidate.key === service.key);
    if (same && same.durationMinutes !== service.durationMinutes) problems.push(`${where} ${service.key}: ${service.durationMinutes} minutes, where English has ${same.durationMinutes}.`);
  }
  for (const entry of other.entries) {
    const same = english.entries.find((candidate) => candidate.key === entry.key);
    if (same && (same.priority !== entry.priority || same.managed !== entry.managed)) problems.push(`${where} ${entry.key}: its priority or managed differs from English's.`);
  }
  return problems;
}

function checkQuestions(where: string, template: StarterTemplate, questions: ReadonlyArray<{ question: string; answeredBy: string[] }> | undefined): string[] {
  if (!questions) return [`${where}: no questions.yaml. List callers' questions, each with the guide or FAQ that answers it.`];
  const known = new Set([...template.files.map((file) => file.path), ...template.entries.map((entry) => entry.key)]);
  const problems = questions.flatMap((entry) => entry.answeredBy.filter((source) => !known.has(source)).map((source) => `${where} questions.yaml: "${entry.question}" names ${source}, which the template doesn't have.`));
  const answered = new Set(questions.flatMap((entry) => entry.answeredBy));
  for (const file of template.files) if (!answered.has(file.path)) problems.push(`${where} questions.yaml: no question is answered by ${file.path}.`);
  return problems;
}

/** Everything wrong with the templates, as lines a writer can act on. Empty when they pass. */
export function checkStarterTemplates(loaded: LoadedTemplates): string[] {
  const problems: string[] = [];
  for (const locale of STARTER_TEMPLATE_LOCALES) {
    const common = loaded.common.locales[locale];
    for (const entry of common.entries) {
      const invalid = invalidStarterPlaceholders(`${entry.title}\n${entry.content}`);
      if (invalid.length) problems.push(`_common/${locale} ${entry.key}: unknown or unclosed placeholders: ${invalid.join(", ")}.`);
      if (!entry.managed) problems.push(`_common/${locale} ${entry.key}: _common's answers are all managed.`);
    }
    if (common.files.length || common.services.length) problems.push(`_common/${locale}: holds only managed answers and rules.`);
  }
  problems.push(...checkLanguages("_common/fr", loaded.common.locales.en, loaded.common.locales.fr));
  const orders = loaded.industries.map((entry) => String(entry.industry.order));
  for (const order of new Set(duplicates(orders))) problems.push(`Two industries have order ${order}.`);
  const last = loaded.industries[loaded.industries.length - 1];
  if (last && last.industry.group !== "other") problems.push("The industry with group other comes last in the picker: give it the highest order.");
  for (const entry of loaded.industries) {
    const name = entry.industry.key;
    for (const locale of entry.industry.locales) {
      const template = entry.set.locales[locale]!;
      const where = `${name}/${locale}`;
      for (const repeated of new Set(duplicates(itemKeys(template)))) problems.push(`${where}: ${repeated} appears twice.`);
      for (const repeated of new Set(duplicates(template.entries.map((item) => item.title.toLowerCase())))) problems.push(`${where}: two entries are titled "${repeated}".`);
      const commonKeys = new Set(itemKeys(loaded.common.locales[locale]));
      for (const clash of itemKeys(template).filter((item) => commonKeys.has(item))) problems.push(`${where}: ${clash} is also one of _common's keys.`);
      problems.push(...checkTemplate(where, template, loaded.common.locales[locale], entry.allowedClaims));
      problems.push(...checkQuestions(where, template, entry.questions[locale]));
      if (locale !== "en") problems.push(...checkLanguages(where, entry.set.locales.en!, template));
    }
  }
  return problems;
}

/** One hash of everything an industry loads, _common's part included, for the version lock. */
export function industryContentHash(entry: LoadedIndustry, commonFiles: ReadonlyMap<string, string>): string {
  const hash = createHash("sha256");
  for (const [path, content] of [...commonFiles, ...entry.contentFiles].sort(([left], [right]) => left.localeCompare(right))) hash.update(`${path}\n${content}\n`);
  return hash.digest("hex");
}

type VersionLock = Record<string, Record<string, string>>;

function readLock(): VersionLock {
  return existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, "utf8")) as VersionLock : {};
}

/** The version lock after this build, or the problems that stop it: changed text at a version already locked needs a new version. */
export function nextLock(loaded: LoadedTemplates, lock: VersionLock, relock: ReadonlySet<string> = new Set()): { lock: VersionLock; problems: string[] } {
  const next: VersionLock = JSON.parse(JSON.stringify(lock)) as VersionLock;
  const problems: string[] = [];
  for (const entry of loaded.industries) {
    const { key: name, version } = entry.industry;
    const hash = industryContentHash(entry, loaded.commonFiles);
    const versions = next[name] ?? {};
    const locked = versions[String(version)];
    const highest = Math.max(0, ...Object.keys(versions).map(Number));
    if (version < highest) problems.push(`${name}: version ${version} is below ${highest}, which the lock already has. Versions only go up.`);
    else if (locked && locked !== hash && !relock.has(name)) problems.push(`${name}: what it loads changed, but its version is still ${version}. Raise version in templates/${name}/industry.yaml, or run pnpm starter:build --relock ${name} if version ${version} never shipped.`);
    else versions[String(version)] = hash;
    next[name] = versions;
  }
  for (const name of Object.keys(next)) if (!loaded.industries.some((entry) => entry.industry.key === name)) problems.push(`${name} is in versions.lock.json, but its template is gone. A business may still have it: keep the template.`);
  return { lock: next, problems };
}

const HEADER = "// Generated by pnpm starter:build from packages/starter-knowledge/templates. Do not edit: change the templates and run it again.\n";
const moduleName = (name: string) => name.replace(/_([a-z0-9])/g, (_match, letter: string) => letter.toUpperCase());

/** The generated files, by path under src/generated, and the version lock's text. */
export function starterOutputs(loaded: LoadedTemplates, lock: VersionLock): Map<string, string> {
  const outputs = new Map<string, string>();
  outputs.set("catalog.ts", `${HEADER}import type { StarterIndustry } from "../types";\n\n/** Every industry, in the picker's order. */\nexport const STARTER_INDUSTRIES: readonly StarterIndustry[] = ${JSON.stringify(loaded.industries.map((entry) => entry.industry), null, 1)};\n`);
  outputs.set("templates/common.ts", `${HEADER}import type { StarterCommonSet } from "../../types";\n\nconst common: StarterCommonSet = ${JSON.stringify(loaded.common, null, 1)};\n\nexport default common;\n`);
  for (const entry of loaded.industries) {
    outputs.set(`templates/${entry.industry.key}.ts`, `${HEADER}import type { StarterTemplateSet } from "../../types";\n\nconst template: StarterTemplateSet = ${JSON.stringify(entry.set, null, 1)};\n\nexport default template;\n`);
  }
  const imports = loaded.industries.map((entry) => `import ${moduleName(entry.industry.key)} from "./templates/${entry.industry.key}";`).join("\n");
  const map = loaded.industries.map((entry) => `  ${entry.industry.key}: ${moduleName(entry.industry.key)},`).join("\n");
  outputs.set("index.ts", `${HEADER}import type { StarterCommonSet, StarterTemplateSet } from "../types";\nimport common from "./templates/common";\n${imports}\n\n/** What every industry shares. */\nexport const STARTER_COMMON: StarterCommonSet = common;\n\n/** Each industry's templates, by key. */\nexport const STARTER_TEMPLATES: Readonly<Record<string, StarterTemplateSet>> = {\n${map}\n};\n`);
  outputs.set("../../templates/versions.lock.json", `${JSON.stringify(lock, null, 2)}\n`);
  return outputs;
}

function listGenerated(folder: string, prefix = ""): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? listGenerated(join(folder, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`]);
}

/** What pnpm starter:build would change: problems first, then each file that differs or would go. */
export function starterDrift(loaded = readStarterTemplates()): { problems: string[]; stale: string[] } {
  const problems = checkStarterTemplates(loaded);
  const { lock, problems: lockProblems } = nextLock(loaded, readLock());
  problems.push(...lockProblems);
  const outputs = starterOutputs(loaded, lock);
  const stale = [...outputs].filter(([path, content]) => !existsSync(join(generatedRoot, path)) || readFileSync(join(generatedRoot, path), "utf8") !== content).map(([path]) => path);
  stale.push(...listGenerated(generatedRoot).filter((path) => !outputs.has(path)));
  return { problems, stale };
}

function main(argv: string[]): void {
  const check = argv.includes("--check");
  const relockAt = argv.indexOf("--relock");
  const relock = new Set(relockAt >= 0 ? argv.slice(relockAt + 1).filter((value) => !value.startsWith("--")) : []);
  const loaded = readStarterTemplates();
  const problems = checkStarterTemplates(loaded);
  const { lock, problems: lockProblems } = nextLock(loaded, readLock(), relock);
  problems.push(...lockProblems);
  if (problems.length) {
    console.error(`The starter knowledge templates need changes:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
    process.exit(1);
  }
  if (check) {
    const { stale } = starterDrift(loaded);
    if (stale.length) {
      console.error(`The generated starter knowledge is behind the templates. Run pnpm starter:build. Out of date: ${stale.join(", ")}`);
      process.exit(1);
    }
    console.log(`Starter knowledge is up to date: ${loaded.industries.length} industries.`);
    return;
  }
  const outputs = starterOutputs(loaded, lock);
  for (const path of listGenerated(generatedRoot).filter((path) => !outputs.has(path))) rmSync(join(generatedRoot, path));
  for (const [path, content] of outputs) {
    mkdirSync(dirname(join(generatedRoot, path)), { recursive: true });
    writeFileSync(join(generatedRoot, path), content);
  }
  console.log(`Wrote ${outputs.size} files for ${loaded.industries.length} industries.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
