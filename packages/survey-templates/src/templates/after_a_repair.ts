import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "After a repair" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "after_a_repair",
  version: 1,
  group: "property",
  names: {
    en: "After a repair",
    fr: "Après une réparation",
    es: "Después de una reparación",
    sr: "Posle popravke",
  },
  summaries: {
    en: "After a repair or a maintenance visit in a home or a common area: was it fixed, how fast, and what is left.",
    fr: "Après une réparation ou une visite d'entretien dans un logement ou une aire commune : si le problème est réglé, la rapidité et ce qu'il reste à faire.",
    es: "Después de una reparación o una visita de mantenimiento en una vivienda o un área común: si se arregló, qué tan rápido y qué falta.",
    sr: "Posle popravke ili održavanja u stanu ili zajedničkom prostoru: da li je rešeno, koliko brzo i šta je ostalo.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To check that your repair was done properly",
      opening: "Thank you for taking a minute to tell us about the repair that was done for you.",
      audience: "the building's management team",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "fixed", operator: "equals", value: "not_fixed" },
          say: "I'm sorry the problem isn't fixed yet. The management team reads every answer. Thank you for telling us.",
        },
      ],
      questions: [
        {
          key: "fixed",
          label: "Fixed",
          ask: "Was the problem fixed?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "fully", label: "Fully fixed", synonyms: ["completely", "all fixed"] },
            { key: "partly", label: "Partly fixed", synonyms: ["partially", "somewhat"] },
            { key: "not_fixed", label: "Not fixed", synonyms: ["not yet", "still broken"] },
          ],
          keypad: true,
        },
        {
          key: "speed",
          label: "Speed",
          ask: "On a scale of 1 to 5, how satisfied are you with how quickly it was dealt with?",
          type: "rating",
          required: false,
          lowLabel: "very dissatisfied",
          highLabel: "very satisfied",
          keypad: true,
        },
        {
          key: "worker",
          label: "The person who did the work",
          ask: "On a scale of 1 to 5, how satisfied are you with the person who did the work?",
          type: "rating",
          required: false,
          lowLabel: "very dissatisfied",
          highLabel: "very satisfied",
          keypad: true,
        },
        {
          key: "remaining",
          label: "What still needs attention",
          ask: "What still needs attention?",
          type: "text",
          required: false,
          onlyIf: { question: "fixed", operator: "not_equals", value: "fully" },
        },
        {
          key: "follow_up",
          label: "Follow-up",
          ask: "May someone from the team contact you about it?",
          type: "yes_no",
          required: false,
          onlyIf: { question: "fixed", operator: "not_equals", value: "fully" },
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Vérifier que votre réparation a été faite correctement",
      opening: "Merci de prendre une minute pour nous parler de la réparation qui a été faite pour vous.",
      audience: "l'équipe de gestion de l'immeuble",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "fixed", operator: "equals", value: "not_fixed" },
          say: "Nous sommes désolés que le problème ne soit pas encore réglé. L'équipe de gestion lit chaque réponse. Merci de nous en avoir fait part.",
        },
      ],
      questions: [
        {
          key: "fixed",
          label: "Réparé",
          ask: "Le problème a-t-il été réglé ?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "fully", label: "Entièrement réglé", synonyms: ["complètement", "tout est réparé"] },
            { key: "partly", label: "Partiellement réglé", synonyms: ["en partie", "un peu"] },
            { key: "not_fixed", label: "Pas réglé", synonyms: ["pas encore", "toujours brisé"] },
          ],
          keypad: true,
        },
        {
          key: "speed",
          label: "Rapidité",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard de la rapidité de l'intervention ?",
          type: "rating",
          required: false,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "worker",
          label: "La personne qui a fait le travail",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard de la personne qui a fait le travail ?",
          type: "rating",
          required: false,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "remaining",
          label: "Ce qui demande encore de l'attention",
          ask: "Qu'est-ce qui demande encore de l'attention ?",
          type: "text",
          required: false,
          onlyIf: { question: "fixed", operator: "not_equals", value: "fully" },
        },
        {
          key: "follow_up",
          label: "Suivi",
          ask: "Une personne de l'équipe peut-elle communiquer avec vous à ce sujet ?",
          type: "yes_no",
          required: false,
          onlyIf: { question: "fixed", operator: "not_equals", value: "fully" },
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 2,
    },
  },
};

export default template;
