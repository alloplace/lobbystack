import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Event feedback" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "event_feedback",
  version: 1,
  group: "general",
  names: {
    en: "Event feedback",
    fr: "Avis sur un événement",
    es: "Opinión sobre el evento",
    sr: "Utisci o događaju",
  },
  summaries: {
    en: "After an open day, a class, a meeting or a community event: what worked and what to change next time.",
    fr: "Après une journée portes ouvertes, un cours, une réunion ou un événement communautaire : ce qui a plu et ce qu'il faut changer la prochaine fois.",
    es: "Después de una jornada de puertas abiertas, una clase, una reunión o un evento comunitario: qué funcionó y qué cambiar la próxima vez.",
    sr: "Posle dana otvorenih vrata, časa, sastanka ili događaja u zajednici: šta je bilo dobro i šta promeniti sledeći put.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear what you thought of the event",
      opening: "Thank you for coming, and for taking a minute to tell us what you thought of the event.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [],
      questions: [
        {
          key: "overall",
          label: "Overall rating",
          ask: "On a scale of 1 to 5, how would you rate the event overall?",
          type: "rating",
          required: true,
          lowLabel: "very poor",
          highLabel: "excellent",
          keypad: true,
        },
        {
          key: "liked",
          label: "Liked most",
          ask: "What did you like most?",
          type: "text",
          required: false,
        },
        {
          key: "change",
          label: "What to change",
          ask: "What should we change next time?",
          type: "text",
          required: false,
        },
        {
          key: "again",
          label: "Would come again",
          ask: "Would you come to another event like this one?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir ce que vous avez pensé de l'événement",
      opening: "Merci de votre présence, et de prendre une minute pour nous dire ce que vous avez pensé de l'événement.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [],
      questions: [
        {
          key: "overall",
          label: "Note globale",
          ask: "Sur une échelle de 1 à 5, comment évaluez-vous l'événement dans l'ensemble ?",
          type: "rating",
          required: true,
          lowLabel: "très mauvais",
          highLabel: "excellent",
          keypad: true,
        },
        {
          key: "liked",
          label: "Ce qui a le plus plu",
          ask: "Qu'avez-vous le plus aimé ?",
          type: "text",
          required: false,
        },
        {
          key: "change",
          label: "Ce qu'il faut changer",
          ask: "Que devrions-nous changer la prochaine fois ?",
          type: "text",
          required: false,
        },
        {
          key: "again",
          label: "Reviendrait",
          ask: "Assisteriez-vous à un autre événement comme celui-ci ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
      ],
      maxMinutes: 2,
    },
  },
};

export default template;
