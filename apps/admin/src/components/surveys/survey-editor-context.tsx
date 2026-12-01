"use client";

import { createContext, useContext } from "react";

import type { SurveyDefinition } from "@lobbystack/shared";

/**
 * What every field of the survey editor needs to know about the survey:
 * whether it can be changed at all (owners and admins change a survey that
 * isn't archived), and the questions conversations run now, whose keys stay.
 */
export type SurveyEditorContextValue = { readOnly: boolean; published: SurveyDefinition | null };

export const SurveyEditorContext = createContext<SurveyEditorContextValue>({ readOnly: false, published: null });

export function useSurveyEditorContext(): SurveyEditorContextValue {
  return useContext(SurveyEditorContext);
}
