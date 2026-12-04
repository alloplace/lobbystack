import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Dining feedback" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "dining_feedback",
  version: 1,
  group: "hospitality",
  names: {
    en: "Dining feedback",
    fr: "Avis sur le repas",
    es: "Opinión sobre la comida",
    sr: "Utisci o obroku",
  },
  summaries: {
    en: "For a restaurant or a cafe, on a QR sign at the table or the counter: the food, the service, and whether guests would return.",
    fr: "Pour un restaurant ou un café, sur une affiche à code QR à la table ou au comptoir : la nourriture, le service et si les clients reviendraient.",
    es: "Para un restaurante o una cafetería, en un cartel con código QR en la mesa o el mostrador: la comida, el servicio y si los clientes volverían.",
    sr: "Za restoran ili kafić, na natpisu sa QR kodom na stolu ili pultu: hrana, usluga i da li bi se gosti vratili.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear how your meal was",
      opening: "Thank you for dining with us, and for taking a minute to tell us how it was.",
      audience: "the manager",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "food", operator: "at_most", value: 2 },
          say: "I'm sorry your meal fell short. The manager reads every answer. Thank you for telling us.",
        },
      ],
      questions: [
        {
          key: "food",
          label: "Food",
          ask: "On a scale of 1 to 5, how would you rate the food?",
          type: "rating",
          required: true,
          lowLabel: "very poor",
          highLabel: "excellent",
          keypad: true,
        },
        {
          key: "service",
          label: "Service",
          ask: "On a scale of 1 to 5, how would you rate the service?",
          type: "rating",
          required: false,
          lowLabel: "very poor",
          highLabel: "excellent",
          keypad: true,
        },
        {
          key: "order_type",
          label: "Order type",
          ask: "How did you order today?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "dine_in", label: "Dine in", synonyms: ["eat in", "at a table"] },
            { key: "takeout", label: "Takeout", synonyms: ["take away", "to go", "pickup"] },
            { key: "delivery", label: "Delivery", synonyms: [] },
          ],
          rotateChoices: true,
          keypad: true,
        },
        {
          key: "better",
          label: "What could be better",
          ask: "What could we do better?",
          type: "text",
          required: false,
        },
        {
          key: "come_back",
          label: "Would come back",
          ask: "Would you come back?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir comment s'est passé votre repas",
      opening: "Merci d'avoir mangé chez nous, et de prendre une minute pour nous dire comment c'était.",
      audience: "la direction",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "food", operator: "at_most", value: 2 },
          say: "Nous sommes désolés que votre repas n'ait pas été à la hauteur. La direction lit chaque réponse. Merci de nous en avoir fait part.",
        },
      ],
      questions: [
        {
          key: "food",
          label: "Nourriture",
          ask: "Sur une échelle de 1 à 5, comment évaluez-vous la nourriture ?",
          type: "rating",
          required: true,
          lowLabel: "très mauvaise",
          highLabel: "excellente",
          keypad: true,
        },
        {
          key: "service",
          label: "Service",
          ask: "Sur une échelle de 1 à 5, comment évaluez-vous le service ?",
          type: "rating",
          required: false,
          lowLabel: "très mauvais",
          highLabel: "excellent",
          keypad: true,
        },
        {
          key: "order_type",
          label: "Type de commande",
          ask: "Comment avez-vous commandé aujourd'hui ?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "dine_in", label: "Sur place", synonyms: ["pour manger ici", "à une table"] },
            { key: "takeout", label: "Pour emporter", synonyms: ["à emporter", "pour apporter", "pour ramasser"] },
            { key: "delivery", label: "Livraison", synonyms: [] },
          ],
          rotateChoices: true,
          keypad: true,
        },
        {
          key: "better",
          label: "Ce qui pourrait être mieux",
          ask: "Que pourrions-nous faire de mieux ?",
          type: "text",
          required: false,
        },
        {
          key: "come_back",
          label: "Reviendrait",
          ask: "Reviendriez-vous ?",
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
