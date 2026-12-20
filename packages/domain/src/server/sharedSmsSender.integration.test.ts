import { randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { and, eq, inArray, sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { billingAccounts,businessContextSnapshots, businessHours, businessMemberships, businessPublicProfiles, businesses, contacts, createDatabaseClient, infoPackageSettings, notifications, operatorNotificationDeliveries, operatorNotificationPreferences, outboxMessages, phoneNumbers, receptionistProfiles, services, smsConsentEvents, staff, users, type Database, type DatabaseTransaction } from "@lobbystack/db";
import { OPERATOR_SMS_DISCLOSURE_VERSION } from "@lobbystack/shared";

import { createAppointmentChangeVerification, issueAppointmentChangeOtp } from "./appointmentChanges";
import { bookAppointment, cancelAppointment } from "./booking";
import type { SmsConsentAnswer } from "./contactSmsConsent";
import { refreshBusinessSnapshot } from "./knowledge";
import { CANCELLATION_CONFIRMATION, defaultOperatorNotificationEventPreferences, queueOperatorAlert, resolveNotificationDelivery } from "./notifications";
import { createAppointmentForApi } from "./publicApi/operations";
import { receiveSharedSenderSms, sharedSenderHelpReply, sharedSenderHelpReplyFrench, sharedSenderStartReply, smsStopReply, smsStopReplyFrench } from "./sms";

// A test that names the deployment gives it the AlloPlace brand file.
const brand = vi.hoisted(() => ({ appBaseUrl: null as string | null }));
vi.mock("@lobbystack/shared", async (importOriginal) => {
  const shared = await importOriginal<typeof import("@lobbystack/shared")>();
  return { ...shared, currentBrand: () => brand.appBaseUrl ? shared.resolveBrand({ appBaseUrl: brand.appBaseUrl }) : shared.currentBrand() };
});

// Explicit opt-in only; never fall back to DATABASE_URL or load an env file.
const testUrl = process.env.LOBBYSTACK_RELIABILITY_TEST_DATABASE_URL;
if (testUrl) {
  const url = new URL(testUrl);
  if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error("Shared SMS sender integration tests require a dedicated local test database.");
  }
}
const client = testUrl ? createDatabaseClient("lobbystack_migrator", { DATABASE_URL: testUrl }) : undefined;
afterAll(async () => { await client?.pool.end(); });
afterEach(() => { vi.unstubAllEnvs(); brand.appBaseUrl = null; });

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

// The toll-free number LobbyStack verified for every cloud business.
const SHARED = "+18446562290";
/** A North American number no other fixture uses, so a STOP finds only this test's contacts. */
const phone = () => `+1647${String(randomInt(0, 10_000_000)).padStart(7, "0")}`;
/** A business's own Toronto number. They count up from a random start, so two in one run never collide on the unique e164. */
let nextLocalNumber = randomInt(0, 10_000);
const localNumber = () => `+1416555${String(nextLocalNumber++ % 10_000).padStart(4, "0")}`;

// The worker's resolvers trust its login identity, so worker steps switch the
// session user. Operator steps run as the app role. Fixtures run as the owner.
async function asWorker(tx: DatabaseTransaction) { await tx.execute(sql`reset role`); await tx.execute(sql`reset session authorization`); await tx.execute(sql`set local session authorization lobbystack_worker`); }
async function asApp(tx: DatabaseTransaction) { await tx.execute(sql`reset session authorization`); await tx.execute(sql`set local role lobbystack_app`); }
async function asOwner(tx: DatabaseTransaction) { await tx.execute(sql`reset role`); await tx.execute(sql`reset session authorization`); }

/**
 * A business open all day with its own local number, unless ownNumber is
 * false, an owner who agreed to SMS alerts, and callers who verify changes
 * with a texted code. Cloud runs on a Starter plan, self-hosted on the
 * self-hosted plan.
 */
async function seed(tx: DatabaseTransaction, options: { selfHosted: boolean; ownNumber?: boolean }) {
  await asOwner(tx);
  const businessId = randomUUID();
  const userId = randomUUID();
  const ownNumber = options.ownNumber === false ? undefined : localNumber();
  const ownerPhone = phone();
  await tx.insert(businesses).values({ id: businessId, slug: businessId, name: "Javor", timezone: "UTC", businessType: "test", telemetryEnabled: false, deploymentMode: options.selfHosted ? "self_hosted_standard" : "cloud" });
  await tx.insert(billingAccounts).values({ businessId, billingKey: `business:${businessId}`, plan: options.selfHosted ? "self_hosted_standard" : "starter", subscriptionState: "active" });
  await tx.insert(users).values({ id: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, phone: ownerPhone });
  await tx.insert(businessMemberships).values({ businessId, userId, role: "business_owner" });
  const eventPreferences = defaultOperatorNotificationEventPreferences();
  eventPreferences.voiceMessage.sms = true;
  await tx.insert(operatorNotificationPreferences).values({ businessId, userId, emailEnabled: false, smsEnabled: true, eventPreferences, smsConsentGrantedAt: new Date(), smsConsentDisclosureVersion: OPERATOR_SMS_DISCLOSURE_VERSION, smsConsentPhone: ownerPhone, smsConsentSource: "operator_settings" });
  await tx.update(businesses).set({ summary: "Test", appointmentChangePolicy: { enabled: true, verificationMode: "otp_required", allowCancel: true, allowReschedule: true } }).where(eq(businesses.id, businessId));
  await tx.update(receptionistProfiles).set({ greeting: "Hi", tone: "warm", bookingPolicy: "Book", transferMode: "never", bookingMode: "instant" }).where(eq(receptionistProfiles.businessId, businessId));
  const [member] = await tx.insert(staff).values({ businessId, name: "Sam", timezone: "UTC" }).returning();
  const [service] = await tx.insert(services).values({ businessId, name: "Cut", slug: "cut", durationMinutes: 30 }).returning();
  await tx.insert(businessHours).values(Array.from({ length: 7 }, (_, dayOfWeek) => ({ businessId, dayOfWeek, openMinutes: 0, closeMinutes: 1439 })));
  if (ownNumber) await tx.insert(phoneNumbers).values({ businessId, e164: ownNumber, providerPhoneId: `PN-${randomUUID()}` });
  const db = tx as unknown as Database;
  let slots = 0;
  const nextStart = () => DateTime.utc().plus({ days: 3 + slots++ }).set({ hour: 12, minute: 0, second: 0, millisecond: 0 }).toISO()!;
  const book = async (contactPhone: string, smsConsent?: SmsConsentAnswer) => {
    await asWorker(tx);
    return (await bookAppointment({ db }, { businessId, serviceId: service!.id, startsAt: nextStart(), timezone: "UTC", contactPhone, sourceChannel: "voice", ...(smsConsent ? { smsConsent } : {}) })).appointmentId;
  };
  const addContact = async (contactPhone: string, values: { smsConsentStatus?: string | null; smsConsentSource?: string } = {}) => {
    await asOwner(tx);
    await tx.insert(contacts).values({ businessId, phone: contactPhone, ...values });
  };
  /** Resolves the appointment's text of this kind, as the worker does when it's due. */
  const deliver = async (appointmentId: string, kind: string) => {
    await asOwner(tx);
    const [row] = await tx.update(notifications).set({ scheduledFor: new Date(Date.now() - 1000) }).where(and(eq(notifications.relatedId, appointmentId), eq(notifications.kind, kind))).returning({ id: notifications.id });
    await asWorker(tx);
    return await resolveNotificationDelivery({ db }, { businessId, notificationId: row!.id });
  };
  const operatorCancel = async (appointmentId: string) => {
    await asApp(tx);
    return await cancelAppointment({ db }, { userId, businessId, appointmentId });
  };
  const operatorAlertSender = async () => {
    await asWorker(tx);
    const [deliveryId] = await queueOperatorAlert({ db }, { businessId, eventKind: "voiceMessage", eventKey: `voiceMessage:${randomUUID()}`, subject: "New message", body: "A caller left a message." });
    await asOwner(tx);
    return (await tx.select({ sender: operatorNotificationDeliveries.sender }).from(operatorNotificationDeliveries).where(eq(operatorNotificationDeliveries.id, deliveryId!)))[0]?.sender;
  };
  /** Asks for a change code for the appointment, and returns the number it goes out from. */
  const changeCode = async (appointmentId: string, callerPhone: string) => {
    await asWorker(tx);
    const verification = await createAppointmentChangeVerification({ db }, { businessId, appointmentId, callerPhone, action: "cancel", serviceName: "Cut" });
    const issued = await issueAppointmentChangeOtp({ db }, { businessId, verificationId: verification!.verificationId });
    await asOwner(tx);
    const [job] = await tx.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.topic, "appointment.sendChangeOtp"), eq(outboxMessages.aggregateId, verification!.verificationId)));
    return { issued, from: job?.payload.from };
  };
  const snapshotSmsNumber = async () => {
    await asWorker(tx);
    await refreshBusinessSnapshot({ db }, { businessId });
    await asOwner(tx);
    const [row] = await tx.select({ snapshot: businessContextSnapshots.snapshot }).from(businessContextSnapshots).where(eq(businessContextSnapshots.businessId, businessId));
    return (row?.snapshot as { contactChannels?: { smsNumber?: string } } | undefined)?.contactChannels?.smsNumber;
  };
  /** Replaces the business's number, as a number replacement does: the old one stays active until its release. */
  const replaceNumber = async () => {
    await asOwner(tx);
    const newNumber = localNumber();
    await tx.update(phoneNumbers).set({ reclaimScheduledAt: sql`now() + interval '30 days'`, reclaimReason: "replacement" }).where(and(eq(phoneNumbers.businessId, businessId), eq(phoneNumbers.e164, ownNumber!)));
    await tx.insert(phoneNumbers).values({ businessId, e164: newNumber, providerPhoneId: `PN-${randomUUID()}` });
    return newNumber;
  };
  // A booking through the public API, as a Zapier zap or the MCP sends it, saying the customer agreed to texts.
  const bookByApi = async (contactPhone: string) => {
    await asWorker(tx);
    return await createAppointmentForApi({ db }, { businessId, apiKeyId: randomUUID() }, { service_id: service!.id, starts_at: nextStart(), contact_phone: contactPhone, sms_consent: true });
  };
  const consent = async (contactPhone: string) => {
    await asOwner(tx);
    const [row] = await tx.select({ status: contacts.smsConsentStatus, source: contacts.smsConsentSource }).from(contacts).where(and(eq(contacts.businessId, businessId), eq(contacts.phone, contactPhone)));
    const events = await tx.select({ action: smsConsentEvents.action, source: smsConsentEvents.source }).from(smsConsentEvents).where(and(eq(smsConsentEvents.businessId, businessId), eq(smsConsentEvents.phone, contactPhone)));
    // Every event in the test's one transaction has the same timestamp, so compare them as a set.
    return { status: row?.status ?? null, source: row?.source ?? null, events: events.map((event) => `${event.action} ${event.source}`).sort() };
  };
  /** Whether the alert texts this phone agreed to are revoked here, and the consent events about them. */
  const alertConsent = async (memberPhone: string) => {
    await asOwner(tx);
    const [row] = await tx.select({ grantedAt: operatorNotificationPreferences.smsConsentGrantedAt, revokedAt: operatorNotificationPreferences.smsConsentRevokedAt }).from(operatorNotificationPreferences).where(and(eq(operatorNotificationPreferences.businessId, businessId), eq(operatorNotificationPreferences.smsConsentPhone, memberPhone)));
    const events = await tx.select({ action: smsConsentEvents.action, source: smsConsentEvents.source }).from(smsConsentEvents).where(and(eq(smsConsentEvents.businessId, businessId), eq(smsConsentEvents.phone, memberPhone), eq(smsConsentEvents.recipientType, "operator")));
    return { revoked: Boolean(row?.revokedAt && row.grantedAt && row.revokedAt >= row.grantedAt), events: events.map((event) => `${event.action} ${event.source}`).sort() };
  };
  return { businessId, ownNumber, ownerPhone, book, bookByApi, addContact, deliver, operatorCancel, operatorAlertSender, changeCode, snapshotSmsNumber, replaceNumber, consent, alertConsent };
}

