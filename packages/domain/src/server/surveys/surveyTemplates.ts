import { eq } from "drizzle-orm";

import { businesses, surveys, type DatabaseTransaction } from "@lobbystack/db";
import { brandSurveyTemplates, currentBrand, envFlag, readSurveyDefinition, SURVEY_NAME_MAX_LENGTH, type BrandSurveyTemplates, type InterfaceLocale, type SurveyDefinition } from "@lobbystack/shared";
import { findStarterIndustry } from "@lobbystack/starter-knowledge";
import {
  isSurveyTemplateLocale,
  resolveSurveyTemplateOffer,
  SURVEY_TEMPLATE_GROUPS,
  SURVEY_TEMPLATES,
  surveyTemplateDefinition,
  surveyTemplateLocale,
  surveyTemplateLocales,
  type SurveyTemplate,
  type SurveyTemplateGroup,
  type SurveyTemplateLocale,
  type SurveyTemplateOfferResult,
} from "@lobbystack/survey-templates";

import { failure, isRecord } from "../requestHelpers";
import { createSurveyInTransaction, lockSurveys, type Survey } from "./surveys";

// The Surveys page's template library (docs/features/surveys.md): ready-made
// surveys from packages/survey-templates that a business previews and
// installs as a draft of its own. Install copies the template's whole survey
// into the business's row, through createSurveyInTransaction as any new
// survey, so nothing links the copy to the template: a later change to the
// template never reaches it. The audit row says which template, version and
// language it came from. The library is off unless SURVEY_TEMPLATES_ENABLED
// is set, and a brand's brand.json or the admin's SURVEY_TEMPLATES_INCLUDE
// and SURVEY_TEMPLATES_EXCLUDE variables choose the templates it offers.
// Callers authorize: the list and the preview are for anyone on the team,
// Install for owners and admins.

type Environment = Readonly<Record<string, string | undefined>>;
type OfferSettings = { source?: Environment | undefined; brand?: BrandSurveyTemplates | null | undefined };

/** Whether the Surveys page's template library is on. */
export function isSurveyTemplatesEnabled(source: Environment = process.env): boolean {
  return envFlag(source, "SURVEY_TEMPLATES_ENABLED");
}

/** What the deployment's settings come to: the templates on offer, and the keys they name that no template has. No key means no library. */
export function surveyTemplateOffer(source: Environment = process.env, brand: BrandSurveyTemplates | null = brandSurveyTemplates(currentBrand().id)): SurveyTemplateOfferResult {
  return resolveSurveyTemplateOffer({ include: source.SURVEY_TEMPLATES_INCLUDE, exclude: source.SURVEY_TEMPLATES_EXCLUDE, brand });
}

/** The templates this deployment offers, in the library's order. */
export function listOfferedSurveyTemplates(settings: OfferSettings = {}): SurveyTemplate[] {
  const offered = new Set(surveyTemplateOffer(settings.source, settings.brand).keys);
  return SURVEY_TEMPLATES.filter((template) => offered.has(template.key));
}

/** A template as the library lists it, without its survey. */
export type SurveyTemplateSummary = {
  key: string;
  /** Goes up whenever what the template installs changes; the audit row of a survey installed from it keeps it. */
  version: number;
  group: SurveyTemplateGroup;
  /** Whether the group is the business's own, read from the industry it chose. Those templates come first. */
  ownGroup: boolean;
  /** Its name, which an installed survey takes, in each interface language. */
  names: Record<InterfaceLocale, string>;
  /** One line on what it finds out, in each interface language. */
  summaries: Record<InterfaceLocale, string>;
  questionCount: number;
  /** About how long it takes to answer, as the survey's own limit says. */
  maxMinutes: number;
  /** The languages its survey is written in, English first. */
  locales: SurveyTemplateLocale[];
};

/** One template with its survey in one language, for the preview. */
export type SurveyTemplateDetail = SurveyTemplateSummary & {
  /** The language of `definition`: the one asked for, else the language the business's calls open in where the template is written in it, else English. */
  locale: SurveyTemplateLocale;
  definition: SurveyDefinition;
};

/** Which template a survey was installed from, as its audit row keeps it. */
export type SurveyTemplateSource = { key: string; version: number; locale: SurveyTemplateLocale };

/** What Install takes: the language to copy, when the person chose one. */
export type SurveyTemplateInstallInput = { locale?: string };

const notOffered = () => failure("Survey template not found.", 404, "survey_template_not_found");
const invalidLocale = (template: SurveyTemplate) => failure(`locale must be a language this template is written in: ${surveyTemplateLocales(template).join(", ")}.`, 400, "invalid_locale");

/** The template with this key, where this deployment offers it. A 404 error otherwise. */
function requireOfferedTemplate(key: string, settings: OfferSettings): SurveyTemplate {
  const template = listOfferedSurveyTemplates(settings).find((candidate) => candidate.key === key);
  if (!template) throw notOffered();
  return template;
}

