import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "After the job" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "after_the_job",
  version: 1,
  group: "home_services",
  names: {
    en: "After the job",
    fr: "Après les travaux",
    es: "Después del trabajo",
    sr: "Posle obavljenog posla",
  },
  summaries: {
    en: "After a service visit by a trade or a cleaner: the work, the timing, the explanation and the clean-up.",
    fr: "Après la visite d'un technicien ou d'une équipe d'entretien ménager : le travail, la ponctualité, les explications et le nettoyage.",
    es: "Después de la visita de un técnico o de un servicio de limpieza: el trabajo, la puntualidad, las explicaciones y la limpieza final.",
    sr: "Posle posete majstora ili službe za čišćenje: posao, tačnost, objašnjenja i čišćenje posle rada.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear how satisfied you are with the work that was done for you",
      opening: "Thank you for choosing us, and for taking a minute to tell us how the job went.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "overall", operator: "at_most", value: 2 },
          say: "I'm sorry the job fell short. The team reads every answer. Thank you for telling us.",
        },
      ],
      questions: [
        {
          key: "overall",
          label: "Satisfaction with the work",
          ask: "On a scale of 1 to 5, how satisfied are you with the work that was done?",
          type: "rating",
          required: true,
          lowLabel: "very dissatisfied",
          highLabel: "very satisfied",
          keypad: true,
        },
        {
          key: "on_time",
          label: "Arrived on time",
          ask: "Did the person who did the work arrive when you were told to expect them?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "explained",
          label: "Work and cost explained",
          ask: "Were the work and its cost explained clearly before it started?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "tidy",
          label: "Left clean and tidy",
          ask: "Was the work area left clean and tidy?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "better",
          label: "What could be better",
          ask: "What could we have done better?",
          type: "text",
          required: false,
          onlyIf: { question: "overall", operator: "at_most", value: 3 },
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
      purpose: "Connaître votre degré de satisfaction à l'égard des travaux qui ont été faits pour vous",
      opening: "Merci de nous avoir choisis, et de prendre une minute pour nous dire comment se sont passés les travaux.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "overall", operator: "at_most", value: 2 },
          say: "Nous sommes désolés que les travaux n'aient pas été à la hauteur. L'équipe lit chaque réponse. Merci de nous en avoir fait part.",
        },
      ],
      questions: [
        {
          key: "overall",
          label: "Satisfaction à l'égard des travaux",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard des travaux qui ont été faits ?",
          type: "rating",
          required: true,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "on_time",
          label: "Arrivée à l'heure",
          ask: "La personne qui a fait les travaux est-elle arrivée à l'heure prévue ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "explained",
          label: "Travaux et coût expliqués",
          ask: "Les travaux et leur coût vous ont-ils été expliqués clairement avant le début ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "tidy",
          label: "Lieux laissés propres",
          ask: "L'aire de travail a-t-elle été laissée propre et en ordre ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "better",
          label: "Ce qui pourrait être mieux",
          ask: "Qu'aurions-nous pu faire de mieux ?",
          type: "text",
          required: false,
          onlyIf: { question: "overall", operator: "at_most", value: 3 },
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