/** A text from this phone to the shared sender, applied as the webhook applies it. */
async function textShared(tx: DatabaseTransaction, from: string, body: string) {
  await asWorker(tx);
  const result = await receiveSharedSenderSms({ db: tx as unknown as Database }, { from, body });
  await asOwner(tx);
  return result;
}

describe.skipIf(!client)("the number a business texts from", () => {
  it("is a cloud business's own number, for every customer text, change codes, operator alerts and the agent's snapshot", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", SHARED);
    await rollbackTest(async (tx) => {
      const business = await seed(tx, { selfHosted: false });
      const customer = phone();
      const appointmentId = await business.book(customer, "agreed");
      for (const kind of ["booking_confirmation", "appointment_reminder"]) {
        expect(await business.deliver(appointmentId, kind)).toMatchObject({ kind: "ready", delivery: { kind, to: customer, from: business.ownNumber } });
      }
      expect(await business.changeCode(await business.book(customer), customer)).toMatchObject({ issued: { ok: true }, from: business.ownNumber });
      await business.operatorCancel(appointmentId);
      expect(await business.deliver(appointmentId, CANCELLATION_CONFIRMATION)).toMatchObject({ kind: "ready", delivery: { kind: CANCELLATION_CONFIRMATION, from: business.ownNumber } });
      expect(await business.operatorAlertSender()).toBe(business.ownNumber);
      expect(await business.snapshotSmsNumber()).toBe(business.ownNumber);
    });
  });

  it("is the shared sender on cloud without a number of its own, for the same texts", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", SHARED);
    await rollbackTest(async (tx) => {
      const business = await seed(tx, { selfHosted: false, ownNumber: false });
      const customer = phone();
      const appointmentId = await business.book(customer, "agreed");
      for (const kind of ["booking_confirmation", "appointment_reminder"]) {
        expect(await business.deliver(appointmentId, kind)).toMatchObject({ kind: "ready", delivery: { kind, to: customer, from: SHARED } });
      }
      expect(await business.changeCode(await business.book(customer), customer)).toMatchObject({ issued: { ok: true }, from: SHARED });
      await business.operatorCancel(appointmentId);
      expect(await business.deliver(appointmentId, CANCELLATION_CONFIRMATION)).toMatchObject({ kind: "ready", delivery: { kind: CANCELLATION_CONFIRMATION, from: SHARED } });
      expect(await business.operatorAlertSender()).toBe(SHARED);
      expect(await business.snapshotSmsNumber()).toBe(SHARED);
    });
  });

  it("is the business's own number when self-hosted, for the same texts", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", SHARED);
    await rollbackTest(async (tx) => {
      const business = await seed(tx, { selfHosted: true });
      const customer = phone();
      const appointmentId = await business.book(customer, "agreed");
      for (const kind of ["booking_confirmation", "appointment_reminder"]) {
        expect(await business.deliver(appointmentId, kind)).toMatchObject({ kind: "ready", delivery: { kind, from: business.ownNumber } });
      }
      expect(await business.changeCode(await business.book(customer), customer)).toMatchObject({ issued: { ok: true }, from: business.ownNumber });
      await business.operatorCancel(appointmentId);
      expect(await business.deliver(appointmentId, CANCELLATION_CONFIRMATION)).toMatchObject({ kind: "ready", delivery: { from: business.ownNumber } });
      expect(await business.operatorAlertSender()).toBe(business.ownNumber);
      expect(await business.snapshotSmsNumber()).toBe(business.ownNumber);
    });
  });

  it("is the new number once the business replaces its number, while the old one waits for its release", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", SHARED);
    await rollbackTest(async (tx) => {
      for (const selfHosted of [false, true]) {
        const business = await seed(tx, { selfHosted });
        const newNumber = await business.replaceNumber();
        expect(await business.operatorAlertSender()).toBe(newNumber);
        expect(await business.snapshotSmsNumber()).toBe(newNumber);
      }
    });
  });

  it("can't reach a number outside North America from the toll-free shared sender", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", SHARED);
    await rollbackTest(async (tx) => {
      const abroad = `+38169${String(randomInt(0, 10_000_000)).padStart(7, "0")}`;
      const cloud = await seed(tx, { selfHosted: false, ownNumber: false });
      const cloudAppointment = await cloud.book(abroad, "agreed");
      expect(await cloud.deliver(cloudAppointment, "booking_confirmation")).toMatchObject({ kind: "skipped" });
      expect((await cloud.changeCode(await cloud.book(abroad), abroad)).issued).toMatchObject({ ok: false, status: "unavailable" });
      // A business's own local number can, on cloud or self-hosted.
      for (const selfHosted of [false, true]) {
        const business = await seed(tx, { selfHosted });
        expect(await business.deliver(await business.book(abroad, "agreed"), "booking_confirmation")).toMatchObject({ kind: "ready", delivery: { to: abroad, from: business.ownNumber } });
      }
    });
  });

  it("sends nothing on cloud without a number of its own when no shared sender is configured", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", "");
    await rollbackTest(async (tx) => {
      const cloud = await seed(tx, { selfHosted: false, ownNumber: false });
      expect(await cloud.deliver(await cloud.book(phone(), "agreed"), "booking_confirmation")).toMatchObject({ kind: "skipped" });
      expect(await cloud.snapshotSmsNumber()).toBeUndefined();
      // A cloud business with its own number doesn't need the shared sender.
      const owned = await seed(tx, { selfHosted: false });
      expect(await owned.deliver(await owned.book(phone(), "agreed"), "booking_confirmation")).toMatchObject({ kind: "ready", delivery: { from: owned.ownNumber } });
      expect(await owned.snapshotSmsNumber()).toBe(owned.ownNumber);
    });
  });
});

