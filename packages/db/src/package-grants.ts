import { sql } from "drizzle-orm";

import type { createDatabaseClient } from "./client";

/** The business tables info packages keep (migrations 0167 and 0168), each read and written by the dashboard and by the worker. */
export const INFO_PACKAGE_TABLES = ["info_packages", "info_package_items", "info_package_receptionists", "info_package_settings"] as const;

/**
 * The info package tables' grants that are missing: the dashboard and the
 * worker read and write every one of them, and the read-only role reads them.
 * A table a role can't reach shows as a failed page or a failed send only once
 * a business uses packages, so verify-rls asks here first.
 */
export async function verifyInfoPackageGrants(client: ReturnType<typeof createDatabaseClient>): Promise<string[]> {
  const result = await client.db.execute<{ failure: string }>(sql`
    select role_name || ':' || table_name || ':' || privilege_type as failure
    from unnest(${sql.raw(`array[${INFO_PACKAGE_TABLES.map((table) => `'${table}'`).join(", ")}]`)}) as table_name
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
