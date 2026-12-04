import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "After the sale" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "after_the_sale",
  version: 1,
  group: "real_estate",
  names: {
    en: "After the sale",
    fr: "Après la transaction",
    es: "Después de la venta",
    sr: "Posle kupoprodaje",
  },
  summaries: {
    en: "Once a purchase or a sale has closed: the service, the communication, and whether the client would recommend the team.",
    fr: "Une fois un achat ou une vente conclu : le service, les communications et si le client recommanderait l'équipe.",
    es: "Una vez cerrada una compra o una venta: el servicio, la comunicación y si el cliente recomendaría al equipo.",
    sr: "Kada se kupovina ili prodaja završi: usluga, komunikacija i da li bi klijent preporučio tim.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear how satisfied you are with the service you received",
      opening: "Congratulations on completing your sale or purchase, and thank you for taking a minute to tell us how we did.",
      audience: "your agent and the team",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "overall", operator: "at_most", value: 2 },
          say: "I'm sorry we fell short. The team reads every answer. Thank you for telling us.",
        },
      ],
      questions: [
        {
          key: "overall",
          label: "Overall satisfaction",
          ask: "On a scale of 1 to 5, how satisfied are you with the service you received?",
          type: "rating",
          required: true,
          lowLabel: "very dissatisfied",
          highLabel: "very satisfied",
          keypad: true,
        },
        {
          key: "informed",
          label: "Kept informed",
          ask: "On a scale of 1 to 5, how satisfied are you with how well you were kept informed?",
          type: "rating",
          required: false,
          lowLabel: "very dissatisfied",
          highLabel: "very satisfied",
          keypad: true,
        },
        {
          key: "recommend",
          label: "Recommend",
          ask: "On a scale of 0 to 10, how likely are you to recommend us to a friend or family member?",
          type: "nps",
          required: false,
          lowLabel: "not at all likely",
          highLabel: "extremely likely",
          keypad: true,
        },
        {
          key: "better",
          label: "What could be better",
          ask: "What could we have done better?",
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
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Connaître votre degré de satisfaction à l'égard du service que vous avez reçu",
      opening: "Félicitations pour votre vente ou votre achat, et merci de prendre une minute pour évaluer notre travail.",
      audience: "votre courtier et l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "overall", operator: "at_most", value: 2 },
          say: "Nous sommes désolés de ne pas avoir été à la hauteur. L'équipe lit chaque réponse. Merci de nous en avoir fait part.",
        },
      ],
      questions: [
        {
          key: "overall",
          label: "Satisfaction globale",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard du service que vous avez reçu ?",
          type: "rating",
          required: true,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "informed",
          label: "Information en cours de route",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard de l'information qu'on vous a donnée tout au long du processus ?",
          type: "rating",
          required: false,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "recommend",
          label: "Recommandation",
          ask: "Sur une échelle de 0 à 10, quelle est la probabilité que vous nous recommandiez à un ami ou à un membre de votre famille ?",
          type: "nps",
          required: false,
          lowLabel: "pas du tout probable",
          highLabel: "extrêmement probable",
          keypad: true,
        },
        {
          key: "better",
          label: "Ce qui pourrait être mieux",
          ask: "Qu'aurions-nous pu faire de mieux ?",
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
      maxMinutes: 2,
    },
  },
};

export default template;
