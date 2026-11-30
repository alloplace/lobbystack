import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { businessHours, calls, conversations, knowledgeChunks, knowledgeDocuments, knowledgeSnippets, messages, receptionistProfiles, storageObjects, transcripts, websiteIngestionJobs } from "@lobbystack/db";
import { affiliateCommissions, affiliatePayoutItems, affiliateProfiles, billingAccounts, billingCheckoutRequests, billingTransactions, billingUsageEvents, billingUsageMonths, appointments, auditLogs, businessMemberships, contacts, productEvents, providerEvents, services, staff, users, businesses, notifications, outboxMessages, withBusinessTransaction, claimOutboxBatch, createDatabaseClient, enqueueOutbox, markOutboxFailed, listReembedBusinesses, listSchedulerBusinesses, listSummaryBackfillBusinesses, markOutboxPublished, prunePublishedOutbox, sessions, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { generateAffiliatePayoutRun } from "./affiliates";
import { createBillingSubscriptionRequestInTransaction } from "./billingSubscription";
import { loadUsageTotalsWork, recordUsageTotalsCheck } from "./billingUsageTotals";
import { claimBillingSubscription, claimBillingUsageSync, confirmBillingUsageSync, correctAlertSmsUsage, enqueueBillingUsageSync, getBillingUsageStatus, getWebVoiceBillingAllowance, getWidgetChatAllowance, loadOverageWork, loadPlanChangePayment, reconcileBillingProviderEvent, recordOverageSubscription, releaseBillingSubscription, reserveAlertSmsUsage } from "./billing";
import { periodKeyFor } from "./usage";
import type { ProviderSubscription } from "@lobbystack/providers/billing/types";
import { DASHBOARD_TEST_CALL_WIDGET_ID, planChangeRefusalSentence } from "@lobbystack/shared";
import { currentWebsiteIngestion } from "./activation";
import { createBusiness } from "./tenancy";
import { bookAppointment, cancelAppointment } from "./booking";
import { appendMessage } from "./conversations";
import { receiveInboundSms } from "./sms";
import { runPrivacyRetentionSweep } from "./privacy";
import { EXPIRED_UPLOAD_STATUS, deleteExpiredObjectsForBusiness, persistCallRecording } from "./storage";
import { completeCall, upsertTranscript } from "./voice";
import { chunkText, indexDocumentText } from "./knowledge";
import { loadBusinessSummaryInput, saveGeneratedBusinessSummary } from "./businessSummary";
import { loadBusinessHoursInput, markBusinessHoursChecked, saveGeneratedBusinessHours } from "./businessHours";
import { replaceBusinessHoursInTransaction } from "./catalog";
import { claimNotificationDelivery, rescheduleAppointmentReminderInTransaction, transitionProcessingNotification } from "./notifications";

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Reliability integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });

