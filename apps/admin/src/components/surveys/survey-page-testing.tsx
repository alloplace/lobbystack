import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { createInstance } from "i18next";
import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";

import agent from "../../../public/locales/en/agent.json";
import common from "../../../public/locales/en/common.json";
import receptionists from "../../../public/locales/en/receptionists.json";
import surveys from "../../../public/locales/en/surveys.json";

// How the survey page tests open a page: in English, with the app's own
// query settings, for one person of the business "business".

const clients: QueryClient[] = [];

type Options = {
  /** What the person is in the business. An owner unless a test is about someone else. */
  role?: string;
  /** The person's businesses, when a test needs more than the one, or none. */
  businesses?: object[];
};

export async function openSurveyPage(page: ReactNode, { role = "business_owner", businesses }: Options = {}): Promise<void> {
  const i18n = createInstance();
  await i18n.init({ lng: "en", defaultNS: "surveys", interpolation: { escapeValue: false }, resources: { en: { agent, common, receptionists, surveys } } });
  // The app's freshness (base-providers.tsx), so the businesses given here aren't read again. A failed read is tried again at once.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0, staleTime: 10_000, refetchOnWindowFocus: false } } });
  clients.push(client);
  client.setQueryData(["businesses"], { businesses: businesses ?? [{ businessId: "business", name: "Clinic", slug: "clinic", active: true, role }] });
  render(<I18nextProvider i18n={i18n}><QueryClientProvider client={client}>{page}</QueryClientProvider></I18nextProvider>);
}

/** What the page a test opened last keeps of its readings, for a test that has one of them read again. */
export function surveyPageQueries(): QueryClient {
  const client = clients.at(-1);
  if (!client) throw new Error("No survey page is open.");
  return client;
}

/** Forgets what the pages a test opened had read. */
export function closeSurveyPages(): void {
  clients.forEach((client) => client.clear());
  clients.length = 0;
}
