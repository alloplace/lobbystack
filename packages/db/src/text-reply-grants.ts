import { sql } from "drizzle-orm";

import type { createDatabaseClient } from "./client";

/**
 * Each role's grants on the text reply tables (migrations 0186 and 0189): who
 * must have each privilege, and who must not. The dashboard saves the Answer
 * texts setting and each receptionist's switch, and reads the runs; the
 * worker's reply job and the v1 API read and write all three; the read-only
 * role reads them. No role deletes any: a row goes only with its business, a
 * switch turned back on is updated, and a run is the record of what the
 * receptionist did.
 */
export const TEXT_REPLY_GRANTS = [
  ["text_reply_settings", "lobbystack_app", ["SELECT", "INSERT", "UPDATE"]],
  ["text_reply_settings", "lobbystack_worker", ["SELECT", "INSERT", "UPDATE"]],
  ["text_reply_settings", "lobbystack_readonly", ["SELECT"]],
  ["text_reply_runs", "lobbystack_app", ["SELECT"]],
  ["text_reply_runs", "lobbystack_worker", ["SELECT", "INSERT", "UPDATE"]],
  ["text_reply_runs", "lobbystack_readonly", ["SELECT"]],
  ["text_reply_receptionists", "lobbystack_app", ["SELECT", "INSERT", "UPDATE"]],
  ["text_reply_receptionists", "lobbystack_worker", ["SELECT", "INSERT", "UPDATE"]],
  ["text_reply_receptionists", "lobbystack_readonly", ["SELECT"]],
] as const;

const PRIVILEGES = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE"] as const;

/** The text reply grants that are missing or too wide, as role:table:privilege, with "+" for one a role must not have. */
export async function verifyTextReplyGrants(client: ReturnType<typeof createDatabaseClient>): Promise<string[]> {
  const expected = TEXT_REPLY_GRANTS.flatMap(([table, role, granted]) => PRIVILEGES.map((privilege) => `('${table}', '${role}', '${privilege}', ${(granted as readonly string[]).includes(privilege)})`));
  const result = await client.db.execute<{ failure: string }>(sql`
    select case when expected.granted then '' else '+' end || role_name || ':' || table_name || ':' || privilege_type as failure
    from (values ${sql.raw(expected.join(", "))}) as expected(table_name, role_name, privilege_type, granted)
    where exists (select 1 from pg_roles where rolname = expected.role_name)
      and has_table_privilege(expected.role_name, 'public.' || expected.table_name, expected.privilege_type) <> expected.granted
    order by 1
  `);
  return result.rows.map((row) => row.failure);
}
