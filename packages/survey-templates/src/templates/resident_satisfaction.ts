import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Resident satisfaction" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "resident_satisfaction",
  version: 1,
  group: "property",
  names: {
    en: "Resident satisfaction",
    fr: "Satisfaction des résidents",
    es: "Satisfacción de los residentes",
    sr: "Zadovoljstvo stanara",
  },
  summaries: {
    en: "A yearly check with the people who live in a building: management, cleanliness, communication and repairs.",
    fr: "Un bilan annuel auprès des personnes qui habitent un immeuble : la gestion, la propreté, les communications et les réparations.",
    es: "Una consulta anual a quienes viven en un edificio: la administración, la limpieza, la comunicación y las reparaciones.",
    sr: "Godišnja provera sa stanarima zgrade: upravljanje, čistoća, komunikacija i popravke.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear how satisfied you are with how your building is managed",
      opening: "Thank you for taking a few minutes to tell us how things are going in your building.",
      audience: "the building's management team",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "overall", operator: "at_most", value: 2 },
          say: "I'm sorry to hear that. The management team reads every answer. Thank you for telling us.",
        },
      ],
      questions: [
        {
          key: "overall",
          label: "Overall satisfaction",
          ask: "On a scale of 1 to 5, how satisfied are you with how the building is managed?",
          type: "rating",
          required: true,
          lowLabel: "very dissatisfied",
          highLabel: "very satisfied",
          keypad: true,
        },
        {
          key: "cleanliness",
          label: "Cleanliness",
          ask: "On a scale of 1 to 5, how satisfied are you with the cleanliness of the common areas?",
          type: "rating",
          required: false,
          lowLabel: "very dissatisfied",
          highLabel: "very satisfied",
          keypad: true,
        },
        {
          key: "communication",
          label: "Communication",
          ask: "On a scale of 1 to 5, how satisfied are you with the communication you get about the building?",
          type: "rating",
          required: false,
          lowLabel: "very dissatisfied",
          highLabel: "very satisfied",
          keypad: true,
        },
        {
          key: "repairs",
          label: "Requests and repairs",
          ask: "On a scale of 1 to 5, how satisfied are you with how requests and repairs are handled?",
          type: "rating",
          required: false,
          lowLabel: "very dissatisfied",
          highLabel: "very satisfied",
          keypad: true,
        },
        {
          key: "improve",
          label: "Top improvement",
          ask: "What is the one thing you would most like to see improved?",
          type: "text",
          required: false,
        },
        {
          key: "follow_up",
          label: "Follow-up",
          ask: "May someone from the management team contact you about your answers?",
          type: "yes_no",
          required: false,
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 3,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Connaître votre degré de satisfaction à l'égard de la gestion de votre immeuble",
      opening: "Merci de prendre quelques minutes pour nous dire comment les choses se passent dans votre immeuble.",
      audience: "l'équipe de gestion de l'immeuble",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "overall", operator: "at_most", value: 2 },
          say: "Nous sommes désolés de l'apprendre. L'équipe de gestion lit chaque réponse. Merci de nous en avoir fait part.",
        },
      ],
      questions: [
        {
          key: "overall",
          label: "Satisfaction globale",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard de la gestion de l'immeuble ?",
          type: "rating",
          required: true,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "cleanliness",
          label: "Propreté",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard de la propreté des aires communes ?",
          type: "rating",
          required: false,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "communication",
          label: "Communications",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard des communications que vous recevez au sujet de l'immeuble ?",
          type: "rating",
          required: false,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "repairs",
          label: "Demandes et réparations",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard du traitement des demandes et des réparations ?",
          type: "rating",
          required: false,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "improve",
          label: "Amélioration prioritaire",
          ask: "Quelle est la chose que vous aimeriez le plus voir s'améliorer ?",
          type: "text",
          required: false,
        },
        {
          key: "follow_up",
          label: "Suivi",
          ask: "Une personne de l'équipe de gestion peut-elle communiquer avec vous au sujet de vos réponses ?",
          type: "yes_no",
          required: false,
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 3,
    },
  },
};

export default template;
