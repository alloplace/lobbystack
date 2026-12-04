import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Move-out survey" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "move_out_survey",
  version: 1,
  group: "property",
  names: {
    en: "Move-out survey",
    fr: "Sondage de départ",
    es: "Encuesta de salida",
    sr: "Anketa pri iseljenju",
  },
  summaries: {
    en: "When a tenant gives notice: the main reason for leaving, how they rate their stay, and what could be better.",
    fr: "Quand un locataire donne son avis de départ : la principale raison, son appréciation de son séjour et ce qui pourrait être mieux.",
    es: "Cuando un inquilino avisa que se va: el motivo principal, cómo califica su estancia y qué podría mejorar.",
    sr: "Kada stanar najavi iseljenje: glavni razlog, kako ocenjuje boravak i šta bi moglo biti bolje.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To learn why you are moving and how your time here was",
      opening: "Thank you for taking a minute to tell us about your time living here before you go.",
      audience: "the building's management team",
      closing: "That's everything. Thank you for your time.",
      closings: [],
      questions: [
        {
          key: "reason",
          label: "Main reason",
          ask: "What is the main reason you are moving?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "cost", label: "The rent or the costs", synonyms: ["the price", "too expensive", "a rent increase"] },
            { key: "size", label: "I need a different size of home", synonyms: ["more space", "a bigger place", "a smaller place"] },
            { key: "life", label: "A move for work or family", synonyms: ["a new job", "relocating", "school"] },
            { key: "problem", label: "A problem with the home or the building", synonyms: ["noise", "repairs", "the neighbors", "the neighbours"] },
            { key: "other", label: "Something else", synonyms: ["other", "none of these"] },
          ],
          keypad: true,
        },
        {
          key: "stay",
          label: "Rating of the stay",
          ask: "On a scale of 1 to 5, how would you rate your time living here?",
          type: "rating",
          required: false,
          lowLabel: "very poor",
          highLabel: "excellent",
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
          key: "recommend",
          label: "Would recommend",
          ask: "Would you recommend this building to a friend?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Comprendre pourquoi vous déménagez et comment s'est passé votre séjour ici",
      opening: "Merci de prendre une minute, avant votre départ, pour nous parler du temps que vous avez passé ici.",
      audience: "l'équipe de gestion de l'immeuble",
      closing: "C'est tout. Merci de votre temps.",
      closings: [],
      questions: [
        {
          key: "reason",
          label: "Raison principale",
          ask: "Quelle est la principale raison de votre déménagement ?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "cost", label: "Le loyer ou les coûts", synonyms: ["le prix", "trop cher", "une hausse de loyer"] },
            { key: "size", label: "J'ai besoin d'un logement d'une autre taille", synonyms: ["plus d'espace", "plus grand", "plus petit"] },
            { key: "life", label: "Un déménagement pour le travail ou la famille", synonyms: ["un nouvel emploi", "je change de ville", "l'école"] },
            { key: "problem", label: "Un problème avec le logement ou l'immeuble", synonyms: ["le bruit", "les réparations", "les voisins"] },
            { key: "other", label: "Autre chose", synonyms: ["autre", "aucune de ces réponses"] },
          ],
          keypad: true,
        },
        {
          key: "stay",
          label: "Note du séjour",
          ask: "Sur une échelle de 1 à 5, comment évaluez-vous le temps que vous avez passé ici ?",
          type: "rating",
          required: false,
          lowLabel: "très mauvais",
          highLabel: "excellent",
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
          key: "recommend",
          label: "Recommanderait",
          ask: "Recommanderiez-vous cet immeuble à un ami ?",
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