describe.skipIf(!client)("STOP and START to the shared sender", () => {
  it("STOP opts the phone out at every business and START restores each contact, keeping a declined one declined", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", SHARED);
    brand.appBaseUrl = "https://demo.alloplace.com";
    await rollbackTest(async (tx) => {
      const customer = phone();
      const subscribedAt = await seed(tx, { selfHosted: false, ownNumber: false });
      const declinedAt = await seed(tx, { selfHosted: false, ownNumber: false });
      const neverAskedAt = await seed(tx, { selfHosted: false, ownNumber: false });
      const appointmentId = await subscribedAt.book(customer, "agreed");
      await declinedAt.book(customer, "declined");
      await neverAskedAt.book(customer);

      expect(await textShared(tx, customer, "Stop")).toEqual({ reply: null, contactsChanged: 3 });
      for (const business of [subscribedAt, declinedAt, neverAskedAt]) expect(await business.consent(customer)).toMatchObject({ status: "opted_out", source: "shared_sender:STOP" });
      expect((await subscribedAt.consent(customer)).events).toEqual(["opted_out shared_sender:STOP", "reminder_consent_granted appointment_booking"]);
      // Queued texts stop at delivery.
      expect(await subscribedAt.deliver(appointmentId, "appointment_reminder")).toMatchObject({ kind: "skipped" });

      expect(await textShared(tx, customer, "START")).toEqual({ reply: sharedSenderStartReply("AlloPlace"), contactsChanged: 3 });
      expect(await subscribedAt.consent(customer)).toMatchObject({ status: "subscribed", source: "shared_sender:START" });
      expect(await declinedAt.consent(customer)).toMatchObject({ status: "declined", events: ["opt_out_cleared shared_sender:START", "opted_out shared_sender:STOP", "reminder_consent_declined appointment_booking"] });
      expect(await neverAskedAt.consent(customer)).toMatchObject({ status: null, events: ["opt_out_cleared shared_sender:START", "opted_out shared_sender:STOP"] });
      expect((await subscribedAt.consent(customer)).events).toContain("resubscribed shared_sender:START");
      expect(await subscribedAt.deliver(appointmentId, "appointment_reminder")).toMatchObject({ kind: "ready", delivery: { from: SHARED } });
    });
  });

  it("takes a repeated STOP or START once, so START still restores the first status", async () => {
    await rollbackTest(async (tx) => {
      const customer = phone();
      const business = await seed(tx, { selfHosted: false, ownNumber: false });
      await business.book(customer, "agreed");
      expect((await textShared(tx, customer, "STOP")).contactsChanged).toBe(1);
      expect((await textShared(tx, customer, "UNSUBSCRIBE")).contactsChanged).toBe(0);
      expect((await textShared(tx, customer, "START")).contactsChanged).toBe(1);
      expect((await textShared(tx, customer, "START")).contactsChanged).toBe(0);
      expect(await business.consent(customer)).toMatchObject({ status: "subscribed", events: ["opted_out shared_sender:STOP", "reminder_consent_granted appointment_booking", "resubscribed shared_sender:START"] });
    });
  });

  it("leaves a contact that opted out another way opted out", async () => {
    await rollbackTest(async (tx) => {
      const customer = phone();
      const business = await seed(tx, { selfHosted: true });
      // STOP to the business's own number.
      await business.addContact(customer, { smsConsentStatus: "opted_out", smsConsentSource: "keyword:STOP" });
      expect((await textShared(tx, customer, "STOP")).contactsChanged).toBe(0);
      expect((await textShared(tx, customer, "START")).contactsChanged).toBe(0);
      expect(await business.consent(customer)).toEqual({ status: "opted_out", source: "keyword:STOP", events: [] });
    });
  });

  it("answers HELP and START, and nothing else", async () => {
    brand.appBaseUrl = "https://demo.alloplace.com";
    await rollbackTest(async (tx) => {
      const customer = phone();
      const business = await seed(tx, { selfHosted: false, ownNumber: false });
      await business.book(customer, "agreed");
      expect(await textShared(tx, customer, "help")).toEqual({ reply: sharedSenderHelpReply("AlloPlace"), contactsChanged: 0 });
      expect(await textShared(tx, customer, "Can I move my appointment?")).toEqual({ reply: null, contactsChanged: 0 });
      expect(await business.consent(customer)).toMatchObject({ status: "subscribed" });
    });
  });

  it("takes ARRÊT as STOP at every business, confirming it once in French, and answers AIDE in French", async () => {
    brand.appBaseUrl = "https://demo.alloplace.com";
    await rollbackTest(async (tx) => {
      const customer = phone();
      const first = await seed(tx, { selfHosted: false, ownNumber: false });
      const second = await seed(tx, { selfHosted: false, ownNumber: false });
      await first.book(customer, "agreed");
      await second.book(customer, "agreed");
      expect(await textShared(tx, customer, "aide")).toEqual({ reply: sharedSenderHelpReplyFrench("AlloPlace"), contactsChanged: 0 });
      // Twilio knows only the English words, so the confirmation is LobbyStack's.
      expect(await textShared(tx, customer, "Arrêt")).toEqual({ reply: smsStopReplyFrench("AlloPlace"), contactsChanged: 2 });
      for (const business of [first, second]) expect(await business.consent(customer)).toMatchObject({ status: "opted_out", source: "shared_sender:ARRET" });
      expect(await textShared(tx, customer, "ARRET")).toEqual({ reply: null, contactsChanged: 0 });
      // START brings both back, as after STOP.
      expect(await textShared(tx, customer, "START")).toEqual({ reply: sharedSenderStartReply("AlloPlace"), contactsChanged: 2 });
      expect(await first.consent(customer)).toMatchObject({ status: "subscribed", source: "shared_sender:START" });
      // A phone no business has still gets the one confirmation.
      expect(await textShared(tx, phone(), "ARRÊT")).toEqual({ reply: smsStopReplyFrench("AlloPlace"), contactsChanged: 0 });
    });
  });

  it("stops the alerts a team member gets by text from the shared sender when they text it an opt-out word, and confirms ARRÊT and OPT OUT", async () => {
    brand.appBaseUrl = "https://demo.alloplace.com";
    await rollbackTest(async (tx) => {
      const sharedOnly = await seed(tx, { selfHosted: false, ownNumber: false });
      const alsoShared = await seed(tx, { selfHosted: false, ownNumber: false });
      const ownNumber = await seed(tx, { selfHosted: false });
      // One team member whose phone gets all three businesses' alerts.
      await asOwner(tx);
      await tx.update(operatorNotificationPreferences).set({ smsConsentPhone: sharedOnly.ownerPhone }).where(inArray(operatorNotificationPreferences.businessId, [alsoShared.businessId, ownNumber.businessId]));
      // Twilio knows only one-word English opt-outs, so the confirmation is LobbyStack's, even with no contact anywhere.
      expect(await textShared(tx, sharedOnly.ownerPhone, "Arrêt")).toEqual({ reply: smsStopReplyFrench("AlloPlace"), contactsChanged: 0 });
      for (const business of [sharedOnly, alsoShared]) expect(await business.alertConsent(sharedOnly.ownerPhone)).toEqual({ revoked: true, events: ["operator_alert_consent_revoked shared_sender:ARRET"] });
      // A business with a number of its own texts its alerts from it, which the opt-out didn't name.
      expect(await ownNumber.alertConsent(sharedOnly.ownerPhone)).toEqual({ revoked: false, events: [] });
      // Nothing more to stop: a second ARRÊT changes nothing, but as for a phone no business has, the one confirmation goes again.
      expect(await textShared(tx, sharedOnly.ownerPhone, "ARRET")).toEqual({ reply: smsStopReplyFrench("AlloPlace"), contactsChanged: 0 });
      expect(await sharedOnly.alertConsent(sharedOnly.ownerPhone)).toEqual({ revoked: true, events: ["operator_alert_consent_revoked shared_sender:ARRET"] });

      // OPT OUT in two words, in English; STOP, which Twilio confirms, gets no reply of LobbyStack's.
      const second = await seed(tx, { selfHosted: false, ownNumber: false });
      expect(await textShared(tx, second.ownerPhone, "opt out")).toEqual({ reply: smsStopReply("AlloPlace"), contactsChanged: 0 });
      expect(await second.alertConsent(second.ownerPhone)).toEqual({ revoked: true, events: ["operator_alert_consent_revoked shared_sender:OPTOUT"] });
      const third = await seed(tx, { selfHosted: false, ownNumber: false });
      expect(await textShared(tx, third.ownerPhone, "STOP")).toEqual({ reply: null, contactsChanged: 0 });
      expect(await third.alertConsent(third.ownerPhone)).toEqual({ revoked: true, events: ["operator_alert_consent_revoked shared_sender:STOP"] });
    });
  });

  it("lets only the worker list a phone's businesses", async () => {
    await rollbackTest(async (tx) => {
      const customer = phone();
      const business = await seed(tx, { selfHosted: false });
      await business.book(customer, "agreed");
      await asWorker(tx);
      const asWorkerRows = await tx.transaction(async (inner) => {
        await inner.execute(sql`select set_config('app.actor_type', 'worker', true)`);
        return (await inner.execute<{ business_id: string }>(sql`select app.list_businesses_by_contact_phone(${customer}) as business_id`)).rows;
      });
      expect(asWorkerRows).toEqual([{ business_id: business.businessId }]);
      await asApp(tx);
      await expect(tx.transaction(async (inner) => await inner.execute(sql`select app.list_businesses_by_contact_phone(${customer})`))).rejects.toThrow();
      await asOwner(tx);
    });
  });

  it("lets only the worker stop a team member's alert texts", async () => {
    await rollbackTest(async (tx) => {
      const business = await seed(tx, { selfHosted: false, ownNumber: false });
      const revoke = (inner: DatabaseTransaction) => inner.execute(sql`select app.revoke_operator_alert_texts(${business.ownerPhone}, 'keyword:STOP', ${business.businessId}::uuid)`);
      await asApp(tx);
      await expect(tx.transaction(async (inner) => { await inner.execute(sql`select set_config('app.actor_type', 'operator', true)`); await revoke(inner); })).rejects.toThrow();
      // The worker's login without the worker's context is refused too.
      await asWorker(tx);
      await expect(tx.transaction(async (inner) => { await revoke(inner); })).rejects.toMatchObject({ cause: { code: "42501", message: "only the worker revokes alert texts" } });
      expect(await business.alertConsent(business.ownerPhone)).toEqual({ revoked: false, events: [] });
    });
  });
});