/** The business's industry group and the language its calls open in. */
async function readBusiness(tx: DatabaseTransaction, businessId: string): Promise<{ group: SurveyTemplateGroup | null; callLocale: string | null }> {
  const [row] = await tx.select({ industry: businesses.industry, defaultLocale: businesses.defaultLocale }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  const group = findStarterIndustry(row?.industry)?.group;
  return { group: group && (SURVEY_TEMPLATE_GROUPS as readonly string[]).includes(group) ? (group as SurveyTemplateGroup) : null, callLocale: row?.defaultLocale ?? null };
}

function summaryOf(template: SurveyTemplate, ownGroup: SurveyTemplateGroup | null): SurveyTemplateSummary {
  return {
    key: template.key,
    version: template.version,
    group: template.group,
    ownGroup: template.group === ownGroup,
    names: { ...template.names },
    summaries: { ...template.summaries },
    questionCount: template.definitions.en.questions.length,
    maxMinutes: template.definitions.en.maxMinutes,
    locales: surveyTemplateLocales(template),
  };
}

/** The order the library shows: the business's own group, then the templates for any business, then the other groups, each in the library's order. */
function groupRank(group: SurveyTemplateGroup, ownGroup: SurveyTemplateGroup | null): number {
  if (group === ownGroup) return 0;
  if (group === "general") return 1;
  return 2 + SURVEY_TEMPLATE_GROUPS.indexOf(group);
}

/** The templates this deployment offers, without their surveys, the business's own group first. Empty when it offers none. */
export async function listSurveyTemplatesInTransaction(tx: DatabaseTransaction, input: { businessId: string } & OfferSettings): Promise<SurveyTemplateSummary[]> {
  const offered = listOfferedSurveyTemplates(input);
  if (!offered.length) return [];
  const { group } = await readBusiness(tx, input.businessId);
  return offered
    .map((template, order) => ({ template, order }))
    .sort((a, b) => groupRank(a.template.group, group) - groupRank(b.template.group, group) || a.order - b.order)
    .map(({ template }) => summaryOf(template, group));
}

/** The language to show or copy: the one asked for, which the template must be written in, else the language the business's calls open in, else English. */
function chooseLocale(template: SurveyTemplate, asked: string | undefined, callLocale: string | null): SurveyTemplateLocale {
  if (asked === undefined) return surveyTemplateLocale(template, callLocale);
  if (!isSurveyTemplateLocale(asked) || !surveyTemplateLocales(template).includes(asked)) throw invalidLocale(template);
  return asked;
}

/** One offered template with its survey in a language, for the preview. A 404 error for one this deployment doesn't offer, a 400 for a language it isn't written in. */
export async function getSurveyTemplateInTransaction(tx: DatabaseTransaction, input: { businessId: string; templateKey: string; locale?: string | undefined } & OfferSettings): Promise<SurveyTemplateDetail> {
  const template = requireOfferedTemplate(input.templateKey, input);
  const { group, callLocale } = await readBusiness(tx, input.businessId);
  const locale = chooseLocale(template, input.locale, callLocale);
  return { ...summaryOf(template, group), locale, definition: surveyTemplateDefinition(template, locale) };
}

/** The template's name, numbered " 2", " 3" and on when the business already has a survey of that name, archived ones included. */
export function nextSurveyTemplateName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((existing) => existing.trim().toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let number = 2; ; number += 1) {
    const suffix = ` ${number}`;
    const numbered = `${name.slice(0, SURVEY_NAME_MAX_LENGTH - suffix.length).trimEnd()}${suffix}`;
    if (!used.has(numbered.toLowerCase())) return numbered;
  }
}

/** What Install reads from a request's body, which may be empty. A 400 error for a locale that isn't text. */
export function readSurveyTemplateInstallInput(value: unknown): SurveyTemplateInstallInput {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) throw failure("The body must be an object, such as { \"locale\": \"fr\" }.", 400, "invalid_request");
  if (value.locale === undefined || value.locale === null) return {};
  if (typeof value.locale !== "string" || !value.locale.trim()) throw failure("locale must be a language code, such as fr.", 400, "invalid_locale");
  return { locale: value.locale.trim().toLowerCase() };
}

/**
 * Installs a template the deployment offers as a new draft survey of the
 * business: a full copy of its survey in the language asked for, else the
 * one the business's calls open in where the template is written in it,
 * else English. The survey takes the template's name in that language,
 * numbered when the business already has one of that name. A 404 error for a
 * template that isn't offered, a 400 for a language it isn't written in, and
 * createSurveyInTransaction's 409 once the business keeps 50 surveys.
 */
export async function installSurveyTemplateInTransaction(
  tx: DatabaseTransaction,
  input: { businessId: string; actorUserId: string | null; templateKey: string; locale?: string | undefined } & OfferSettings,
): Promise<{ survey: Survey; template: SurveyTemplateSource }> {
  const { businessId } = input;
  const template = requireOfferedTemplate(input.templateKey, input);
  const { callLocale } = await readBusiness(tx, businessId);
  const locale = chooseLocale(template, input.locale, callLocale);
  // Held before the names are read, so two installs at once can't both take the same one.
  await lockSurveys(tx, businessId);
  const names = await tx.select({ name: surveys.name }).from(surveys).where(eq(surveys.businessId, businessId));
  const name = nextSurveyTemplateName(template.names[locale], names.map((row) => row.name));
  const source: SurveyTemplateSource = { key: template.key, version: template.version, locale };
  const survey = await createSurveyInTransaction(tx, {
    businessId,
    actorUserId: input.actorUserId,
    survey: { name, draft: readSurveyDefinition(surveyTemplateDefinition(template, locale)), template: source },
  });
  return { survey, template: source };
}
