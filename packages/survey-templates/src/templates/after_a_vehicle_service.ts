import { SURVEY_DEFINITION_FORMAT } from "@lobbystack/shared";

import type { SurveyTemplate } from "../types";

// The "After a vehicle service" template. How to change a template: packages/survey-templates/README.md.

const template: SurveyTemplate = {
  key: "after_a_vehicle_service",
  version: 1,
  group: "auto",
  names: {
    en: "After a vehicle service",
    fr: "Après l'entretien du véhicule",
    es: "Después del servicio al vehículo",
    sr: "Posle servisa vozila",
  },
  summaries: {
    en: "After a repair or a service at the shop: satisfaction, whether the vehicle was ready on time, and whether the fix held.",
    fr: "Après une réparation ou un entretien au garage : la satisfaction, si le véhicule était prêt à temps et si la réparation a tenu.",
    es: "Después de una reparación o un servicio en el taller: la satisfacción, si el vehículo estuvo listo a tiempo y si la reparación funcionó.",
    sr: "Posle popravke ili servisa u radionici: zadovoljstvo, da li je vozilo bilo spremno na vreme i da li je kvar otklonjen.",
  },
  definitions: {
    en: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "To hear how your visit to the shop went",
      opening: "Thank you for bringing your vehicle to us, and for taking a minute to tell us how the visit went.",
      audience: "the team",
      closing: "That's everything. Thank you for your time.",
      closings: [
        {
          when: { question: "overall", operator: "at_most", value: 2 },
          say: "I'm sorry your visit fell short. The team reads every answer. Thank you for telling us.",
        },
      ],
      questions: [
        {
          key: "overall",
          label: "Overall satisfaction",
          ask: "On a scale of 1 to 5, how satisfied are you with your visit?",
          type: "rating",
          required: true,
          lowLabel: "very dissatisfied",
          highLabel: "very satisfied",
          keypad: true,
        },
        {
          key: "ready",
          label: "Ready when promised",
          ask: "Was your vehicle ready when promised?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "explained",
          label: "Work and charges explained",
          ask: "Were the work and the charges explained clearly?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "fixed",
          label: "Fixed the first time",
          ask: "Was the problem fixed the first time?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "better",
          label: "What could be better",
          ask: "What could we have done better?",
          type: "text",
          required: false,
          onlyIf: { question: "overall", operator: "at_most", value: 3 },
        },
        {
          key: "follow_up",
          label: "Follow-up",
          ask: "May someone from the team contact you to put things right?",
          type: "yes_no",
          required: false,
          onlyIf: { question: "overall", operator: "at_most", value: 3 },
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 2,
    },
    fr: {
      format: SURVEY_DEFINITION_FORMAT,
      purpose: "Savoir comment s'est passée votre visite au garage",
      opening: "Merci de nous avoir confié votre véhicule, et de prendre une minute pour nous dire comment s'est passée votre visite.",
      audience: "l'équipe",
      closing: "C'est tout. Merci de votre temps.",
      closings: [
        {
          when: { question: "overall", operator: "at_most", value: 2 },
          say: "Nous sommes désolés que votre visite n'ait pas été à la hauteur. L'équipe lit chaque réponse. Merci de nous en avoir fait part.",
        },
      ],
      questions: [
        {
          key: "overall",
          label: "Satisfaction globale",
          ask: "Sur une échelle de 1 à 5, quel est votre degré de satisfaction à l'égard de votre visite ?",
          type: "rating",
          required: true,
          lowLabel: "très insatisfait",
          highLabel: "très satisfait",
          keypad: true,
        },
        {
          key: "ready",
          label: "Prêt au moment promis",
          ask: "Votre véhicule était-il prêt au moment promis ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "explained",
          label: "Travaux et frais expliqués",
          ask: "Les travaux et les frais vous ont-ils été expliqués clairement ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "fixed",
          label: "Réparé du premier coup",
          ask: "Le problème a-t-il été réglé du premier coup ?",
          type: "yes_no",
          required: false,
          keypad: true,
        },
        {
          key: "better",
          label: "Ce qui pourrait être mieux",
          ask: "Qu'aurions-nous pu faire de mieux ?",
          type: "text",
          required: false,
          onlyIf: { question: "overall", operator: "at_most", value: 3 },
        },
        {
          key: "follow_up",
          label: "Suivi",
          ask: "Une personne de l'équipe peut-elle communiquer avec vous pour corriger la situation ?",
          type: "yes_no",
          required: false,
          onlyIf: { question: "overall", operator: "at_most", value: 3 },
          role: "follow_up_consent",
        },
      ],
      maxMinutes: 2,
    },
  },
};

export default template;
