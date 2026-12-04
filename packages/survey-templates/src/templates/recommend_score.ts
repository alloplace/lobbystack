import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Would you recommend us" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "recommend_score",
  version: 1,
  group: "general",
  names: {
    en: "Would you recommend us",
    fr: "Recommandation",
    es: "Recomendación",
    sr: "Preporuka",
  },
  summaries: {
    en: "The 0 to 10 question with its reason: who would recommend the business, who would not, and why.",
    fr: "La question de 0 à 10 et sa raison : qui recommanderait l'entreprise, qui ne le ferait pas, et pourquoi.",
    es: "La pregunta de 0 a 10 con su motivo: quién recomendaría el negocio, quién no, y por qué.",
    sr: "Pitanje od 0 do 10 sa razlogom: ko bi preporučio firmu, ko ne bi i zašto.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To learn whether you would recommend us, and why",
      opening: "Thank you for taking a minute to answer three short questions about us.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "recommend", operator: "at_most", value: 6 },
          say: "I'm sorry we fell short. The team reads every answer. Thank you for telling us.",
        },
        {
          when: { question: "recommend", operator: "at_least", value: 9 },
          say: "Thank you, we're glad to hear it. That's everything.",
        },
      ],
      questions: [
        {
          key: "recommend",
          label: "Recommend",
          ask: "On a scale of 0 to 10, how likely are you to recommend us to a friend or colleague?",
          type: "nps",
          required: true,
          lowLabel: "not at all likely",
          highLabel: "extremely likely",
          keypad: true,
        },
        {
          key: "reason",
          label: "Reason for the score",
          ask: "What is the main reason for your score?",
          type: "text",
          required: false,
        },
        {
          key: "follow_up",
          label: "Follow-up",
          ask: "May someone from the team contact you about your answers?",
          type: "yes_no",
          required: false,
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 1,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir si vous nous recommanderiez, et pourquoi",
      opening: "Merci de prendre une minute pour répondre à trois courtes questions à notre sujet.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "recommend", operator: "at_most", value: 6 },
          say: "Nous sommes désolés de ne pas avoir été à la hauteur. L'équipe lit chaque réponse. Merci de nous en avoir fait part.",
        },
        {
          when: { question: "recommend", operator: "at_least", value: 9 },
          say: "Merci, nous sommes heureux de l'entendre. C'est tout.",
        },
      ],
      questions: [
        {
          key: "recommend",
          label: "Recommandation",
          ask: "Sur une échelle de 0 à 10, quelle est la probabilité que vous nous recommandiez à un ami ou à un collègue ?",
          type: "nps",
          required: true,
          lowLabel: "pas du tout probable",
          highLabel: "extrêmement probable",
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
          key: "follow_up",
          label: "Suivi",
          ask: "Une personne de l'équipe peut-elle communiquer avec vous au sujet de vos réponses ?",
          type: "yes_no",
          required: false,
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 1,
    },
  },
};

export default template;
