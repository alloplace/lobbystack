import type { SurveyTemplate } from "../types";
import customerSatisfaction from "./customer_satisfaction";
import recommendScore from "./recommend_score";
import howEasy from "./how_easy";
import howDidYouHear from "./how_did_you_hear";
import problemFollowUp from "./problem_follow_up";
import whyCustomersLeave from "./why_customers_leave";
import eventFeedback from "./event_feedback";
import quickRating from "./quick_rating";
import residentSatisfaction from "./resident_satisfaction";
import afterARepair from "./after_a_repair";
import moveInCheckIn from "./move_in_check_in";
import moveOutSurvey from "./move_out_survey";
import buildingPriorities from "./building_priorities";
import showingFeedback from "./showing_feedback";
import openHouseVisitors from "./open_house_visitors";
import afterTheSale from "./after_the_sale";
import afterTheJob from "./after_the_job";
import estimateFollowUp from "./estimate_follow_up";
import afterAVehicleService from "./after_a_vehicle_service";
import afterAnAppointment from "./after_an_appointment";
import diningFeedback from "./dining_feedback";

// Every template, in the library's order. A new one is imported here, and its
// key added to SURVEY_TEMPLATE_KEYS in ../catalog.ts in the same place.

export const SURVEY_TEMPLATES: readonly SurveyTemplate[] = [
  customerSatisfaction,
  recommendScore,
  howEasy,
  howDidYouHear,
  problemFollowUp,
  whyCustomersLeave,
  eventFeedback,
  quickRating,
  residentSatisfaction,
  afterARepair,
  moveInCheckIn,
  moveOutSurvey,
  buildingPriorities,
  showingFeedback,
  openHouseVisitors,
  afterTheSale,
  afterTheJob,
  estimateFollowUp,
  afterAVehicleService,
  afterAnAppointment,
  diningFeedback,
];
