import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { auditLogs, contacts, infoPackages, infoPackageSettings, webhookEndpoints, webhookEvents, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { apiInfoPackageDetailSchema, apiInfoPackageEmailSchema, apiInfoPackageSchema, apiWebhookEventSchemas, type WebhookEventType } from "@lobbystack/shared";

import { activePackage, infoPackageTestClient, owner, phoneCall, rollbackTest as rollback, seedBusiness, worker, type Seeded } from "../infoPackages/fixtures.testing";
import { createInfoPackageInTransaction, getInfoPackageInTransaction, setInfoPackageStatusInTransaction, updateInfoPackageInTransaction } from "../infoPackages/library";
import { finishInfoPackageSend } from "../infoPackages/send";
import { requestInfoPackageSendInTransaction } from "../infoPackages/sending";
import { PublicApiError } from "./errors";
import type { ApiKeyCaller } from "./operations";
import { getInfoPackageEmailForApi, getInfoPackageForApi, listInfoPackageEmailsForApi, listInfoPackagesForApi, readInfoPackageEmailsApiFilter, sendInfoPackageForApi } from "./packages";
import { encryptWebhookSecret, generateWebhookSecret } from "./webhookTransport";

// Info packages through the v1 API (docs/features/info-packages.md#the-api),
// on PostgreSQL as the API reads: the worker's role, with only the caller to
// say whose business it is.

const client = infoPackageTestClient();
afterAll(async () => { await client?.pool.end(); });
const rollbackTest = (run: (tx: DatabaseTransaction) => Promise<void>) => rollback(client!, run);

const keyOf = (seeded: Seeded): ApiKeyCaller => ({ businessId: seeded.businessId, apiKeyId: randomUUID() });

/** Runs an API call the way a request does. */
async function api<T>(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<T>): Promise<T> {
  return await worker(tx, run);
}

/** The v1 error an API call ends in, with the rest of the transaction intact. */
async function refused(tx: DatabaseTransaction, run: (context: { db: Database }) => Promise<unknown>): Promise<{ status: number; code: string; message: string; details: unknown }> {
  const error = await api(tx, (context) => tx.transaction(async (inner) => { await run({ ...context, db: inner as unknown as Database }); }).then(() => null, (thrown: unknown) => thrown));
  if (!(error instanceof PublicApiError)) throw new Error(`Expected a v1 error, got ${String(error)}`);
  return { status: error.status, code: error.code, message: error.message, details: error.details };
}

async function subscribe(tx: DatabaseTransaction, seeded: Seeded, events: readonly WebhookEventType[]): Promise<void> {
  await tx.insert(webhookEndpoints).values({ businessId: seeded.businessId, url: `https://hooks.example.com/${randomUUID()}`, events: [...events], status: "enabled", encryptedSecret: encryptWebhookSecret(generateWebhookSecret()) });
}

const events = async (tx: DatabaseTransaction, seeded: Seeded) => await tx.select({ type: webhookEvents.type, payload: webhookEvents.payload }).from(webhookEvents).where(eq(webhookEvents.businessId, seeded.businessId));

describe.skipIf(!client)("info packages in the v1 API", () => {
  it("lists a business's packages, and reads one with its email in each language, its files and links and what it lacks", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple, "Move-in package");
      const current = await owner(tx, maple, (actor) => getInfoPackageInTransaction(tx, { businessId: actor.businessId, packageId: movein }));
      const found = await owner(tx, maple, (actor) => updateInfoPackageInTransaction(tx, { ...actor, packageId: movein, patch: { revision: current!.revision, emailTranslations: { fr: { subject: "Votre trousse", body: "Bonjour {{first_name}}" } } } }));
      expect(found.emailTranslations).toEqual({ fr: { subject: "Votre trousse", body: "Bonjour {{first_name}}" } });
      const draft = await owner(tx, maple, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Parking" } }));
      // Both were made in this one transaction, at the same time: the draft goes a minute later, so newest first has one order.
      await tx.update(infoPackages).set({ createdAt: new Date(Date.now() + 60_000) }).where(eq(infoPackages.id, draft.id));
      const caller = keyOf(maple);

      const listed = await api(tx, (context) => listInfoPackagesForApi(context, caller));
      expect(listed.map((row) => row.name)).toEqual(["Parking", "Move-in package"]);
      for (const row of listed) expect(apiInfoPackageSchema.parse(row)).toEqual(row);
      expect(listed[1]).toMatchObject({ id: movein, status: "active", audience: "all", receptionist_ids: [], item_count: 2, emails_this_month: 0, archived_at: null });

      const detail = await api(tx, (context) => getInfoPackageForApi(context, caller, movein.toUpperCase()));
      expect(apiInfoPackageDetailSchema.parse(detail)).toEqual(detail);
      expect(detail).toMatchObject({
        email_subject: "Your {{package_name}} from {{business_name}}",
        email_translations: [{ language: "fr", subject: "Votre trousse", body: "Bonjour {{first_name}}" }],
        link_days: 30,
        attach_files: false,
        chat_link: true,
        ever_sent: false,
        issues: [],
        items: [
          { position: 0, name: "Bylaws", kind: "file", url: null, file: { name: "bylaws.pdf", content_type: "application/pdf", size_bytes: 1000 } },
          { position: 1, name: "Elevator booking", kind: "link", url: "https://maple.example/elevator", file: null },
        ],
      });
      expect((await api(tx, (context) => getInfoPackageForApi(context, caller, draft.id))).issues).toEqual(["no_subject", "no_items"]);

      // Another business's package, and the archived list.
      const cedar = await seedBusiness(tx, "pro", "Cedar Strata");
      expect(await refused(tx, (context) => getInfoPackageForApi(context, keyOf(cedar), movein))).toMatchObject({ status: 404, code: "not_found" });
      expect(await api(tx, (context) => listInfoPackagesForApi(context, keyOf(cedar)))).toEqual([]);
      await owner(tx, maple, (actor) => setInfoPackageStatusInTransaction(tx, { ...actor, packageId: draft.id, action: "archive" }));
      expect((await api(tx, (context) => listInfoPackagesForApi(context, caller, { archived: true }))).map((row) => row.id)).toEqual([draft.id]);
    });
  });

  it("sends a package as the team does, with its own record, and lists and reads the email", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple, "Move-in package");
      const call = await phoneCall(tx, maple);
      const caller = keyOf(maple);

      const sent = await api(tx, (context) => sendInfoPackageForApi(context, caller, movein, { email: "Sam.Lee@Example.com", first_name: "Sam", call_id: call.callId! }));
      expect(apiInfoPackageEmailSchema.parse(sent)).toEqual(sent);
      expect(sent).toMatchObject({ package_id: movein, package_name: "Move-in package", email: "Sam.Lee@Example.com", first_name: "Sam", status: "queued", channel: "dashboard", request: "team", language: "en", call_id: call.callId, conversation_id: call.conversationId, contact_id: call.contactId, receptionist_id: maple.mainId, downloads: 0, link: "on", sent_at: null });
      const [record] = await tx.select({ actorUserId: auditLogs.actorUserId, payload: auditLogs.payload }).from(auditLogs).where(and(eq(auditLogs.businessId, maple.businessId), eq(auditLogs.eventType, "api.info_package.sent")));
      expect(record).toEqual({ actorUserId: null, payload: { actor: "api_key", apiKeyId: caller.apiKeyId, deliveryId: sent.id } });

      // The team may send the same package to the same address again the same day, as from the dashboard.
      const again = await api(tx, (context) => sendInfoPackageForApi(context, caller, movein, { email: "sam.lee@example.com" }));
      expect(again).toMatchObject({ first_name: null, call_id: null, contact_id: null });

      const page = await api(tx, (context) => listInfoPackageEmailsForApi(context, caller, { limit: 1 }));
      expect(page).toMatchObject({ data: [{ id: again.id }], has_more: true });
      const rest = await api(tx, (context) => listInfoPackageEmailsForApi(context, caller, { limit: 1, cursor: page.next_cursor! }));
      expect(rest).toEqual({ data: [sent], next_cursor: null, has_more: false });
      expect((await api(tx, (context) => listInfoPackageEmailsForApi(context, caller, { filter: readInfoPackageEmailsApiFilter(new URLSearchParams({ call_id: call.callId!.toUpperCase() })) }))).data.map((row) => row.id)).toEqual([sent.id]);
      expect((await api(tx, (context) => listInfoPackageEmailsForApi(context, caller, { filter: { status: "requested" } }))).data).toEqual([]);
      expect(await refused(tx, (context) => listInfoPackageEmailsForApi(context, caller, { cursor: "nonsense" }))).toMatchObject({ status: 400, code: "invalid_request", message: "cursor is invalid. Pass the next_cursor value from the previous page." });
      expect(() => readInfoPackageEmailsApiFilter(new URLSearchParams({ status: "opened" }))).toThrow(/status must be one of: requested, queued, sent/);
      expect(() => readInfoPackageEmailsApiFilter(new URLSearchParams({ package_id: "not-an-id" }))).toThrow("package_id must be a UUID.");

      expect(await api(tx, (context) => getInfoPackageEmailForApi(context, caller, sent.id))).toEqual(sent);
      const cedar = keyOf(await seedBusiness(tx, "pro", "Cedar Strata"));
      expect(await refused(tx, (context) => getInfoPackageEmailForApi(context, cedar, sent.id))).toMatchObject({ status: 404, code: "not_found", message: "Package email not found." });
    });
  });

  it("says why a send is refused, with the reason in the details", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple, "Move-in package");
      const draft = await owner(tx, maple, (actor) => createInfoPackageInTransaction(tx, { ...actor, package: { name: "Parking" } }));
      const caller = keyOf(maple);
      const send = (packageId: string, body: Parameters<typeof sendInfoPackageForApi>[3]) => refused(tx, (context) => sendInfoPackageForApi(context, caller, packageId, body));

      expect(await send(randomUUID(), { email: "sam@example.com" })).toMatchObject({ status: 404, code: "not_found", message: "Info package not found." });
      expect(await send(draft.id, { email: "sam@example.com" })).toMatchObject({ status: 409, code: "conflict", details: [{ path: "package_id", code: "package_unavailable" }] });
      expect(await send(movein, { email: "not an address" })).toMatchObject({ status: 400, code: "invalid_request", details: [{ path: "email" }] });
      expect(await send(movein, { email: "sam@example.com", first_name: "R2-D2" })).toMatchObject({ status: 400, code: "invalid_request", details: [{ path: "first_name" }] });
      expect(await send(movein, { email: "sam@example.com", contact_id: randomUUID() })).toMatchObject({ status: 404, code: "not_found" });

      const blocked = randomUUID();
      await tx.insert(contacts).values({ id: blocked, businessId: maple.businessId, name: "Pat Blocked", operatorBlockedAt: new Date() });
      expect(await send(movein, { email: "pat@example.com", contact_id: blocked })).toMatchObject({ status: 409, code: "conflict", details: [{ code: "blocked" }] });

      await tx.update(infoPackageSettings).set({ pausedAt: new Date(), pausedReason: "bounces" }).where(eq(infoPackageSettings.businessId, maple.businessId));
      expect(await send(movein, { email: "sam@example.com" })).toMatchObject({ status: 409, code: "conflict", details: [{ code: "sending_paused" }] });
    });
  });

  it("sends info_package.sent once an email is marked sent, never for a test, and only to endpoints that subscribe", async () => {
    await rollbackTest(async (tx) => {
      const maple = await seedBusiness(tx);
      const movein = await activePackage(tx, maple, "Move-in package");
      const caller = keyOf(maple);
      const queued = await api(tx, (context) => sendInfoPackageForApi(context, caller, movein, { email: "sam@example.com", first_name: "Sam" }));

      // No endpoint subscribes yet: nothing is recorded.
      expect(await worker(tx, (context) => finishInfoPackageSend(context, { businessId: maple.businessId, deliveryId: queued.id, status: "sent", provider: "resend", providerMessageId: "re_1" }))).toBe(true);
      expect(await events(tx, maple)).toEqual([]);

      await subscribe(tx, maple, ["info_package.sent"]);
      const second = await api(tx, (context) => sendInfoPackageForApi(context, caller, movein, { email: "alex@example.com" }));
      expect(await worker(tx, (context) => finishInfoPackageSend(context, { businessId: maple.businessId, deliveryId: second.id, status: "sent", provider: "resend", providerMessageId: "re_2" }))).toBe(true);
      // A retried job finds it no longer queued, and sends nothing again.
      expect(await worker(tx, (context) => finishInfoPackageSend(context, { businessId: maple.businessId, deliveryId: second.id, status: "sent" }))).toBe(false);
      const recorded = await events(tx, maple);
      expect(recorded).toHaveLength(1);
      const event = apiWebhookEventSchemas["info_package.sent"].parse(recorded[0]!.payload);
      expect(event).toMatchObject({ type: "info_package.sent", business_id: maple.businessId, data: { id: second.id, email: "alex@example.com", status: "sent", request: "team" } });
      expect(event.data.sent_at).not.toBeNull();

      // A failed send and a test send no event.
      const failed = await api(tx, (context) => sendInfoPackageForApi(context, caller, movein, { email: "lee@example.com" }));
      await worker(tx, (context) => finishInfoPackageSend(context, { businessId: maple.businessId, deliveryId: failed.id, status: "failed", reason: "provider_error" }));
      const test = await owner(tx, maple, (actor) => requestInfoPackageSendInTransaction(tx, { businessId: actor.businessId, packageId: movein, email: "owner@example.com", channel: "dashboard", request: "test", requestedByUserId: actor.actorUserId }));
      if (test.status !== "queued") throw new Error("The test wasn't queued.");
      await worker(tx, (context) => finishInfoPackageSend(context, { businessId: maple.businessId, deliveryId: test.deliveryId, status: "sent" }));
      expect(await events(tx, maple)).toHaveLength(1);
    });
  });
});
