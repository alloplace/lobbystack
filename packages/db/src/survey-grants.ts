import { sql } from "drizzle-orm";

import type { createDatabaseClient } from "./client";

/** The tables surveys keep (migrations 0161 to 0164), each read and written by the dashboard and by the worker. */
export const SURVEY_TABLES = ["surveys", "survey_versions", "survey_placements", "survey_responses", "survey_answers", "survey_cohorts", "survey_response_cohorts"] as const;

/**
 * The survey tables' grants that are missing: the dashboard and the worker
 * read and write every one of them, and the read-only role reads them. A
 * table a role can't reach shows as a failed page or job only once a business
 * uses surveys, so verify-rls asks here first.
 */
export async function verifySurveyGrants(client: ReturnType<typeof createDatabaseClient>): Promise<string[]> {
  const result = await client.db.execute<{ failure: string }>(sql`
    select role_name || ':' || table_name || ':' || privilege_type as failure
    from unnest(${sql.raw(`array[${SURVEY_TABLES.map((table) => `'${table}'`).join(", ")}]`)}) as table_name
    cross join (values
      ('lobbystack_app', 'SELECT'), ('lobbystack_app', 'INSERT'), ('lobbystack_app', 'UPDATE'), ('lobbystack_app', 'DELETE'),
      ('lobbystack_worker', 'SELECT'), ('lobbystack_worker', 'INSERT'), ('lobbystack_worker', 'UPDATE'), ('lobbystack_worker', 'DELETE'),
      ('lobbystack_readonly', 'SELECT')
    ) as expected(role_name, privilege_type)
    where exists (select 1 from pg_roles where rolname = expected.role_name)
      and not has_table_privilege(expected.role_name, 'public.' || table_name, expected.privilege_type)
    order by 1
  `);
  return result.rows.map((row) => row.failure);
}
