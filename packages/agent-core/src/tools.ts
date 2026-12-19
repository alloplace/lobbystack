import {
  bookForCaller,
  cancelForCaller,
  checkOpening,
  findCallBooking,
  findCallerBooking,
  findOpenings,
  getSmsConsentOnFile,
  issueAppointmentChangeOtp,
  knowledgeToolResult,
  lookupCallerAppointments,
  matchKnowledgeSnippets,
  requestCancellationForCaller,
  recordTextConsentForCaller,
  recordUnansweredQuestion,
  requestTeamForWidgetChat,
  rescheduleForCaller,
  searchKnowledgeEvidence,
  takeMessageForStaff,
  verifyCallerChangeCode,
  verifyCallerChangePasscode,
  verifyCallerForChange,
  type DomainContext,
  type KnowledgeToolResult,
  type ReceptionistSearch,
  type ReceptionistSearchResult,
  type SmsConsentOnFile,
  type UnavailableReason,
} from "@lobbystack/domain";
import { canTextNumber, isBusinessOpen, isTransferPermitted, normalizeAppointmentChangePolicy, normalizeBookingMode, openStatus, type BusinessContextSnapshot, type InterfaceLocale } from "@lobbystack/shared";
import { logEvent } from "@lobbystack/telemetry/node";
import { tool, type ToolSet } from "ai";
import { DateTime } from "luxon";
import { z } from "zod";

import { serviceFacts, upcomingClosures, weeklyHours } from "./businessFacts";
import { createInfoPackageTools, type InfoPackageHooks } from "./infoPackages";
import { hasOwnHours } from "./ownHours";
import { createReceptionistSearchTools } from "./receptionistSearch";
import { createSurveyChatTools, type SurveyChat } from "./surveyChat";
import { createWebAddressTools, type WebAddressHooks } from "./webAddresses";

/** Where the conversation happens. Phone calls know the caller's number. */
export type AgentChannel = "voice" | "web_voice" | "web_chat";

/**
 * Where a GPT-Live call comes from: a phone line, or a web browser (the
 * website widget, a dashboard test call or a demo). Only a phone call can be
 * transferred or take a keypad PIN.
 */
export type LiveChannel = Extract<AgentChannel, "voice" | "web_voice">;

/**
 * What came of a PIN the caller typed on the keypad. "accepted" verifies the
 * change; "retry" means it didn't match and the caller can type it again;
 * "failed" means the change can't be verified on this call.
 */
export type KeypadPasscodeOutcome = {
  status: "accepted" | "retry" | "failed";
  /** Tries left on this call, when the caller can try again. */
  attemptsLeft?: number;
  /** Why the PIN wasn't accepted, as plain facts. */
  reason?: string;
  /** What the next request's agent sees, with the ids it needs to make the change. */
  result: object;
};

/** Checks the digits the caller typed. Only the call controller sees them. */
export type KeypadPasscodeCheck = (passcode: string) => Promise<KeypadPasscodeOutcome>;

/** Live-call controls the agent can use. Only phone calls provide them. */
export type CallControl = {
  /**
   * Phone calls only. Resolves true once the transfer is reserved: the call is
   * referred after the receptionist has announced it. Resolves false when the
   * transfer can't start, for example the plan is out of transfer attempts.
   */
  transfer?(destination: string): Promise<boolean>;
  hangup(reason: "caller_finished" | "spam" | "abuse"): Promise<void>;
  /**
   * Phone calls only. Starts taking a PIN on the keypad: the digits the caller
   * types next go to `check`, never to the transcript or the agent, and the
   * voice model hears the outcome. Resolves false when the call can't take
   * one, for example because it's ending.
   */
  collectPasscode?(check: KeypadPasscodeCheck): Promise<boolean>;
};

