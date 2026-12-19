import {
  cancelForCaller,
  issueAppointmentChangeOtp,
  lookupCallerAppointments,
  requestCancellationForCaller,
  rescheduleForCaller,
  verifyCallerChangeCode,
  verifyCallerChangePasscode,
  verifyCallerForChange,
  type SmsConsentOnFile,
} from "@lobbystack/domain";
import { normalizeAppointmentChangePolicy, type AppointmentChangePolicy, type BookingMode } from "@lobbystack/shared";
import { tool, type ToolSet } from "ai";
import { z } from "zod";

import type { AgentToolContext } from "./tools";

// The tools that cancel or move an appointment, or pass a request to cancel
// one to the team. They live apart from createReceptionistTools (tools.ts) to
// keep that function inside its size budget (scripts/module-size-budget.json)
// as the text channel joins it. tools.ts adds them where they always stood, so
// the agent sees its tools in the same order.

const phone = z.string().describe("Phone number in E.164 format, for example +14165550134.");

/**
 * Whether a text conversation can verify a change under the business's
 * policy: only where the number and one fact about the appointment do. A
 * keypad PIN needs a call, and a texted code can't be checked on a later
 * text: each reply starts fresh, without the verification the code belongs
 * to, and verifying again replaces it. Those changes go to the team.
 */
export function textsVerifyChanges(policy: AppointmentChangePolicy): boolean {
  return policy.verificationMode === "phone_match_and_facts";
}

/** What createReceptionistTools works out once, for these tools to share. */
export type AppointmentChangeShared = {
  bookingMode: BookingMode;
  /** Whether the call's own number can get texts, so the caller's answer about them belongs on a result. */
  callerTextable: boolean;
  /** Reads a time in the business's timezone, and refuses one that has passed. */
  startTime: (value: string) => { ok: false; reason: string } | { ok: true; startsAt: string };
  /** What to tell the caller about a time that can't be booked, or undefined for anything that isn't such a reason. */
  unavailable: (reason: unknown) => string | undefined;
};

export function createAppointmentChangeTools(context: AgentToolContext, shared: AppointmentChangeShared): ToolSet {
  const { domain, snapshot, channel } = context;
  const businessId = snapshot.businessId;
  const timezone = snapshot.timezone;
  const { bookingMode, callerTextable, startTime, unavailable } = shared;
  // The receptionist answering, as createReceptionistTools names it in what it saves.
  const receptionistId = snapshot.receptionist?.id;
  const answeredBy = receptionistId ? { receptionistId } : {};
  // The caller's answer about texts goes on a result only when the call's own number can get them.
  const withConsentOnFile = <T extends object>(result: T & { smsConsentOnFile?: SmsConsentOnFile }) => {
    const { smsConsentOnFile, ...rest } = result;
    return callerTextable && smsConsentOnFile ? { ...rest, smsConsentOnFile } : rest;
  };
  const tools: ToolSet = {};

  // Changing an appointment identifies the caller by their phone number, so it
  // is only offered when the call itself carries a trusted number, or a text
  // came from it. A business that requires a keypad PIN also needs a call that
  // can take one, and a text conversation can't check a code (textsVerifyChanges).
  const changePolicy = normalizeAppointmentChangePolicy(snapshot.appointmentChangePolicy);
  const callerPhone = context.callerPhone;
  const passcodeRequired = changePolicy.verificationMode === "passcode_required";
  const collectPasscode = context.callControl?.collectPasscode?.bind(context.callControl);
  const verifiesHere = channel !== "sms" || textsVerifyChanges(changePolicy);
  if (callerPhone && changePolicy.enabled && changePolicy.verificationMode !== "operator_only" && (!passcodeRequired || collectPasscode) && verifiesHere && bookingMode !== "off") {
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
    } else if (channel !== "sms") {
      // A text verifies only where no code is asked for (textsVerifyChanges), so it never sends one.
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
          const unavailableReason = !result.ok && "unavailableReason" in result ? unavailable(result.unavailableReason) : undefined;
          return unavailableReason ? { ok: false, reason: unavailableReason } : result;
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

  return tools;
}
