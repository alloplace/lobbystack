import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "Building priorities" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "building_priorities",
  version: 1,
  group: "property",
  names: {
    en: "Building priorities",
    fr: "Priorités de l'immeuble",
    es: "Prioridades del edificio",
    sr: "Prioriteti zgrade",
  },
  summaries: {
    en: "Before a budget or a general meeting: what residents want done first, and how they want to hear news.",
    fr: "Avant un budget ou une assemblée générale : ce que les résidents veulent voir fait en premier et comment ils préfèrent recevoir les nouvelles.",
    es: "Antes de un presupuesto o una asamblea general: qué quieren los residentes que se haga primero y cómo prefieren recibir las noticias.",
    sr: "Pre budžeta ili skupštine stanara: šta stanari žele da se uradi prvo i kako žele da dobijaju obaveštenja.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To learn what you would like done first in your building",
      opening: "Thank you for taking a minute to help set next year's priorities for your building.",
      audience: "the building's management team and council",
      closing: "That's everything. Thank you for your time.",
      closings: [],
      questions: [
        {
          key: "priority",
          label: "Top priority",
          ask: "Which of these should be the top priority for your building next year?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "repairs", label: "Repairs and maintenance", synonyms: ["maintenance", "repairs"] },
            { key: "security", label: "Security", synonyms: ["safety"] },
            { key: "cleanliness", label: "Cleanliness of the common areas", synonyms: ["cleaning"] },
            { key: "amenities", label: "Amenities and shared spaces", synonyms: ["the gym", "the lounge"] },
            { key: "fees", label: "Keeping fees low", synonyms: ["lower fees", "the costs"] },
          ],
          rotateChoices: true,
          keypad: true,
        },
        {
          key: "other_idea",
          label: "Other ideas",
          ask: "Is there something else you would like to see done?",
          type: "text",
          required: false,
        },
        {
          key: "meeting",
          label: "Plans to attend the meeting",
          ask: "Do you plan to attend the next general meeting?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "news",
          label: "Preferred way to get news",
          ask: "How do you prefer to get news about the building?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "email", label: "Email", synonyms: [] },
            { key: "text_message", label: "Text message", synonyms: ["a text"] },
            { key: "notice", label: "A notice in the lobby", synonyms: ["a posted notice", "a sign"] },
            { key: "phone", label: "A phone call", synonyms: ["a call"] },
          ],
          keypad: true,
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir ce que vous aimeriez voir fait en premier dans votre immeuble",
      opening: "Merci de prendre une minute pour aider à fixer les priorités de votre immeuble pour l'an prochain.",
      audience: "l'équipe de gestion et le conseil de l'immeuble",
      closing: "C'est tout. Merci de votre temps.",
      closings: [],
      questions: [
        {
          key: "priority",
          label: "Priorité principale",
          ask: "Laquelle de ces options devrait être la priorité de votre immeuble l'an prochain ?",
          type: "single_choice",
          required: true,
          choices: [
            { key: "repairs", label: "Les réparations et l'entretien", synonyms: ["l'entretien", "les réparations"] },
            { key: "security", label: "La sécurité", synonyms: ["la sûreté"] },
            { key: "cleanliness", label: "La propreté des aires communes", synonyms: ["le ménage"] },
            { key: "amenities", label: "Les commodités et les espaces partagés", synonyms: ["le gym", "la salle commune"] },
            { key: "fees", label: "Garder les frais bas", synonyms: ["baisser les frais", "les coûts"] },
          ],
          rotateChoices: true,
          keypad: true,
        },
        {
          key: "other_idea",
          label: "Autres idées",
          ask: "Y a-t-il autre chose que vous aimeriez voir fait ?",
          type: "text",
          required: false,
        },
        {
          key: "meeting",
          label: "Prévoit assister à l'assemblée",
          ask: "Prévoyez-vous assister à la prochaine assemblée générale ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "news",
          label: "Façon préférée de recevoir les nouvelles",
          ask: "Comment préférez-vous recevoir les nouvelles de l'immeuble ?",
          type: "single_choice",
          required: false,
          choices: [
            { key: "email", label: "Courriel", synonyms: ["un courriel", "un e-mail"] },
            { key: "text_message", label: "Message texte", synonyms: ["un texto", "un SMS"] },
            { key: "notice", label: "Un avis dans le hall d'entrée", synonyms: ["un avis affiché", "une affiche"] },
            { key: "phone", label: "Un appel téléphonique", synonyms: ["un appel"] },
          ],
          keypad: true,
        },
      ],
      maxMinutes: 2,
    },
  },
};

export default template;
