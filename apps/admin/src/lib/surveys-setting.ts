import { envFlag } from "@lobbystack/shared";
type Environment = Readonly<Record<string, string | undefined>>;

/**
 * Whether the dashboard offers surveys: the Surveys link in the sidebar and the
 * survey pages it leads to (docs/features/surveys.md#switch-surveys-on). Off
 * unless SURVEY_ENABLED is set to true, so a deployment shows no survey until
 * its operator turns them on.
 */
export function surveysEnabled(env: Environment = process.env): boolean {
  return envFlag(env, "SURVEY_ENABLED");
}
