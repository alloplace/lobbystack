import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { auditLogs, billingAccounts, businesses, createDatabaseClient, outboxMessages, rlsContextStatement, surveys, users, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { MAX_SURVEYS_PER_BUSINESS, validateSurveyDefinition } from "@lobbystack/shared";
import { findSurveyTemplate, SURVEY_TEMPLATE_KEYS } from "@lobbystack/survey-templates";

import { createBusiness } from "../tenancy";
import { getSurveyInTransaction, listSurveysInTransaction, publishSurveyInTransaction } from "./surveys";
import { getSurveyTemplateInTransaction, installSurveyTemplateInTransaction, listSurveyTemplatesInTransaction } from "./surveyTemplates";

// Installing a survey template, against PostgreSQL under the business's row
// level security (docs/features/surveys.md). Every case runs in one
// transaction that is rolled back, except the race, whose two installs need
// rows other transactions can see.

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Survey template integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  await expect(client!.db.transaction(async (tx) => {
    await run(tx);
    throw rollback;
  })).rejects.toBe(rollback);
}

async function as(tx: DatabaseTransaction, role: "lobbystack_app" | null) {
  await tx.execute(sql`reset role`);
  if (role) await tx.execute(sql.raw(`set local role ${role}`));
}

/** Acts as a user in the dashboard: the app role under the business's row level security. */
async function asOwner(tx: DatabaseTransaction, input: { userId: string; businessId: string }) {
  await as(tx, "lobbystack_app");
  await tx.execute(rlsContextStatement({ userId: input.userId, businessId: input.businessId, actorType: "operator" }));
}

/** A business with its owner, whose calls open in `locale` and whose industry is `industry`. */
async function seedBusiness(tx: DatabaseTransaction, options: { locale?: string; industry?: string | null } = {}) {
  const userId = randomUUID();
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, name: "Riley Owner" });
  await as(tx, "lobbystack_app");
  const { businessId } = await createBusiness({ db: tx as unknown as Database }, { userId, name: "Kitsilano Realty", timezone: "America/Vancouver", businessType: "real_estate", deploymentMode: "cloud" });
  await as(tx, null);
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", source: "polar" });
  await tx.update(businesses).set({ defaultLocale: options.locale ?? "en", industry: options.industry ?? null }).where(eq(businesses.id, businessId));
  return { userId, businessId };
}

type Seeded = Awaited<ReturnType<typeof seedBusiness>>;

/** Runs a dashboard step as the business's owner, then hands the connection back to the migrator. */
async function owner<T>(tx: DatabaseTransaction, seeded: Seeded, run: (actor: { businessId: string; actorUserId: string }) => Promise<T>): Promise<T> {
  await asOwner(tx, seeded);
  try {
    return await run({ businessId: seeded.businessId, actorUserId: seeded.userId });
  } finally {
    await as(tx, null);
  }
}

/** A step the owner is refused, in a savepoint: the error it ends in, with the rest of the transaction intact. */
async function refused(tx: DatabaseTransaction, seeded: Seeded, run: (inner: DatabaseTransaction, actor: { businessId: string; actorUserId: string }) => Promise<unknown>): Promise<unknown> {
  return await owner(tx, seeded, (actor) => tx.transaction(async (inner) => { await run(inner, actor); }).then(() => null, (error: unknown) => error));
}

const everyTemplate = { source: {}, brand: null };
const customerSatisfaction = findSurveyTemplate("customer_satisfaction")!;