async function rollbackTest(run: (tx: DatabaseTransaction) => Promise<void>) {
  const rollback = new Error("rollback test fixture");
  try {
    await client!.db.transaction(async (tx) => {
      await run(tx);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
}

describe.skipIf(!testUrl)("reliability against dedicated PostgreSQL roles", () => {
  it("creates concurrent same-name businesses without partial records", async () => {
    const ids = [randomUUID(), randomUUID()];
    const name = `Concurrent ${randomUUID()}`;
    await client!.db.insert(users).values(ids.map(id => ({ id, email: `${id}@example.invalid`, normalizedEmail: `${id}@example.invalid` })));
    try {
      const results = await Promise.allSettled(ids.map(userId => client!.db.transaction(async tx => {
        await tx.execute(sql`set local role lobbystack_app`);
        return createBusiness({ db: tx as unknown as Database }, { userId, name, timezone: "UTC", businessType: "test" });
      })));
      expect(results.every(result => result.status === "fulfilled")).toBe(true);
      const rows = await client!.db.select({ slug: businesses.slug }).from(businesses).where(eq(businesses.name, name));
      expect(rows).toHaveLength(2);
      expect(new Set(rows.map(row => row.slug)).size).toBe(2);
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.name, name));
      for (const id of ids) await client!.db.delete(users).where(eq(users.id, id));
    }
  });

  it("rolls back business creation when the membership insert fails", async () => {
    const name = `Rollback ${randomUUID()}`;
    await expect(client!.db.transaction(async tx => {
      await tx.execute(sql`set local role lobbystack_app`);
      return createBusiness({ db: tx as unknown as Database }, { userId: randomUUID(), name, timezone: "UTC", businessType: "test" });
    })).rejects.toThrow();
    expect(await client!.db.select({ id: businesses.id }).from(businesses).where(eq(businesses.name, name))).toHaveLength(0);
  });
  it("creates businesses with colliding names under the app role", async () => {
    await rollbackTest(async tx => {
      const userIds = [randomUUID(), randomUUID()];
      await tx.insert(users).values(userIds.map(id => ({ id, email: `${id}@example.invalid`, normalizedEmail: `${id}@example.invalid` })));
      await tx.execute(sql`set local role lobbystack_app`);
      const name = `Café ${randomUUID()}`;
      const first = await createBusiness({ db: tx as unknown as Database }, { userId: userIds[0]!, name, timezone: "UTC", businessType: "test" });
      const second = await createBusiness({ db: tx as unknown as Database }, { userId: userIds[1]!, name: name.replace("Café", "Cafe"), timezone: "UTC", businessType: "test" });
      expect(first.businessId).not.toBe(second.businessId);
      for (const shortName of ["a", "你好"]) {
        await createBusiness({ db: tx as unknown as Database }, { userId: userIds[0]!, name: shortName, timezone: "UTC", businessType: "test" });
      }
      await tx.execute(sql`reset role`);
      const rows = await tx.select({ slug: businesses.slug, name: businesses.name }).from(businesses).where(sql`${businesses.id} in (${first.businessId}::uuid, ${second.businessId}::uuid)`);
      expect(rows).toHaveLength(2);
      expect(new Set(rows.map(row => row.slug)).size).toBe(2);
      expect(rows.map(row => row.name)).toContain(name);
    });
  });
  it("allows only one overlapping booking after two connections wait on the same staff lock", async () => {
    const businessId = randomUUID();
    const blocker = await client!.pool.connect();
    let pending: Promise<PromiseSettledResult<unknown>[]> | undefined;
    try {
      const employeeId = randomUUID();
      const serviceId = randomUUID();
      await client!.db.transaction(async (tx) => {
        await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Concurrent booking test", timezone: "UTC", businessType: "test", telemetryEnabled: false });
        await tx.insert(staff).values({ id: employeeId, businessId, name: "Test", timezone: "UTC" });
        await tx.insert(services).values({ id: serviceId, businessId, name: "Test", slug: "test", durationMinutes: 30 });
        await tx.insert(businessHours).values(Array.from({ length: 7 }, (_, dayOfWeek) => ({ businessId, dayOfWeek, openMinutes: 0, closeMinutes: 1440 })));
      });
      await blocker.query("begin");
      await blocker.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [employeeId]);
      pending = Promise.allSettled(["12:00", "12:15"].map((time, index) => client!.db.transaction(async (tx) => {
        await tx.execute(sql`set local role lobbystack_worker`);
        return bookAppointment({ db: tx as unknown as Database }, { businessId, serviceId, preferredStaffId: employeeId, startsAt: `2030-01-01T${time}:00Z`, timezone: "UTC", contactPhone: `+1555555010${index}`, sourceChannel: "voice" });
      })));
      // Both requests must actually reach PostgreSQL before releasing the barrier.
      await vi.waitFor(async () => {
        // Count only this blocker's waiters: other test files run their own lock races in parallel.
        const result = await blocker.query("select count(*)::int as waiting from pg_locks where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))");
        expect(result.rows[0].waiting).toBe(2);
      }, { timeout: 3000 });
      await blocker.query("rollback");
      const results = await pending;
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
      expect(rejected.reason.message).toBe("No staff member is available for this service.");
      expect(await client!.db.select().from(appointments).where(eq(appointments.businessId, businessId))).toHaveLength(1);
      expect(await client!.db.select().from(contacts).where(eq(contacts.businessId, businessId))).toHaveLength(1);
      expect(await client!.db.select().from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "calendar.syncAppointment")))).toHaveLength(1);
    } finally {
      await blocker.query("rollback");
      blocker.release();
      await pending;
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("keeps a text from a new number while another webhook is still creating its contact", async () => {
    // Two texts from a new number arrive together. The second webhook's contact
    // insert waits on the first one's uncommitted row, then must reuse it
    // instead of failing on the unique phone index and losing the text.
    const businessId = randomUUID();
    const phone = "+15555550142";
    const blocker = await client!.pool.connect();
    let pending: Promise<unknown> | undefined;
    try {
      await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Inbound SMS race test", timezone: "UTC", businessType: "test", telemetryEnabled: false });
      await blocker.query("begin");
      const firstContact = (await blocker.query<{ id: string; pid: number }>("insert into contacts (business_id, phone) values ($1, $2) returning id, pg_backend_pid() as pid", [businessId, phone])).rows[0]!;
      pending = client!.db.transaction(async (tx) => {
        await tx.execute(sql`set local role lobbystack_worker`);
        return await receiveInboundSms({ db: tx as unknown as Database }, { businessId, providerMessageId: `SM${randomUUID()}`, from: phone, to: "+15555550100", body: "Can I book Friday at 3?", payload: {} });
      });
      await vi.waitFor(async () => {
        const result = await client!.pool.query("select count(*)::int as waiting from pg_stat_activity where $1 = any(pg_blocking_pids(pid))", [firstContact.pid]);
        expect(result.rows[0].waiting).toBe(1);
      }, { timeout: 3000 });
      await blocker.query("commit");
      await expect(pending).resolves.toMatchObject({ duplicate: false, messageId: expect.any(String) });
      const saved = await client!.db.select({ contactId: conversations.contactId }).from(messages).innerJoin(conversations, eq(conversations.id, messages.conversationId)).where(eq(messages.businessId, businessId));
      expect(saved).toEqual([{ contactId: firstContact.id }]);
    } finally {
      await blocker.query("rollback");
      blocker.release();
      await pending?.catch(() => undefined);
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("certifies gated message/media scrubbing and transcript expiry under worker RLS", async () => {
    vi.stubEnv("CONTENT_RETENTION_ENABLED", "false");
    vi.stubEnv("CONTENT_RETENTION_POLICY_JSON", JSON.stringify({ approvalId: "synthetic-local-test-only", categories: { messages: 2, transcripts: 3 }, messageMedia: "scrub_with_body" }));
    try {
      await rollbackTest(async (tx) => {
        const businessId = randomUUID();
        const conversationId = randomUUID();
        const callId = randomUUID();
        const now = new Date();
        await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Retention test", timezone: "UTC", businessType: "test" });
        await tx.insert(conversations).values({ id: conversationId, businessId, channel: "voice" });
        await tx.insert(calls).values({ id: callId, businessId, conversationId, providerCallId: randomUUID(), transport: "web", status: "completed", startedAt: now });
        const [expired] = await tx.insert(messages).values({ businessId, conversationId, direction: "inbound", channel: "sms", body: "caducado", media: [{ url: "https://example.invalid/test" }], translation: "expired", translationLocale: "en", sourceLocale: "es", contentExpiresAt: new Date(0) }).returning();
        await tx.insert(transcripts).values([
          { businessId, callId, sequence: 1, speaker: "caller", text: "expired", expiresAt: new Date(0) },
          { businessId, callId, sequence: 2, speaker: "caller", text: "retained", expiresAt: new Date(now.getTime() + 86400000) },
        ]);
        await tx.execute(sql`set local role lobbystack_worker`);
        const context = { db: tx as unknown as Database };
        expect(await runPrivacyRetentionSweep(context, { businessId, now })).toMatchObject({ scrubbedMessages: 0, deletedTranscripts: 0 });
        vi.stubEnv("CONTENT_RETENTION_ENABLED", "true");
        expect(await runPrivacyRetentionSweep(context, { businessId, now })).toMatchObject({ scrubbedMessages: 1, deletedTranscripts: 1 });
        expect(await runPrivacyRetentionSweep(context, { businessId, now })).toMatchObject({ scrubbedMessages: 0, deletedTranscripts: 0 });
        await withBusinessTransaction(context.db, { businessId, actorType: "worker" }, async (workerTx) => {
          const [message] = await workerTx.select().from(messages).where(eq(messages.id, expired!.id));
          // Its translation said what it said, so it goes too.
          expect(message).toMatchObject({ body: "[content expired]", media: null, translation: null, contentExpiresAt: null });
          const remaining = await workerTx.select().from(transcripts).where(eq(transcripts.callId, callId));
          expect(remaining.map((row) => row.text)).toEqual(["retained"]);
        });
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("expires content by business plan under worker RLS and sweeps only due rows", async () => {
    await rollbackTest(async (tx) => {
      const freeBusinessId = randomUUID();
      const paidBusinessId = randomUUID();
      const freeConversationId = randomUUID();
      const paidConversationId = randomUUID();
      const freeCallId = randomUUID();
      const paidCallId = randomUUID();
      await tx.insert(businesses).values([
        { id: freeBusinessId, slug: freeBusinessId, name: "Free retention", timezone: "UTC", businessType: "test", deploymentMode: "cloud" },
        { id: paidBusinessId, slug: paidBusinessId, name: "Paid retention", timezone: "UTC", businessType: "test", deploymentMode: "cloud" },
      ]);
      await tx.insert(billingAccounts).values({ businessId: paidBusinessId, billingKey: `business:${paidBusinessId}`, plan: "starter", subscriptionState: "active" });
      await tx.insert(conversations).values([
        { id: freeConversationId, businessId: freeBusinessId, channel: "voice" },
        { id: paidConversationId, businessId: paidBusinessId, channel: "voice" },
      ]);
      await tx.insert(calls).values([
        { id: freeCallId, businessId: freeBusinessId, conversationId: freeConversationId, providerCallId: randomUUID(), transport: "web", status: "completed", startedAt: new Date() },
        { id: paidCallId, businessId: paidBusinessId, conversationId: paidConversationId, providerCallId: randomUUID(), transport: "web", status: "completed", startedAt: new Date() },
      ]);
      // An expired free transcript prepared before switching to the worker role.
      await tx.insert(transcripts).values({ businessId: freeBusinessId, callId: freeCallId, sequence: 2, speaker: "caller", text: "expired free", expiresAt: new Date(0) });
      await tx.execute(sql`set local role lobbystack_worker`);
      const db = tx as unknown as Database;
      const daysBetween = (later: Date, earlier: Date) => Math.round((later.getTime() - earlier.getTime()) / 86_400_000);

      await appendMessage({ db }, { businessId: freeBusinessId, conversationId: freeConversationId, body: "free inbound", direction: "inbound", channel: "sms" });
      await upsertTranscript({ db }, { businessId: freeBusinessId, callId: freeCallId, sequence: 1, speaker: "caller", text: "free transcript", final: false });
      await appendMessage({ db }, { businessId: paidBusinessId, conversationId: paidConversationId, body: "paid inbound", direction: "inbound", channel: "sms" });
      await upsertTranscript({ db }, { businessId: paidBusinessId, callId: paidCallId, sequence: 1, speaker: "caller", text: "paid transcript", final: false });

      await withBusinessTransaction(db, { businessId: freeBusinessId, actorType: "worker" }, async (workerTx) => {
        const [freeMessage] = await workerTx.select({ createdAt: messages.createdAt, contentExpiresAt: messages.contentExpiresAt }).from(messages).where(eq(messages.businessId, freeBusinessId));
        const [freeTranscript] = await workerTx.select({ createdAt: transcripts.createdAt, expiresAt: transcripts.expiresAt }).from(transcripts).where(and(eq(transcripts.businessId, freeBusinessId), eq(transcripts.sequence, 1)));
        expect(daysBetween(freeMessage!.contentExpiresAt!, freeMessage!.createdAt)).toBe(30);
        expect(daysBetween(freeTranscript!.expiresAt!, freeTranscript!.createdAt)).toBe(30);
      });
      await withBusinessTransaction(db, { businessId: paidBusinessId, actorType: "worker" }, async (workerTx) => {
        const [paidMessage] = await workerTx.select({ createdAt: messages.createdAt, contentExpiresAt: messages.contentExpiresAt }).from(messages).where(eq(messages.businessId, paidBusinessId));
        const [paidTranscript] = await workerTx.select({ createdAt: transcripts.createdAt, expiresAt: transcripts.expiresAt }).from(transcripts).where(eq(transcripts.businessId, paidBusinessId));
        expect(daysBetween(paidMessage!.contentExpiresAt!, paidMessage!.createdAt)).toBe(365);
        expect(daysBetween(paidTranscript!.expiresAt!, paidTranscript!.createdAt)).toBe(90);
      });

      // A paid 90-day transcript must not be swept early; the expired free one is removed.
      expect(await runPrivacyRetentionSweep({ db }, { businessId: paidBusinessId })).toMatchObject({ deletedTranscripts: 0 });
      expect(await runPrivacyRetentionSweep({ db }, { businessId: freeBusinessId })).toMatchObject({ deletedTranscripts: 1 });
    });
  });

  it("fails a document whose text would pass the plan's knowledge limit, counting text rather than files", async () => {
    await rollbackTest(async (tx) => {
      const [freeBusinessId, starterBusinessId] = [randomUUID(), randomUUID()];
      await tx.insert(businesses).values([
        { id: freeBusinessId, slug: freeBusinessId, name: "Free knowledge", timezone: "UTC", businessType: "test", deploymentMode: "cloud" },
        { id: starterBusinessId, slug: starterBusinessId, name: "Starter knowledge", timezone: "UTC", businessType: "test", deploymentMode: "cloud" },
      ]);
      await tx.insert(billingAccounts).values({ businessId: starterBusinessId, billingKey: `business:${starterBusinessId}`, plan: "starter", subscriptionState: "active" });
      // Each business already holds 1,040,000 bytes of indexed text, just under Free's 1 MB.
      const existing = { [freeBusinessId]: randomUUID(), [starterBusinessId]: randomUUID() };
      const incoming = { [freeBusinessId]: randomUUID(), [starterBusinessId]: randomUUID() };
      for (const businessId of [freeBusinessId, starterBusinessId]) {
        await tx.insert(knowledgeDocuments).values([
          { id: existing[businessId]!, businessId, sourceType: "text", title: "Existing", status: "indexed" },
          { id: incoming[businessId]!, businessId, sourceType: "text", title: "Incoming", status: "processing" },
        ]);
        await tx.insert(knowledgeChunks).values({ businessId, documentId: existing[businessId]!, sequence: 0, content: "x".repeat(1_040_000), contentHash: "existing" });
      }
      await tx.execute(sql`set local role lobbystack_worker`);
      const db = tx as unknown as Database;
      const text = "Parking is behind the building. ".repeat(500);
      const embeddings = chunkText(text).map(() => Array.from({ length: 1536 }, () => 0.01));

      expect(await indexDocumentText({ db }, { businessId: freeBusinessId, documentId: incoming[freeBusinessId]!, text, embeddings })).toEqual({ chunkCount: 0 });
      expect(await indexDocumentText({ db }, { businessId: starterBusinessId, documentId: incoming[starterBusinessId]!, text, embeddings })).toEqual({ chunkCount: embeddings.length });

      await withBusinessTransaction(db, { businessId: freeBusinessId, actorType: "worker" }, async (workerTx) => {
        const [document] = await workerTx.select({ status: knowledgeDocuments.status, error: knowledgeDocuments.error }).from(knowledgeDocuments).where(eq(knowledgeDocuments.id, incoming[freeBusinessId]!));
        expect(document).toEqual({ status: "error", error: "Knowledge storage limit reached. 1 MB of text is included on this plan." });
        expect(await workerTx.select({ id: knowledgeChunks.id }).from(knowledgeChunks).where(eq(knowledgeChunks.documentId, incoming[freeBusinessId]!))).toEqual([]);
      });
    });
  });

  it("checks one business's knowledge limit one document at a time", async () => {
    // Two documents indexed at once each counted the text without the other's, so both could fit.
    const businessId = randomUUID();
    const other = await client!.pool.connect();
    let blocked: unknown;
    try {
      await other.query("begin");
      await other.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`knowledge-storage:${businessId}`]);
      await rollbackTest(async (tx) => {
        const documentId = randomUUID();
        await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Knowledge lock test", timezone: "UTC", businessType: "test", deploymentMode: "cloud" });
        await tx.insert(knowledgeDocuments).values({ id: documentId, businessId, sourceType: "text", title: "Incoming", status: "processing" });
        await tx.execute(sql`set local role lobbystack_worker`);
        // Waiting for the lock fails with lock_not_available instead of hanging the test.
        await tx.execute(sql`set local lock_timeout = '250ms'`);
        const text = "Parking is behind the building.";
        const embeddings = chunkText(text).map(() => Array.from({ length: 1536 }, () => 0.01));
        blocked = await indexDocumentText({ db: tx as unknown as Database }, { businessId, documentId, text, embeddings }).then(() => null, (error: unknown) => error);
      });
    } finally {
      await other.query("rollback");
      other.release();
    }
    const lockError = blocked as { code?: string; cause?: { code?: string } } | null;
    // 55P03 is lock_not_available.
    expect(lockError?.cause?.code ?? lockError?.code).toBe("55P03");
  });

  it("loads a business's knowledge for its summary and never replaces a summary a person wrote", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Maple Family Clinic", timezone: "UTC", businessType: "test", deploymentMode: "cloud" });
      await tx.update(businesses).set({ summary: "Maple Family Clinic uses LobbyStack to answer calls." }).where(eq(businesses.id, businessId));
      await tx.update(receptionistProfiles).set({ greeting: "Hi", tone: "warm", bookingPolicy: "Confirm first.", transferMode: "never" }).where(eq(receptionistProfiles.businessId, businessId));
      const [indexed, pending] = [randomUUID(), randomUUID()];
      await tx.insert(knowledgeDocuments).values([
        { id: indexed, businessId, sourceType: "website", title: "Home", status: "indexed" },
        { id: pending, businessId, sourceType: "upload", title: "Draft", status: "processing" },
      ]);
      await tx.insert(knowledgeChunks).values([
        { businessId, documentId: indexed, sequence: 0, content: "A family practice in Toronto.", contentHash: "a" },
        { businessId, documentId: indexed, sequence: 5, content: "Deep page detail.", contentHash: "b" },
        { businessId, documentId: pending, sequence: 0, content: "Not indexed yet.", contentHash: "c" },
      ]);
      await tx.insert(knowledgeSnippets).values({ businessId, title: "Services", content: "Checkups and vaccinations." });
      await tx.execute(sql`set local role lobbystack_worker`);
      const db = tx as unknown as Database;

      const input = await loadBusinessSummaryInput({ db }, { businessId });
      expect(input).toMatchObject({ businessName: "Maple Family Clinic", summarySource: "placeholder", currentFingerprint: null });
      expect(input?.sources).toEqual([{ title: "Services", text: "Checkups and vaccinations." }, { title: "Home", text: "A family practice in Toronto." }]);

      expect(await saveGeneratedBusinessSummary({ db }, { businessId, summary: "Maple Family Clinic is a family practice in Toronto.", fingerprint: input!.fingerprint })).toBe(true);
      const reloaded = await loadBusinessSummaryInput({ db }, { businessId });
      expect(reloaded).toMatchObject({ summarySource: "generated", currentFingerprint: input!.fingerprint });

      await withBusinessTransaction(db, { businessId, actorType: "worker" }, async (workerTx) => {
        await workerTx.update(businesses).set({ summary: "Written by the owner.", summarySource: "operator" }).where(eq(businesses.id, businessId));
      });
      expect(await saveGeneratedBusinessSummary({ db }, { businessId, summary: "An AI rewrite.", fingerprint: "other" })).toBe(false);
      await withBusinessTransaction(db, { businessId, actorType: "worker" }, async (workerTx) => {
        const [business] = await workerTx.select({ summary: businesses.summary }).from(businesses).where(eq(businesses.id, businessId));
        expect(business?.summary).toBe("Written by the owner.");
      });
    });
  });

  it("fills opening hours from the knowledge under worker RLS and never replaces hours a person set", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Salon Lepota", timezone: "Europe/Belgrade", businessType: "salon", deploymentMode: "cloud" });
      const [contact, pricing] = [randomUUID(), randomUUID()];
      await tx.insert(knowledgeDocuments).values([
        { id: contact, businessId, sourceType: "website", title: "Kontakt", status: "indexed" },
        { id: pricing, businessId, sourceType: "website", title: "Cenovnik", status: "indexed" },
      ]);
      await tx.insert(knowledgeChunks).values([
        { businessId, documentId: contact, sequence: 0, content: "Dobrodošli u Salon Lepota.", contentHash: "a" },
        { businessId, documentId: contact, sequence: 3, content: "Radno vreme: Pon-Pet 09-12h i 13-20h, Sub 09-15h.", contentHash: "b" },
        { businessId, documentId: pricing, sequence: 0, content: "Šišanje 1200, farbanje 4500.", contentHash: "c" },
      ]);
      await tx.execute(sql`set local role lobbystack_worker`);
      const db = tx as unknown as Database;

      const input = await loadBusinessHoursInput({ db }, { businessId });
      expect(input).toMatchObject({ businessName: "Salon Lepota", hoursSource: "none", existingWindows: 0, currentFingerprint: null });
      expect(input?.sources).toEqual([{ title: "Kontakt", text: "Radno vreme: Pon-Pet 09-12h i 13-20h, Sub 09-15h." }]);

      // A split day saves as two rows on the same weekday.
      const generated = [1, 2, 3, 4, 5].flatMap((dayOfWeek) => [{ dayOfWeek, openMinutes: 540, closeMinutes: 720 }, { dayOfWeek, openMinutes: 780, closeMinutes: 1200 }]);
      expect(await saveGeneratedBusinessHours({ db }, { businessId, hours: generated, fingerprint: input!.fingerprint })).toBe(true);
      expect(await loadBusinessHoursInput({ db }, { businessId })).toMatchObject({ hoursSource: "generated", existingWindows: 10, currentFingerprint: input!.fingerprint });

      await withBusinessTransaction(db, { businessId, actorType: "worker" }, async (workerTx) => {
        await replaceBusinessHoursInTransaction(workerTx, { businessId, hours: [{ dayOfWeek: 1, openMinutes: 600, closeMinutes: 1080 }] });
      });
      expect(await saveGeneratedBusinessHours({ db }, { businessId, hours: generated, fingerprint: "other" })).toBe(false);
      await markBusinessHoursChecked({ db }, { businessId, fingerprint: "other" });
      await withBusinessTransaction(db, { businessId, actorType: "worker" }, async (workerTx) => {
        const rows = await workerTx.select({ dayOfWeek: businessHours.dayOfWeek, openMinutes: businessHours.openMinutes }).from(businessHours).where(eq(businessHours.businessId, businessId));
        expect(rows).toEqual([{ dayOfWeek: 1, openMinutes: 600 }]);
        const [business] = await workerTx.select({ hoursSource: businesses.hoursSource, hoursFingerprint: businesses.hoursFingerprint }).from(businesses).where(eq(businesses.id, businessId));
        expect(business).toEqual({ hoursSource: "operator", hoursFingerprint: input!.fingerprint });
      });
    });
  });

  it("sets a plan-based recording retention window under worker RLS", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      const conversationId = randomUUID();
      const callId = randomUUID();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Recording retention", timezone: "UTC", businessType: "test", deploymentMode: "cloud" });
      await tx.insert(conversations).values({ id: conversationId, businessId, channel: "voice" });
      await tx.insert(calls).values({ id: callId, businessId, conversationId, providerCallId: randomUUID(), transport: "voice", status: "completed", startedAt: new Date() });
      await tx.execute(sql`set local role lobbystack_worker`);
      const db = tx as unknown as Database;
      const storage = {
        createUpload: async () => ({ url: "https://example.invalid" }),
        headObject: async () => null,
        deleteObject: async () => undefined,
        createDownloadUrl: async () => "https://example.invalid",
        putObject: async () => undefined,
      };
      await persistCallRecording({ db }, { businessId, callId, durationMs: 1_000, contentType: "audio/wav", body: new Uint8Array([1, 2, 3]) }, storage);
      await withBusinessTransaction(db, { businessId, actorType: "worker" }, async (workerTx) => {
        const [object] = await workerTx.select({ createdAt: storageObjects.createdAt, retentionUntil: storageObjects.retentionUntil, purpose: storageObjects.purpose }).from(storageObjects).where(and(eq(storageObjects.businessId, businessId), eq(storageObjects.purpose, "recording")));
        expect(object).toMatchObject({ purpose: "recording" });
        expect(Math.round((object!.retentionUntil!.getTime() - object!.createdAt.getTime()) / 86_400_000)).toBe(30);
      });
    });
  });

  it("does not repeat operator cancellation revision, audit, or outbox effects", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      const userId = randomUUID();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Reliability test", timezone: "UTC", businessType: "test", telemetryEnabled: false });
      await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid` });
      await tx.insert(businessMemberships).values({ businessId, userId, role: "business_owner" });
      const [contact] = await tx.insert(contacts).values({ businessId }).returning();
      const [employee] = await tx.insert(staff).values({ businessId, name: "Test", timezone: "UTC" }).returning();
      const [service] = await tx.insert(services).values({ businessId, name: "Test", slug: "test", durationMinutes: 30 }).returning();
      const [appointment] = await tx.insert(appointments).values({ businessId, contactId: contact!.id, staffId: employee!.id, serviceId: service!.id, startsAt: new Date("2030-01-01T12:00:00Z"), endsAt: new Date("2030-01-01T12:30:00Z"), timezone: "UTC", sourceChannel: "operator" }).returning();
      await tx.execute(sql`set local role lobbystack_app`);
      const db = tx as unknown as Database;
      const input = { businessId, userId, appointmentId: appointment!.id };
      await cancelAppointment({ db }, input);
      await cancelAppointment({ db }, input);
      await withBusinessTransaction(db, { businessId, userId, actorType: "operator" }, async (appTx) => {
        const [current] = await appTx.select().from(appointments).where(eq(appointments.id, appointment!.id));
        expect(current!.revision).toBe(appointment!.revision + 1);
        expect(current!.calendarSyncState).toBe("pending");
        expect(await appTx.select().from(auditLogs).where(and(eq(auditLogs.entityId, appointment!.id), eq(auditLogs.eventType, "appointment_change.canceled")))).toHaveLength(1);
        expect(await appTx.select().from(outboxMessages).where(and(eq(outboxMessages.aggregateId, appointment!.id), eq(outboxMessages.topic, "calendar.syncAppointment")))).toHaveLength(1);
      });
    });
  });

  it("replaces reminders transactionally, leaving queued and processing old identities inert", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      const appointmentId = randomUUID();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Reliability test", timezone: "UTC", businessType: "test" });
      await tx.execute(sql`set local role lobbystack_worker`);
      const db = tx as unknown as Database;
      await withBusinessTransaction(db, { businessId, actorType: "worker" }, async (workerTx) => {
        const [old] = await workerTx.insert(notifications).values({ businessId, kind: "appointment_reminder", channel: "sms", relatedId: appointmentId, scheduledFor: new Date(0), status: "processing" }).returning();
        const startsAt = new Date(Date.now() + 4 * 86_400_000);
        await rescheduleAppointmentReminderInTransaction(workerTx, { businessId, appointmentId, startsAt, revision: 2 });
        const [current] = await workerTx.select().from(notifications).where(and(eq(notifications.relatedId, appointmentId), eq(notifications.kind, "appointment_reminder")));
        expect(current!.id).not.toBe(old!.id);
        expect(current!.scheduledFor.getTime()).toBe(startsAt.getTime() - 86_400_000);
        const [message] = await workerTx.select().from(outboxMessages).where(eq(outboxMessages.dedupeKey, `notification:${current!.id}:dispatch:2`));
        expect(message!.availableAt).toEqual(current!.scheduledFor);
        expect(await claimNotificationDelivery({ db }, { businessId, notificationId: old!.id })).toBe(false);
        expect(await transitionProcessingNotification({ db }, { businessId, notificationId: old!.id }, "pending")).toBe(false);
        expect(await claimNotificationDelivery({ db }, { businessId, notificationId: current!.id })).toBe(false);
        // Rescheduling inside 24 hours retires the old job without a late reminder.
        await rescheduleAppointmentReminderInTransaction(workerTx, { businessId, appointmentId, startsAt: new Date(Date.now() + 3_600_000), revision: 3 });
        expect(await workerTx.select().from(notifications).where(and(eq(notifications.relatedId, appointmentId), eq(notifications.kind, "appointment_reminder")))).toHaveLength(0);
        expect(await claimNotificationDelivery({ db }, { businessId, notificationId: current!.id })).toBe(false);
      });
    });
  });

  it("preserves a delivered reminder and schedules a fresh one after reschedule", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      const appointmentId = randomUUID();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Delivered reminder test", timezone: "UTC", businessType: "test", telemetryEnabled: false });
      await tx.execute(sql`set local role lobbystack_worker`);
      const db = tx as unknown as Database;
      await withBusinessTransaction(db, { businessId, actorType: "worker" }, async (workerTx) => {
        const [delivered] = await workerTx.insert(notifications).values({ businessId, kind: "appointment_reminder", channel: "sms", relatedId: appointmentId, scheduledFor: new Date(0), status: "sent" }).returning();
        const startsAt = new Date(Date.now() + 5 * 86_400_000);
        await rescheduleAppointmentReminderInTransaction(workerTx, { businessId, appointmentId, startsAt, revision: 1 });
        const [preserved] = await workerTx.select().from(notifications).where(eq(notifications.id, delivered!.id));
        // The delivered row keeps its history and status; only its kind changes to free the active-reminder slot.
        expect(preserved!.kind).toBe("appointment_reminder_superseded:1");
        expect(preserved!.status).toBe("sent");
        const [replacement] = await workerTx.select().from(notifications).where(and(eq(notifications.relatedId, appointmentId), eq(notifications.kind, "appointment_reminder")));
        expect(replacement!.id).not.toBe(delivered!.id);
        expect(replacement!.status).toBe("pending");
        expect(replacement!.scheduledFor.getTime()).toBe(startsAt.getTime() - 86_400_000);
      });
    });
  });

  it("fences stale completion and failure after same-dispatcher reclaim", async () => {
    await rollbackTest(async (tx) => {
      await tx.execute(sql`set local role lobbystack_dispatcher`);
      await tx.execute(sql`select set_config('app.actor_type', 'dispatcher', true)`);
      const db = tx as unknown as Database;
      const id = await enqueueOutbox(tx, { topic: "realtime.publish", aggregateType: "test", dedupeKey: randomUUID(), payload: {}, availableAt: new Date("2000-01-01") });
      const earlierId = await enqueueOutbox(tx, { topic: "realtime.publish", aggregateType: "test", dedupeKey: randomUUID(), payload: {}, availableAt: new Date("1999-01-01") });
      const batch = await claimOutboxBatch(db, { dispatcherId: "same", limit: 1000 });
      expect(batch.findIndex((row) => row.id === earlierId)).toBeLessThan(batch.findIndex((row) => row.id === id));
      const first = batch.find((row) => row.id === id)!;
      expect(first).toBeDefined();
      const second = (await claimOutboxBatch(db, { dispatcherId: "same", limit: 1000, lockForMs: -1 })).find((row) => row.id === id)!;
      expect(second.lockedBy).not.toBe(first.lockedBy);
      expect(second.attempts).toBe(first.attempts + 1);
      expect(await markOutboxPublished(db, first)).toBe(false);
      expect(await markOutboxFailed(db, first, new Error("stale"), new Date())).toBe(false);
      const [unchanged] = await tx.select().from(outboxMessages).where(eq(outboxMessages.id, id));
      expect(unchanged!.lockedBy).toBe(second.lockedBy);
      expect(unchanged!.lastError).toBeNull();
      expect(unchanged!.publishedAt).toBeNull();
      expect(await markOutboxPublished(db, second)).toBe(true);
      expect(await markOutboxPublished(db, second)).toBe(false);
    });
  });

  it("prunes old published outbox rows but keeps pending, dead-lettered, recent and onboarding rows", async () => {
    await rollbackTest(async (tx) => {
      await tx.execute(sql`set local role lobbystack_dispatcher`);
      await tx.execute(sql`select set_config('app.actor_type', 'dispatcher', true)`);
      const old = new Date("2000-01-01");
      const row = (topic: string, fields: Partial<typeof outboxMessages.$inferInsert>) => ({ topic, aggregateType: "test", dedupeKey: randomUUID(), payload: {}, ...fields });
      const inserted = await tx.insert(outboxMessages).values([
        row("realtime.publish", { publishedAt: old }),
        row("realtime.publish", { publishedAt: new Date() }),
        row("realtime.publish", { availableAt: old }),
        row("realtime.publish", { deadLetteredAt: old }),
        row("onboarding.sendFollowup", { publishedAt: old }),
      ]).returning({ id: outboxMessages.id });
      const ids = inserted.map((message) => message.id);
      expect(await prunePublishedOutbox(tx as unknown as Database, { publishedBefore: new Date("2001-01-01"), limit: 1_000_000 })).toBeGreaterThanOrEqual(1);
      const left = new Set((await tx.select({ id: outboxMessages.id }).from(outboxMessages).where(inArray(outboxMessages.id, ids))).map((message) => message.id));
      expect(ids.map((id) => left.has(id))).toEqual([false, true, true, true, true]);
    });
  });

  it("lists businesses for the scheduler as active or dormant", async () => {
    await rollbackTest(async (tx) => {
      const days = (count: number) => new Date(Date.now() - count * 24 * 60 * 60_000);
      // Each business gets its own owner, so one owner's sign-in counts for one business.
      const business = async (input: { onboarded: boolean; member?: "active" | "removed" }) => {
        const [businessId, userId] = [randomUUID(), randomUUID()];
        await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Scheduler listing", timezone: "UTC", businessType: "test", onboardingStage: input.onboarded ? "complete" : "website" });
        await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid` });
        await tx.insert(businessMemberships).values({ businessId, userId, role: "business_owner", status: input.member ?? "active" });
        return { businessId, userId };
      };
      const signIn = (userId: string, at: Date) => tx.insert(sessions).values({ token: randomUUID(), userId, expiresAt: new Date(Date.now() + 86_400_000), createdAt: at, updatedAt: at });
      const call = (businessId: string, at: Date) => tx.insert(calls).values({ businessId, providerCallId: randomUUID(), transport: "pstn", startedAt: at });

      const onboarded = await business({ onboarded: true });
      const memberless = await business({ onboarded: true, member: "removed" });
      const abandoned = await business({ onboarded: false });
      const called = await business({ onboarded: false });
      await call(called.businessId, days(2));
      const messaged = await business({ onboarded: false });
      const [conversation] = await tx.insert(conversations).values({ businessId: messaged.businessId, channel: "web_chat" }).returning({ id: conversations.id });
      await tx.insert(messages).values({ businessId: messaged.businessId, conversationId: conversation!.id, direction: "inbound", channel: "web_chat", body: "Hello" });
      const signedIn = await business({ onboarded: false });
      await signIn(signedIn.userId, days(1));
      const lapsed = await business({ onboarded: false });
      await call(lapsed.businessId, days(40));
      await signIn(lapsed.userId, days(40));
      // A removed member's sign-in doesn't count.
      const removedMember = await business({ onboarded: false, member: "removed" });
      await signIn(removedMember.userId, days(1));
      const expected = new Map<string, boolean>([
        [onboarded.businessId, true],
        [memberless.businessId, false],
        [abandoned.businessId, false],
        [called.businessId, true],
        [messaged.businessId, true],
        [signedIn.businessId, true],
        [lapsed.businessId, false],
        [removedMember.businessId, false],
      ]);

      // The function trusts only the dispatcher's login identity.
      await tx.execute(sql`set local session authorization lobbystack_dispatcher`);
      const listed = await listSchedulerBusinesses(tx as unknown as Database);
      expect(new Map(listed.filter((row) => expected.has(row.id)).map((row) => [row.id, row.active]))).toEqual(expected);
      // The dispatcher no longer reads memberships itself. Each denied query
      // runs in a savepoint, so the fixture transaction carries on.
      // Drizzle wraps the driver error; the PostgreSQL message is on the cause.
      await expect(tx.transaction((inner) => inner.execute(sql`select business_id from public.business_memberships limit 1`))).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
      await tx.execute(sql`reset session authorization`);
      await tx.execute(sql`set local session authorization lobbystack_worker`);
      await expect(withBusinessTransaction(tx as unknown as Database, { actorType: "worker" }, (inner) => inner.execute(sql`select * from app.list_scheduler_businesses()`))).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
      await tx.execute(sql`reset session authorization`);
    });
  });

  it("lists only the businesses whose startup summary or re-embed job would change something", async () => {
    await rollbackTest(async (tx) => {
      const business = async (input: { summarySource?: "placeholder" | "generated" } = {}) => {
        const businessId = randomUUID();
        await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Backfill listing", timezone: "UTC", businessType: "test" });
        await tx.update(businesses).set({ summary: "Backfill listing", summarySource: input.summarySource ?? "placeholder" }).where(eq(businesses.id, businessId));
        await tx.update(receptionistProfiles).set({ greeting: "Hi", tone: "warm", bookingPolicy: "Confirm first.", transferMode: "never" }).where(eq(receptionistProfiles.businessId, businessId));
        return businessId;
      };
      const document = async (businessId: string, input: { status: "indexed" | "processing"; active?: boolean }) => {
        const [row] = await tx.insert(knowledgeDocuments).values({ businessId, sourceType: "upload", title: "Menu", status: input.status, active: input.active ?? true }).returning({ id: knowledgeDocuments.id });
        return row!.id;
      };
      const vector = Array.from({ length: 1536 }, () => 0.01);
      const chunk = async (businessId: string, input: { fingerprint: string | null; embedded: boolean; status: "pending" | "completed" | "failed" }) => {
        await tx.insert(knowledgeChunks).values({ businessId, documentId: await document(businessId, { status: "indexed" }), sequence: 0, content: "Open 9 to 5.", contentHash: randomUUID(), embedding: input.embedded ? vector : null, embeddingFingerprint: input.fingerprint, embeddingStatus: input.status });
      };

      const withSnippet = await business();
      await tx.insert(knowledgeSnippets).values({ businessId: withSnippet, title: "Hours", content: "Open 9 to 5." });
      const withDocument = await business();
      await document(withDocument, { status: "indexed" });
      const withoutKnowledge = await business();
      const unusableKnowledge = await business();
      await tx.insert(knowledgeSnippets).values({ businessId: unusableKnowledge, title: "Old", content: "Closed.", active: false });
      await document(unusableKnowledge, { status: "processing" });
      await document(unusableKnowledge, { status: "indexed", active: false });
      const written = await business({ summarySource: "generated" });
      await tx.insert(knowledgeSnippets).values({ businessId: written, title: "Hours", content: "Open 9 to 5." });

      const current = await business({ summarySource: "generated" });
      await chunk(current, { fingerprint: "model-b", embedded: true, status: "completed" });
      const otherModel = await business({ summarySource: "generated" });
      await chunk(otherModel, { fingerprint: "model-a", embedded: true, status: "completed" });
      const neverEmbedded = await business({ summarySource: "generated" });
      await chunk(neverEmbedded, { fingerprint: null, embedded: false, status: "pending" });
      const failed = await business({ summarySource: "generated" });
      await chunk(failed, { fingerprint: "model-b", embedded: true, status: "failed" });
      const ours = new Set<string>([withSnippet, withDocument, withoutKnowledge, unusableKnowledge, written, current, otherModel, neverEmbedded, failed]);

      // Like the scheduler's listing, these trust only the dispatcher's login identity.
      await tx.execute(sql`set local session authorization lobbystack_dispatcher`);
      const db = tx as unknown as Database;
      expect((await listSummaryBackfillBusinesses(db)).filter((id) => ours.has(id)).sort()).toEqual([withSnippet, withDocument].sort());
      expect((await listReembedBusinesses(db, "model-b")).filter((id) => ours.has(id)).sort()).toEqual([otherModel, neverEmbedded, failed].sort());
      await tx.execute(sql`reset session authorization`);
      await tx.execute(sql`set local session authorization lobbystack_worker`);
      await expect(withBusinessTransaction(db, { actorType: "worker" }, (inner) => inner.execute(sql`select app.list_reembed_businesses('model-b')`))).rejects.toMatchObject({ cause: { message: expect.stringMatching(/permission denied/) } });
      await tx.execute(sql`reset session authorization`);
    });
  });

  it("runs payout generation with the worker role and worker RLS actor", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      const userId = randomUUID();
      const email = `${userId}@example.invalid`;
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Payout test", timezone: "UTC", businessType: "test" });
      await tx.insert(users).values({ id: userId, email, normalizedEmail: email });
      const [profile] = await tx.insert(affiliateProfiles).values({ userId, referralCode: randomUUID(), payoutEmail: email }).returning();
      const [payment] = await tx.insert(billingTransactions).values({ businessId, kind: "order", sourceId: randomUUID(), status: "paid", amountCents: 100_000, currency: "usd", occurredAt: new Date("1999-01-01") }).returning();
      const [commission] = await tx.insert(affiliateCommissions).values({ affiliateProfileId: profile!.id, referredBusinessId: businessId, sourceKey: randomUUID(), billingTransactionId: payment!.id, amountCents: 100_000, commissionCents: 20_000, currency: "usd", occurredAt: new Date("1999-01-01"), clearsAt: new Date("1999-02-01") }).returning();
      await tx.execute(sql`set local role lobbystack_worker`);
      const context = { db: tx as unknown as Database };
      const input = { periodKey: `test-${randomUUID().slice(0, 8)}`, createdAt: "2000-01-01T00:00:00Z" };
      const first = await generateAffiliatePayoutRun(context, input);
      const second = await generateAffiliatePayoutRun(context, input);
      expect(first.assignedCommissions).toBeGreaterThanOrEqual(1);
      expect(second.payoutRunId).toBe(first.payoutRunId);
      expect(second.assignedCommissions).toBe(0);
      expect(second.totalCents).toBe(first.totalCents);
      await withBusinessTransaction(context.db, { actorType: "worker" }, async (workerTx) => {
        const items = await workerTx.select().from(affiliatePayoutItems).where(eq(affiliatePayoutItems.affiliateProfileId, profile!.id));
        expect(items).toHaveLength(1);
        expect(items[0]!.amountCents).toBe(20_000);
        expect(items[0]!.affiliateEmail).toBe(email);
        const [assigned] = await workerTx.select().from(affiliateCommissions).where(eq(affiliateCommissions.id, commission!.id));
        expect(assigned!.payoutItemId).toBe(items[0]!.id);
      });
    });
  });

  it("serializes concurrent payout generation across periods", async () => {
    await rollbackTest(async (tx) => {
      await tx.execute(sql`set local role lobbystack_worker`);
      await generateAffiliatePayoutRun({ db: tx as unknown as Database }, { periodKey: `test-${randomUUID().slice(0, 8)}`, createdAt: "2000-01-01T00:00:00Z" });
      let failure: unknown;
      try {
        await rollbackTest(async (otherTx) => {
          await otherTx.execute(sql`set local role lobbystack_worker`);
          await otherTx.execute(sql`set local lock_timeout = '100ms'`);
          await generateAffiliatePayoutRun({ db: otherTx as unknown as Database }, { periodKey: `test-${randomUUID().slice(0, 8)}`, createdAt: "2000-01-01T00:00:00Z" });
        });
      } catch (error) {
        failure = error;
      }
      const error = failure as { code?: string; cause?: { code?: string } } | undefined;
      // 55P03 is lock_not_available, rather than a grant or constraint failure.
      expect(error?.cause?.code ?? error?.code).toBe("55P03");
    });
  });

  it("reports one subscription start when two live events race for the same checkout", async () => {
    // Polar delivers subscription.active beside order.paid, and the worker queue
    // can run both at once. Without serialization both read the free account
    // before either upsert commits, and the funnel counts webhooks not customers.
    const businessId = randomUUID();
    const payload = { billingKey: `business:${businessId}`, plan: "starter", status: "active", billingInterval: "monthly" };
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Billing race test", timezone: "UTC", businessType: "test" });
    const events = await client!.db.insert(providerEvents).values([
      { provider: "polar", providerEventId: `evt-${randomUUID()}`, eventType: "subscription.active", businessId, payload },
      { provider: "polar", providerEventId: `evt-${randomUUID()}`, eventType: "order.paid", businessId, payload },
    ]).returning({ id: providerEvents.id });
    try {
      const context = { db: client!.db as unknown as Database };

      // While one reconciliation is open, a second worker cannot reach the
      // account at all: the business-scoped advisory lock is held for the whole
      // transaction, so it cannot read the still-free account and report a
      // second start. Without that lock this acquisition succeeds immediately.
      let blocked: unknown;
      await rollbackTest(async (tx) => {
        await tx.execute(sql`set local role lobbystack_worker`);
        await reconcileBillingProviderEvent({ db: tx as unknown as Database }, { businessId, providerEventId: events[0]!.id });
        try {
          await client!.db.transaction(async (other) => {
            await other.execute(sql`set local lock_timeout = '250ms'`);
            await other.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`billing-reconcile:${businessId}`}, 0))`);
          });
        } catch (error) {
          blocked = error;
        }
      });
      const lockError = blocked as { code?: string; cause?: { code?: string } } | undefined;
      // 55P03 is lock_not_available.
      expect(lockError?.cause?.code ?? lockError?.code).toBe("55P03");

      // Once the first event has committed, the follow-up event for the same
      // checkout reconciles without reporting a second start.
      for (const event of events) await reconcileBillingProviderEvent(context, { businessId, providerEventId: event.id });
      const starts = await client!.db.select({ id: productEvents.id }).from(productEvents)
        .where(and(eq(productEvents.businessId, businessId), eq(productEvents.name, "billing.subscription_started")));
      expect(starts).toHaveLength(1);

      const [account] = await client!.db.select({ plan: billingAccounts.plan, state: billingAccounts.subscriptionState }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId));
      expect(account).toMatchObject({ plan: "starter", state: "active" });
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("keeps a canceled subscription canceled when an older Polar event arrives late", async () => {
    // Polar retries a delivery that failed before the revoke with its original, older snapshot.
    const businessId = randomUUID();
    const subscription = { billingKey: `business:${businessId}`, plan: "pro", billingInterval: "monthly", subscriptionId: "sub_1" };
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Billing order test", timezone: "UTC", businessType: "test" });
    const events = await client!.db.insert(providerEvents).values([
      { provider: "polar", providerEventId: `evt-${randomUUID()}`, eventType: "subscription.revoked", businessId, payload: { ...subscription, subscriptionState: "canceled", subscriptionModifiedAt: "2026-09-02T00:00:00.000Z" } },
      { provider: "polar", providerEventId: `evt-${randomUUID()}`, eventType: "subscription.updated", businessId, payload: { ...subscription, subscriptionState: "active", subscriptionModifiedAt: "2026-09-01T00:00:00.000Z" } },
    ]).returning({ id: providerEvents.id });
    try {
      for (const event of events) await reconcileBillingProviderEvent({ db: client!.db as unknown as Database }, { businessId, providerEventId: event.id });
      const [account] = await client!.db.select({ plan: billingAccounts.plan, state: billingAccounts.subscriptionState }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId));
      expect(account).toMatchObject({ plan: "pro", state: "canceled" });
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("keeps the stored plan when a Polar event names a product no plan maps to", async () => {
    const businessId = randomUUID();
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Billing product test", timezone: "UTC", businessType: "test" });
    await client!.db.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active" });
    const [event] = await client!.db.insert(providerEvents).values({ provider: "polar", providerEventId: `evt-${randomUUID()}`, eventType: "subscription.updated", businessId, payload: { billingKey: `business:${businessId}`, subscriptionState: "active", product: { name: "Pro Monthly + AI SMS" } } }).returning({ id: providerEvents.id });
    try {
      await reconcileBillingProviderEvent({ db: client!.db as unknown as Database }, { businessId, providerEventId: event!.id });
      const [account] = await client!.db.select({ plan: billingAccounts.plan }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId));
      expect(account?.plan).toBe("pro");
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("orders each subscription's snapshots on their own, and never lets a late event about an ended one undo the live one", async () => {
    // A business that canceled and subscribed again has two subscriptions. The old one's
    // revocation can arrive late, modified after the new one's last change.
    const businessId = randomUUID();
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Billing two subscriptions test", timezone: "UTC", businessType: "test" });
    const reconcile = async (eventType: string, payload: Record<string, unknown>) => {
      const [event] = await client!.db.insert(providerEvents).values({ provider: "polar", providerEventId: `evt-${randomUUID()}`, eventType, businessId, payload: { billingKey: `business:${businessId}`, billingInterval: "monthly", ...payload } }).returning({ id: providerEvents.id });
      return await reconcileBillingProviderEvent({ db: client!.db as unknown as Database }, { businessId, providerEventId: event!.id });
    };
    const account = async () => (await client!.db.select({ plan: billingAccounts.plan, state: billingAccounts.subscriptionState, subscriptionId: billingAccounts.subscriptionId }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId)))[0];
    try {
      await reconcile("subscription.active", { plan: "pro", subscriptionId: "sub_new", subscriptionState: "active", subscriptionModifiedAt: "2026-09-01T00:00:00.000Z" });
      await reconcile("subscription.revoked", { plan: "starter", subscriptionId: "sub_old", subscriptionState: "canceled", subscriptionModifiedAt: "2026-09-02T00:00:00.000Z" });
      expect(await account()).toEqual({ plan: "pro", state: "active", subscriptionId: "sub_new" });
      // The live subscription's own change still applies, though the old one's revocation is newer.
      await reconcile("subscription.updated", { plan: "starter", subscriptionId: "sub_new", subscriptionState: "active", subscriptionModifiedAt: "2026-09-01T12:00:00.000Z" });
      expect(await account()).toEqual({ plan: "starter", state: "active", subscriptionId: "sub_new" });
      // Its own older snapshot doesn't.
      await reconcile("subscription.updated", { plan: "pro", subscriptionId: "sub_new", subscriptionState: "active", subscriptionModifiedAt: "2026-09-01T06:00:00.000Z" });
      expect(await account()).toEqual({ plan: "starter", state: "active", subscriptionId: "sub_new" });
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

it("applies a Stripe subscription as its read-back says, in any order of its events, and orders read-backs by their time", async () => {
    // The plan prices as the catalog's links name them, here through the product variables.
    const env = { POLAR_STARTER_MONTHLY_PRODUCT_ID: "price_starter_month", POLAR_PRO_MONTHLY_PRODUCT_ID: "price_pro_month" };
    const read = (seconds: number, priceRef: string, state: ProviderSubscription["state"] = "active"): ProviderSubscription => ({ id: "sub_1", customerId: "cus_1", state, priceRef, interval: "monthly", discountRef: null, periodStart: new Date("2026-11-01T00:00:00Z"), periodEnd: new Date("2026-12-01T00:00:00Z"), cancelAt: null, endedAt: null, next: null, pendingPayment: null, metadata: {}, readAt: new Date(Date.UTC(2026, 10, 8, 12, 0, seconds)) });
    for (const order of [[0, 1, 2], [2, 0, 1], [1, 2, 0]]) {
      const businessId = randomUUID();
      await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Stripe read-back test", timezone: "UTC", businessType: "test" });
      // What each event said when it was sent: created, paid, then moved to Pro.
      const sent = [
        { subscriptionState: "incomplete", priceRef: "price_starter_month", subscriptionModifiedAt: "2026-11-08T11:00:00.000Z" },
        { subscriptionState: "active", priceRef: "price_starter_month", subscriptionModifiedAt: "2026-11-08T11:01:00.000Z" },
        { subscriptionState: "active", priceRef: "price_pro_month", subscriptionModifiedAt: "2026-11-08T11:02:00.000Z" },
      ];
      const events = await client!.db.insert(providerEvents).values(sent.map((payload) => ({ provider: "stripe", providerEventId: `evt_${randomUUID()}`, eventType: "customer.subscription.updated", businessId, payload: { kind: "subscription", subscriptionId: "sub_1", customerId: "cus_1", ...payload } }))).returning({ id: providerEvents.id });
      try {
        // Each reconcile reads the subscription back first, and Stripe says it's on Pro now.
        let seconds = 0;
        for (const index of order) await reconcileBillingProviderEvent({ db: client!.db as unknown as Database }, { businessId, providerEventId: events[index]!.id, fresh: read(seconds++, "price_pro_month") }, env);
        const [account] = await client!.db.select({ plan: billingAccounts.plan, state: billingAccounts.subscriptionState, subscriptionId: billingAccounts.subscriptionId, customerId: billingAccounts.customerId, source: billingAccounts.source }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId));
        expect(account).toEqual({ plan: "pro", state: "active", subscriptionId: "sub_1", customerId: "cus_1", source: "stripe" });
        // A read-back older than one already applied, as from a slow worker, changes nothing.
        const [late] = await client!.db.insert(providerEvents).values({ provider: "stripe", providerEventId: `evt_${randomUUID()}`, eventType: "customer.subscription.updated", businessId, payload: { kind: "subscription", subscriptionId: "sub_1", customerId: "cus_1", subscriptionState: "active", priceRef: "price_starter_month" } }).returning({ id: providerEvents.id });
        await reconcileBillingProviderEvent({ db: client!.db as unknown as Database }, { businessId, providerEventId: late!.id, fresh: { ...read(0, "price_starter_month"), readAt: new Date(Date.UTC(2026, 10, 8, 11, 59, 0)) } }, env);
        expect((await client!.db.select({ plan: billingAccounts.plan }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId)))[0]?.plan).toBe("pro");
        const [stored] = await client!.db.select({ payload: providerEvents.payload, status: providerEvents.status }).from(providerEvents).where(eq(providerEvents.id, events[order[0]!]!.id));
        expect(stored).toMatchObject({ status: "processed", payload: { subscriptionModifiedAt: "2026-11-08T12:00:00.000Z" } });
      } finally {
        await client!.db.delete(businesses).where(eq(businesses.id, businessId));
      }
    }
  });

  it("queues a Stripe plan's overage job when there's one to do, drops an overage subscription Stripe ended, and reports one ended unpaid", async () => {
    const env = { POLAR_STARTER_MONTHLY_PRODUCT_ID: "price_starter_month" };
    const context = { db: client!.db as unknown as Database };
    let seconds = 0;
    const read = (state: ProviderSubscription["state"]): ProviderSubscription => ({ id: "sub_1", customerId: "cus_1", state, priceRef: "price_starter_month", interval: "monthly", discountRef: null, periodStart: new Date("2026-11-01T00:00:00Z"), periodEnd: new Date("2026-12-01T00:00:00Z"), cancelAt: null, endedAt: state === "canceled" ? new Date("2026-11-20T00:00:00Z") : null, next: null, pendingPayment: null, metadata: {}, readAt: new Date(Date.UTC(2026, 10, 8, 12, 0, seconds++)) });
    const businessId = randomUUID();
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Stripe overage test", timezone: "UTC", businessType: "test" });
    const reconcile = async (eventType: string, payload: Record<string, unknown>, fresh?: ProviderSubscription) => {
      const [event] = await client!.db.insert(providerEvents).values({ provider: "stripe", providerEventId: `evt_${randomUUID()}`, eventType, businessId, payload: { customerId: "cus_1", ...payload } }).returning({ id: providerEvents.id });
      await reconcileBillingProviderEvent(context, { businessId, providerEventId: event!.id, ...(fresh ? { fresh } : {}) }, env);
      return event!.id;
    };
    const planEvent = (state: ProviderSubscription["state"]) => reconcile("customer.subscription.updated", { kind: "subscription", subscriptionId: "sub_1" }, read(state));
    // What the webhook stores for the overage subscription's events: its own object, beside the ID.
    const overageEnded = (status: string, reason: string | null) => reconcile(status === "canceled" ? "customer.subscription.deleted" : "customer.subscription.updated", { kind: "other", overageSubscriptionId: "sub_overage", status, cancellation_details: { reason } });
    const jobs = async () => (await client!.db.select({ dedupeKey: outboxMessages.dedupeKey }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "billing.ensureOverage")))).map((row) => row.dedupeKey);
    const reports = async () => (await client!.db.select({ properties: productEvents.properties }).from(productEvents).where(and(eq(productEvents.businessId, businessId), eq(productEvents.name, "ops.billing.overage_unpaid")))).map((row) => row.properties);
    const overage = async () => (await client!.db.select({ id: billingAccounts.overageSubscriptionId }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId)))[0]?.id;
    try {
      // The plan goes live without an overage subscription: its event queues the job, and usage stops at the allowance meanwhile.
      const live = await reconcile("customer.subscription.created", { kind: "subscription", subscriptionId: "sub_1" }, read("active"));
      expect(await jobs()).toEqual([`ensure-overage:${live}`]);
      expect(await getBillingUsageStatus(context, { businessId })).toMatchObject({ overagesBillable: false });
      // The job stores the one it made while the account pays with the plan it was made for.
      expect(await recordOverageSubscription(context, { businessId, planSubscriptionId: "sub_other", overageSubscriptionId: "sub_overage" })).toBe(false);
      expect(await recordOverageSubscription(context, { businessId, planSubscriptionId: "sub_1", overageSubscriptionId: "sub_overage" })).toBe(true);
      expect(await loadOverageWork(context, { businessId })).toMatchObject({ source: "stripe", customerId: "cus_1", subscriptionId: "sub_1", subscriptionState: "active", cancelAt: null, overageSubscriptionId: "sub_overage" });
      expect(await getBillingUsageStatus(context, { businessId })).toMatchObject({ overagesBillable: true });
      // A live plan with its overage subscription has nothing for the job.
      await planEvent("active");
      expect(await jobs()).toHaveLength(1);

      // Canceled by hand: the account has none, nothing's reported, and the plan's next event queues a new one.
      await overageEnded("canceled", "cancellation_requested");
      expect([await overage(), await reports()]).toEqual([null, []]);
      const again = await planEvent("active");
      expect(await jobs()).toContain(`ensure-overage:${again}`);
      await recordOverageSubscription(context, { businessId, planSubscriptionId: "sub_1", overageSubscriptionId: "sub_overage" });

      // Stripe ends it after failed payments while the plan pays on: dropped and reported, once.
      await overageEnded("canceled", "payment_failed");
      await overageEnded("canceled", "payment_failed");
      expect(await overage()).toBeNull();
      expect(await reports()).toEqual([expect.objectContaining({ provider: "stripe", overageSubscriptionId: "sub_overage", businessId })]);
      expect(await getBillingUsageStatus(context, { businessId })).toMatchObject({ overagesBillable: false });

      // Its invoice paid later, or voided or forgiven: that invoice's event queues the job, which makes a new one.
      const settled = await reconcile("invoice.paid", { kind: "payment", orderId: "in_overage", status: "paid", amountCents: 1_250, currency: "cad", overageSubscriptionId: "sub_overage" });
      expect(await jobs()).toContain(`ensure-overage:${settled}`);
      // With an overage subscription recorded, its events queue nothing.
      await recordOverageSubscription(context, { businessId, planSubscriptionId: "sub_1", overageSubscriptionId: "sub_overage_2" });
      await reconcile("customer.subscription.updated", { kind: "other", overageSubscriptionId: "sub_overage_2", status: "active" });
      expect(await jobs()).toHaveLength(3);
      // Left unpaid, then paid: dropped and reported, and live again its event queues the job, which records it again.
      await reconcile("customer.subscription.updated", { kind: "other", overageSubscriptionId: "sub_overage_2", status: "unpaid", cancellation_details: { reason: null } });
      expect([await overage(), (await reports()).length]).toEqual([null, 2]);
      const liveAgain = await reconcile("customer.subscription.updated", { kind: "other", overageSubscriptionId: "sub_overage_2", status: "active" });
      expect(await jobs()).toContain(`ensure-overage:${liveAgain}`);

      // The plan ends with an overage subscription: its event queues the job, which ends it with its month.
      await recordOverageSubscription(context, { businessId, planSubscriptionId: "sub_1", overageSubscriptionId: "sub_overage" });
      const ended = await planEvent("canceled");
      expect(await jobs()).toContain(`ensure-overage:${ended}`);
      // Its end once the plan has ended isn't an unpaid one, whatever the reason.
      await overageEnded("unpaid", null);
      expect([await overage(), (await reports()).length]).toEqual([null, 2]);
      // An overage invoice once the plan has ended queues nothing, nor does the plan's next event.
      await reconcile("invoice.paid", { kind: "payment", orderId: "in_overage_2", status: "paid", amountCents: 900, currency: "cad", overageSubscriptionId: "sub_overage" });
      await planEvent("canceled");
      expect(await jobs()).toHaveLength(5);
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("settles a plan change that waited for the customer's payment once Stripe applies it, or once it expires unpaid", async () => {
    const env = { POLAR_STARTER_MONTHLY_PRODUCT_ID: "price_starter_month", POLAR_PRO_MONTHLY_PRODUCT_ID: "price_pro_month" };
    const context = { db: client!.db as unknown as Database };
    let seconds = 0;
    const read = (priceRef: string): ProviderSubscription => ({ id: "sub_1", customerId: "cus_1", state: "active", priceRef, interval: "monthly", discountRef: null, periodStart: new Date("2026-11-01T00:00:00Z"), periodEnd: new Date("2026-12-01T00:00:00Z"), cancelAt: null, endedAt: null, next: null, pendingPayment: null, metadata: {}, readAt: new Date(Date.UTC(2026, 10, 8, 12, 0, seconds++)) });
    const businessId = randomUUID();
    const userId = randomUUID();
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Stripe pending update test", timezone: "UTC", businessType: "test" });
    await client!.db.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid` });
    const reconcile = async (eventType: string, fresh: ProviderSubscription) => {
      const [event] = await client!.db.insert(providerEvents).values({ provider: "stripe", providerEventId: `evt_${randomUUID()}`, eventType, businessId, payload: { kind: "subscription", subscriptionId: "sub_1", customerId: "cus_1" } }).returning({ id: providerEvents.id });
      await reconcileBillingProviderEvent(context, { businessId, providerEventId: event!.id, fresh }, env);
    };
    // The worker's needs_action: the request ready on the invoice's page, naming the subscription.
    const waiting = async () => (await client!.db.insert(billingCheckoutRequests).values({ businessId, requestedByUserId: userId, target: "pro", billingInterval: "monthly", status: "ready", checkoutId: "sub_1", checkoutUrl: "https://invoice.stripe.com/i/in_1" }).returning({ id: billingCheckoutRequests.id }))[0]!.id;
    const request = async (id: string) => (await client!.db.select({ status: billingCheckoutRequests.status, error: billingCheckoutRequests.error }).from(billingCheckoutRequests).where(eq(billingCheckoutRequests.id, id)))[0];
    const payment = async () => await withBusinessTransaction(client!.db, { businessId, actorType: "worker" }, async (tx) => await loadPlanChangePayment(tx, { businessId, subscriptionId: "sub_1" }));
    const published = async (id: string) => (await client!.db.select({ dedupeKey: outboxMessages.dedupeKey }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.aggregateId, id)))).map((row) => row.dedupeKey);
    try {
      await reconcile("customer.subscription.created", read("price_starter_month"));
      expect(await payment()).toBeNull();

      // The customer confirms with the bank: Stripe applies the upgrade, and the request is done.
      const applied = await waiting();
      expect(await payment()).toBe("https://invoice.stripe.com/i/in_1");
      await reconcile("customer.subscription.pending_update_applied", read("price_pro_month"));
      expect(await request(applied)).toEqual({ status: "changed", error: null });
      expect(await published(applied)).toEqual([`billing-checkout:${applied}:changed`]);
      expect((await client!.db.select({ plan: billingAccounts.plan }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId)))[0]?.plan).toBe("pro");
      expect(await payment()).toBeNull();

      // Another one never paid: Stripe drops it within a day, and the business hears the card wasn't charged.
      const expired = await waiting();
      const warnings = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      await reconcile("customer.subscription.pending_update_expired", read("price_pro_month"));
      const lines = warnings.mock.calls.map(([line]) => String(line)).filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(lines).toContainEqual(expect.objectContaining({ level: "warn", message: "ops.billing.plan_change_expired", businessId, requestId: expired, subscriptionId: "sub_1" }));
      warnings.mockRestore();
      expect(await request(expired)).toEqual({ status: "error", error: planChangeRefusalSentence("stripe", "payment_failed") });
      expect(await published(expired)).toEqual([`billing-checkout:${expired}:error`]);
      expect(await payment()).toBeNull();
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
      await client!.db.delete(users).where(eq(users.id, userId));
    }
  });

  it("queues cancel, resume and keep on Stripe one change at a time, and refuses what there's nothing to change", async () => {
    const stripe = { BILLING_PROVIDER: "stripe" };
    const businessId = randomUUID();
    const userId = randomUUID();
    const otherId = randomUUID();
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Stripe plan actions test", timezone: "UTC", businessType: "test" });
    await client!.db.insert(users).values([userId, otherId].map((id) => ({ id, email: `${id}@example.invalid`, normalizedEmail: `${id}@example.invalid` })));
    await client!.db.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, source: "stripe", plan: "pro", subscriptionId: "sub_1", subscriptionState: "active", billingInterval: "annual" });
    const ask = async (action: "cancel" | "resume" | "keep", env: Record<string, string> = stripe, user = userId) => await withBusinessTransaction(client!.db, { businessId, userId: user, actorType: "operator" }, async (tx) => await createBillingSubscriptionRequestInTransaction(tx, { userId: user, businessId, action }, env));
    const refusal = async (asked: Promise<unknown>) => {
      try {
        await asked;
      } catch (error) {
        const { status, code, message } = error as { status?: number; code?: string; message: string };
        return { status, code, message };
      }
      throw new Error("The change was queued.");
    };
    const setAccount = async (fields: Partial<typeof billingAccounts.$inferInsert>) => await client!.db.update(billingAccounts).set(fields).where(eq(billingAccounts.businessId, businessId));
    try {
      // Polar's billing portal does these on a Polar deployment.
      expect(await refusal(ask("cancel", {}))).toMatchObject({ status: 409, message: expect.stringContaining("Polar's billing portal") });
      expect(await refusal(ask("resume"))).toMatchObject({ status: 409, message: "The plan isn't set to end, so there's nothing to resume." });
      expect(await refusal(ask("keep"))).toMatchObject({ status: 409, message: "No plan change waits for the renewal." });

      const cancel = await ask("cancel");
      expect(cancel.created).toBe(true);
      // The same person's click again gets the same request; anyone else's change waits for it.
      expect(await ask("cancel")).toEqual({ id: cancel.id, created: false });
      expect(await refusal(ask("cancel", stripe, otherId))).toMatchObject({ status: 409, code: "plan_change_pending" });
      expect((await client!.db.select({ target: billingCheckoutRequests.target, status: billingCheckoutRequests.status, interval: billingCheckoutRequests.billingInterval }).from(billingCheckoutRequests).where(eq(billingCheckoutRequests.id, cancel.id)))[0]).toEqual({ target: "cancel", status: "pending", interval: "annual" });
      expect(await client!.db.select({ topic: outboxMessages.topic, dedupeKey: outboxMessages.dedupeKey, payload: outboxMessages.payload }).from(outboxMessages).where(eq(outboxMessages.aggregateId, cancel.id))).toEqual([{ topic: "billing.changeSubscription", dedupeKey: `billing-subscription:${cancel.id}`, payload: { requestId: cancel.id } }]);

      // The job made the change, and the webhook brought the end: cancelling again has nothing to do, resuming has.
      await client!.db.update(billingCheckoutRequests).set({ status: "changed" }).where(eq(billingCheckoutRequests.id, cancel.id));
      await setAccount({ cancelAt: new Date("2027-11-01T00:00:00Z") });
      expect(await refusal(ask("cancel"))).toMatchObject({ status: 409, message: "The plan already ends at its renewal." });
      expect((await ask("resume", stripe, otherId)).created).toBe(true);

      // Without a live subscription there's nothing to change at all.
      await client!.db.update(billingCheckoutRequests).set({ status: "changed" }).where(eq(billingCheckoutRequests.businessId, businessId));
      await setAccount({ subscriptionState: "canceled" });
      expect(await refusal(ask("resume"))).toMatchObject({ status: 404 });
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
      await client!.db.delete(users).where(inArray(users.id, [userId, otherId]));
    }
  });

  it("stores Stripe invoices as orders, an uncollectible one paid later as paid, and a refund before its payment as refunded", async () => {
    const businessId = randomUUID();
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Stripe invoice test", timezone: "UTC", businessType: "test" });
    const reconcile = async (eventType: string, payload: Record<string, unknown>, refundInvoice?: string) => {
      const [event] = await client!.db.insert(providerEvents).values({ provider: "stripe", providerEventId: `evt_${randomUUID()}`, eventType, businessId, payload: { customerId: "cus_1", currency: "cad", occurredAt: "2026-11-08T00:00:00.000Z", ...payload } }).returning({ id: providerEvents.id });
      await reconcileBillingProviderEvent({ db: client!.db as unknown as Database }, { businessId, providerEventId: event!.id, ...(refundInvoice ? { refundInvoice } : {}) });
    };
    const order = async (id: string) => (await client!.db.select({ status: billingTransactions.status, amount: billingTransactions.amountCents, refunded: billingTransactions.refundedAmountCents }).from(billingTransactions).where(and(eq(billingTransactions.businessId, businessId), eq(billingTransactions.sourceId, id))))[0];
    const invoice = (id: string, status: string) => ({ kind: "payment", id, orderId: id, status, amountCents: 8_700 });
    try {
      await reconcile("invoice.finalized", invoice("in_1", "pending"));
      await reconcile("invoice.payment_failed", invoice("in_1", "uncollectible"));
      await reconcile("invoice.paid", invoice("in_1", "paid"));
      expect(await order("in_1")).toEqual({ status: "paid", amount: 8_700, refunded: 0 });
      // A declined upgrade's invoice, voided once its payment failed, no longer waits.
      await reconcile("invoice.finalized", invoice("in_3", "pending"));
      await reconcile("invoice.voided", invoice("in_3", "void"));
      expect(await order("in_3")).toMatchObject({ status: "void" });
      // The refund's read-back named its invoice before Stripe's paid event was applied.
      await reconcile("charge.refunded", { kind: "refund", amount: 8_700, refundedAmount: 8_700, paymentRef: "pi_2", status: "refunded" }, "in_2");
      await reconcile("invoice.paid", invoice("in_2", "paid"));
      expect(await order("in_2")).toEqual({ status: "refunded", amount: 8_700, refunded: 8_700 });
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("keeps a refunded payment refunded when its paid event arrives late, and moves an order on as before", async () => {
    const businessId = randomUUID();
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Billing order status test", timezone: "UTC", businessType: "test" });
    const reconcile = async (eventType: string, payload: Record<string, unknown>) => {
      const [event] = await client!.db.insert(providerEvents).values({ provider: "polar", providerEventId: `evt-${randomUUID()}`, eventType, businessId, payload: { billingKey: `business:${businessId}`, total_amount: 3_000, currency: "cad", created_at: "2026-09-01T00:00:00.000Z", ...payload } }).returning({ id: providerEvents.id });
      await reconcileBillingProviderEvent({ db: client!.db as unknown as Database }, { businessId, providerEventId: event!.id });
    };
    const order = async (id: string) => (await client!.db.select({ status: billingTransactions.status, refunded: billingTransactions.refundedAmountCents }).from(billingTransactions).where(and(eq(billingTransactions.businessId, businessId), eq(billingTransactions.sourceId, id))))[0];
    try {
      await reconcile("order.refunded", { id: "order_refunded", status: "refunded", refunded_amount: 3_000 });
      await reconcile("order.paid", { id: "order_refunded", status: "paid" });
      expect(await order("order_refunded")).toEqual({ status: "refunded", refunded: 3_000 });
      await reconcile("order.created", { id: "order_paid", status: "pending" });
      await reconcile("order.paid", { id: "order_paid", status: "paid" });
      expect(await order("order_paid")).toEqual({ status: "paid", refunded: 0 });
      await reconcile("order.refunded", { id: "order_paid", status: "partially_refunded", refunded_amount: 1_000 });
      expect(await order("order_paid")).toEqual({ status: "partially_refunded", refunded: 1_000 });
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("holds a live subscription to a product no plan maps to until one does, and applies an ended one", async () => {
    // A product made by hand in Polar, which the catalog never linked.
    const businessId = randomUUID();
    const productId = `prod_${randomUUID()}`;
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Billing unknown product test", timezone: "UTC", businessType: "test" });
    await client!.db.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "starter", subscriptionState: "active", subscriptionId: "sub_1" });
    const stored = async (eventType: string, payload: Record<string, unknown>) => (await client!.db.insert(providerEvents).values({ provider: "polar", providerEventId: `evt-${randomUUID()}`, eventType, businessId, payload: { billingKey: `business:${businessId}`, subscriptionId: "sub_1", ...payload } }).returning({ id: providerEvents.id }))[0]!.id;
    const context = { db: client!.db as unknown as Database };
    const account = async () => (await client!.db.select({ plan: billingAccounts.plan, interval: billingAccounts.billingInterval, state: billingAccounts.subscriptionState }).from(billingAccounts).where(eq(billingAccounts.businessId, businessId)))[0];
    try {
      const moved = await stored("subscription.updated", { productId, subscriptionState: "active", subscriptionModifiedAt: "2026-09-01T00:00:00.000Z" });
      expect(await reconcileBillingProviderEvent(context, { businessId, providerEventId: moved }, {})).toBe("held");
      expect((await client!.db.select({ status: providerEvents.status }).from(providerEvents).where(eq(providerEvents.id, moved)))[0]).toEqual({ status: "received" });
      expect(await account()).toEqual({ plan: "starter", interval: null, state: "active" });
      // Once a plan sells the product, the event that waited applies.
      expect(await reconcileBillingProviderEvent(context, { businessId, providerEventId: moved }, { POLAR_PRO_MONTHLY_PRODUCT_ID: productId })).toBe("processed");
      expect(await account()).toEqual({ plan: "pro", interval: "monthly", state: "active" });
      // An event that ends the subscription applies whatever its product.
      const ended = await stored("subscription.canceled", { productId: `prod_${randomUUID()}`, subscriptionState: "canceled", subscriptionModifiedAt: "2026-09-02T00:00:00.000Z" });
      expect(await reconcileBillingProviderEvent(context, { businessId, providerEventId: ended }, {})).toBe("processed");
      expect(await account()).toEqual({ plan: "pro", interval: "monthly", state: "canceled" });
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("waits for a catalog apply before a promo plan's first subscriber fixes its terms", async () => {
    // pnpm billing apply reads whether a plan's terms are fixed, then writes new ones, under the
    // catalog lock: a first subscriber in between would fix the old terms.
    const businessId = randomUUID();
    const apply = await client!.pool.connect();
    let blocked: unknown;
    try {
      await apply.query("begin");
      await apply.query("select pg_advisory_xact_lock(hashtext('lobbystack.billing_catalog'))");
      await rollbackTest(async (tx) => {
        await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Promo freeze lock test", timezone: "UTC", businessType: "test" });
        const [event] = await tx.insert(providerEvents).values({ provider: "polar", providerEventId: `evt-${randomUUID()}`, eventType: "subscription.active", businessId, payload: { billingKey: `business:${businessId}`, plan: "pro", planCode: `promo-${randomUUID()}`, billingInterval: "monthly", subscriptionId: "sub_1", subscriptionState: "active" } }).returning({ id: providerEvents.id });
        await tx.execute(sql`set local role lobbystack_worker`);
        // Waiting for the lock fails with lock_not_available instead of hanging the test.
        await tx.execute(sql`set local lock_timeout = '250ms'`);
        try {
          await reconcileBillingProviderEvent({ db: tx as unknown as Database }, { businessId, providerEventId: event!.id });
        } catch (error) {
          blocked = error;
        }
      });
    } finally {
      await apply.query("rollback");
      apply.release();
    }
    const lockError = blocked as { code?: string; cause?: { code?: string } } | undefined;
    // 55P03 is lock_not_available.
    expect(lockError?.cause?.code ?? lockError?.code).toBe("55P03");
  });

  it("lets one change at a time hold a business's Polar subscription, and a dead run's claim run out", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Subscription claim test", timezone: "UTC", businessType: "test" });
      await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "pro", subscriptionState: "active", subscriptionId: "sub_1" });
      await tx.execute(sql`set local role lobbystack_worker`);
      const db = tx as unknown as Database;
      const first = await claimBillingSubscription({ db }, { businessId });
      if (!("claimId" in first)) throw new Error("The first claim waited.");
      const waiting = await claimBillingSubscription({ db }, { businessId });
      if (!("retryAt" in waiting)) throw new Error("A second claim went through.");
      expect(waiting.retryAt.getTime()).toBeLessThanOrEqual(Date.now() + 15_000);
      // Handing back a claim the run no longer holds leaves the other run's.
      await releaseBillingSubscription({ db }, { businessId, claimId: randomUUID() });
      expect(await claimBillingSubscription({ db }, { businessId })).toHaveProperty("retryAt");
      await releaseBillingSubscription({ db }, { businessId, claimId: first.claimId });
      expect(await claimBillingSubscription({ db }, { businessId })).toHaveProperty("claimId");
      // A claim whose worker died runs out.
      await tx.execute(sql`reset role`);
      await tx.execute(sql`update public.billing_accounts set subscription_claimed_until = now() - interval '1 second' where business_id = ${businessId}::uuid`);
      await tx.execute(sql`set local role lobbystack_worker`);
      expect(await claimBillingSubscription({ db }, { businessId })).toHaveProperty("claimId");
    });
  });

  it("takes the usage lock before a status read writes the month row", async () => {
    // Browser calls read the usage status and then reserve; phone calls take
    // the usage lock first and write the month row last. A status read that
    // wrote the row before taking the lock deadlocked against a phone call.
    const businessId = randomUUID();
    let blocked: unknown;
    await rollbackTest(async (tx) => {
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Usage lock test", timezone: "UTC", businessType: "test" });
      await tx.execute(sql`set local role lobbystack_worker`);
      const status = await getBillingUsageStatus({ db: tx as unknown as Database }, { businessId });
      try {
        await client!.db.transaction(async (other) => {
          await other.execute(sql`set local lock_timeout = '250ms'`);
          await other.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`billing-usage:${businessId}:${status.periodKey}`}, 0))`);
        });
      } catch (error) {
        blocked = error;
      }
    });
    const lockError = blocked as { code?: string; cause?: { code?: string } } | undefined;
    // 55P03 is lock_not_available.
    expect(lockError?.cause?.code ?? lockError?.code).toBe("55P03");
  });

  it("checks the website chat and call allowances without writing the month's usage", async () => {
    // The widget asks on every open whether to offer the chat and a call. Each
    // chat and call still reserves under the usage lock before it starts.
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      const periodKey = periodKeyFor();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Allowance read test", timezone: "UTC", businessType: "test" });
      // The free plan's 30 minutes and 5 website chats are used up.
      await tx.insert(billingUsageEvents).values([
        { businessId, periodKey, sourceKey: `voice:${randomUUID()}`, usageKind: "voice_seconds", quantity: 1_800, planAtRecordTime: "free_cloud", syncStatus: "skipped" },
        ...Array.from({ length: 5 }, () => ({ businessId, periodKey, sourceKey: `chat:${randomUUID()}`, usageKind: "chat_ai_tokens", quantity: 1, planAtRecordTime: "free_cloud", syncStatus: "skipped" })),
      ]);
      await tx.execute(sql`set local role lobbystack_worker`);
      const db = tx as unknown as Database;
      expect(await getWidgetChatAllowance({ db }, { businessId })).toEqual({ allowed: false, errorCode: "chat_ai_limit_reached", plan: "free_cloud" });
      expect(await getWebVoiceBillingAllowance({ db }, { businessId })).toEqual({ allowed: false, errorCode: "voice_limit_reached", maxDurationMs: 0, plan: "free_cloud" });
      await tx.execute(sql`reset role`);
      expect(await tx.select({ periodKey: billingUsageMonths.periodKey }).from(billingUsageMonths).where(eq(billingUsageMonths.businessId, businessId))).toEqual([]);
    });
  });

  it("checks the website chat and call allowances while a call holds the usage lock", async () => {
    // Opening the chat doesn't wait for a call that is reserving its minutes.
    const businessId = randomUUID();
    const call = await client!.pool.connect();
    try {
      await call.query("begin");
      await call.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`billing-usage:${businessId}:${periodKeyFor()}`]);
      await rollbackTest(async (tx) => {
        await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Allowance lock test", timezone: "UTC", businessType: "test" });
        await tx.execute(sql`set local role lobbystack_worker`);
        // Waiting for the lock fails with lock_not_available instead of hanging the test.
        await tx.execute(sql`set local lock_timeout = '250ms'`);
        const db = tx as unknown as Database;
        expect(await getWidgetChatAllowance({ db }, { businessId })).toEqual({ allowed: true, errorCode: null, plan: "free_cloud" });
        expect(await getWebVoiceBillingAllowance({ db }, { businessId })).toMatchObject({ allowed: true, errorCode: null, plan: "free_cloud" });
      });
    } finally {
      await call.query("rollback");
      call.release();
    }
  });

  it("syncs an alert SMS to Polar once Twilio settles its segments, even when they match the estimate", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Alert SMS sync test", timezone: "UTC", businessType: "test" });
      await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "starter", subscriptionState: "active" });
      const syncs = async () => {
        await tx.execute(sql`reset role`);
        const rows = await tx.select({ dedupeKey: outboxMessages.dedupeKey }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "billing.syncUsage")));
        await tx.execute(sql`set local role lobbystack_worker`);
        return rows.map((row) => row.dedupeKey);
      };
      await tx.execute(sql`set local role lobbystack_worker`);
      const db = tx as unknown as Database;
      const sourceKey = `alert_sms:notification:${randomUUID()}`;
      const reservation = await reserveAlertSmsUsage({ db }, { businessId, sourceKey, estimatedSegments: 1 });
      // Sent, but the segments aren't known yet: nothing goes to Polar.
      await enqueueBillingUsageSync({ db }, { businessId, usageEventId: reservation.usageEventId! });
      expect(await syncs()).toEqual([]);
      // Twilio's delivery report says 1 segment, as estimated.
      const settled = await correctAlertSmsUsage({ db }, { businessId, sourceKey, segments: 1 });
      await enqueueBillingUsageSync({ db }, { businessId, usageEventId: settled });
      expect(await syncs()).toEqual([`billing-usage:${settled}:sync:1`]);
    });
  });

  it("sends a usage correction after Polar took the first event as a new event for the difference", async () => {
    await rollbackTest(async (tx) => {
      // The built-in plans: Starter includes 50 texts, then bills each segment.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('lobbystack.billing_catalog'))`);
      for (const table of ["billing_codes", "billing_prices", "billing_plans", "billing_runs"]) await tx.execute(sql.raw(`delete from public.${table}`));
      const businessId = randomUUID();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Usage correction sync test", timezone: "UTC", businessType: "test" });
      await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: "starter", subscriptionState: "active" });
      await tx.insert(billingUsageEvents).values({ businessId, periodKey: periodKeyFor(), sourceKey: `alert_sms:${randomUUID()}`, usageKind: "alert_sms_segments", quantity: 50, billableQuantity: 0, planAtRecordTime: "starter", isFinal: true, syncStatus: "synced" });
      const db = tx as unknown as Database;
      const sourceKey = `alert_sms:notification:${randomUUID()}`;
      const read = async <T>(query: () => Promise<T>) => {
        await tx.execute(sql`reset role`);
        const result = await query();
        await tx.execute(sql`set local role lobbystack_worker`);
        return result;
      };
      await tx.execute(sql`set local role lobbystack_worker`);
      const usageEventId = await correctAlertSmsUsage({ db }, { businessId, sourceKey, segments: 1 });
      const usage = { businessId, usageEventId };
      const row = () => read(async () => (await tx.select({ status: billingUsageEvents.syncStatus, billable: billingUsageEvents.billableQuantity, synced: billingUsageEvents.syncedQuantity, seq: billingUsageEvents.syncSeq, sending: billingUsageEvents.sendingQuantity }).from(billingUsageEvents).where(eq(billingUsageEvents.id, usageEventId)))[0]);
      const syncs = () => read(async () => (await tx.select({ dedupeKey: outboxMessages.dedupeKey }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.topic, "billing.syncUsage")))).map((message) => message.dedupeKey));
      const correct = (segments: number) => correctAlertSmsUsage({ db }, { businessId, sourceKey, segments });

      // The first event carries the billable quantity, under the row's source key.
      expect(await claimBillingUsageSync({ db }, usage)).toMatchObject({ externalId: sourceKey, quantity: 1, seq: 0 });
      expect(await confirmBillingUsageSync({ db }, { ...usage, seq: 0 })).toBe(true);
      expect(await row()).toEqual({ status: "synced", billable: 1, synced: 1, seq: 1, sending: null });

      // Twilio settles on 3 segments: the 2 more go under the next number, and a run that never
      // confirmed its event sends the same one again.
      await correct(3);
      await enqueueBillingUsageSync({ db }, usage);
      expect(await syncs()).toContain(`billing-usage:${usageEventId}:sync:3:1`);
      expect(await claimBillingUsageSync({ db }, usage)).toMatchObject({ externalId: `${sourceKey}:1`, quantity: 2, seq: 1 });
      expect(await claimBillingUsageSync({ db }, usage)).toMatchObject({ externalId: `${sourceKey}:1`, quantity: 2, seq: 1 });
      expect(await confirmBillingUsageSync({ db }, { ...usage, seq: 1 })).toBe(true);
      expect(await confirmBillingUsageSync({ db }, { ...usage, seq: 1 })).toBe(false);
      expect(await row()).toEqual({ status: "synced", billable: 3, synced: 3, seq: 2, sending: null });

      // The same count again leaves the row as Polar has it.
      await correct(3);
      expect(await row()).toMatchObject({ status: "synced", synced: 3, seq: 2 });

      // A correction while an event is on its way: confirming it queues the rest.
      await correct(2);
      expect(await claimBillingUsageSync({ db }, usage)).toMatchObject({ externalId: `${sourceKey}:2`, quantity: -1, seq: 2 });
      await correct(4);
      expect(await confirmBillingUsageSync({ db }, { ...usage, seq: 2 })).toBe(true);
      expect(await row()).toEqual({ status: "pending", billable: 4, synced: 2, seq: 3, sending: null });
      expect(await syncs()).toContain(`billing-usage:${usageEventId}:sync:4:3`);
      expect(await claimBillingUsageSync({ db }, usage)).toMatchObject({ externalId: `${sourceKey}:3`, quantity: 2, seq: 3 });
      expect(await confirmBillingUsageSync({ db }, { ...usage, seq: 3 })).toBe(true);
      expect(await row()).toMatchObject({ status: "synced", synced: 4, seq: 4 });

      // A correction undone before its event went out sends nothing.
      await correct(5);
      await correct(4);
      expect(await claimBillingUsageSync({ db }, usage)).toBeNull();
      expect(await row()).toMatchObject({ status: "synced", synced: 4, seq: 4, sending: null });
    });
  });

  it("prices a usage row once, at its first claim, and lets a Stripe event go out again only within 20 hours of its send", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Usage price test", timezone: "UTC", businessType: "test" });
      await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, source: "stripe", customerId: "cus_1", plan: "pro", subscriptionState: "active" });
      const [usage] = await tx.insert(billingUsageEvents).values({ businessId, periodKey: periodKeyFor(), sourceKey: `voice:${randomUUID()}`, usageKind: "voice_seconds", quantity: 90, billableQuantity: 90, planAtRecordTime: "pro", isFinal: true, syncStatus: "pending" }).returning({ id: billingUsageEvents.id });
      const db = tx as unknown as Database;
      const input = { businessId, usageEventId: usage!.id };
      const row = async () => (await tx.select({ rate: billingUsageEvents.rateCents, sentAt: billingUsageEvents.syncSentAt }).from(billingUsageEvents).where(eq(billingUsageEvents.id, usage!.id)))[0];
      const sentAt = new Date("2026-11-08T08:00:00.000Z");
      // The first claim fixes the rate from the plan the row counted under, and when the event went out.
      const first = await claimBillingUsageSync({ db }, { ...input, resendWithinMs: 20 * 60 * 60_000, now: sentAt });
      expect(first).toMatchObject({ quantity: 90, seq: 0, sentAt, expired: false });
      expect(first!.rateCents).toEqual(expect.any(Number));
      expect(await row()).toEqual({ rate: first!.rateCents, sentAt });
      // Unconfirmed, it goes out again as it was until 20 hours on, then counts as sent instead.
      expect(await claimBillingUsageSync({ db }, { ...input, resendWithinMs: 20 * 60 * 60_000, now: new Date(sentAt.getTime() + 19 * 60 * 60_000) })).toMatchObject({ seq: 0, sentAt, expired: false });
      expect(await claimBillingUsageSync({ db }, { ...input, resendWithinMs: 20 * 60 * 60_000, now: new Date(sentAt.getTime() + 21 * 60 * 60_000) })).toMatchObject({ seq: 0, sentAt, expired: true });
      // Polar keeps an identifier for good, so without the window it always goes out again.
      expect(await claimBillingUsageSync({ db }, { ...input, now: new Date(sentAt.getTime() + 21 * 60 * 60_000) })).toMatchObject({ expired: false });
      // A correction keeps the row's first rate, whatever the plan's rate is by then.
      await confirmBillingUsageSync({ db }, { ...input, seq: 0 });
      await tx.update(billingUsageEvents).set({ rateCents: 7, billableQuantity: 120, syncStatus: "pending" }).where(eq(billingUsageEvents.id, usage!.id));
      expect(await claimBillingUsageSync({ db }, { ...input, now: new Date(sentAt.getTime() + 25 * 60 * 60_000) })).toMatchObject({ quantity: 30, seq: 1, rateCents: 7, expired: false });
      expect(await row()).toEqual({ rate: 7, sentAt: new Date(sentAt.getTime() + 25 * 60 * 60_000) });
    });
  });

  it("totals what a Stripe business confirmed sending, waiting while an event is in flight or was just sent or checked", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      const db = tx as unknown as Database;
      const now = new Date("2026-11-08T12:00:00.000Z");
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Usage totals test", timezone: "UTC", businessType: "test" });
      expect(await loadUsageTotalsWork({ db }, { businessId, now })).toEqual({ wait: "nothing" });
      await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, source: "stripe", customerId: "cus_1", plan: "pro", subscriptionState: "active" });
      const usage = (fields: Partial<typeof billingUsageEvents.$inferInsert>) => tx.insert(billingUsageEvents).values({ businessId, periodKey: "2026-11", sourceKey: `row:${randomUUID()}`, usageKind: "voice_seconds", quantity: 0, isFinal: true, syncStatus: "synced", createdAt: new Date("2026-11-02T00:00:00.000Z"), syncSentAt: new Date("2026-11-02T00:00:00.000Z"), ...fields }).returning({ id: billingUsageEvents.id });
      await usage({ quantity: 90, syncedQuantity: 90, rateCents: 20, createdAt: new Date("2026-10-30T00:00:00.000Z") });
      await usage({ usageKind: "alert_sms_segments", quantity: 3, syncedQuantity: 3, rateCents: 2 });
      await usage({ usageKind: "outbound_call_attempts", quantity: 1, syncedQuantity: 1, rateCents: 25 });
      // Unpriced rows, as on Polar, aren't Stripe's to hold.
      await usage({ quantity: 60, syncedQuantity: 60 });
      expect(await loadUsageTotalsWork({ db }, { businessId, now })).toEqual({ customerId: "cus_1", since: new Date("2026-10-30T00:00:00.000Z"), confirmed: { voice: 30, alert_sms: 6, transfer: 25 }, periodKey: "2026-11", fixSeq: 0, openSince: new Date("2026-11-01T00:00:00.000Z"), currency: expect.toBeOneOf([expect.any(String), null]) });
      // Overage on the plan subscription is invoiced at its renewal: the open period starts there.
      await tx.update(billingAccounts).set({ currentPeriodStart: new Date("2026-11-05T09:00:00.000Z") }).where(eq(billingAccounts.businessId, businessId));
      expect(await loadUsageTotalsWork({ db }, { businessId, now, overageOnPlan: true })).toMatchObject({ openSince: new Date("2026-11-05T09:00:00.000Z") });
      expect(await loadUsageTotalsWork({ db }, { businessId, now })).toMatchObject({ openSince: new Date("2026-11-01T00:00:00.000Z") });

      // The check keeps what it saw on the open month, and waits an hour before the next.
      await recordUsageTotalsCheck({ db }, { businessId, periodKey: "2026-11", providerOverageCents: 61.25, fixSeq: 2, checkedAt: new Date("2026-11-08T11:30:00.000Z") });
      expect((await tx.select({ cents: billingUsageMonths.providerOverageCents, checkedAt: billingUsageMonths.providerCheckedAt, fixSeq: billingUsageMonths.fixSeq }).from(billingUsageMonths).where(and(eq(billingUsageMonths.businessId, businessId), eq(billingUsageMonths.periodKey, "2026-11"))))[0]).toEqual({ cents: "61.2500", checkedAt: new Date("2026-11-08T11:30:00.000Z"), fixSeq: 2 });
      expect(await loadUsageTotalsWork({ db }, { businessId, now })).toEqual({ wait: "recent" });
      expect(await loadUsageTotalsWork({ db }, { businessId, now: new Date("2026-11-08T13:00:00.000Z") })).toMatchObject({ fixSeq: 2 });
      // An event sent within the hour, or one claimed and not confirmed, makes it wait.
      await usage({ quantity: 30, syncedQuantity: 30, rateCents: 20, syncSentAt: new Date("2026-11-08T12:40:00.000Z") });
      expect(await loadUsageTotalsWork({ db }, { businessId, now: new Date("2026-11-08T13:00:00.000Z") })).toEqual({ wait: "recent" });
      await usage({ quantity: 30, sendingQuantity: 30, rateCents: 20, syncStatus: "pending" });
      expect(await loadUsageTotalsWork({ db }, { businessId, now: new Date("2026-11-08T15:00:00.000Z") })).toEqual({ wait: "in_flight" });
    });
  });

  it("counts only the operator's own test call, not a customer reaching the website widget", async () => {
    // A visitor calling the business through the embedded widget is web_voice
    // with media and an end, exactly like the operator's test call. Counting it
    // tells someone they have heard their agent when they have not, and fires
    // the activation event the moment they open the dashboard.
    const businessId = randomUUID();
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Widget call test", timezone: "UTC", businessType: "test" });
    try {
      const mediaStartedAt = new Date(Date.now() - 120_000);
      const endedAt = new Date(Date.now() - 60_000);
      await client!.db.insert(calls).values([
        { businessId, provider: "openai", providerCallId: randomUUID(), transport: "web_voice", status: "completed", widgetId: "widget_public_site", startedAt: mediaStartedAt, mediaStartedAt, endedAt },
        { businessId, provider: "openai", providerCallId: randomUUID(), transport: "web_voice", status: "completed", widgetId: DASHBOARD_TEST_CALL_WIDGET_ID, startedAt: mediaStartedAt, mediaStartedAt, endedAt },
      ]);

      const heard = await client!.db.select({ count: sql<number>`count(*)::int` }).from(calls).where(and(
        eq(calls.businessId, businessId),
        eq(calls.transport, "web_voice"),
        eq(calls.widgetId, DASHBOARD_TEST_CALL_WIDGET_ID),
        isNull(calls.prospectDemoId),
        isNotNull(calls.mediaStartedAt),
        isNotNull(calls.endedAt),
      ));
      expect(heard[0]?.count).toBe(1);

      // Without the widget filter both rows qualify, which is the bug.
      const unfiltered = await client!.db.select({ count: sql<number>`count(*)::int` }).from(calls).where(and(
        eq(calls.businessId, businessId),
        eq(calls.transport, "web_voice"),
        isNull(calls.prospectDemoId),
        isNotNull(calls.mediaStartedAt),
        isNotNull(calls.endedAt),
      ));
      expect(unfiltered[0]?.count).toBe(2);
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("reads the crawl for the business's own site, even when another crawl is newer", async () => {
    // Submit A, then B, then A again: A reuses its first import, so B stays the
    // newest row. Reading by creation time alone reports the wrong site.
    const businessId = randomUUID();
    await client!.db.insert(businesses).values({ id: businessId, slug: businessId, name: "Resubmitted website", timezone: "UTC", businessType: "test", websiteUrl: "https://a.example" });
    try {
      const older = new Date(Date.now() - 60_000);
      await client!.db.insert(websiteIngestionJobs).values([
        { businessId, websiteUrl: "https://a.example", provider: "firecrawl", status: "completed", importedCount: 10, pageLimit: 10, createdAt: older },
        { businessId, websiteUrl: "https://b.example", provider: "firecrawl", status: "failed", importedCount: 0, pageLimit: 10 },
      ]);
      const current = await client!.db.transaction(async (tx) => await currentWebsiteIngestion(tx, businessId));
      expect(current?.websiteUrl).toBe("https://a.example");

      // A business that names no site falls back to the newest crawl.
      await client!.db.update(businesses).set({ websiteUrl: null }).where(eq(businesses.id, businessId));
      const fallback = await client!.db.transaction(async (tx) => await currentWebsiteIngestion(tx, businessId));
      expect(fallback?.websiteUrl).toBe("https://b.example");
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("keeps a failed expired-upload deletion claimed and retryable without resurrection", async () => {
    const businessId = randomUUID();
    const objectId = randomUUID();
    const objectKey = `${businessId}/expired-upload`;
    await client!.db.transaction(async (tx) => {
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Storage sweep test", timezone: "UTC", businessType: "test" });
      await tx.insert(storageObjects).values({ id: objectId, businessId, objectKey, purpose: "attachment", fileName: "expired.txt", contentType: "text/plain", contentLength: 3, status: "pending", expiresAt: new Date(Date.now() - 60_000) });
    });
    const present = new Set([objectKey]);
    const deleted: string[] = [];
    const provider = {
      createUpload: async () => ({ url: "https://example.invalid" }),
      headObject: async ({ key }: { key: string }) => (present.has(key) ? { length: 3, contentType: "text/plain" } : null),
      deleteObject: async ({ key }: { key: string }) => { deleted.push(key); },
      createDownloadUrl: async () => "https://example.invalid",
    };
    try {
      await expect(deleteExpiredObjectsForBusiness({ db: client!.db }, { businessId }, provider)).rejects.toThrow("still present after deletion");
      const [claimed] = await client!.db.select({ status: storageObjects.status }).from(storageObjects).where(eq(storageObjects.id, objectId));
      expect(claimed!.status).toBe(EXPIRED_UPLOAD_STATUS);
      // finalizeUpload promotes only `pending`, so nothing can resurrect the claim.
      const promoted = await client!.db.update(storageObjects).set({ status: "ready" }).where(and(eq(storageObjects.id, objectId), eq(storageObjects.status, "pending"))).returning({ id: storageObjects.id });
      expect(promoted).toHaveLength(0);

      present.delete(objectKey);
      await expect(deleteExpiredObjectsForBusiness({ db: client!.db }, { businessId }, provider)).resolves.toBe(1);
      expect(await client!.db.select({ id: storageObjects.id }).from(storageObjects).where(eq(storageObjects.id, objectId))).toHaveLength(0);
      expect(deleted).toEqual([objectKey, objectKey]);
    } finally {
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("hands recording copies no call points at to the expired-upload sweep (0088)", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      const callId = randomUUID();
      const createdAt = new Date(Date.now() - 3 * 24 * 60 * 60_000);
      const [linked, replaced, abandoned] = [randomUUID(), randomUUID(), randomUUID()];
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Orphaned recording test", timezone: "UTC", businessType: "test" });
      await tx.insert(storageObjects).values([linked, replaced, abandoned].map((id) => ({ id, businessId, objectKey: `${businessId}/recording/${callId}/${id}.wav`, purpose: "recording", fileName: `${callId}.wav`, contentType: "audio/wav", contentLength: 1, status: id === abandoned ? "pending" : "ready", createdAt })));
      await tx.insert(calls).values({ id: callId, businessId, providerCallId: `rtc_${callId}`, transport: "phone", status: "completed", startedAt: createdAt, recordingObjectId: linked });

      await tx.execute(sql.raw(readFileSync(new URL("../../../db/migrations/0088_orphaned_recording_expiry.sql", import.meta.url), "utf8")));

      const rows = await tx.select({ id: storageObjects.id, status: storageObjects.status, expiresAt: storageObjects.expiresAt }).from(storageObjects).where(eq(storageObjects.businessId, businessId));
      const byId = new Map(rows.map((row) => [row.id, row]));
      expect(byId.get(linked)).toMatchObject({ status: "ready", expiresAt: null });
      for (const orphan of [replaced, abandoned]) {
        expect(byId.get(orphan)).toMatchObject({ status: "pending", expiresAt: new Date(createdAt.getTime() + 24 * 60 * 60_000) });
      }
    });
  });

  it("skips expired rows another sweep already locked", async () => {
    const businessId = randomUUID();
    const keys = [`${businessId}/expired-a`, `${businessId}/expired-b`];
    await client!.db.transaction(async (tx) => {
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Storage lock test", timezone: "UTC", businessType: "test" });
      await tx.insert(storageObjects).values(keys.map((objectKey, index) => ({ id: randomUUID(), businessId, objectKey, purpose: "attachment", fileName: `expired-${index}.txt`, contentType: "text/plain", contentLength: 1, status: "pending", expiresAt: new Date(Date.now() - 60_000) })));
    });
    const blocker = await client!.pool.connect();
    const deleted: string[] = [];
    const provider = {
      createUpload: async () => ({ url: "https://example.invalid" }),
      headObject: async () => null,
      deleteObject: async ({ key }: { key: string }) => { deleted.push(key); },
      createDownloadUrl: async () => "https://example.invalid",
    };
    try {
      await blocker.query("begin");
      await blocker.query("select id from storage_objects where business_id = $1 for update", [businessId]);
      // A concurrent sweep must skip the locked rows rather than block on them.
      const sweep = deleteExpiredObjectsForBusiness({ db: client!.db }, { businessId }, provider);
      sweep.catch(() => undefined);
      const result = await Promise.race([
        sweep,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("sweep blocked instead of skipping locked rows")), 3_000)),
      ]);
      expect(result).toBe(0);
      expect(deleted).toHaveLength(0);

      await blocker.query("rollback");
      await expect(deleteExpiredObjectsForBusiness({ db: client!.db }, { businessId }, provider)).resolves.toBe(2);
      expect(deleted.sort()).toEqual([...keys].sort());
    } finally {
      await blocker.query("rollback").catch(() => undefined);
      blocker.release();
      await client!.db.delete(businesses).where(eq(businesses.id, businessId));
    }
  });

  it("retains a reconciled reservation when the provider binding changed after validation", async () => {
    await rollbackTest(async (tx) => {
      const businessId = randomUUID();
      const conversationId = randomUUID();
      const callId = randomUUID();
      await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Voice bind fence test", timezone: "UTC", businessType: "test", telemetryEnabled: false });
      await tx.insert(conversations).values({ id: conversationId, businessId, channel: "web_voice" });
      await tx.insert(calls).values({ id: callId, businessId, conversationId, providerCallId: `webcall_${callId}`, transport: "web_voice", provider: "openai_realtime", status: "started", startedAt: new Date(Date.now() - 60 * 60_000), webCallMaxDurationMs: 300_000 });
      await tx.execute(sql`set local role lobbystack_worker`);
      const db = tx as unknown as Database;
      // A late bind replaces the placeholder with the real provider call ID. It must run
      // under the worker RLS context, otherwise FORCE RLS filters the write to zero rows.
      await withBusinessTransaction(db, { businessId, actorType: "worker" }, async (workerTx) => {
        await workerTx.update(calls).set({ providerCallId: "rtc_late_bind" }).where(eq(calls.id, callId));
      });
      // Validated against the placeholder, completion must not release the reservation.
      expect(await completeCall({ db }, { businessId, callId, status: "failed", endedAt: new Date().toISOString(), disposition: "reconciled_unconsumed_attested", providerDurationSeconds: 0, mediaDurationSeconds: 0, expectedProviderCallId: `webcall_${callId}` })).toBe(false);
      const [stillOpen] = await tx.select({ endedAt: calls.endedAt }).from(calls).where(eq(calls.id, callId));
      expect(stillOpen!.endedAt).toBeNull();
      // The current binding finalizes.
      expect(await completeCall({ db }, { businessId, callId, status: "failed", endedAt: new Date().toISOString(), disposition: "reconciled_unconsumed_attested", providerDurationSeconds: 0, mediaDurationSeconds: 0, expectedProviderCallId: "rtc_late_bind" })).toBe(true);
    });
  });
});
