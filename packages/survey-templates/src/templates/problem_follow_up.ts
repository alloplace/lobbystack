import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Problem follow-up" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "problem_follow_up",
  version: 1,
  group: "general",
  names: {
    en: "Problem follow-up",
    fr: "Suivi d'un problème",
    es: "Seguimiento de un problema",
    sr: "Praćenje problema",
  },
  summaries: {
    en: "After a complaint or a problem: whether it is resolved, how it was handled, and what is still needed.",
    fr: "Après une plainte ou un problème : s'il est réglé, comment il a été traité et ce qu'il reste à faire.",
    es: "Después de una queja o un problema: si está resuelto, cómo se manejó y qué falta por hacer.",
    sr: "Posle žalbe ili problema: da li je rešen, kako je rešavan i šta još treba uraditi.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To check that the problem you reported was resolved",
      opening: "Thank you for taking a minute to tell us how we handled the problem you reported.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "resolved", operator: "equals", value: "not_resolved" },
          say: "I'm sorry this isn't resolved yet. The team reads every answer. Thank you for telling us.",
        },
      ],
      questions: [
        {
          key: "resolved",
          label: "Resolved",
          ask: "Has the problem you reported been resolved?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "fully", label: "Fully resolved", synonyms: ["completely", "all fixed"] },
            { key: "partly", label: "Partly resolved", synonyms: ["partially", "somewhat"] },
            { key: "not_resolved", label: "Not resolved", synonyms: ["not yet", "still a problem"] },
          ],
          keypad: true,
        },
        {
          key: "handling",
          label: "How it was handled",
          ask: "On a scale of 1 to 5, how would you rate the way we handled it?",
          type: "rating",
          required: false,
          lowLabel: "very poor",
          highLabel: "excellent",
          keypad: true,
        },
        {
          key: "still_needed",
          label: "What is still needed",
          ask: "What still needs to be done?",
          type: "text",
          required: false,
          onlyIf: { question: "resolved", operator: "not_equals", value: "fully" },
        },
        {
          key: "follow_up",
          label: "Follow-up",
          ask: "May someone from the team contact you about it?",
          type: "yes_no",
          required: false,
          onlyIf: { question: "resolved", operator: "not_equals", value: "fully" },
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Vérifier que le problème que vous avez signalé a été réglé",
      opening: "Merci de prendre une minute pour nous dire comment nous avons traité le problème que vous avez signalé.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "resolved", operator: "equals", value: "not_resolved" },
          say: "Nous sommes désolés que ce ne soit pas encore réglé. L'équipe lit chaque réponse. Merci de nous en avoir fait part.",
        },
      ],
      questions: [
        {
          key: "resolved",
          label: "Réglé",
          ask: "Le problème que vous avez signalé a-t-il été réglé ?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "fully", label: "Entièrement réglé", synonyms: ["complètement", "tout est réglé"] },
            { key: "partly", label: "Partiellement réglé", synonyms: ["en partie", "un peu"] },
            { key: "not_resolved", label: "Pas réglé", synonyms: ["pas encore", "toujours un problème"] },
          ],
          keypad: true,
        },
        {
          key: "handling",
          label: "Façon dont il a été traité",
          ask: "Sur une échelle de 1 à 5, comment évaluez-vous la façon dont nous l'avons traité ?",
          type: "rating",
          required: false,
          lowLabel: "très mauvaise",
          highLabel: "excellente",
          keypad: true,
        },
        {
          key: "still_needed",
          label: "Ce qu'il reste à faire",
          ask: "Que reste-t-il à faire ?",
          type: "text",
          required: false,
          onlyIf: { question: "resolved", operator: "not_equals", value: "fully" },
        },
        {
          key: "follow_up",
          label: "Suivi",
          ask: "Une personne de l'équipe peut-elle communiquer avec vous à ce sujet ?",
          type: "yes_no",
          required: false,
          onlyIf: { question: "resolved", operator: "not_equals", value: "fully" },
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 2,
    },
  },
};

export default template;
