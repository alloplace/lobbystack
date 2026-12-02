import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Why customers leave" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "why_customers_leave",
  version: 1,
  group: "general",
  names: {
    en: "Why customers leave",
    fr: "Pourquoi les clients partent",
    es: "Por qué se van los clientes",
    sr: "Zašto klijenti odlaze",
  },
  summaries: {
    en: "For people who cancelled or stopped coming: the main reason, what would have kept them, and whether they would return.",
    fr: "Pour les personnes qui ont annulé ou ne viennent plus : la principale raison, ce qui les aurait retenues et si elles reviendraient.",
    es: "Para quienes cancelaron o dejaron de venir: el motivo principal, qué los habría hecho quedarse y si volverían.",
    sr: "Za one koji su otkazali ili prestali da dolaze: glavni razlog, šta bi ih zadržalo i da li bi se vratili.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To learn why you stopped using our services and what we could do better",
      opening: "Thank you for taking a minute to help us understand why you stopped using our services.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [],
      questions: [
        {
          key: "reason",
          label: "Main reason",
          ask: "What is the main reason you stopped using our services?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "price", label: "The price", synonyms: ["the cost", "too expensive"] },
            { key: "quality", label: "The quality of the service", synonyms: ["poor service", "the quality"] },
            { key: "no_need", label: "I no longer need the service", synonyms: ["I don't need it anymore", "I moved"] },
            { key: "another", label: "I chose another company", synonyms: ["a competitor", "someone else"] },
            { key: "other", label: "Something else", synonyms: ["other", "none of these"] },
          ],
          keypad: true,
        },
        {
          key: "differently",
          label: "What could be different",
          ask: "What could we have done differently?",
          type: "text",
          required: false,
        },
        {
          key: "would_return",
          label: "Would return",
          ask: "How likely are you to use our services again?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "very_likely", label: "Very likely", synonyms: [] },
            { key: "somewhat_likely", label: "Somewhat likely", synonyms: ["maybe"] },
            { key: "not_likely", label: "Not likely", synonyms: ["unlikely"] },
          ],
          keypad: true,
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
      purpose: "Comprendre pourquoi vous avez cessé d'utiliser nos services et ce que nous pourrions mieux faire",
      opening: "Merci de prendre une minute pour nous aider à comprendre pourquoi vous avez cessé d'utiliser nos services.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [],
      questions: [
        {
          key: "reason",
          label: "Raison principale",
          ask: "Quelle est la principale raison pour laquelle vous avez cessé d'utiliser nos services ?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "price", label: "Le prix", synonyms: ["le coût", "trop cher"] },
            { key: "quality", label: "La qualité du service", synonyms: ["un mauvais service", "la qualité"] },
            { key: "no_need", label: "Je n'ai plus besoin du service", synonyms: ["je n'en ai plus besoin", "j'ai déménagé"] },
            { key: "another", label: "J'ai choisi une autre entreprise", synonyms: ["un concurrent", "quelqu'un d'autre"] },
            { key: "other", label: "Autre chose", synonyms: ["autre", "aucune de ces réponses"] },
          ],
          keypad: true,
        },
        {
          key: "differently",
          label: "Ce que nous aurions pu faire autrement",
          ask: "Qu'aurions-nous pu faire autrement ?",
          type: "text",
          required: false,
        },
        {
          key: "would_return",
          label: "Reviendrait",
          ask: "Quelle est la probabilité que vous fassiez de nouveau appel à nos services ?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "very_likely", label: "Très probable", synonyms: [] },
            { key: "somewhat_likely", label: "Assez probable", synonyms: ["peut-être"] },
            { key: "not_likely", label: "Peu probable", synonyms: ["improbable"] },
          ],
          keypad: true,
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
