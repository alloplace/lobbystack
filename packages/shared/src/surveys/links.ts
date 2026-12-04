import { isUuid } from "../publicApi/constants";

// Links to a survey's results page, and the keys of the alerts that lead there.
//
// The results page opens as its address asks: `cohort` narrows it to one of
// the survey's cohorts, `sign` to the responses one QR sign brought, and
// `response` opens one response beside the page. The alert for a response
// that joins a cohort (docs/features/surveys.md) is keyed by the three ids
// such an address needs, and the alert for many responses from one sign by
// its survey and its sign, so an email's button is built from the key alone,
// with no look in the database when it is sent.

/** The kind of the alert for a response that joins a cohort, as a person's notification settings name it, and the first part of its key. */
export const SURVEY_COHORT_ALERT_KIND = "surveyCohort";

/** The kind of the alert for many responses that one QR sign brought in a short time, as a person's notification settings name it, and the first part of its key. */
export const SURVEY_BURST_ALERT_KIND = "surveyBurst";

/** What a link to a survey's results asks the page to open at. */
export type SurveyResultsLink = { cohortId?: string | undefined; signId?: string | undefined; responseId?: string | undefined };

/** The dashboard page of a survey's results: as it opens by itself, or narrowed to a cohort or a QR sign and with a response open. */
export function surveyResultsPath(surveyId: string, link: SurveyResultsLink = {}): string {
  const query = new URLSearchParams();
  if (link.cohortId) query.set("cohort", link.cohortId);
  if (link.signId) query.set("sign", link.signId);
  if (link.responseId) query.set("response", link.responseId);
  const asked = query.toString();
  return `/agent/surveys/${encodeURIComponent(surveyId)}/results${asked ? `?${asked}` : ""}`;
}

/** What the address of a results page asks for. Anything but an id is read as not asked, so a damaged link opens the page as it is. */
export function readSurveyResultsLink(query: { get(name: string): string | null }): SurveyResultsLink {
  const id = (name: string) => {
    const value = query.get(name)?.trim().toLowerCase();
    return isUuid(value) ? value : undefined;
  };
  const cohortId = id("cohort");
  const signId = id("sign");
  const responseId = id("response");
  return { ...(cohortId ? { cohortId } : {}), ...(signId ? { signId } : {}), ...(responseId ? { responseId } : {}) };
}

/** The response an alert is about, the cohort it joined and their survey. */
export type SurveyCohortAlertSubject = { surveyId: string; cohortId: string; responseId: string };

/** What makes an alert the only one for its response in its cohort. It names their survey too, which a link to the response needs. */
export function surveyCohortAlertKey(subject: SurveyCohortAlertSubject): string {
  return `${SURVEY_COHORT_ALERT_KIND}:${subject.surveyId}:${subject.cohortId}:${subject.responseId}`;
}

/** What an alert's key names, or nothing for the key of another kind of alert or one that isn't three ids. */
export function readSurveyCohortAlertKey(key: string | null | undefined): SurveyCohortAlertSubject | undefined {
  const [kind, surveyId, cohortId, responseId, ...more] = (key ?? "").split(":");
  if (kind !== SURVEY_COHORT_ALERT_KIND || more.length || !isUuid(surveyId) || !isUuid(cohortId) || !isUuid(responseId)) return undefined;
  return { surveyId, cohortId, responseId };
}

/** The sign an alert is about, the survey its responses answered, and the day at the business on which they came, as YYYY-MM-DD. */
export type SurveyBurstAlertSubject = { surveyId: string; signId: string; day: string };

/** What makes an alert the only one for a sign and a survey on one day. It names the two, which a link to the sign's responses needs. */
export function surveyBurstAlertKey(subject: SurveyBurstAlertSubject): string {
  return `${SURVEY_BURST_ALERT_KIND}:${subject.surveyId}:${subject.signId}:${subject.day}`;
}

/** What an alert's key names, or nothing for the key of another kind of alert or one that isn't two ids and a day. */
export function readSurveyBurstAlertKey(key: string | null | undefined): SurveyBurstAlertSubject | undefined {
  const [kind, surveyId, signId, day, ...more] = (key ?? "").split(":");
  if (kind !== SURVEY_BURST_ALERT_KIND || more.length || !isUuid(surveyId) || !isUuid(signId) || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  return { surveyId, signId, day };
}
