import type { InterfaceLocale } from "@lobbystack/shared";

import type { CallTranscriptEmail, CallTranscriptTurn } from "./templates";

/**
 * The words of the email after a call (templates.ts's callTranscript), in
 * each dashboard language. They're kept apart from the template, which is
 * long enough without them.
 */
export type CallEmailCopy = {
  subject: { transcript: string; summary: string; testTranscript: string; testSummary: string };
  who: { visitor: string; unknown: string };
  heading: { named: (name: string) => string; visitor: string; unknown: string; test: string };
  /** `receptionist` labels the one that answered, shown when the business has several or it has its own location. */
  labels: { when: string; length: string; caller: string; call: string; summary: string; receptionist: string };
  channels: Record<CallTranscriptEmail["channel"], string>;
  notGiven: string;
  button: string;
  summaryOnly: string;
  transcript: string;
  speakers: Record<CallTranscriptTurn["speaker"], string>;
  /** What introduces a turn's translation, which says it's by AI, as the dashboard does. */
  translation: string;
  /** What stands in for a card or ID number someone said. */
  removed: { card: string; id: string };
  cut: string;
  reason: { gets: (app: string, business: string) => string; copy: string; stop: string; settings: string };
  outcome: {
    booked: (service: string, at: string) => string;
    scheduling: string;
    schedulingWith: (service: string) => string;
    schedulingWithAt: (service: string, at: string) => string;
    messageTaken: string;
    genericService: string;
    unspecifiedTime: string;
    none: string;
    dispositions: Record<"contactBlocked" | "abuse" | "spam" | "transferCompleted" | "transferBusy" | "transferFailed" | "voicemail" | "busy" | "noAnswer" | "technicalIssue" | "canceled" | "completed", string>;
  };
};