export type AgentToolContext = {
  domain: DomainContext;
  snapshot: BusinessContextSnapshot;
  channel: AgentChannel;
  /** Verified caller ID on phone calls. Never set from what a visitor types. */
  callerPhone?: string;
  callId?: string;
  conversationId?: string;
  callControl?: CallControl;
  /** Prospect demos only answer questions and take messages: no booking, no transfers. */
  intakeOnly?: boolean;
  /**
   * Website chats whose widget has live chat on: the visitor can ask for
   * someone from the team to join. `locale` is the widget's language, for
   * what the receptionist says if nobody joins in time. `onTeamRequested`
   * hears when the team was asked.
   */
  liveChat?: { locale: InterfaceLocale; onTeamRequested?: () => void };
  /**
   * Website chats that run their receptionist's survey: the chat's response
   * as this message finds it. The agent is told the next question and gets
   * the two tools that save an answer and end the survey (surveyChat.ts).
   */
  surveyChat?: SurveyChat;
  /**
   * A website chat's limits on the package emails and links a visitor asks
   * for, which sendInfoPackage and shareInfoPackageLink check first, and where
   * a shared link goes to be shown under the reply (infoPackages.ts).
   */
  infoPackages?: InfoPackageHooks;
  /**
   * Finds the business's other receptionists instead of the database
   * (findListedReceptionists), as the voice eval does with a scenario's
   * listings (receptionistSearch.ts).
   */
  receptionistSearch?: (search: ReceptionistSearch) => Promise<ReceptionistSearchResult>;
  /**
   * A call from the website chat's call button, whose chat window shows a web
   * address the business gave, under the call's captions: showWebAddress
   * hands it here (webAddresses.ts).
   */
  webAddresses?: WebAddressHooks;
};

const phone = z.string().describe("Phone number in E.164 format, for example +14165550134.");

type NoOpeningsReason = UnavailableReason | "no_times_left";

const TAKE_REQUEST = "Offer to take a message with the caller's name, number and preferred time so the team can book it.";

/**
 * Why a time or a day can't be booked, in plain facts, then the next step.
 * Only "taken" means someone else has the time; the agent must not say a time
 * is booked for any other reason.
 */
export const UNAVAILABLE_TOOL_MESSAGES: Record<NoOpeningsReason, string> = {
  no_hours: `Appointments can't be booked automatically yet: the business hasn't set its opening hours. Don't offer times or say any time is taken. ${TAKE_REQUEST}`,
  closed_day: "The business is closed that day. Offer a day it's open; getBusinessHours lists the opening hours.",
  outside_hours: "That time is outside the business's opening hours. Offer a time inside them; getBusinessHours lists the opening hours.",
  closure: "The business is closed then for a planned closure. Offer another day.",
  no_staff: `No staff member takes bookings for this service, so it can't be booked automatically. ${TAKE_REQUEST}`,
  calendar_not_synced: `The business's calendar hasn't synced recently, so times can't be confirmed right now. Don't say the time is taken. ${TAKE_REQUEST}`,
  scheduler_unavailable: `The scheduler this service books in isn't answering right now, so it can't be booked automatically. Don't say the time is taken. ${TAKE_REQUEST}`,
  taken: "That time is already booked. Offer another opening.",
  no_times_left: "No start times are left that day. Offer another day.",
};

const DAY_UNAVAILABLE: Partial<Record<NoOpeningsReason, string>> = {
  // Only the first time was checked, so don't say the whole day is booked.
  taken: "No times are free that day. Offer another day.",
  outside_hours: "The service doesn't fit inside the opening hours that day. Offer another day.",
};

// A receptionist with hours of its own books by them (receptionistBookingHoursInTransaction), so a day or a time outside them is its own.
const OWN_HOURS_UNAVAILABLE: Partial<Record<NoOpeningsReason, string>> = {
  closed_day: "You're closed that day. Offer a day you're open; getBusinessHours lists your opening hours.",
  outside_hours: "That time is outside your opening hours. Offer a time inside them; getBusinessHours lists your opening hours.",
};
const OWN_HOURS_DAY_UNAVAILABLE: Partial<Record<NoOpeningsReason, string>> = {
  outside_hours: "The service doesn't fit inside your opening hours that day. Offer another day.",
};

/** Why a time can't be booked, by the answering receptionist's own hours when it has them (`own`); `day` for a whole day's openings. */
function unavailableMessage(reason: NoOpeningsReason, own: boolean, day = false): string {
  return (day ? (own ? OWN_HOURS_DAY_UNAVAILABLE[reason] : undefined) ?? DAY_UNAVAILABLE[reason] : undefined)
    ?? (own ? OWN_HOURS_UNAVAILABLE[reason] : undefined)
    ?? UNAVAILABLE_TOOL_MESSAGES[reason];
}

const isReason = (value: unknown): value is NoOpeningsReason => typeof value === "string" && value in UNAVAILABLE_TOOL_MESSAGES;

/**
 * A day's openings for a service that books in a scheduler (bookedIn): it
 * confirms by email, so no answer about texts goes with them, and when it
 * needs the caller's email address the agent asks for it before booking.
 */
