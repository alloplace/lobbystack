import { sql } from "drizzle-orm";

import type { createDatabaseClient } from "./client";

/** The business tables info packages keep (migrations 0167 and 0168), each read and written by the dashboard and by the worker. */
export const INFO_PACKAGE_TABLES = ["info_packages", "info_package_items", "info_package_receptionists", "info_package_settings", "info_package_deliveries", "email_suppressions"] as const;

/** The functions that read across businesses for package emails (migration 0168), and the roles that call each. */
const INFO_PACKAGE_FUNCTIONS = [
  ["lobbystack_app", "app.info_package_send_counts(text)"],
  ["lobbystack_worker", "app.info_package_send_counts(text)"],
  ["lobbystack_app", "app.info_package_global_suppressed(text)"],
  ["lobbystack_worker", "app.info_package_global_suppressed(text)"],
  ["lobbystack_worker", "app.add_info_package_global_suppression(text, text)"],
] as const;

/**
 * The info package grants that are missing or too wide: the dashboard and
 * the worker read and write every package table, the read-only role reads
 * them, both call the functions that count sends across businesses, and no
 * runtime role reaches the deployment's suppression list but through them.
 * A table a role can't reach shows as a failed page or a failed send only once
 * a business uses packages, so verify-rls asks here first.
 */
export async function verifyInfoPackageGrants(client: ReturnType<typeof createDatabaseClient>): Promise<string[]> {
  const tables = await client.db.execute<{ failure: string }>(sql`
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
  const functions = await client.db.execute<{ failure: string }>(sql`
    select role_name || ':' || function_name || ':EXECUTE' as failure
    from (values ${sql.raw(INFO_PACKAGE_FUNCTIONS.map(([role, fn]) => `('${role}', '${fn}')`).join(", "))}) as expected(role_name, function_name)
    where exists (select 1 from pg_roles where rolname = expected.role_name)
      and not has_function_privilege(expected.role_name, expected.function_name, 'EXECUTE')
    order by 1
  `);
  const global = await client.db.execute<{ failure: string }>(sql`
    select rolname || ':email_suppressions_global:reachable' as failure
    from pg_roles
    where rolname in ('lobbystack_app', 'lobbystack_worker', 'lobbystack_dispatcher', 'lobbystack_readonly', 'lobbystack_control')
      and has_table_privilege(rolname, 'public.email_suppressions_global', 'SELECT, INSERT, UPDATE, DELETE')
    order by 1
  `);
  return [...tables.rows, ...functions.rows, ...global.rows].map((row) => row.failure);
}
