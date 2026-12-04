import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Quick rating" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "quick_rating",
  version: 1,
  group: "general",
  names: {
    en: "Quick rating",
    fr: "Évaluation rapide",
    es: "Valoración rápida",
    sr: "Brza ocena",
  },
  summaries: {
    en: "The shortest survey: one rating and one comment. Made for a QR sign at the door, the counter or the front desk.",
    fr: "Le sondage le plus court : une note et un commentaire. Conçu pour une affiche à code QR à l'entrée, au comptoir ou à l'accueil.",
    es: "La encuesta más corta: una calificación y un comentario. Pensada para un cartel con código QR en la entrada, el mostrador o la recepción.",
    sr: "Najkraća anketa: jedna ocena i jedan komentar. Za natpis sa QR kodom na ulazu, pultu ili recepciji.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear how your experience with us was today",
      opening: "Thank you for taking a moment to rate your experience with us.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "experience", operator: "at_most", value: 2 },
          say: "I'm sorry your experience fell short. The team reads every answer. Thank you for telling us.",
        },
      ],
      questions: [
        {
          key: "experience",
          label: "Experience",
          ask: "On a scale of 1 to 5, how was your experience with us today?",
          type: "rating",
          required: true,
          lowLabel: "very poor",
          highLabel: "excellent",
          keypad: true,
        },
        {
          key: "comment",
          label: "Comment",
          ask: "Is there anything you'd like to tell us about it?",
          type: "text",
          required: false,
        },
      ],
      maxMinutes: 1,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir comment s'est passée votre expérience avec nous aujourd'hui",
      opening: "Merci de prendre un moment pour évaluer votre expérience avec nous.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "experience", operator: "at_most", value: 2 },
          say: "Nous sommes désolés que votre expérience n'ait pas été à la hauteur. L'équipe lit chaque réponse. Merci de nous en avoir fait part.",
        },
      ],
      questions: [
        {
          key: "experience",
          label: "Expérience",
          ask: "Sur une échelle de 1 à 5, comment s'est passée votre expérience avec nous aujourd'hui ?",
          type: "rating",
          required: true,
          lowLabel: "très mauvaise",
          highLabel: "excellente",
          keypad: true,
        },
        {
          key: "comment",
          label: "Commentaire",
          ask: "Y a-t-il quelque chose que vous aimeriez nous dire à ce sujet ?",
          type: "text",
          required: false,
        },
      ],
      maxMinutes: 1,
    },
  },
};

export default template;
