import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "How did you hear about us" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "how_did_you_hear",
  version: 1,
  group: "general",
  names: {
    en: "How did you hear about us",
    fr: "Comment vous nous avez connus",
    es: "Cómo nos conoció",
    sr: "Kako ste čuli za nas",
  },
  summaries: {
    en: "For new customers: where they first heard of the business and what made them choose it.",
    fr: "Pour les nouveaux clients : où ils ont entendu parler de l'entreprise pour la première fois et ce qui les a décidés à la choisir.",
    es: "Para clientes nuevos: dónde oyeron hablar del negocio por primera vez y qué los hizo elegirlo.",
    sr: "Za nove klijente: gde su prvi put čuli za firmu i zašto su je izabrali.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To learn how new customers find us",
      opening: "Thank you for taking a minute to tell us how you found us.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [],
      questions: [
        {
          key: "source",
          label: "How they heard",
          ask: "How did you first hear about us?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "friend", label: "A friend or family member", synonyms: ["word of mouth", "a referral", "a recommendation", "a neighbor", "a neighbour"] },
            { key: "search", label: "An online search", synonyms: ["the internet", "searching online", "a search engine"] },
            { key: "social", label: "Social media", synonyms: ["a post online"] },
            { key: "ad", label: "A sign or an advertisement", synonyms: ["an ad", "a flyer", "a billboard", "a sign"] },
            { key: "other", label: "Something else", synonyms: ["other", "none of these"] },
          ],
          keypad: true,
        },
        {
          key: "first_time",
          label: "First time",
          ask: "Is this your first time using our services?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "why_us",
          label: "Why they chose us",
          ask: "What made you choose us?",
          type: "text",
          required: false,
        },
      ],
      maxMinutes: 1,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir comment les nouveaux clients nous trouvent",
      opening: "Merci de prendre une minute pour nous dire comment vous nous avez trouvés.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [],
      questions: [
        {
          key: "source",
          label: "Comment ils nous ont connus",
          ask: "Comment avez-vous entendu parler de nous pour la première fois ?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "friend", label: "Un ami ou un membre de la famille", synonyms: ["le bouche-à-oreille", "une recommandation", "une référence", "un voisin", "une voisine"] },
            { key: "search", label: "Une recherche en ligne", synonyms: ["Internet", "en cherchant en ligne", "un moteur de recherche"] },
            { key: "social", label: "Les réseaux sociaux", synonyms: ["une publication en ligne"] },
            { key: "ad", label: "Une affiche ou une publicité", synonyms: ["une annonce", "un dépliant", "un panneau", "une pancarte"] },
            { key: "other", label: "Autre chose", synonyms: ["autre", "aucune de ces réponses"] },
          ],
          keypad: true,
        },
        {
          key: "first_time",
          label: "Première fois",
          ask: "Est-ce la première fois que vous faites appel à nos services ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "why_us",
          label: "Pourquoi nous",
          ask: "Pourquoi avez-vous choisi de faire affaire avec nous ?",
          type: "text",
          required: false,
        },
      ],
      maxMinutes: 1,
    },
  },
};

export default template;
