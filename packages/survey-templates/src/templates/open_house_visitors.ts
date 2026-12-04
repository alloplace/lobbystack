import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Open house visitors" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "open_house_visitors",
  version: 1,
  group: "real_estate",
  names: {
    en: "Open house visitors",
    fr: "Visiteurs d'une visite libre",
    es: "Visitantes de una casa abierta",
    sr: "Posetioci otvorenog razgledanja",
  },
  summaries: {
    en: "For a QR sign at an open house: what visitors thought, when they plan to buy, and whether the agent may follow up.",
    fr: "Pour une affiche à code QR lors d'une visite libre : ce que les visiteurs ont pensé, quand ils prévoient acheter et si le courtier peut faire un suivi.",
    es: "Para un cartel con código QR en una casa abierta: qué opinaron los visitantes, cuándo planean comprar y si el agente puede darles seguimiento.",
    sr: "Za natpis sa QR kodom na otvorenom razgledanju: šta su posetioci mislili, kada planiraju kupovinu i da li agent sme da im se javi.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear what you thought of the home and how we can help with your search",
      opening: "Thank you for visiting the open house, and for taking a minute to answer a few questions.",
      audience: "the agent hosting the open house",
      closing: "That's everything. Thank you for your time.",
      closings: [],
      questions: [
        {
          key: "impression",
          label: "Impression of the home",
          ask: "On a scale of 1 to 5, what did you think of the home?",
          type: "rating",
          required: true,
          lowLabel: "very poor",
          highLabel: "excellent",
          keypad: true,
        },
        {
          key: "timeline",
          label: "Buying timeline",
          ask: "When are you hoping to buy?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "within_3_months", label: "Within 3 months", synonyms: ["right away", "soon"] },
            { key: "in_3_to_6_months", label: "In 3 to 6 months", synonyms: [] },
            { key: "later", label: "In more than 6 months", synonyms: ["next year", "later"] },
            { key: "just_looking", label: "I'm just looking", synonyms: ["just browsing", "not buying"] },
          ],
          keypad: true,
        },
        {
          key: "has_agent",
          label: "Has an agent",
          ask: "Are you already working with a real estate agent?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "heard",
          label: "How they heard",
          ask: "How did you hear about this open house?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "sign", label: "A sign on the street", synonyms: ["a street sign", "driving by"] },
            { key: "website", label: "A real estate website", synonyms: ["an online listing", "a listing site"] },
            { key: "social", label: "Social media", synonyms: [] },
            { key: "someone", label: "Someone told me", synonyms: ["a friend", "a neighbor", "a neighbour", "word of mouth"] },
            { key: "other", label: "Something else", synonyms: ["other", "none of these"] },
          ],
          keypad: true,
        },
        {
          key: "follow_up",
          label: "Follow-up",
          ask: "May the agent contact you about this home or others like it?",
          type: "yes_no",
          required: false,
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir ce que vous avez pensé de la propriété et comment nous pouvons vous aider dans votre recherche",
      opening: "Merci de votre visite, et de prendre une minute pour répondre à quelques questions.",
      audience: "le courtier qui tient la visite libre",
      closing: "C'est tout. Merci de votre temps.",
      closings: [],
      questions: [
        {
          key: "impression",
          label: "Impression de la propriété",
          ask: "Sur une échelle de 1 à 5, qu'avez-vous pensé de la propriété ?",
          type: "rating",
          required: true,
          lowLabel: "très mauvaise",
          highLabel: "excellente",
          keypad: true,
        },
        {
          key: "timeline",
          label: "Échéancier d'achat",
          ask: "Quand espérez-vous acheter ?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "within_3_months", label: "D'ici 3 mois", synonyms: ["tout de suite", "bientôt"] },
            { key: "in_3_to_6_months", label: "Dans 3 à 6 mois", synonyms: [] },
            { key: "later", label: "Dans plus de 6 mois", synonyms: ["l'an prochain", "plus tard"] },
            { key: "just_looking", label: "Je regarde seulement", synonyms: ["je fais le tour", "je n'achète pas"] },
          ],
          keypad: true,
        },
        {
          key: "has_agent",
          label: "A déjà un courtier",
          ask: "Travaillez-vous déjà avec un courtier immobilier ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "heard",
          label: "Comment ils l'ont su",
          ask: "Comment avez-vous entendu parler de cette visite libre ?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "sign", label: "Une pancarte dans la rue", synonyms: ["une affiche", "en passant en voiture"] },
            { key: "website", label: "Un site immobilier", synonyms: ["une annonce en ligne", "un site d'annonces"] },
            { key: "social", label: "Les réseaux sociaux", synonyms: [] },
            { key: "someone", label: "Quelqu'un m'en a parlé", synonyms: ["un ami", "un voisin", "une voisine", "le bouche-à-oreille"] },
            { key: "other", label: "Autre chose", synonyms: ["autre", "aucune de ces réponses"] },
          ],
          keypad: true,
        },
        {
          key: "follow_up",
          label: "Suivi",
          ask: "Le courtier peut-il communiquer avec vous au sujet de cette propriété ou d'autres semblables ?",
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