describe.skipIf(!testUrl)("survey templates, against PostgreSQL under RLS", () => {
  it("installs a template as a draft holding its whole survey, ready to publish, and names it in the audit row", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const { survey, template } = await owner(tx, seeded, (actor) => installSurveyTemplateInTransaction(tx, { ...actor, templateKey: "customer_satisfaction", ...everyTemplate }));
      expect(template).toEqual({ key: "customer_satisfaction", version: customerSatisfaction.version, locale: "en" });
      expect(survey).toMatchObject({ name: "Customer satisfaction", kind: "survey", status: "draft", questionCount: 4, currentVersion: null, receptionistIds: [], repeatDays: 30, draftRevision: 1, draftIssues: [], published: null });
      expect(survey.draft).toEqual(customerSatisfaction.definitions.en);
      expect(validateSurveyDefinition(survey.draft)).toEqual([]);
      const audits = await tx.select({ actorUserId: auditLogs.actorUserId, entityId: auditLogs.entityId, payload: auditLogs.payload }).from(auditLogs)
        .where(and(eq(auditLogs.businessId, seeded.businessId), eq(auditLogs.eventType, "survey.created")));
      expect(audits).toEqual([{ actorUserId: seeded.userId, entityId: survey.id, payload: { name: "Customer satisfaction", template } }]);
      // An ordinary survey from here on: it lists, opens and publishes without an edit.
      expect(await owner(tx, seeded, ({ businessId }) => listSurveysInTransaction(tx, { businessId }))).toHaveLength(1);
      expect(await owner(tx, seeded, ({ businessId }) => getSurveyInTransaction(tx, { businessId, surveyId: survey.id }))).toEqual(survey);
      const published = await owner(tx, seeded, (actor) => publishSurveyInTransaction(tx, { ...actor, surveyId: survey.id, draftRevision: survey.draftRevision }));
      expect(published.currentVersion?.version).toBe(1);
      expect(published.published).toEqual(customerSatisfaction.definitions.en);
    });
  });

  it("numbers the name when the business already has a survey of that name, archived ones included", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const install = () => owner(tx, seeded, (actor) => installSurveyTemplateInTransaction(tx, { ...actor, templateKey: "quick_rating", ...everyTemplate }));
      expect((await install()).survey.name).toBe("Quick rating");
      expect((await install()).survey.name).toBe("Quick rating 2");
      await tx.insert(surveys).values({ businessId: seeded.businessId, name: "quick rating 3", status: "archived", archivedAt: new Date() });
      expect((await install()).survey.name).toBe("Quick rating 4");
    });
  });

  it("copies the survey in the language asked for, else the one the business's calls open in, else English", async () => {
    await rollbackTest(async (tx) => {
      const french = await seedBusiness(tx, { locale: "fr" });
      const installed = await owner(tx, french, (actor) => installSurveyTemplateInTransaction(tx, { ...actor, templateKey: "customer_satisfaction", ...everyTemplate }));
      expect(installed.template.locale).toBe("fr");
      expect(installed.survey.name).toBe("Satisfaction de la clientèle");
      expect(installed.survey.draft).toEqual(customerSatisfaction.definitions.fr);
      const asked = await owner(tx, french, (actor) => installSurveyTemplateInTransaction(tx, { ...actor, templateKey: "customer_satisfaction", locale: "en", ...everyTemplate }));
      expect(asked.survey.name).toBe("Customer satisfaction");
      expect(await refused(tx, french, (inner, actor) => installSurveyTemplateInTransaction(inner, { ...actor, templateKey: "customer_satisfaction", locale: "es", ...everyTemplate })))
        .toMatchObject({ status: 400, code: "invalid_locale" });

      // Calls that open in a language no template is written in get the English survey, which the receptionist asks in theirs.
      const spanish = await seedBusiness(tx, { locale: "es" });
      expect((await owner(tx, spanish, (actor) => installSurveyTemplateInTransaction(tx, { ...actor, templateKey: "customer_satisfaction", ...everyTemplate }))).template.locale).toBe("en");
      // The preview starts on the same language.
      expect((await owner(tx, french, ({ businessId }) => getSurveyTemplateInTransaction(tx, { businessId, templateKey: "customer_satisfaction", ...everyTemplate }))).locale).toBe("fr");
      expect((await owner(tx, spanish, ({ businessId }) => getSurveyTemplateInTransaction(tx, { businessId, templateKey: "customer_satisfaction", ...everyTemplate }))).locale).toBe("en");
    });
  });

  it("finds only the templates this deployment offers", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const brand = { include: ["quick_rating", "showing_feedback"], exclude: [] };
      expect((await owner(tx, seeded, ({ businessId }) => listSurveyTemplatesInTransaction(tx, { businessId, source: {}, brand }))).map((template) => template.key)).toEqual(["quick_rating", "showing_feedback"]);
      for (const templateKey of ["customer_satisfaction", "no_such_template"]) {
        expect(await refused(tx, seeded, (inner, actor) => installSurveyTemplateInTransaction(inner, { ...actor, templateKey, source: {}, brand }))).toMatchObject({ status: 404, code: "survey_template_not_found" });
        expect(await refused(tx, seeded, (inner, { businessId }) => getSurveyTemplateInTransaction(inner, { businessId, templateKey, source: {}, brand }))).toMatchObject({ status: 404, code: "survey_template_not_found" });
      }
      // Settings that leave no template leave no library.
      expect(await owner(tx, seeded, ({ businessId }) => listSurveyTemplatesInTransaction(tx, { businessId, source: { SURVEY_TEMPLATES_INCLUDE: "quick_ratings" }, brand: null }))).toEqual([]);
      expect(await tx.select({ id: surveys.id }).from(surveys).where(eq(surveys.businessId, seeded.businessId))).toEqual([]);
    });
  });

  it("lists the business's own group first, then the templates for any business, without their surveys", async () => {
    await rollbackTest(async (tx) => {
      const agent = await seedBusiness(tx, { industry: "real_estate_agent" });
      const listed = await owner(tx, agent, ({ businessId }) => listSurveyTemplatesInTransaction(tx, { businessId, ...everyTemplate }));
      expect(listed).toHaveLength(SURVEY_TEMPLATE_KEYS.length);
      expect(listed.slice(0, 3).map((template) => [template.key, template.ownGroup])).toEqual([["showing_feedback", true], ["open_house_visitors", true], ["after_the_sale", true]]);
      expect(listed.slice(3, 11).every((template) => template.group === "general" && !template.ownGroup)).toBe(true);
      expect(listed.slice(11).map((template) => template.group)).toEqual(["property", "property", "property", "property", "property", "home_services", "home_services", "auto", "personal_services", "hospitality"]);
      expect(listed[0]).toEqual({
        key: "showing_feedback", version: 1, group: "real_estate", ownGroup: true,
        names: findSurveyTemplate("showing_feedback")!.names, summaries: findSurveyTemplate("showing_feedback")!.summaries,
        questionCount: 5, maxMinutes: 2, locales: ["en", "fr"],
      });
      // A business with no industry, or one no template is for, starts with the templates for any business.
      const none = await seedBusiness(tx, { industry: null });
      expect((await owner(tx, none, ({ businessId }) => listSurveyTemplatesInTransaction(tx, { businessId, ...everyTemplate }))).map((template) => template.key)).toEqual([...SURVEY_TEMPLATE_KEYS]);
    });
  });

  it("refuses a 51st survey, as any new survey", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      await tx.insert(surveys).values(Array.from({ length: MAX_SURVEYS_PER_BUSINESS }, (_, index) => ({ businessId: seeded.businessId, name: `Survey ${index + 1}` })));
      expect(await refused(tx, seeded, (inner, actor) => installSurveyTemplateInTransaction(inner, { ...actor, templateKey: "quick_rating", ...everyTemplate })))
        .toMatchObject({ status: 409, code: "survey_limit", message: "A business can keep up to 50 surveys. Archive one to add another." });
    });
  });

  it("keeps the copy the business's own: another business can't read it", async () => {
    await rollbackTest(async (tx) => {
      const seeded = await seedBusiness(tx);
      const { survey } = await owner(tx, seeded, (actor) => installSurveyTemplateInTransaction(tx, { ...actor, templateKey: "quick_rating", ...everyTemplate }));
      const other = await seedBusiness(tx);
      expect(await owner(tx, other, ({ businessId }) => getSurveyInTransaction(tx, { businessId, surveyId: survey.id }))).toBeNull();
      expect(await owner(tx, other, ({ businessId }) => listSurveysInTransaction(tx, { businessId }))).toEqual([]);
      // Even naming the other business, the app role sees only its own rows.
      expect(await owner(tx, other, () => listSurveysInTransaction(tx, { businessId: seeded.businessId }))).toEqual([]);
    });
  });

  it("gives two installs at once two names", async () => {
    // Committed rows, so two transactions really race; deleted at the end.
    const seeded = await client!.db.transaction(async (tx) => await seedBusiness(tx));
    const blocker = await client!.pool.connect();
    let pending: Promise<PromiseSettledResult<{ survey: { name: string } }>[]> | undefined;
    try {
      // Hold the business's surveys lock so both installs queue behind it, then release them together.
      await blocker.query("begin");
      await blocker.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`surveys:${seeded.businessId}`]);
      pending = Promise.allSettled([1, 2].map(() => client!.db.transaction(async (tx) => {
        await asOwner(tx, seeded);
        return await installSurveyTemplateInTransaction(tx, { businessId: seeded.businessId, actorUserId: seeded.userId, templateKey: "quick_rating", ...everyTemplate });
      })));
      await vi.waitFor(async () => {
        // Count only this blocker's waiters: other test files run their own lock races in parallel.
        const result = await blocker.query("select count(*)::int as waiting from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))");
        expect(result.rows[0].waiting).toBe(2);
      }, { timeout: 3000 });
      await blocker.query("rollback");
      const results = await pending;
      expect(results.map((result) => (result.status === "fulfilled" ? result.value.survey.name : String(result.reason))).sort()).toEqual(["Quick rating", "Quick rating 2"]);
    } finally {
      await blocker.query("rollback");
      blocker.release();
      await pending;
      await client!.db.delete(outboxMessages).where(eq(outboxMessages.businessId, seeded.businessId));
      await client!.db.delete(businesses).where(eq(businesses.id, seeded.businessId));
      await client!.db.delete(users).where(eq(users.id, seeded.userId));
    }
  });
});
