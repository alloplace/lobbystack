import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Showing feedback" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "showing_feedback",
  version: 1,
  group: "real_estate",
  names: {
    en: "Showing feedback",
    fr: "Avis après une visite",
    es: "Opinión tras la visita",
    sr: "Utisci posle razgledanja",
  },
  summaries: {
    en: "After a buyer views a listing: their impression, what they think of the price, and how interested they are.",
    fr: "Après la visite d'une propriété par un acheteur : son impression, son avis sur le prix et son niveau d'intérêt.",
    es: "Después de que un comprador visita una propiedad: su impresión, qué piensa del precio y cuánto le interesa.",
    sr: "Posle razgledanja nekretnine: utisak kupca, mišljenje o ceni i koliko je zainteresovan.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear what you thought of the property you viewed",
      opening: "Thank you for viewing the property, and for taking a minute to share what you thought of it.",
      audience: "the listing agent",
      closing: "That's everything. Thank you for your time.",
      closings: [],
      questions: [
        {
          key: "impression",
          label: "Overall impression",
          ask: "On a scale of 1 to 5, what was your overall impression of the property?",
          type: "rating",
          required: true,
          lowLabel: "very poor",
          highLabel: "excellent",
          keypad: true,
        },
        {
          key: "price",
          label: "Opinion of the price",
          ask: "What do you think of the asking price?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "too_high", label: "Too high", synonyms: ["overpriced", "expensive"] },
            { key: "about_right", label: "About right", synonyms: ["fair", "reasonable"] },
            { key: "good_value", label: "Good value", synonyms: ["a good price"] },
          ],
          keypad: true,
        },
        {
          key: "liked",
          label: "Liked most",
          ask: "What did you like most about the property?",
          type: "text",
          required: false,
        },
        {
          key: "concerns",
          label: "Concerns",
          ask: "What concerns, if any, do you have about it?",
          type: "text",
          required: false,
        },
        {
          key: "interest",
          label: "Level of interest",
          ask: "How interested are you in this property?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "very_interested", label: "Very interested", synonyms: [] },
            { key: "somewhat_interested", label: "Somewhat interested", synonyms: ["a little", "maybe"] },
            { key: "not_interested", label: "Not interested", synonyms: ["no interest"] },
          ],
          keypad: true,
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir ce que vous avez pensé de la propriété que vous avez visitée",
      opening: "Merci d'avoir visité la propriété, et de prendre une minute pour nous dire ce que vous en avez pensé.",
      audience: "le courtier inscripteur",
      closing: "C'est tout. Merci de votre temps.",
      closings: [],
      questions: [
        {
          key: "impression",
          label: "Impression générale",
          ask: "Sur une échelle de 1 à 5, quelle a été votre impression générale de la propriété ?",
          type: "rating",
          required: true,
          lowLabel: "très mauvaise",
          highLabel: "excellente",
          keypad: true,
        },
        {
          key: "price",
          label: "Avis sur le prix",
          ask: "Que pensez-vous du prix demandé ?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "too_high", label: "Trop élevé", synonyms: ["trop cher", "surévalué"] },
            { key: "about_right", label: "À peu près juste", synonyms: ["correct", "raisonnable"] },
            { key: "good_value", label: "Bon rapport qualité-prix", synonyms: ["un bon prix"] },
          ],
          keypad: true,
        },
        {
          key: "liked",
          label: "Ce qui a le plus plu",
          ask: "Qu'avez-vous le plus aimé de la propriété ?",
          type: "text",
          required: false,
        },
        {
          key: "concerns",
          label: "Préoccupations",
          ask: "Quelles préoccupations avez-vous à son sujet, s'il y a lieu ?",
          type: "text",
          required: false,
        },
        {
          key: "interest",
          label: "Niveau d'intérêt",
          ask: "À quel point cette propriété vous intéresse-t-elle ?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "very_interested", label: "Beaucoup", synonyms: ["très intéressé", "très intéressée"] },
            { key: "somewhat_interested", label: "Un peu", synonyms: ["assez intéressé", "assez intéressée", "peut-être"] },
            { key: "not_interested", label: "Pas du tout", synonyms: ["pas intéressé", "pas intéressée", "aucun intérêt"] },
          ],
          keypad: true,
        },
      ],
      maxMinutes: 2,
    },
  },
};

export default template;
