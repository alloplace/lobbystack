import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Estimate follow-up" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "estimate_follow_up",
  version: 1,
  group: "home_services",
  names: {
    en: "Estimate follow-up",
    fr: "Suivi de soumission",
    es: "Seguimiento del presupuesto",
    sr: "Praćenje ponude",
  },
  summaries: {
    en: "After a quote that is still open: where the customer stands, what matters most to them, and whether the quote was clear.",
    fr: "Après une soumission encore ouverte : où en est le client, ce qui compte le plus pour lui et si la soumission était claire.",
    es: "Después de un presupuesto aún abierto: en qué punto está el cliente, qué le importa más y si el presupuesto fue claro.",
    sr: "Posle ponude koja je još otvorena: dokle je klijent stigao sa odlukom, šta mu je najvažnije i da li je ponuda bila jasna.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To learn where you stand on the work we quoted, and whether the quote was clear",
      opening: "Thank you for asking us for a quote, and for taking a minute to tell us where things stand.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [],
      questions: [
        {
          key: "decision",
          label: "Decision",
          ask: "Have you decided whether to go ahead with the work we quoted?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "with_us", label: "Going ahead with us", synonyms: ["going with you"] },
            { key: "deciding", label: "Still deciding", synonyms: ["not sure yet", "thinking about it"] },
            { key: "another", label: "Going with another company", synonyms: ["someone else", "a competitor"] },
            { key: "not_doing", label: "Not doing the work", synonyms: ["not doing it", "cancelled"] },
          ],
          keypad: true,
        },
        {
          key: "matters",
          label: "What matters most",
          ask: "What matters most in your decision?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "price", label: "The price", synonyms: ["the cost"] },
            { key: "timing", label: "The timing", synonyms: ["the schedule", "how soon"] },
            { key: "trust", label: "Trust in the company", synonyms: ["reviews", "reputation"] },
            { key: "other", label: "Something else", synonyms: ["other", "none of these"] },
          ],
          keypad: true,
        },
        {
          key: "clear",
          label: "Clarity of the quote",
          ask: "On a scale of 1 to 5, how clear was the quote?",
          type: "rating",
          required: false,
          lowLabel: "very unclear",
          highLabel: "very clear",
          keypad: true,
        },
        {
          key: "follow_up",
          label: "Follow-up",
          ask: "May someone from the team contact you to answer your questions?",
          type: "yes_no",
          required: false,
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir où vous en êtes au sujet des travaux de notre soumission, et si la soumission était claire",
      opening: "Merci de nous avoir demandé une soumission, et de prendre une minute pour nous dire où vous en êtes.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [],
      questions: [
        {
          key: "decision",
          label: "Décision",
          ask: "Avez-vous décidé si vous alliez de l'avant avec les travaux de notre soumission ?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "with_us", label: "Je vais de l'avant avec vous", synonyms: ["avec vous"] },
            { key: "deciding", label: "Je n'ai pas encore décidé", synonyms: ["pas encore sûr", "j'y réfléchis"] },
            { key: "another", label: "Je vais faire affaire avec une autre entreprise", synonyms: ["quelqu'un d'autre", "un concurrent"] },
            { key: "not_doing", label: "Je ne ferai pas les travaux", synonyms: ["je ne le fais pas", "annulé"] },
          ],
          keypad: true,
        },
        {
          key: "matters",
          label: "Ce qui compte le plus",
          ask: "Qu'est-ce qui compte le plus dans votre décision ?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "price", label: "Le prix", synonyms: ["le coût"] },
            { key: "timing", label: "Les délais", synonyms: ["l'échéancier", "la rapidité"] },
            { key: "trust", label: "La confiance envers l'entreprise", synonyms: ["les avis", "la réputation"] },
            { key: "other", label: "Autre chose", synonyms: ["autre", "aucune de ces réponses"] },
          ],
          keypad: true,
        },
        {
          key: "clear",
          label: "Clarté de la soumission",
          ask: "Sur une échelle de 1 à 5, à quel point la soumission était-elle claire ?",
          type: "rating",
          required: false,
          lowLabel: "très confuse",
          highLabel: "très claire",
          keypad: true,
        },
        {
          key: "follow_up",
          label: "Suivi",
          ask: "Une personne de l'équipe peut-elle communiquer avec vous pour répondre à vos questions ?",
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
