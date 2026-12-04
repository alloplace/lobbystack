import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "How easy was it" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "how_easy",
  version: 1,
  group: "general",
  names: {
    en: "How easy was it",
    fr: "Facilité des démarches",
    es: "Facilidad de los trámites",
    sr: "Koliko je bilo jednostavno",
  },
  summaries: {
    en: "After a request, a booking or a problem: how much effort it took the customer, and what got in the way.",
    fr: "Après une demande, une réservation ou un problème : l'effort que cela a demandé et ce qui a compliqué les choses.",
    es: "Después de una solicitud, una reserva o un problema: cuánto esfuerzo le costó al cliente y qué se lo hizo difícil.",
    sr: "Posle zahteva, rezervacije ili problema: koliko je truda klijentu trebalo i šta mu je otežalo.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To learn how easy it was to get what you needed from us",
      opening: "Thank you for taking a minute to tell us how easy it was to deal with us.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "ease", operator: "at_most", value: 2 },
          say: "I'm sorry it was that hard. The team reads every answer. Thank you for telling us.",
        },
      ],
      questions: [
        {
          key: "ease",
          label: "Ease",
          ask: "On a scale of 1 to 5, how easy was it to get what you needed from us?",
          type: "rating",
          required: true,
          lowLabel: "very difficult",
          highLabel: "very easy",
          keypad: true,
        },
        {
          key: "taken_care",
          label: "Request taken care of",
          ask: "Was your request fully taken care of?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "harder",
          label: "What made it harder",
          ask: "What made it harder than it should have been?",
          type: "text",
          required: false,
          onlyIf: { question: "ease", operator: "at_most", value: 3 },
        },
      ],
      maxMinutes: 1,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir à quel point il a été facile d'obtenir ce dont vous aviez besoin",
      opening: "Merci de prendre une minute pour nous dire à quel point il a été facile de faire affaire avec nous.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "ease", operator: "at_most", value: 2 },
          say: "Nous sommes désolés que cela ait été si difficile. L'équipe lit chaque réponse. Merci de nous en avoir fait part.",
        },
      ],
      questions: [
        {
          key: "ease",
          label: "Facilité",
          ask: "Sur une échelle de 1 à 5, à quel point a-t-il été facile d'obtenir ce dont vous aviez besoin ?",
          type: "rating",
          required: true,
          lowLabel: "très difficile",
          highLabel: "très facile",
          keypad: true,
        },
        {
          key: "taken_care",
          label: "Demande traitée",
          ask: "Votre demande a-t-elle été entièrement traitée ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "harder",
          label: "Ce qui a compliqué les choses",
          ask: "Qu'est-ce qui a rendu les choses plus difficiles qu'elles n'auraient dû l'être ?",
          type: "text",
          required: false,
          onlyIf: { question: "ease", operator: "at_most", value: 3 },
        },
      ],
      maxMinutes: 1,
    },
  },
};

export default template;
