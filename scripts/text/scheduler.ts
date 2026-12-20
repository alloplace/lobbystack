// The text eval's stand-in for where a business's services book: Calendly,
// Cal.com or the business's own calendar in the app
// (docs/features/sms-replies-testing.md). The eval gives it to the
// receptionist's booking tools in place of the database
// (AgentToolContext.booking), so a conversation can book without a
// database or a scheduler account, and the eval can see what was booked.

import type { BookingHooks } from "@lobbystack/agent-core";
import { candidateStartTimes, isPlainEmailAddress, openingDisplayTime, schedulerBookingConfirmation, SchedulerEmailRequiredError, schedulerEmailReason, schedulerLabel, UNAVAILABLE_REASON_TEXT } from "@lobbystack/domain";
import type { BusinessContextSnapshot } from "@lobbystack/shared";

/** Where the stand-in books: Calendly or Cal.com, which need an email address and confirm by email, or the business's own calendar, which needs neither. */
export type SchedulerProvider = "calendly" | "calcom" | "calendar";

/** A booking the receptionist made with the stand-in. */
export type StandInBooking = { serviceName: string; startsAt: string; contactPhone: string; contactName?: string; contactEmail?: string };

const NOT_OFFERED = { ok: false as const, reason: "Service is not available." };

/** The date, YYYY-MM-DD, and the time, HH:mm, that a moment falls on in a timezone. */
export function localDateTime(startsAt: string, timezone: string): { date: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(startsAt)).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/**
 * A scheduler open every half hour of the business's opening hours, less the
 * times it has booked. Calendly and Cal.com need a plain email address to
 * book, as Calendly always does and Cal.com does unless its event type says
 * otherwise, and confirm by email; the business's own calendar books with
 * the phone number alone. It answers in the words of the domain functions it
 * stands in for (findOpenings, checkOpening and bookForCaller), so the
 * receptionist reads what it would read with a real one.
 */
export function standInScheduler(snapshot: Pick<BusinessContextSnapshot, "services" | "hours">, provider: SchedulerProvider, now: () => Date = () => new Date()): { hooks: BookingHooks; bookings: StandInBooking[] } {
  const bookings: StandInBooking[] = [];
  const offered = (name: string) => snapshot.services.find((service) => service.name.toLowerCase() === name.trim().toLowerCase());
  const sameTime = (left: string, right: string) => Date.parse(left) === Date.parse(right);
  const openTimes = (input: { date: string; timezone: string; durationMinutes: number; preferredMinutes?: number }) =>
    candidateStartTimes({ ...input, hours: snapshot.hours, now: now() }).filter((startsAt) => !bookings.some((booking) => sameTime(booking.startsAt, startsAt)));
  const isOpen = (service: { durationMinutes: number }, startsAt: string, timezone: string) =>
    openTimes({ date: localDateTime(startsAt, timezone).date, timezone, durationMinutes: service.durationMinutes }).some((open) => sameTime(open, startsAt));
  const hooks: BookingHooks = {
    findOpenings: async (input) => {
      const service = offered(input.serviceName);
      if (!service) return NOT_OFFERED;
      const preferred = input.preferredHour24 !== undefined ? { preferredMinutes: input.preferredHour24 * 60 + (input.preferredMinute ?? 0) } : {};
      const times = openTimes({ date: input.date, timezone: input.timezone, durationMinutes: service.durationMinutes, ...preferred }).slice(0, input.limit ?? 3);
      return {
        ok: true as const,
        serviceName: service.name,
        date: input.date,
        timezone: input.timezone,
        openings: [...times].sort().map((startsAt) => ({ startsAt, displayTime: openingDisplayTime(startsAt, input.timezone) })),
        // A scheduler that has no time that day says it's taken (schedulerDayOpenings), and so does the stand-in's own calendar.
        ...(times.length ? {} : { reason: "taken" as const }),
        ...(provider === "calendar" ? {} : { bookedIn: schedulerLabel(provider), needsEmail: true as const }),
      };
    },
    findCallerBooking: async (input) => {
      const index = bookings.findIndex((booking) => booking.serviceName.toLowerCase() === input.serviceName.trim().toLowerCase() && sameTime(booking.startsAt, input.startsAt) && booking.contactPhone === input.contactPhone);
      const booking = bookings[index];
      return booking ? { ok: true as const, appointmentId: `apt_eval_${index + 1}`, serviceName: booking.serviceName, startsAt: input.startsAt, alreadyBooked: true as const } : undefined;
    },
    // A text conversation has no call.
    findCallBooking: async () => undefined,
    checkOpening: async (input) => {
      const service = offered(input.serviceName);
      if (!service) return NOT_OFFERED;
      return isOpen(service, input.startsAt, input.timezone)
        ? { ok: true as const, serviceName: service.name, available: true as const }
        : { ok: true as const, serviceName: service.name, available: false as const, reason: "taken" as const };
    },
    bookForCaller: async (input) => {
      const service = offered(input.serviceName);
      if (!service) return NOT_OFFERED;
      // A scheduler's address first, as bookInScheduler checks it before it books.
      const email = input.contactEmail?.trim();
      if (provider !== "calendar" && (!email || !isPlainEmailAddress(email))) return { ok: false as const, reason: schedulerEmailReason(new SchedulerEmailRequiredError(provider, email ? "incomplete" : "missing")) };
      if (!isOpen(service, input.startsAt, input.timezone)) return { ok: false as const, reason: UNAVAILABLE_REASON_TEXT.taken, unavailableReason: "taken" as const };
      bookings.push({ serviceName: service.name, startsAt: input.startsAt, contactPhone: input.contactPhone, ...(input.contactName ? { contactName: input.contactName } : {}), ...(email ? { contactEmail: email } : {}) });
      const booked = { ok: true as const, appointmentId: `apt_eval_${bookings.length}`, serviceName: service.name, startsAt: input.startsAt };
      // The business's own calendar says nothing more, as bookForCaller says nothing of its texts.
      return provider === "calendar" ? booked : { ...booked, confirmation: schedulerBookingConfirmation(provider) };
    },
  };
  return { hooks, bookings };
}