describe.skipIf(!client)("text consent a business sends through the API or MCP", () => {
  // The shared number's toll-free verification covers consent the receptionist collects on a call only.
  it("doesn't count where texts come from the shared number, and counts where they come from the business's own number", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", SHARED);
    await rollbackTest(async (tx) => {
      const shared = await seed(tx, { selfHosted: false, ownNumber: false });
      const customer = phone();
      await shared.bookByApi(customer);
      expect(await shared.consent(customer)).toEqual({ status: null, source: null, events: [] });
      for (const selfHosted of [false, true]) {
        const business = await seed(tx, { selfHosted });
        await business.bookByApi(customer);
        expect(await business.consent(customer)).toMatchObject({ status: "subscribed", events: ["reminder_consent_granted appointment_booking"] });
      }
    });
  });
});

describe.skipIf(!client)("who an appointment text says it's from", () => {
  const FOOTER = "Msg & data rates may apply. Reply STOP to opt out or HELP for help.";
  /** The footer as a pattern: every character a regular expression gives a meaning to, escaped. */
  const FOOTER_PATTERN = FOOTER.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const TORONTO = { addressLine1: "1 Front St W", city: "Toronto", region: "ON", postalCode: "M5J 2X5", countryCode: "CA" };
  /** The bodies of the appointment's confirmation, reminder and, once cancelled, cancellation text. */
  const bodies = async (business: Awaited<ReturnType<typeof seed>>) => {
    const appointmentId = await business.book(phone(), "agreed");
    const texts = [];
    for (const kind of ["booking_confirmation", "appointment_reminder"]) texts.push(await business.deliver(appointmentId, kind));
    await business.operatorCancel(appointmentId);
    texts.push(await business.deliver(appointmentId, CANCELLATION_CONFIRMATION));
    return texts.map((text) => (text?.kind === "ready" ? text.delivery.body : `not sent: ${text?.kind}`));
  };

  it("ends each with the public page's address and the business's own number, before the opt-out line", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", SHARED);
    await rollbackTest(async (tx) => {
      const business = await seed(tx, { selfHosted: false });
      await tx.insert(businessPublicProfiles).values({ businessId: business.businessId, published: false, ...TORONTO, publicEmail: "hello@javor.example" });
      for (const body of await bodies(business)) expect(body).toMatch(new RegExp(`\\. 1 Front St W, Toronto, ON M5J 2X5, \\(416\\) 555-${business.ownNumber!.slice(-4)}\\. ${FOOTER_PATTERN}$`));
    });
  });

  it("gives the mailing address saved for packages first, and the public email when the business has no number that takes calls", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", SHARED);
    await rollbackTest(async (tx) => {
      const business = await seed(tx, { selfHosted: false });
      await tx.update(phoneNumbers).set({ voiceEnabled: false }).where(eq(phoneNumbers.businessId, business.businessId));
      await tx.insert(businessPublicProfiles).values({ businessId: business.businessId, ...TORONTO, publicEmail: "hello@javor.example" });
      await tx.insert(infoPackageSettings).values({ businessId: business.businessId, senderName: "Javor", replyTo: "hello@javor.example", mailingAddress: "PO Box 12, Station A\nToronto ON M5W 1A2" });
      for (const body of await bodies(business)) expect(body.endsWith(` PO Box 12, Station A, Toronto ON M5W 1A2, hello@javor.example. ${FOOTER}`)).toBe(true);
    });
  });

  it("leaves the text as it was for a business with no address, number, email or website", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", SHARED);
    await rollbackTest(async (tx) => {
      const business = await seed(tx, { selfHosted: false, ownNumber: false });
      const [confirmation, reminder, cancellation] = await bodies(business);
      expect(confirmation).toMatch(new RegExp(`^Javor: your Cut appointment is confirmed for [^.]+\\. ${FOOTER_PATTERN}$`));
      expect(reminder).toMatch(new RegExp(`^Reminder from Javor: your Cut appointment is scheduled for [^.]+\\. ${FOOTER_PATTERN}$`));
      expect(cancellation).toMatch(new RegExp(`^Javor: your Cut appointment on [^.]+ is cancelled\\. ${FOOTER_PATTERN}$`));
    });
  });
});

