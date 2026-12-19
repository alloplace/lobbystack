// What a quiet progress note tells GPT-Live a tool did while the caller's
// request isn't done yet (callController.ts's reportProgress). A tool that
// isn't here is named as it is.
export const PROGRESS: Record<string, string> = {
  findAvailability: "looked up open times",
  bookAppointment: "tried to book the appointment",
  requestAppointment: "tried to save the appointment request",
  requestAppointmentCancellation: "tried to save the cancellation request",
  lookupAppointmentForChange: "looked up the caller's appointment",
  verifyAppointmentForChange: "checked the caller's identity",
  sendAppointmentChangeOtp: "sent a verification code",
  verifyAppointmentChangeOtp: "checked the verification code",
  requestKeypadPasscode: "started the keypad PIN check",
  cancelAppointment: "tried to cancel the appointment",
  rescheduleAppointment: "tried to reschedule the appointment",
  recordTextPreference: "tried to save the caller's answer about texts",
  takeMessage: "tried to save the message",
  transferCall: "tried to transfer the call",
  searchKnowledge: "searched the business's documents",
  findWebAddress: "looked up the web address",
};