function withSchedulerNotes<T extends { ok: boolean }>(result: T): T {
  const found = result as T & { smsConsentOnFile?: unknown; bookedIn?: string; needsEmail?: true };
  if (!found.ok || !found.bookedIn) return result;
  const { smsConsentOnFile: _smsConsentOnFile, needsEmail, ...rest } = found;
  return {
    ...rest,
    textConfirmation: `${found.bookedIn} confirms and reminds by email. Don't ask about texts or promise one for this service.`,
    ...(needsEmail ? { email: `${found.bookedIn} needs the caller's email address to book. Ask for it, spell it back to confirm it, and pass it as contactEmail.` } : {}),
  } as unknown as T;
}

const OFFERINGS_QUERY = "What does the business do and offer: services, products and prices";

/**
 * Whether the agent can cancel on this conversation itself. Cancelling
 * identifies the caller by a trusted phone number, which browser calls and
 * website chats don't have, and the business can turn it off. A business that
 * requires a keypad PIN also needs a call that takes one. Otherwise, and when
 * it can't find or verify the appointment, the agent passes the request to the
 * team with requestAppointmentCancellation.
 */
export function cancelsDirectly(snapshot: BusinessContextSnapshot, context: { callerPhone?: string; intakeOnly?: boolean; keypad?: boolean }): boolean {
  if (context.intakeOnly || normalizeBookingMode(snapshot.bookingMode) === "off") return false;
  const policy = normalizeAppointmentChangePolicy(snapshot.appointmentChangePolicy);
  if (policy.verificationMode === "passcode_required" && !context.keypad) return false;
  return Boolean(context.callerPhone && policy.enabled && policy.allowCancel && policy.verificationMode !== "operator_only");
}

/**
 * Whether appointment changes on this conversation wait for a keypad PIN: the
 * business requires one and the call can take it. The tools offer
 * requestKeypadPasscode instead of the texted code then.
 */
export function verifiesWithKeypadPin(snapshot: BusinessContextSnapshot, context: { callerPhone?: string; intakeOnly?: boolean; keypad?: boolean }): boolean {
  if (context.intakeOnly || normalizeBookingMode(snapshot.bookingMode) === "off") return false;
  const policy = normalizeAppointmentChangePolicy(snapshot.appointmentChangePolicy);
  return Boolean(context.callerPhone && context.keypad && policy.enabled && policy.verificationMode === "passcode_required");
}

/**
 * Whether the visitor on this website chat can ask for someone from the team
 * to join it. requestTeamMember checks the opening hours when it's used.
 */
export function offersLiveChat(context: Pick<AgentToolContext, "channel" | "conversationId" | "intakeOnly" | "liveChat">): boolean {
  return context.channel === "web_chat" && Boolean(context.liveChat && context.conversationId) && !context.intakeOnly;
}

