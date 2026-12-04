// How long a survey's responses are kept (docs/features/surveys.md).

/**
 * Months a response to a survey is kept from its start, with its answers and
 * the respondent's own words beside them: thirteen, like a QR sign's scan
 * counts, so a month can be read beside the same month a year before. The
 * worker's privacy sweep deletes older responses, unless the deployment has
 * turned content retention off.
 */
export const SURVEY_RESPONSE_RETENTION_MONTHS = 13;