describe.skipIf(!client)("the SMS number snapshot refresh (migration 0107)", () => {
  const migration = readFileSync(new URL("../../../db/migrations/0107_sms_number_snapshot_refresh.sql", import.meta.url), "utf8");

  it("queues a refresh for each business whose newest snapshot names another number than its own", async () => {
    vi.stubEnv("TWILIO_ALERT_SMS_FROM", SHARED);
    await rollbackTest(async (tx) => {
      const snapshotNaming = async (businessId: string, smsNumber: string | undefined) => {
        await asOwner(tx);
        await tx.insert(businessContextSnapshots).values({ businessId, version: randomUUID(), snapshot: { contactChannels: smsNumber ? { smsNumber } : {} } });
      };
      // Texted from the shared sender before this change.
      const cloud = await seed(tx, { selfHosted: false });
      await snapshotNaming(cloud.businessId, SHARED);
      // Already names its own number.
      const selfHosted = await seed(tx, { selfHosted: true });
      await snapshotNaming(selfHosted.businessId, selfHosted.ownNumber);
      // Has no number, so nothing changes for it.
      const numberless = await seed(tx, { selfHosted: false, ownNumber: false });
      await snapshotNaming(numberless.businessId, SHARED);

      await asOwner(tx);
      await tx.execute(sql.raw(migration));
      // A second run queues nothing new.
      await tx.execute(sql.raw(migration));
      const queued = async (businessId: string) => (await tx.select({ payload: outboxMessages.payload }).from(outboxMessages).where(and(eq(outboxMessages.businessId, businessId), eq(outboxMessages.dedupeKey, `business:${businessId}:snapshot:sms-number-backfill`)))).map((row) => row.payload);
      expect(await queued(cloud.businessId)).toEqual([{ businessId: cloud.businessId, reason: "sms_number_backfill" }]);
      expect(await queued(selfHosted.businessId)).toEqual([]);
      expect(await queued(numberless.businessId)).toEqual([]);
    });
  });
});
