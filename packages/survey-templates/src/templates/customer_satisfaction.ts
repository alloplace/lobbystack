import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Customer satisfaction" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "customer_satisfaction",
  version: 1,
  group: "general",
  names: {
    en: "Customer satisfaction",
    fr: "Satisfaction de la clientèle",
    es: "Satisfacción del cliente",
    sr: "Zadovoljstvo klijenata",
  },
  summaries: {
    en: "After a visit, a job or a call: how satisfied people are, why, and whether they got what they needed.",
    fr: "Après une visite, des travaux ou un appel : le degré de satisfaction, pourquoi, et si la personne a obtenu ce dont elle avait besoin.",
    es: "Después de una visita, un trabajo o una llamada: qué tan satisfechas están las personas, por qué y si obtuvieron lo que necesitaban.",
    sr: "Posle posete, posla ili poziva: koliko su ljudi zadovoljni, zašto i da li su dobili ono što im je trebalo.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear how satisfied you are with your recent experience with us",
      opening: "Thank you for taking a moment to tell us about your recent experience with us.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "overall", operator: "at_most", value: 2 },
          say: "I'm sorry your experience fell short. The team reads every answer. Thank you for telling us.",
        },
      ],
      questions: [
        {
          key: "overall",
          label: "Overall satisfaction",
          ask: "On a scale of 1 to 5, how satisfied are you with your recent experience with us?",
          type: "rating",
          required: true,
          lowLabel: "very dissatisfied",
          highLabel: "very satisfied",
          keypad: true,
        },
        {
          key: "reason",
          label: "Reason for the rating",
          ask: "What is the main reason for your rating?",
          type: "text",
          required: false,
        },
        {
          key: "got_needed",
          label: "Got what they needed",
          ask: "Did you get everything you needed?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "follow_up",
          label: "Follow-up",
          ask: "May someone from the team contact you to put things right?",
          type: "yes_no",
          required: false,
          onlyIf: { question: "overall", operator: "at_most", value: 3 },
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Connaître votre degré de satisfaction à l'égard de votre récente expérience avec nous",
      opening: "Merci de prendre un moment pour nous parler de votre récente expérience avec nous.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "overall", operator: "at_most", value: 2 },
          say: "Nous sommes désolés que votre expérience n'ait pas été à la hauteur. L'équipe lit chaque réponse. Merci de nous en avoir fait part.",
        },
      ],
      questions: [
        {
          key: "overall",
          label: "Satisfaction globale",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard de votre récente expérience avec nous ?",
          type: "rating",
          required: true,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "reason",
          label: "Raison de la note",
          ask: "Quelle est la principale raison de votre note ?",
          type: "text",
          required: false,
        },
        {
          key: "got_needed",
          label: "A obtenu ce qu'il fallait",
          ask: "Avez-vous obtenu tout ce dont vous aviez besoin ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "follow_up",
          label: "Suivi",
          ask: "Une personne de l'équipe peut-elle communiquer avec vous pour corriger la situation ?",
          type: "yes_no",
          required: false,
          onlyIf: { question: "overall", operator: "at_most", value: 3 },
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 2,
    },
  },
};

export default template;
