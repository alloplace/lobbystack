import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Move-in check-in" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "move_in_check_in",
  version: 1,
  group: "property",
  names: {
    en: "Move-in check-in",
    fr: "Suivi d'emménagement",
    es: "Seguimiento de la mudanza",
    sr: "Provera posle useljenja",
  },
  summaries: {
    en: "A few weeks after someone moves in: was the home ready, did they get the information they need, is anything missing.",
    fr: "Quelques semaines après un emménagement : si le logement était prêt, si l'information nécessaire a été reçue et s'il manque quelque chose.",
    es: "Unas semanas después de una mudanza: si la vivienda estaba lista, si recibieron la información necesaria y si falta algo.",
    sr: "Nekoliko nedelja posle useljenja: da li je stan bio spreman, da li su dobili potrebne informacije i da li nešto nedostaje.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear how your move-in went",
      opening: "Welcome to your new home, and thank you for taking a minute to tell us how your move-in went.",
      audience: "the building's management team",
      closing: "That's everything. Thank you for your time.",
      closings: [],
      questions: [
        {
          key: "overall",
          label: "Move-in rating",
          ask: "On a scale of 1 to 5, how would you rate your move-in experience?",
          type: "rating",
          required: true,
          lowLabel: "very poor",
          highLabel: "excellent",
          keypad: true,
        },
        {
          key: "ready",
          label: "Home was ready",
          ask: "Was your home clean and ready when you arrived?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "informed",
          label: "Got the information",
          ask: "Did you get the information you needed about the building, such as parking, garbage and who to call?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "missing",
          label: "Missing or not working",
          ask: "Is anything still missing or not working?",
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
      purpose: "Savoir comment s'est passé votre emménagement",
      opening: "Bienvenue dans votre nouveau logement, et merci de prendre une minute pour nous dire comment s'est passé votre emménagement.",
      audience: "l'équipe de gestion de l'immeuble",
      closing: "C'est tout. Merci de votre temps.",
      closings: [],
      questions: [
        {
          key: "overall",
          label: "Note de l'emménagement",
          ask: "Sur une échelle de 1 à 5, comment évaluez-vous votre emménagement ?",
          type: "rating",
          required: true,
          lowLabel: "très mauvais",
          highLabel: "excellent",
          keypad: true,
        },
        {
          key: "ready",
          label: "Logement prêt",
          ask: "Votre logement était-il propre et prêt à votre arrivée ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "informed",
          label: "Information reçue",
          ask: "Avez-vous reçu l'information dont vous aviez besoin sur l'immeuble, comme le stationnement, les ordures et qui appeler ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "missing",
          label: "Ce qui manque ou ne fonctionne pas",
          ask: "Y a-t-il encore quelque chose qui manque ou qui ne fonctionne pas ?",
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