// The outcome sentences are the call page's (apps/admin/public/locales/*/calls.json).
export const CALL_EMAIL_COPY: Record<InterfaceLocale, CallEmailCopy> = {
  en: {
    subject: { transcript: "Call transcript", summary: "Call summary", testTranscript: "Test call transcript", testSummary: "Test call summary" },
    who: { visitor: "website visitor", unknown: "unknown caller" },
    heading: { named: (name) => `Call with ${name}`, visitor: "Website call with a visitor", unknown: "Call from an unknown caller", test: "Test call from the dashboard" },
    labels: { when: "When", length: "Length", caller: "Caller", call: "Call", summary: "Summary", receptionist: "Receptionist" },
    channels: { phone: "Phone call", website: "Website call", test: "Dashboard test call" },
    notGiven: "Not given",
    button: "Open the call",
    summaryOnly: "Open the call to read the whole conversation.",
    transcript: "Transcript",
    speakers: { caller: "Caller", assistant: "Assistant" },
    translation: "AI translation",
    removed: { card: "[card number removed]", id: "[ID number removed]" },
    cut: "The transcript stops here because it's long. The whole conversation is in the attached file and on the call's page.",
    reason: { gets: (app, business) => `You're receiving this email because your ${app} account gets an email after each call at ${business}.`, copy: "This copy stays in your mailbox after the dashboard deletes the transcript.", stop: "To stop these emails, go to", settings: "Settings > Notifications" },
    outcome: {
      booked: (service, at) => `Caller booked ${service} for ${at}.`,
      scheduling: "Caller started scheduling, but no appointment was confirmed.",
      schedulingWith: (service) => `Caller discussed scheduling ${service}, but no appointment was confirmed.`,
      schedulingWithAt: (service, at) => `Caller discussed scheduling ${service} for ${at}, but no appointment was confirmed.`,
      messageTaken: "Caller left a message for follow-up.",
      genericService: "an appointment",
      unspecifiedTime: "an unspecified time",
      none: "Caller asked questions, but no final outcome was captured yet.",
      dispositions: {
        contactBlocked: "Call was blocked before the assistant answered.",
        abuse: "AI ended this as an abusive call.",
        spam: "AI ended this as a spam call.",
        transferCompleted: "Call was transferred successfully.",
        transferBusy: "Transfer was attempted, but the destination line was busy.",
        transferFailed: "Transfer was attempted, but it did not complete successfully.",
        voicemail: "Call ended in voicemail or message capture.",
        busy: "Call ended because the line was busy.",
        noAnswer: "Call ended without an answer.",
        technicalIssue: "Call ended because of a technical issue before a final outcome was captured.",
        canceled: "Call was canceled before a final outcome was captured.",
        completed: "Call completed, but no booking outcome was captured.",
      },
    },
  },
  fr: {
    subject: { transcript: "Transcription d'appel", summary: "Résumé d'appel", testTranscript: "Transcription de l'appel test", testSummary: "Résumé de l'appel test" },
    who: { visitor: "visiteur du site web", unknown: "appelant inconnu" },
    heading: { named: (name) => `Appel avec ${name}`, visitor: "Appel d'un visiteur du site web", unknown: "Appel d'un appelant inconnu", test: "Appel test depuis le tableau de bord" },
    labels: { when: "Date", length: "Durée", caller: "Appelant", call: "Appel", summary: "Résumé", receptionist: "Réceptionniste" },
    channels: { phone: "Appel téléphonique", website: "Appel depuis le site web", test: "Appel test du tableau de bord" },
    notGiven: "Non indiqué",
    button: "Ouvrir l'appel",
    summaryOnly: "Ouvrez l'appel pour lire toute la conversation.",
    transcript: "Transcription",
    speakers: { caller: "Appelant", assistant: "Assistant" },
    translation: "Traduction par l'IA",
    removed: { card: "[numéro de carte retiré]", id: "[numéro d'identité retiré]" },
    cut: "La transcription s'arrête ici parce qu'elle est longue. La conversation complète se trouve dans le fichier joint et sur la page de l'appel.",
    reason: { gets: (app, business) => `Vous recevez ce courriel parce que votre compte ${app} reçoit un courriel après chaque appel chez ${business}.`, copy: "Cette copie reste dans votre boîte de réception même après la suppression de la transcription dans le tableau de bord.", stop: "Pour ne plus recevoir ces courriels, allez dans", settings: "Réglages > Notifications" },
    outcome: {
      booked: (service, at) => `L'appelant a réservé ${service} pour le ${at}.`,
      scheduling: "L'appelant a commencé la prise de rendez-vous, mais aucun rendez-vous n'a été confirmé.",
      schedulingWith: (service) => `L'appelant a discuté de la planification de ${service}, mais aucun rendez-vous n'a été confirmé.`,
      schedulingWithAt: (service, at) => `L'appelant a discuté de la planification de ${service} pour le ${at}, mais aucun rendez-vous n'a été confirmé.`,
      messageTaken: "L'appelant a laissé un message pour suivi.",
      genericService: "un rendez-vous",
      unspecifiedTime: "une heure non précisée",
      none: "L'appelant a posé des questions, mais aucun résultat final n'a encore été capturé.",
      dispositions: {
        contactBlocked: "L'appel a été bloqué avant que l'assistant réponde.",
        abuse: "L'IA a mis fin à cet appel pour comportement abusif.",
        spam: "L'IA a mis fin à cet appel comme appel indésirable.",
        transferCompleted: "L'appel a été transféré avec succès.",
        transferBusy: "Un transfert a été tenté, mais la ligne de destination était occupée.",
        transferFailed: "Un transfert a été tenté, mais il n'a pas abouti.",
        voicemail: "L'appel s'est terminé par une boîte vocale ou une prise de message.",
        busy: "L'appel s'est terminé parce que la ligne était occupée.",
        noAnswer: "L'appel s'est terminé sans réponse.",
        technicalIssue: "L'appel s'est terminé à cause d'un problème technique avant qu'un résultat final ne soit capturé.",
        canceled: "L'appel a été annulé avant qu'un résultat final ne soit capturé.",
        completed: "L'appel s'est terminé, mais aucun résultat de réservation n'a été capturé.",
      },
    },
  },
  es: {
    subject: { transcript: "Transcripción de llamada", summary: "Resumen de llamada", testTranscript: "Transcripción de la llamada de prueba", testSummary: "Resumen de la llamada de prueba" },
    who: { visitor: "visitante del sitio web", unknown: "cliente sin identificar" },
    heading: { named: (name) => `Llamada con ${name}`, visitor: "Llamada de un visitante del sitio web", unknown: "Llamada de un cliente sin identificar", test: "Llamada de prueba desde el panel" },
    labels: { when: "Fecha", length: "Duración", caller: "Cliente", call: "Llamada", summary: "Resumen", receptionist: "Recepcionista" },
    channels: { phone: "Llamada telefónica", website: "Llamada desde el sitio web", test: "Llamada de prueba del panel" },
    notGiven: "No indicado",
    button: "Abrir la llamada",
    summaryOnly: "Abra la llamada para leer toda la conversación.",
    transcript: "Transcripción",
    speakers: { caller: "Cliente", assistant: "Asistente" },
    translation: "Traducción por IA",
    removed: { card: "[número de tarjeta eliminado]", id: "[número de identificación eliminado]" },
    cut: "La transcripción se detiene aquí porque es larga. La conversación completa está en el archivo adjunto y en la página de la llamada.",
    reason: { gets: (app, business) => `Recibe este correo porque su cuenta de ${app} recibe un correo después de cada llamada a ${business}.`, copy: "Esta copia se queda en su buzón aunque el panel elimine la transcripción.", stop: "Para dejar de recibir estos correos, vaya a", settings: "Configuración > Notificaciones" },
    outcome: {
      booked: (service, at) => `El cliente reservó ${service} para el ${at}.`,
      scheduling: "El cliente empezó a pedir una cita, pero no se confirmó ninguna.",
      schedulingWith: (service) => `El cliente habló de reservar ${service}, pero no se confirmó ninguna cita.`,
      schedulingWithAt: (service, at) => `El cliente habló de reservar ${service} para el ${at}, pero no se confirmó ninguna cita.`,
      messageTaken: "El cliente dejó un mensaje para que le devuelvan la llamada.",
      genericService: "una cita",
      unspecifiedTime: "una hora sin especificar",
      none: "El cliente hizo preguntas, pero aún no se ha registrado un resultado final.",
      dispositions: {
        contactBlocked: "La llamada se bloqueó antes de que respondiera el asistente.",
        abuse: "La IA finalizó la llamada por comportamiento abusivo.",
        spam: "La IA finalizó la llamada por ser spam.",
        transferCompleted: "La llamada se transfirió correctamente.",
        transferBusy: "Se intentó transferir la llamada, pero la línea de destino estaba ocupada.",
        transferFailed: "Se intentó transferir la llamada, pero no se completó.",
        voicemail: "La llamada terminó en el buzón de voz o con un mensaje.",
        busy: "La llamada terminó porque la línea estaba ocupada.",
        noAnswer: "La llamada terminó sin respuesta.",
        technicalIssue: "La llamada terminó por un problema técnico antes de registrar un resultado final.",
        canceled: "La llamada se canceló antes de registrar un resultado final.",
        completed: "La llamada terminó, pero no se registró ninguna reserva.",
      },
    },
  },
  sr: {
    subject: { transcript: "Transkript poziva", summary: "Rezime poziva", testTranscript: "Transkript probnog poziva", testSummary: "Rezime probnog poziva" },
    who: { visitor: "posetilac sajta", unknown: "nepoznat pozivalac" },
    heading: { named: (name) => `Poziv: ${name}`, visitor: "Poziv posetioca sajta", unknown: "Poziv nepoznatog pozivaoca", test: "Probni poziv iz kontrolne table" },
    labels: { when: "Vreme", length: "Trajanje", caller: "Pozivalac", call: "Poziv", summary: "Rezime", receptionist: "Recepcioner" },
    channels: { phone: "Telefonski poziv", website: "Poziv sa sajta", test: "Probni poziv iz kontrolne table" },
    notGiven: "Nije navedeno",
    button: "Otvori poziv",
    summaryOnly: "Otvorite poziv da biste pročitali ceo razgovor.",
    transcript: "Transkript",
    speakers: { caller: "Pozivalac", assistant: "Asistent" },
    translation: "AI prevod",
    removed: { card: "[broj kartice uklonjen]", id: "[identifikacioni broj uklonjen]" },
    cut: "Transkript se ovde prekida jer je dugačak. Ceo razgovor je u priloženoj datoteci i na stranici poziva.",
    reason: { gets: (app, business) => `Ovaj imejl ste dobili jer Vaš ${app} nalog dobija imejl posle svakog poziva upućenog firmi ${business}.`, copy: "Ova kopija ostaje u Vašem sandučetu i kada kontrolna tabla obriše transkript.", stop: "Da ne biste više dobijali ove imejlove, otvorite", settings: "Podešavanja > Obaveštenja" },
    outcome: {
      booked: (service, at) => `Pozivalac je zakazao: ${service}, za ${at}.`,
      scheduling: "Pozivalac je započeo zakazivanje, ali nijedan termin nije potvrđen.",
      schedulingWith: (service) => `Pozivalac je razgovarao o zakazivanju (${service}), ali nijedan termin nije potvrđen.`,
      schedulingWithAt: (service, at) => `Pozivalac je razgovarao o zakazivanju (${service}) za ${at}, ali nijedan termin nije potvrđen.`,
      messageTaken: "Pozivalac je ostavio poruku za povratni kontakt.",
      genericService: "termin",
      unspecifiedTime: "neodređeno vreme",
      none: "Pozivalac je postavljao pitanja, ali konačan ishod još nije zabeležen.",
      dispositions: {
        contactBlocked: "Poziv je blokiran pre nego što se asistent javio.",
        abuse: "AI je prekinuo ovaj poziv kao uvredljiv.",
        spam: "AI je prekinuo ovaj poziv kao neželjen.",
        transferCompleted: "Poziv je uspešno preusmeren.",
        transferBusy: "Pokušano je preusmeravanje, ali je odredišna linija bila zauzeta.",
        transferFailed: "Pokušano je preusmeravanje, ali nije uspešno završeno.",
        voicemail: "Poziv se završio govornom poštom ili ostavljenom porukom.",
        busy: "Poziv je završen jer je linija bila zauzeta.",
        noAnswer: "Poziv je završen bez odgovora.",
        technicalIssue: "Poziv je završen zbog tehničkog problema pre nego što je zabeležen konačan ishod.",
        canceled: "Poziv je otkazan pre nego što je zabeležen konačan ishod.",
        completed: "Poziv je završen, ali ishod zakazivanja nije zabeležen.",
      },
    },
  },
};