export function createReceptionistTools(context: AgentToolContext): ToolSet {
  const { domain, snapshot } = context;
  const businessId = snapshot.businessId;
  const timezone = snapshot.timezone;
  // The receptionist answering (the snapshot is cut to its view): searches
  // read its articles, and what it saves names it. None on a snapshot from
  // before receptionists, which the default receptionist answers.
  const receptionistId = snapshot.receptionist?.id;
  const answeredBy = receptionistId ? { receptionistId } : {};
  // A receptionist with opening hours of its own answers and books by them, and getBusinessHours says so (directAnswer).
  const ownHours = hasOwnHours(snapshot);
  const bookingMode = context.intakeOnly ? "off" : normalizeBookingMode(snapshot.bookingMode);
  const channel = context.channel;
  // Texts about the caller's appointments are offered only on phone calls the
  // business can text back. Their answer on file belongs to the call's own
  // number, never to one someone typed or said.
  const callerTextable = channel === "voice" && canTextNumber(snapshot.contactChannels?.smsNumber, context.callerPhone);
  const withConsentOnFile = <T extends object>(result: T & { smsConsentOnFile?: SmsConsentOnFile }) => {
    const { smsConsentOnFile, ...rest } = result;
    return callerTextable && smsConsentOnFile ? { ...rest, smsConsentOnFile } : rest;
  };
  // Each delegation starts fresh, so the agent often books or moves to a time
  // it only saw in the conversation. Read a time without an offset in the
  // business's timezone; the server's own timezone would shift it.
  const startTime = (value: string) => {
    const start = DateTime.fromISO(value, { zone: timezone });
    if (!start.isValid) return { ok: false as const, reason: "Give startsAt as YYYY-MM-DDTHH:mm in the business's timezone." };
    if (start <= DateTime.now()) return { ok: false as const, reason: "That time has already passed. Offer a later time." };
    return { ok: true as const, startsAt: start.toISO()! };
  };
  // The business's FAQs and text entries fill what the evidence leaves, or stand in
  // when the search fails (knowledgeToolResult in packages/domain, which the v1
  // knowledge search shows too).
  async function searchKnowledge(query: string): Promise<KnowledgeToolResult> {
    const fallback = matchKnowledgeSnippets(snapshot.knowledgeSnippets, query);
    try {
      const evidence = await searchKnowledgeEvidence(domain, { businessId, query, limit: 6, ...(context.callId ? { callId: context.callId } : {}), ...answeredBy });
      return knowledgeToolResult(evidence, fallback);
    } catch (error) {
      logEvent("warn", "knowledge.search_failed", { businessId, error });
      return knowledgeToolResult(null, fallback);
    }
  }

  // A question the receptionist couldn't answer goes on the business's list of
  // questions to answer. In the background: the reply never waits for it, and
  // a failed save only logs.
  function saveUnansweredQuestion(question: string): void {
    void Promise.resolve()
      .then(() => recordUnansweredQuestion(domain, {
        businessId,
        question,
        channel,
        ...(context.callId ? { callId: context.callId } : {}),
        ...(context.conversationId ? { conversationId: context.conversationId } : {}),
        ...answeredBy,
      }))
      .catch((error: unknown) => logEvent("warn", "knowledge.unanswered_question_failed", { businessId, error }));
  }

  const tools: ToolSet = {
    getBusinessHours: tool({
      // A receptionist with hours of its own (ownHours) gets its own here, so the tool says so.
      description: snapshot.ownHours
        ? "Get your own weekly opening hours, which are yours rather than the business's, the business's upcoming closures, and whether you're open right now."
        : "Get the business's weekly opening hours, upcoming closures, and whether it is open right now.",
      inputSchema: z.object({}),
      execute: async () => {
        const now = DateTime.now().setZone(timezone);
        return {
          timezone,
          now: now.toFormat("cccc h:mm a"),
          // The same rule the business's public profile page shows.
          openNow: openStatus(snapshot.hours, snapshot.closures, timezone, now.toJSDate()).openNow,
          configured: snapshot.hours.length > 0,
          weekly: weeklyHours(snapshot),
          upcomingClosures: upcomingClosures(snapshot, now),
          ...(ownHours ? { ownHours: true } : {}),
        };
      },
    }),

    getBusinessServices: tool({
      description: "List the services the business offers, with duration and a short description. When the business lists none, it returns what the knowledge base says the business offers.",
      inputSchema: z.object({}),
      execute: async () => {
        const services = serviceFacts(snapshot);
        // Without a services list, "what do you offer" is answered from the
        // business's documents and website, in this same tool call.
        return services.length ? { services } : { services, knowledge: await searchKnowledge(OFFERINGS_QUERY) };
      },
    }),

    searchKnowledge: tool({
      description: "Look up any business-specific fact not in your instructions: prices, policies, parking, payment methods, what to bring, the address of a web page such as the documentation, and so on. Never guess. Make the query self-contained.",
      inputSchema: z.object({ query: z.string() }),
      execute: async ({ query }) => await searchKnowledge(query),
    }),

    takeMessage: tool({
      description: "Save a message for the team to follow up on: a callback request, a question you couldn't answer, or anything the caller wants passed on. Get their name and a callback number first.",
      inputSchema: z.object({
        message: z.string().describe("What the caller needs, summarized for staff."),
        callerName: z.string().optional(),
        callbackPhone: phone.optional(),
        urgency: z.enum(["low", "normal", "urgent"]).optional(),
        callbackWindow: z.string().optional().describe("When the caller prefers to be called back, in their words."),
      }),
      execute: async (input) => {
        const callbackPhone = input.callbackPhone?.trim() || context.callerPhone;
        return await takeMessageForStaff(domain, {
          businessId,
          message: input.message,
          channel,
          ...(callbackPhone ? { callbackPhone } : {}),
          ...(input.callerName ? { callerName: input.callerName } : {}),
          ...(input.urgency ? { urgency: input.urgency } : {}),
          ...(input.callbackWindow ? { callbackWindow: input.callbackWindow } : {}),
          ...(context.callId ? { callId: context.callId } : {}),
          ...(context.conversationId ? { conversationId: context.conversationId } : {}),
          ...answeredBy,
        });
      },
    }),
  };

  if (bookingMode === "instant") {
    tools.findAvailability = tool({
      description: "Find open appointment times for one service on one date. Never state availability without calling this. Don't use it to recheck a time the caller already accepted; bookAppointment checks that.",
      inputSchema: z.object({
        serviceName: z.string().describe("One of the business's services."),
        date: z.string().describe("Date as YYYY-MM-DD in the business's timezone."),
        preferredTime: z.string().optional().describe("Preferred start time as HH:mm (24-hour)."),
      }),
      execute: async ({ serviceName, date, preferredTime }) => {
        const [hour, minute] = (preferredTime ?? "").split(":").map(Number);
        const callerPhone = callerTextable ? context.callerPhone : undefined;
        const [result, smsConsentOnFile] = await Promise.all([
          findOpenings(domain, {
            businessId,
            serviceName,
            date,
            timezone,
            // The view's hours pick the times to try; the backend checks each against the answering receptionist's.
            hours: snapshot.hours,
            ...answeredBy,
            ...(Number.isFinite(hour) ? { preferredHour24: hour, preferredMinute: Number.isFinite(minute) ? minute : 0 } : {}),
            ...(context.callId ? { callId: context.callId } : {}),
          }),
          // The caller's answer on file, so the agent asks about texts only once.
          callerPhone ? getSmsConsentOnFile(domain, { businessId, phone: callerPhone }).catch(() => undefined) : undefined,
        ]);
        const answer = withSchedulerNotes(result.ok && smsConsentOnFile ? { ...result, smsConsentOnFile } : result);
        // An empty day says why, so the agent doesn't call it fully booked when it isn't.
        if (!answer.ok || answer.openings.length || !isReason(answer.reason)) return answer;
        return { ...answer, reason: unavailableMessage(answer.reason, ownHours, true) };
      },
    });
    tools.bookAppointment = tool({
      description: "Book an appointment once the caller accepts a time you offered. It checks the time is still open, so don't call findAvailability again first.",
      inputSchema: z.object({
        serviceName: z.string(),
        startsAt: z.string().describe("A startsAt value from findAvailability, or the accepted time as YYYY-MM-DDTHH:mm in the business's timezone."),
        contactName: z.string().optional().describe("The caller's name. Required to book."),
        contactPhone: phone.optional().describe("Required when the caller's number isn't already known."),
        contactEmail: z.string().optional().describe("The caller's email address, spelled back to them. Only when findAvailability says the service needs it."),
      }),
      execute: async (input) => {
        const contactPhone = input.contactPhone?.trim() || context.callerPhone;
        if (!input.contactName?.trim()) return { ok: false, reason: "Ask for the caller's name before booking." };
        if (!contactPhone) return { ok: false, reason: "Ask for a phone number before booking." };
        const start = startTime(input.startsAt);
        if (!start.ok) return start;
        const { startsAt } = start;
        // Already booked for this caller, by an earlier or repeated request:
        // report that booking rather than call the caller's own slot taken.
        // Only the call's own number counts: a typed or spoken one would let
        // anyone learn whose appointment a time holds. Without it, only this
        // call's own booking counts.
        const existing = context.callerPhone && contactPhone === context.callerPhone
          ? await findCallerBooking(domain, { businessId, serviceName: input.serviceName, startsAt, contactPhone })
          : context.callId ? await findCallBooking(domain, { businessId, callId: context.callId, serviceName: input.serviceName, startsAt }) : undefined;
        if (existing) return existing;
        const opening = await checkOpening(domain, { businessId, serviceName: input.serviceName, startsAt, timezone, ...answeredBy, ...(context.callId ? { callId: context.callId } : {}) });
        if (!opening.ok) return { ok: false, reason: `${opening.reason} Check the service name with getBusinessServices.` };
        if (!opening.available) return { ok: false, reason: unavailableMessage(isReason(opening.reason) ? opening.reason : "taken", ownHours) };
        const booked = await bookForCaller(domain, {
          businessId,
          serviceName: input.serviceName,
          startsAt,
          timezone,
          contactPhone,
          channel,
          ...answeredBy,
          ...(input.contactName ? { contactName: input.contactName } : {}),
          ...(input.contactEmail?.trim() ? { contactEmail: input.contactEmail.trim() } : {}),
          ...(context.callId ? { callId: context.callId } : {}),
        });
        // Another booking can take the time between the check and the booking.
        if (!booked.ok) return "unavailableReason" in booked && isReason(booked.unavailableReason) ? { ok: false, reason: unavailableMessage(booked.unavailableReason, ownHours) } : booked;
        // An answer about texts on this call covers only the number calling.
        return callerTextable && contactPhone !== context.callerPhone
          ? { ...booked, textConfirmation: "This booking is under another number than the one calling. The caller's answer about texts doesn't cover it, so don't say texts will come for it." }
          : booked;
      },
    });
  }

  // Its own tool, so the answer counts whenever the caller gives it: GPT-Live
  // often asks about texts only after the booking or cancellation is done.
  const callId = context.callId;
  if (callerTextable && callId && bookingMode !== "off") {
    tools.recordTextPreference = tool({
      description: "Save the caller's answer as soon as they say whether they want texts about their appointments, before or after booking or cancelling. A yes to a time or to booking isn't a yes to texts.",
      inputSchema: z.object({ answer: z.enum(["agreed", "declined"]) }),
      execute: async ({ answer }) => {
        const onFile = await recordTextConsentForCaller(domain, { businessId, callId, callerPhone: context.callerPhone!, answer });
        if (!onFile) return { ok: false, reason: "The answer could not be saved." };
        const result = onFile === "subscribed" ? "Saved: the number calling will get texts about appointments booked under it." : onFile === "declined" ? "Saved: the number calling won't get texts about its appointments." : "This number opted out of texts, so it won't get any.";
        return { ok: true, smsConsentOnFile: onFile, result };
      },
    });
  }

  if (bookingMode === "request") {
    tools.requestAppointment = tool({
      description: "Pass an appointment request to the team, who will confirm the time with the caller. Collect the service, preferred day and time, name, and callback number first.",
      inputSchema: z.object({
        serviceName: z.string(),
        preferredTime: z.string().describe("The caller's preferred day and time, in their words."),
        callerName: z.string(),
        callbackPhone: phone.optional(),
        notes: z.string().optional(),
      }),
      execute: async (input) => {
        const callbackPhone = input.callbackPhone?.trim() || context.callerPhone;
        if (!callbackPhone) return { ok: false, reason: "Ask for a callback number first." };
        const message = [`Appointment request: ${input.serviceName}`, `Preferred time: ${input.preferredTime}`, input.notes ? `Notes: ${input.notes}` : ""].filter(Boolean).join("\n");
        return await takeMessageForStaff(domain, {
          businessId,
          message,
          channel,
          callbackPhone,
          callerName: input.callerName,
          ...(context.callId ? { callId: context.callId } : {}),
          ...(context.conversationId ? { conversationId: context.conversationId } : {}),
          ...answeredBy,
        });
      },
    });
  }

  // Changing an appointment identifies the caller by their phone number, so it
  // is only offered when the call itself carries a trusted number. A business
  // that requires a keypad PIN also needs a call that can take one.
  const changePolicy = normalizeAppointmentChangePolicy(snapshot.appointmentChangePolicy);
  const callerPhone = context.callerPhone;
  const passcodeRequired = changePolicy.verificationMode === "passcode_required";
  const collectPasscode = context.callControl?.collectPasscode?.bind(context.callControl);
  if (callerPhone && changePolicy.enabled && changePolicy.verificationMode !== "operator_only" && (!passcodeRequired || collectPasscode) && bookingMode !== "off") {
    tools.lookupAppointmentForChange = tool({
      description: "Check whether this caller's number has upcoming appointments before cancelling or rescheduling. It does not reveal appointment details.",
      inputSchema: z.object({}),
      execute: async () => await lookupCallerAppointments(domain, { businessId, callerPhone }),
    });
    tools.verifyAppointmentForChange = tool({
      description: "Verify the appointment before any change, with one fact the caller gives: its date and time, or its service. The call's number already identifies the caller, so their name isn't needed.",
      inputSchema: z.object({
        action: z.enum(["cancel", "reschedule"]),
        appointmentStartsAt: z.string().optional().describe("The appointment time as the caller described it."),
        serviceName: z.string().optional(),
      }),
      execute: async (input) => withConsentOnFile(await verifyCallerForChange(domain, {
        businessId,
        callerPhone,
        action: input.action,
        ...(input.appointmentStartsAt ? { appointmentStartsAt: input.appointmentStartsAt } : {}),
        ...(input.serviceName ? { serviceName: input.serviceName } : {}),
        // A PIN accepted earlier on this call counts; one from another call doesn't.
        ...(context.callId ? { callId: context.callId } : {}),
      })),
    });
    if (passcodeRequired && collectPasscode) {
      // The caller types the PIN on the keypad, which only the call controller
      // hears, so the PIN never reaches the agent, the voice model or the transcript.
      tools.requestKeypadPasscode = tool({
        description: "Start the keypad PIN check when verifyAppointmentForChange says a PIN is required. The caller types their PIN on the phone keypad; you never see it, and the result comes in a later request.",
        inputSchema: z.object({ verificationId: z.string() }),
        execute: async ({ verificationId }) => {
          const started = await collectPasscode(async (passcode) => {
            const result = withConsentOnFile(await verifyCallerChangePasscode(domain, { businessId, verificationId, passcode }));
            const status = result.ok ? "accepted" : result.status === "passcode_pending" ? "retry" : "failed";
            return { status, result, ...(result.attemptsLeft !== undefined ? { attemptsLeft: result.attemptsLeft } : {}), ...(result.reason ? { reason: result.reason } : {}) };
          });
          return started ? { ok: true, waitingForKeypad: true } : { ok: false, reason: "The call can't take a PIN right now, so the change can't be verified." };
        },
      });
    } else {
      tools.sendAppointmentChangeOtp = tool({
        description: "Text the caller a one-time code when verifyAppointmentForChange says a code is required.",
        inputSchema: z.object({ verificationId: z.string() }),
        execute: async ({ verificationId }) => await issueAppointmentChangeOtp(domain, { businessId, verificationId }),
      });
      tools.verifyAppointmentChangeOtp = tool({
        description: "Check the one-time code the caller reads back.",
        inputSchema: z.object({ verificationId: z.string(), code: z.string() }),
        execute: async ({ verificationId, code }) => withConsentOnFile(await verifyCallerChangeCode(domain, { businessId, verificationId, code })),
      });
    }
    if (changePolicy.allowCancel) {
      tools.cancelAppointment = tool({
        description: "Cancel the verified appointment. Only after the caller explicitly confirms they want it cancelled now.",
        inputSchema: z.object({
          appointmentId: z.string(),
          verificationId: z.string(),
          finalConfirmation: z.boolean(),
        }),
        execute: async (input) => {
          const result = withConsentOnFile(await cancelForCaller(domain, { businessId, callerPhone, ...input, ...(context.callId ? { callId: context.callId } : {}) }));
          return "smsConsentOnFile" in result && result.smsConsentOnFile === "subscribed" ? { ...result, textConfirmation: "The caller will get a text confirming the cancellation." } : result;
        },
      });
    }
    if (changePolicy.allowReschedule && bookingMode === "instant") {
      tools.rescheduleAppointment = tool({
        description: "Move the verified appointment to a new time that findAvailability returned. Only after the caller explicitly confirms the new time.",
        inputSchema: z.object({ appointmentId: z.string(), verificationId: z.string(), startsAt: z.string(), finalConfirmation: z.boolean() }),
        execute: async (input) => {
          const start = startTime(input.startsAt);
          if (!start.ok) return start;
          const result = await rescheduleForCaller(domain, { businessId, callerPhone, ...input, startsAt: start.startsAt, ...answeredBy });
          return !result.ok && "unavailableReason" in result && isReason(result.unavailableReason) ? { ok: false, reason: unavailableMessage(result.unavailableReason, ownHours) } : result;
        },
      });
    }
  }

  // Offered next to cancelAppointment too, for an appointment the caller's
  // number doesn't find or verify.
  if (bookingMode !== "off") {
    tools.requestAppointmentCancellation = tool({
      description: "Pass the caller's request to cancel an appointment to the team, when you can't cancel it yourself. It doesn't cancel anything: the team does. Get the caller's name and what they know of the appointment (date, time, service) first.",
      inputSchema: z.object({
        callerName: z.string().describe("The name the appointment was booked under."),
        appointmentStartsAt: z.string().optional().describe("The appointment's date as YYYY-MM-DD, or date and time as YYYY-MM-DDTHH:mm, in the business's timezone."),
        serviceName: z.string().optional(),
        callbackPhone: phone.optional().describe("The number the appointment was booked with, if the caller gives it."),
        notes: z.string().optional(),
      }),
      execute: async (input) => {
        if (!input.callerName.trim()) return { ok: false, reason: "Ask for the name the appointment was booked under." };
        const callbackPhone = input.callbackPhone?.trim() || context.callerPhone;
        const saved = await requestCancellationForCaller(domain, {
          businessId,
          channel,
          timezone,
          callerName: input.callerName,
          ...(input.appointmentStartsAt ? { appointmentStartsAt: input.appointmentStartsAt } : {}),
          ...(input.serviceName ? { serviceName: input.serviceName } : {}),
          ...(input.notes ? { notes: input.notes } : {}),
          ...(callbackPhone ? { callbackPhone } : {}),
          ...(context.callId ? { callId: context.callId } : {}),
          ...(context.conversationId ? { conversationId: context.conversationId } : {}),
          ...answeredBy,
        });
        return { ...saved, cancelled: false, status: "The request is saved for the team. The appointment is still booked until the team cancels it." };
      },
    });
  }

  // A website chat with live chat on brings a person into the chat instead of transferring.
  const liveChat = context.liveChat;
  const conversationId = context.conversationId;
  // A search rarely comes back empty: it returns the closest passages even when
  // none answers. So the receptionist says what it couldn't answer. Calls get
  // theirs from the call summary instead (the worker's finalizeSession job),
  // since GPT-Live can say it doesn't know without asking this agent. Prospect
  // demos aren't the business's visitors, so they're skipped.
  if (channel === "web_chat" && !context.intakeOnly) {
    tools.noteUnansweredQuestion = tool({
      description: "Save a visitor's question about the business that your tools and the business facts can't answer, so the team can add the answer. Call it before you tell them you don't have that information. Give the question as one short, self-contained sentence.",
      inputSchema: z.object({ question: z.string() }),
      execute: async ({ question }) => {
        saveUnansweredQuestion(question);
        return { noted: true };
      },
    });
  }

  if (offersLiveChat(context) && liveChat && conversationId) {
    tools.requestTeamMember = tool({
      description: "Ask someone from the team to join this chat, when the visitor asks for a person or a rule says to transfer them. The team gets an alert and replies in this chat. Only works during opening hours, or at any time when the business has set none.",
      inputSchema: z.object({ reason: z.string().optional().describe("What the visitor needs, in a few words, for the team's alert.") }),
      execute: async ({ reason }) => {
        // Says whether a visitor who asked for a person got one, without the reason they gave.
        if (snapshot.hours.length && !isBusinessOpen(snapshot)) {
          logEvent("info", "widget.team_request", { businessId, conversationId, outcome: "closed" });
          return { ok: false, reason: "It's outside opening hours, so nobody from the team can join the chat now." };
        }
        const outcome = await requestTeamForWidgetChat(domain, { businessId, conversationId, locale: liveChat.locale, ...(reason?.trim() ? { reason } : {}) });
        logEvent("info", "widget.team_request", { businessId, conversationId, outcome: outcome.ok ? "requested" : outcome.reason });
        if (outcome.ok) {
          liveChat.onTeamRequested?.();
          return { ok: true, status: `The team was alerted. Someone should join this chat within ${outcome.waitMinutes} minutes. If nobody does, the chat comes back to you and the visitor is asked for a name and number for a callback.` };
        }
        return outcome.reason === "team_has_chat"
          ? { ok: false, reason: "The team already has this chat, or was already asked to join it." }
          : { ok: false, reason: "The team couldn't be asked to join this chat." };
      },
    });
  }

  // A website chat that runs a survey saves each answer as the visitor gives it.
  if (channel === "web_chat" && context.surveyChat) Object.assign(tools, createSurveyChatTools({ domain, businessId, conversationId, chat: context.surveyChat }));
  Object.assign(tools, createInfoPackageTools(context));
  // More listed receptionists than the prompt names: the rest are found when someone asks for one.
  Object.assign(tools, createReceptionistSearchTools(context));
  Object.assign(tools, createWebAddressTools(context, searchKnowledge));

  const callControl = context.callControl;
  const transfer = context.intakeOnly ? undefined : callControl?.transfer?.bind(callControl);
  if (transfer) {
    tools.transferCall = tool({
      description: "Transfer the call to a person at the business when the transfer rules allow it and the caller asks for a person or has an urgent problem.",
      inputSchema: z.object({
        callerRequested: z.boolean().describe("True only if the caller explicitly asked for a person."),
        urgent: z.boolean().describe("True only if the caller described an urgent situation."),
        reason: z.string().optional(),
      }),
      execute: async (input) => {
        const destination = snapshot.transferPolicy.transferNumber;
        if (!destination || !isTransferPermitted(snapshot, input)) return { ok: false, reason: "Transfers aren't allowed right now. Offer to take a message." };
        const started = await transfer(destination);
        return started ? { ok: true, transferring: true } : { ok: false, reason: "The transfer couldn't be started. Offer to take a message." };
      },
    });
  }
  if (callControl) {
    tools.endCall = tool({
      description: "End the call. Use the reason caller_finished when the caller is done or is saying goodbye: the voice model says goodbye when it hears the call is ending, so don't write a reply. Use spam or abuse for a spam or abusive call.",
      inputSchema: z.object({ reason: z.enum(["caller_finished", "spam", "abuse"]) }),
      execute: async ({ reason }) => {
        await callControl.hangup(reason);
        return { ok: true };
      },
    });
  }

  return tools;
}
