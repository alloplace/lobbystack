import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "After an appointment" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "after_an_appointment",
  version: 1,
  group: "personal_services",
  names: {
    en: "After an appointment",
    fr: "Après un rendez-vous",
    es: "Después de una cita",
    sr: "Posle termina",
  },
  summaries: {
    en: "For a salon, a barber, a spa or a studio: the result, the booking, and whether the client plans to come back.",
    fr: "Pour un salon de coiffure, un barbier, un spa ou un studio : le résultat, la prise de rendez-vous et si la clientèle prévoit revenir.",
    es: "Para una peluquería, una barbería, un spa o un estudio: el resultado, la reserva y si el cliente piensa volver.",
    sr: "Za frizerski salon, berbernicu, spa ili studio: rezultat, zakazivanje i da li klijent planira da se vrati.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear how your appointment went",
      opening: "Thank you for your visit, and for taking a minute to tell us how your appointment went.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "result", operator: "at_most", value: 2 },
          say: "I'm sorry the result wasn't what you hoped for. The team reads every answer. Thank you for telling us.",
        },
      ],
      questions: [
        {
          key: "result",
          label: "Happy with the result",
          ask: "On a scale of 1 to 5, how happy are you with the result of your appointment?",
          type: "rating",
          required: true,
          lowLabel: "very unhappy",
          highLabel: "very happy",
          keypad: true,
        },
        {
          key: "booking",
          label: "Ease of booking",
          ask: "On a scale of 1 to 5, how easy was it to book your appointment?",
          type: "rating",
          required: false,
          lowLabel: "very difficult",
          highLabel: "very easy",
          keypad: true,
        },
        {
          key: "rebook",
          label: "Plans to book again",
          ask: "Do you plan to book with us again?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "better",
          label: "What could be better",
          ask: "What could we do to make your next visit better?",
          type: "text",
          required: false,
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir comment s'est passé votre rendez-vous",
      opening: "Merci de votre visite, et de prendre une minute pour nous dire comment s'est passé votre rendez-vous.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "result", operator: "at_most", value: 2 },
          say: "Nous sommes désolés que le résultat ne soit pas celui que vous espériez. L'équipe lit chaque réponse. Merci de nous en avoir fait part.",
        },
      ],
      questions: [
        {
          key: "result",
          label: "Satisfaction à l'égard du résultat",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard du résultat de votre rendez-vous ?",
          type: "rating",
          required: true,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "booking",
          label: "Facilité de la prise de rendez-vous",
          ask: "Sur une échelle de 1 à 5, à quel point a-t-il été facile de prendre votre rendez-vous ?",
          type: "rating",
          required: false,
          lowLabel: "très difficile",
          highLabel: "très facile",
          keypad: true,
        },
        {
          key: "rebook",
          label: "Prévoit reprendre rendez-vous",
          ask: "Prévoyez-vous reprendre rendez-vous avec nous ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "better",
          label: "Ce qui pourrait être mieux",
          ask: "Que pourrions-nous faire pour que votre prochaine visite soit encore meilleure ?",
          type: "text",
          required: false,
        },
      ],
      maxMinutes: 2,
    },
  },
};

export default template;
