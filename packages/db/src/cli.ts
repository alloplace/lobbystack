import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { config as loadEnv } from "dotenv";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { PoolClient } from "pg";
import { initializeTelemetry, shutdownTelemetry } from "@lobbystack/telemetry/node";

import { createDatabaseClient, databaseHealthCheck } from "./client";
import { CONTROL_ROLE, controlRoleFailures } from "./control-role";
import { switchOn } from "./command-switch";
import { readMigrationChecksums } from "./migrations/checksums";
import {
  concurrentIndexName,
  contractsWithoutTheirExpand,
  MIGRATION_JOURNAL_TABLE,
  LEGACY_BASELINE_MIGRATIONS,
  ROLE_MIGRATION,
  SCHEMA_MIGRATIONS,
} from "./migrations/raw-migrations";
import {
  compareSchemas,
  DATABASE_COLUMNS_QUERY,
  DATABASE_INDEXES_QUERY,
  describeCodeTables,
  describeDatabaseTables,
  type ColumnRow,
  type IndexRow,
} from "./schema-drift";
import { businesses, schema } from "./schema";
import { verifyInfoPackageGrants } from "./package-grants";
import { verifySurveyGrants } from "./survey-grants";
import { verifyTextReplyGrants } from "./text-reply-grants";

const repositoryRoot = fileURLToPath(new URL("../../..", import.meta.url));
if (!switchOn(process.env.LOBBYSTACK_SKIP_ENV_FILES)) {
  loadEnv({ path: [resolve(repositoryRoot, ".env.local"), resolve(repositoryRoot, ".env")], quiet: true });
}

async function main(): Promise<void> {
  await initializeTelemetry({ serviceName: "lobbystack-migrator" });
  const command = process.argv[2] ?? "check";
  const migrator = createDatabaseClient("lobbystack_migrator");
  let migrationLockClient: PoolClient | undefined;

  try {
    switch (command) {
      case "migrate": {
        // Keep this session checked out for the whole migration run. Concurrent
        // index builds are visible as invalid until their final phase, so a
        // second migrator must not mistake an active build for a failed one.
        migrationLockClient = await migrator.pool.connect();
        // Data repairs report what they changed with RAISE NOTICE.
        migrationLockClient.on("notice", (notice) => { if (notice.message) console.log(notice.message); });
        await migrationLockClient.query("select pg_advisory_lock(hashtext('lobbystack:migrations'))");
        const lockedMigrator = { ...migrator, db: drizzle(migrationLockClient, { schema }) };
        const applied = await prepareMigrationJournal(lockedMigrator);
        if (applied.size === 0 && (await appSchemaExists(lockedMigrator))) {
          // The database was provisioned before this journal existed and already
          // has the full schema. Record the known history as applied instead of
          // replaying DDL against live tables.
          await baselineExistingMigrations(lockedMigrator, applied);
          console.log(`Baselined ${LEGACY_BASELINE_MIGRATIONS.length} previously-applied migrations into ${MIGRATION_JOURNAL_TABLE}.`);
        }
        // Expand and contract, enforced (AUDIT-024). A database that has
        // already run migrations has a release serving against it, and that
        // release keeps answering requests until the new containers are ready.
        // Applying a contract migration together with the expand migration it
        // depends on takes the columns away under that release and removes the
        // way back to it. A database with nothing applied has no release to
        // break.
        const together = applied.size === 0
          ? []
          : contractsWithoutTheirExpand([ROLE_MIGRATION, ...SCHEMA_MIGRATIONS].filter((file) => !applied.has(file)));
        if (together.length && !allowContractWithExpand(process.env)) {
          const pairs = together.map(({ contract, expand }) => `${contract} needs the release containing ${expand} to be running first`);
          throw new Error(
            `Refusing to apply a contract migration in the same run as the expand migration it depends on: ${pairs.join("; ")}. ` +
            "Deploy the expand release, let it finish, then deploy this one. " +
            "If this database never ran the release in between and nothing is serving against it, set LOBBYSTACK_ALLOW_CONTRACT_WITH_EXPAND=true for this run.",
          );
        }
        await applyRawMigration(lockedMigrator, ROLE_MIGRATION, applied);
        await migrate(lockedMigrator.db, { migrationsFolder: "./migrations/generated" });
        for (const fileName of SCHEMA_MIGRATIONS) {
          await applyRawMigration(lockedMigrator, fileName, applied);
        }
        console.log("Database migrations applied.");
        break;
      }
      case "bootstrap": {
        const rolePasswords: Array<[string, string | undefined]> = [
          ["lobbystack_migrator", process.env.LOBBYSTACK_MIGRATOR_PASSWORD],
          ["lobbystack_auth", process.env.LOBBYSTACK_AUTH_PASSWORD],
          ["lobbystack_app", process.env.LOBBYSTACK_APP_PASSWORD],
          ["lobbystack_worker", process.env.LOBBYSTACK_WORKER_PASSWORD],
          ["lobbystack_dispatcher", process.env.LOBBYSTACK_DISPATCHER_PASSWORD],
          ["lobbystack_readonly", process.env.LOBBYSTACK_READONLY_PASSWORD],
          ["lobbystack_finance_export", process.env.LOBBYSTACK_FINANCE_EXPORT_PASSWORD],
          // The control panel's read-only role (migration 0153), only on a deployment that runs the panel.
          [CONTROL_ROLE, process.env.LOBBYSTACK_CONTROL_PASSWORD],
        ];
        const existingRoles = new Set(
          (await migrator.db.execute<{ rolname: string }>(sql`select rolname from pg_roles where rolname like 'lobbystack_%'`)).rows.map((row) => row.rolname),
        );
        let updated = 0;
        for (const [role, password] of rolePasswords) {
          if (!password || !existingRoles.has(role)) continue;
          // ALTER ROLE is a utility statement: it cannot take a bind parameter for
          // the password. Role names come from the fixed allowlist above and the
          // password is escaped as a single-quoted literal.
          await migrator.db.execute(sql.raw(`alter role "${role.replaceAll('"', '""')}" with login password '${password.replaceAll("'", "''")}'`));
          updated += 1;
        }
        console.log(`Database role logins configured for ${updated} roles.`);
        break;
      }
      case "freeze-migrations": {
        const migrationsDirectory = resolve("migrations");
        const onDisk = readMigrationChecksums(migrationsDirectory);
        await writeFile(join(migrationsDirectory, "checksums.json"), `${JSON.stringify(onDisk, null, 2)}\n`);
        console.log(`Froze ${Object.keys(onDisk).length} migrations in migrations/checksums.json.`);
        break;
      }
      case "compare-schema": {
        const columns = await migrator.db.execute<ColumnRow>(sql.raw(DATABASE_COLUMNS_QUERY));
        const indexes = await migrator.db.execute<IndexRow>(sql.raw(DATABASE_INDEXES_QUERY));
        const differences = compareSchemas(describeCodeTables(schema), describeDatabaseTables(columns.rows, indexes.rows));
        if (differences.length) {
          for (const difference of differences) console.error(`schema drift: ${difference}`);
          throw new Error(`The Drizzle schema and the database disagree in ${differences.length} place${differences.length === 1 ? "" : "s"}.`);
        }
        console.log(`The Drizzle schema matches the database: ${Object.keys(schema).length} tables compared.`);
        break;
      }
      case "check": {
        const health = await databaseHealthCheck(migrator);
        if (!health.ok) {
          throw new Error("PostgreSQL health check failed.");
        }
        console.log(JSON.stringify(health));
        break;
      }
      case "seed":
        await migrator.db.insert(businesses).values({
          slug: "demo-business",
          name: "Demo Business",
          timezone: "America/Toronto",
          defaultLocale: "en",
          businessType: "service_company",
          deploymentMode: process.env.DEPLOYMENT_MODE ?? "development",
        }).onConflictDoNothing({ target: businesses.slug });
        console.log("Deterministic seed applied.");
        break;
      case "reset-test":
        if (process.env.NODE_ENV === "production") {
          throw new Error("db:reset:test is disabled in production.");
        }
        await migrator.db.execute(sql`drop schema if exists public cascade; create schema public;`);
        console.log("Test database reset. Run db:migrate before use.");
        break;
      case "verify-rls": {
        const rows = await migrator.db.execute<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(sql`
          select c.relname, c.relrowsecurity, c.relforcerowsecurity
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relkind = 'r' and c.relname not in ('__drizzle_migrations', '__lobbystack_migrations')
          order by c.relname
        `);
        const failures = rows.rows.filter((row) => !row.relrowsecurity || !row.relforcerowsecurity);
        if (failures.length > 0) {
          throw new Error(`RLS verification failed for: ${failures.map((row) => row.relname).join(", ")}`);
        }
        const policyFailures = await migrator.db.execute<{ relname: string }>(sql`
          select c.relname
          from pg_class c
          join pg_namespace n on n.oid = c.relnamespace
          left join pg_policies p on p.schemaname = n.nspname and p.tablename = c.relname
          where n.nspname = 'public'
            and c.relkind = 'r'
            and c.relname not in ('__drizzle_migrations', '__lobbystack_migrations')
            and c.relrowsecurity
          group by c.relname
          having count(p.policyname) = 0
          order by c.relname
        `);
        if (policyFailures.rows.length > 0) {
          throw new Error(`RLS policy verification failed for: ${policyFailures.rows.map((row) => row.relname).join(", ")}`);
        }
        const grantFailures = await migrator.db.execute<{ role_name: string; table_name: string; privilege_type: string }>(sql`
          select expected.role_name, expected.table_name, expected.privilege_type
          from (values
            ('lobbystack_auth', 'users', 'SELECT'),
            ('lobbystack_auth', 'accounts', 'SELECT'),
            ('lobbystack_auth', 'sessions', 'SELECT'),
            ('lobbystack_auth', 'verifications', 'SELECT'),
            ('lobbystack_app', 'outbox_messages', 'INSERT'),
            ('lobbystack_worker', 'outbox_messages', 'INSERT'),
            ('lobbystack_dispatcher', 'outbox_messages', 'SELECT'),
            ('lobbystack_dispatcher', 'outbox_messages', 'INSERT'),
            ('lobbystack_dispatcher', 'outbox_messages', 'UPDATE'),
            ('lobbystack_dispatcher', 'outbox_messages', 'DELETE'),
            ('lobbystack_readonly', 'outbox_messages', 'SELECT'),
            ('lobbystack_app', 'prospect_demos', 'SELECT'),
            ('lobbystack_worker', 'prospect_demos', 'SELECT'),
            ('lobbystack_readonly', 'prospect_demos', 'SELECT')
            ,('lobbystack_worker', 'platform_partner_businesses', 'SELECT')
            ,('lobbystack_worker', 'platform_partner_businesses', 'INSERT')
            ,('lobbystack_worker', 'platform_partner_businesses', 'DELETE')
            ,('lobbystack_app', 'platform_partner_businesses', 'SELECT')
            ,('lobbystack_app', 'deployment_branding', 'SELECT')
            ,('lobbystack_worker', 'deployment_branding', 'SELECT')
            ,('lobbystack_readonly', 'deployment_branding', 'SELECT')
            ,('lobbystack_app', 'business_public_profiles', 'UPDATE')
            ,('lobbystack_worker', 'business_public_profiles', 'SELECT')
            ,('lobbystack_readonly', 'business_public_profiles', 'SELECT')
            ,('lobbystack_finance_export', 'businesses', 'SELECT')
            ,('lobbystack_finance_export', 'billing_accounts', 'SELECT')
            ,('lobbystack_finance_export', 'calls', 'SELECT')
            ,('lobbystack_finance_export', 'appointments', 'SELECT')
            ,('lobbystack_finance_export', 'unit_economics_events', 'SELECT')
            ,('lobbystack_finance_export', 'billing_transactions', 'SELECT')
            ,('lobbystack_worker', 'billing_runs', 'SELECT')
            ,('lobbystack_worker', 'billing_runs', 'INSERT')
            ,('lobbystack_worker', 'billing_runs', 'UPDATE')
            ,('lobbystack_worker', 'billing_plans', 'SELECT')
            ,('lobbystack_worker', 'billing_plans', 'INSERT')
            ,('lobbystack_worker', 'billing_plans', 'UPDATE')
            ,('lobbystack_worker', 'billing_prices', 'SELECT')
            ,('lobbystack_worker', 'billing_prices', 'INSERT')
            ,('lobbystack_worker', 'billing_prices', 'UPDATE')
            ,('lobbystack_readonly', 'billing_runs', 'SELECT')
            ,('lobbystack_readonly', 'billing_plans', 'SELECT')
            ,('lobbystack_readonly', 'billing_prices', 'SELECT')
            ,('lobbystack_app', 'billing_plans', 'SELECT')
            ,('lobbystack_app', 'billing_prices', 'SELECT')
            ,('lobbystack_app', 'billing_offers', 'SELECT')
            ,('lobbystack_worker', 'billing_offers', 'SELECT')
            ,('lobbystack_readonly', 'billing_offers', 'SELECT')
            ,('lobbystack_worker', 'billing_codes', 'SELECT')
            ,('lobbystack_worker', 'billing_codes', 'INSERT')
            ,('lobbystack_worker', 'billing_codes', 'UPDATE')
            ,('lobbystack_readonly', 'billing_codes', 'SELECT')
            ,('lobbystack_worker', 'billing_code_redemptions', 'SELECT')
            ,('lobbystack_worker', 'billing_code_redemptions', 'INSERT')
            ,('lobbystack_readonly', 'billing_code_redemptions', 'SELECT')
            ,('lobbystack_worker', 'billing_pack_plans', 'SELECT')
            ,('lobbystack_worker', 'billing_pack_plans', 'INSERT')
            ,('lobbystack_worker', 'billing_pack_plans', 'UPDATE')
            ,('lobbystack_worker', 'billing_pack_prices', 'SELECT')
            ,('lobbystack_worker', 'billing_pack_prices', 'INSERT')
            ,('lobbystack_worker', 'billing_pack_prices', 'UPDATE')
            ,('lobbystack_app', 'billing_pack_plans', 'SELECT')
            ,('lobbystack_app', 'billing_pack_prices', 'SELECT')
            ,('lobbystack_app', 'billing_pack_offers', 'SELECT')
            ,('lobbystack_worker', 'billing_pack_offers', 'SELECT')
            ,('lobbystack_readonly', 'billing_pack_offers', 'SELECT')
            ,('lobbystack_app', 'billing_pack_checkouts', 'INSERT')
            ,('lobbystack_worker', 'billing_pack_checkouts', 'UPDATE')
            ,('lobbystack_app', 'billing_packs', 'SELECT')
            ,('lobbystack_worker', 'billing_packs', 'INSERT')
            ,('lobbystack_worker', 'billing_packs', 'UPDATE')
            ,('lobbystack_app', 'billing_pack_draws', 'SELECT')
            ,('lobbystack_worker', 'billing_pack_draws', 'INSERT')
            ,('lobbystack_worker', 'billing_pack_draws', 'UPDATE')
          ) as expected(role_name, table_name, privilege_type)
          where not has_table_privilege(expected.role_name, 'public.' || expected.table_name, expected.privilege_type)
        `);
        if (grantFailures.rows.length > 0) {
          throw new Error(`Database grant verification failed for: ${grantFailures.rows.map((row) => `${row.role_name}:${row.table_name}:${row.privilege_type}`).join(", ")}`);
        }
        // The billing catalog, the pack catalog and its codes are retired or revoked, never deleted, a code's
        // uses and a business's packs go only with their business; the app never reads a code or a use but
        // through app.billing_code_offers; and the views read with each caller's own policies.
        const billingCatalogFailures = await migrator.db.execute<{ failure: string }>(sql`
          select role_name || ':' || table_name || ':DELETE' as failure
          from unnest(array['lobbystack_app', 'lobbystack_worker', 'lobbystack_dispatcher', 'lobbystack_readonly']) as role_name
          cross join unnest(array['billing_runs', 'billing_plans', 'billing_prices', 'billing_codes', 'billing_code_redemptions', 'billing_pack_plans', 'billing_pack_prices', 'billing_packs']) as table_name
          where exists (select 1 from pg_roles where rolname = role_name)
            and has_table_privilege(role_name, 'public.' || table_name, 'DELETE')
          union all
          select 'lobbystack_app:' || table_name || ':SELECT'
          from unnest(array['billing_codes', 'billing_code_redemptions']) as table_name
          where has_table_privilege('lobbystack_app', 'public.' || table_name, 'SELECT')
          union all
          select role_name || ':app.billing_code_offers(text):EXECUTE'
          from unnest(array['lobbystack_app', 'lobbystack_worker']) as role_name
          where not has_function_privilege(role_name, 'app.billing_code_offers(text)', 'EXECUTE')
          union all
          select view_name || ':security_invoker'
          from unnest(array['billing_offers', 'billing_pack_offers']) as view_name
          where not exists (
            select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname = view_name and c.relkind = 'v' and 'security_invoker=true' = any(c.reloptions)
          )
        `);
        if (billingCatalogFailures.rows.length > 0) {
          throw new Error(`Billing catalog verification failed for: ${billingCatalogFailures.rows.map((row) => row.failure).join(", ")}`);
        }
        const affiliateUserGrantFailures = await migrator.db.execute<{ column_name: string }>(sql`
          select expected.column_name
          from (values ('id'), ('email'), ('name')) as expected(column_name)
          where not has_column_privilege('lobbystack_worker', 'public.users', expected.column_name, 'SELECT')
        `);
        if (affiliateUserGrantFailures.rows.length > 0) {
          throw new Error(`Affiliate worker user grant verification failed for: ${affiliateUserGrantFailures.rows.map((row) => row.column_name).join(", ")}`);
        }
        const demoResolverGrantFailures = await migrator.db.execute<{ role_name: string; function_name: string }>(sql`
          select role_name, function_name
          from (values
            ('lobbystack_app', 'app.resolve_business_by_demo_token(text)'),
            ('lobbystack_worker', 'app.resolve_business_by_demo_token(text)'),
            ('lobbystack_app', 'app.resolve_prospect_demo_by_token(text)'),
            ('lobbystack_worker', 'app.resolve_prospect_demo_by_token(text)'),
            ('lobbystack_app', 'app.resolve_operator_prospect_demo(uuid)'),
            ('lobbystack_app', 'app.list_operator_prospect_demos()'),
            ('lobbystack_worker', 'app.expire_prospect_demos()'),
            ('lobbystack_app', 'app.detach_prospect_demo_operator(uuid)'),
            ('lobbystack_worker', 'app.resolve_onboarding_followup_recipient(uuid, timestamptz)'),
            ('lobbystack_worker', 'app.billing_owner_recipients(uuid)'),
            ('lobbystack_worker', 'app.list_businesses_by_contact_phone(text)')
          ) as expected(role_name, function_name)
          where not has_function_privilege(expected.role_name, expected.function_name, 'EXECUTE')
        `);
        if (demoResolverGrantFailures.rows.length > 0) {
          throw new Error(`Demo resolver grant verification failed for: ${demoResolverGrantFailures.rows.map((row) => `${row.role_name}:${row.function_name}`).join(", ")}`);
        }
        const widgetResolverGrantFailures = await migrator.db.execute<{ role_name: string; function_name: string }>(sql`
          select role_name, function_name
          from (values
            ('lobbystack_app', 'app.resolve_business_by_widget_key(text)'),
            ('lobbystack_worker', 'app.resolve_business_by_widget_key(text)'),
            ('lobbystack_app', 'app.resolve_api_key(text)'),
            ('lobbystack_worker', 'app.resolve_api_key(text)'),
            ('lobbystack_worker', 'app.resolve_platform_key_owner(text)'),
            ('lobbystack_worker', 'app.list_platform_partner_businesses(text, timestamptz, uuid, integer)'),
            ('lobbystack_worker', 'app.list_starter_knowledge_upgrades(text, integer, text[], integer)'),
            ('lobbystack_worker', 'app.reserve_api_number_claim(uuid, uuid, text, uuid, text, jsonb, text, text, boolean)'),
            ('lobbystack_worker', 'app.resolve_oauth_access_token(text)'),
            ('lobbystack_worker', 'app.touch_oauth_grant(text)'),
            ('lobbystack_app', 'app.list_oauth_grantors(uuid)'),
            ('lobbystack_app', 'app.list_business_members(uuid)'),
            ('lobbystack_app', 'app.finish_business_handover(uuid, uuid)'),
            ('lobbystack_app', 'app.can_save_initial_branding()'),
            ('lobbystack_app', 'app.save_initial_branding(text, bytea, text)'),
            ('lobbystack_app', 'app.resolve_public_profile(text)'),
            ('lobbystack_worker', 'app.resolve_public_profile(text)'),
            ('lobbystack_worker', 'app.list_open_live_call_businesses(timestamptz, timestamptz)'),
            ('lobbystack_worker', 'app.list_billing_sweep_work(timestamptz, timestamptz, timestamptz, timestamptz, bigint, integer)'),
            ('lobbystack_dispatcher', 'app.list_scheduler_businesses()'),
            ('lobbystack_dispatcher', 'app.list_summary_backfill_businesses()'),
            ('lobbystack_dispatcher', 'app.list_reembed_businesses(text)')
          ) as expected(role_name, function_name)
          where not has_function_privilege(expected.role_name, expected.function_name, 'EXECUTE')
        `);
        if (widgetResolverGrantFailures.rows.length > 0) {
          throw new Error(`Widget resolver grant verification failed for: ${widgetResolverGrantFailures.rows.map((row) => `${row.role_name}:${row.function_name}`).join(", ")}`);
        }
        await assertFeatureGrants(migrator);
        const controlFailures = await controlRoleFailures(migrator.db);
        if (controlFailures.length > 0) {
          throw new Error(`Control panel role verification failed for: ${controlFailures.join(", ")}`);
        }
        if (switchOn(process.env.VERIFY_RLS_BEHAVIOR)) {
          await verifyRlsBehavior(migrator);
        }
        console.log(`RLS enabled and forced on ${rows.rows.length} tables.`);
        break;
      }
      default:
        throw new Error(`Unknown database command: ${command}`);
    }
  } finally {
    if (migrationLockClient) {
      await migrationLockClient.query("select pg_advisory_unlock(hashtext('lobbystack:migrations'))").catch(() => undefined);
      migrationLockClient.removeAllListeners("notice");
      migrationLockClient.release();
    }
    await migrator.pool.end().catch(() => undefined);
    await shutdownTelemetry();
  }
}

/** The operator's deliberate override, for a database nothing is serving yet. */
function allowContractWithExpand(source: Readonly<Record<string, string | undefined>>): boolean {
  return switchOn(source.LOBBYSTACK_ALLOW_CONTRACT_WITH_EXPAND);
}

async function ensureMigrationJournal(client: ReturnType<typeof createDatabaseClient>): Promise<void> {
  await client.db.execute(sql`
    create table if not exists public.__lobbystack_migrations (
      name text primary key,
      checksum text not null,
      applied_at timestamptz not null default now()
    )
  `);
}

async function readAppliedMigrations(client: ReturnType<typeof createDatabaseClient>): Promise<Map<string, string>> {
  const result = await client.db.execute<{ name: string; checksum: string }>(sql`
    select name, checksum from public.__lobbystack_migrations
  `);
  return new Map(result.rows.map((row) => [row.name, row.checksum]));
}

async function appSchemaExists(client: ReturnType<typeof createDatabaseClient>): Promise<boolean> {
  const result = await client.db.execute<{ present: boolean }>(sql`
    select to_regnamespace('app') is not null as present
  `);
  return result.rows[0]?.present ?? false;
}

async function prepareMigrationJournal(client: ReturnType<typeof createDatabaseClient>): Promise<Map<string, string>> {
  await ensureMigrationJournal(client);
  return readAppliedMigrations(client);
}

async function baselineExistingMigrations(
  client: ReturnType<typeof createDatabaseClient>,
  applied: Map<string, string>,
): Promise<void> {
  for (const fileName of LEGACY_BASELINE_MIGRATIONS) {
    const contents = await readFile(resolve("migrations", fileName), "utf8");
    const checksum = createHash("sha256").update(contents).digest("hex");
    await client.db.execute(sql`
      insert into public.__lobbystack_migrations (name, checksum)
      values (${fileName}, ${checksum})
      on conflict (name) do nothing
    `);
    applied.set(fileName, checksum);
  }
}

async function applyRawMigration(
  client: ReturnType<typeof createDatabaseClient>,
  fileName: string,
  applied: Map<string, string>,
): Promise<void> {
  const contents = await readFile(resolve("migrations", fileName), "utf8");
  const checksum = createHash("sha256").update(contents).digest("hex");
  const recorded = applied.get(fileName);
  const indexName = concurrentIndexName(contents);
  if (recorded !== undefined) {
    if (recorded !== checksum) {
      console.warn(`Migration ${fileName} was already applied with a different checksum; leaving the applied version in place.`);
      return;
    }
    if (!indexName || (await readConcurrentIndexValidity(client, indexName)) === true) {
      console.log(`Skipping already-applied migration ${fileName}.`);
      return;
    }
    console.warn(`Repairing missing or invalid concurrent index ${indexName} for migration ${fileName}.`);
  }
  if (indexName) {
    // CREATE INDEX CONCURRENTLY is intentionally outside a transaction so it
    // does not block writes for the duration of a production index build. A
    // failed concurrent build can leave an invalid index behind; remove only
    // that invalid artifact before retrying the idempotent migration.
    if ((await readConcurrentIndexValidity(client, indexName)) === false) {
      await client.db.execute(sql.raw(`drop index concurrently if exists public."${indexName}"`));
    }
    await client.db.execute(sql.raw(contents));
    if ((await readConcurrentIndexValidity(client, indexName)) !== true) {
      throw new Error(`Concurrent index migration ${fileName} did not create a valid ${indexName} index.`);
    }
    await client.db.execute(sql`
      insert into public.__lobbystack_migrations (name, checksum)
      values (${fileName}, ${checksum})
      on conflict (name) do update set checksum = excluded.checksum, applied_at = now()
    `);
    applied.set(fileName, checksum);
    console.log(`Applied migration ${fileName}.`);
    return;
  }
  // Apply the file and record it in one transaction so a failure never marks a
  // migration as done. Postgres treats a multi-statement simple query as a
  // single implicit transaction, so this preserves the previous atomicity while
  // making it explicit for the journal write.
  await client.db.transaction(async (tx) => {
    await tx.execute(sql.raw(contents));
    await tx.execute(sql`
      insert into public.__lobbystack_migrations (name, checksum)
      values (${fileName}, ${checksum})
      on conflict (name) do update set checksum = excluded.checksum, applied_at = now()
    `);
  });
  applied.set(fileName, checksum);
  console.log(`Applied migration ${fileName}.`);
}

async function readConcurrentIndexValidity(
  client: ReturnType<typeof createDatabaseClient>,
  indexName: string,
): Promise<boolean | undefined> {
  const result = await client.db.execute<{ valid: boolean }>(sql`
    select i.indisvalid as valid
    from pg_catalog.pg_index i
    where i.indexrelid = to_regclass(${`public.${indexName}`})
  `);
  return result.rows[0]?.valid;
}

/** The receptionist tables' grants, and the resolvers that run before a request knows its business. */
async function verifyReceptionistGrants(client: ReturnType<typeof createDatabaseClient>): Promise<string[]> {
  const result = await client.db.execute<{ failure: string }>(sql`
    select role_name || ':' || table_name || ':' || privilege_type as failure
    from unnest(array[
      'knowledge_website_rules', 'knowledge_document_receptionists', 'knowledge_snippet_receptionists',
      'unanswered_question_receptionists', 'entry_links', 'entry_link_daily_scans', 'receptionist_locations', 'receptionist_hours',
      'receptionist_context_snapshots'
    ]) as table_name
    cross join (values
      ('lobbystack_app', 'SELECT'), ('lobbystack_app', 'INSERT'), ('lobbystack_app', 'UPDATE'), ('lobbystack_app', 'DELETE'),
      ('lobbystack_worker', 'SELECT'), ('lobbystack_worker', 'INSERT'), ('lobbystack_worker', 'UPDATE'), ('lobbystack_worker', 'DELETE'),
      ('lobbystack_readonly', 'SELECT')
    ) as expected(role_name, privilege_type)
    where exists (select 1 from pg_roles where rolname = expected.role_name)
      and not has_table_privilege(expected.role_name, 'public.' || table_name, expected.privilege_type)
    union all
    select role_name || ':' || function_name || ':EXECUTE'
    from unnest(array['lobbystack_app', 'lobbystack_worker']) as role_name
    cross join unnest(array[
      'app.effective_receptionist(uuid, uuid)', 'app.resolve_receptionist_by_phone(text)', 'app.resolve_entry_link(text)'
    ]) as function_name
    where not has_function_privilege(role_name, function_name, 'EXECUTE')
    union all
    select 'PUBLIC:' || function_name || ':EXECUTE'
    from unnest(array[
      'app.effective_receptionist(uuid, uuid)', 'app.resolve_receptionist_by_phone(text)', 'app.resolve_entry_link(text)',
      'app.fill_default_receptionist()', 'app.add_default_receptionist()', 'app.default_receptionist_name(text)'
    ]) as function_name
    where exists (
      select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
      where p.oid = to_regprocedure(function_name) and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
    )
  `);
  return result.rows.map((row) => row.failure);
}

/**
 * The top-up tables' grants (migration 0154). A top-up and its draws go only
 * with their business, so no role deletes either. Only the worker writes them;
 * the app only reads them, and reads and adds a top-up code only through
 * app.billing_top_up_code and app.redeem_billing_top_up_code, which no other
 * role may run.
 */
async function verifyTopUpGrants(client: ReturnType<typeof createDatabaseClient>): Promise<string[]> {
  const result = await client.db.execute<{ failure: string }>(sql`
    select role_name || ':' || table_name || ':' || privilege_type as failure
    from (values
      ('lobbystack_app', 'billing_top_ups', 'SELECT'), ('lobbystack_app', 'billing_top_up_draws', 'SELECT'),
      ('lobbystack_worker', 'billing_top_ups', 'SELECT'), ('lobbystack_worker', 'billing_top_ups', 'INSERT'), ('lobbystack_worker', 'billing_top_ups', 'UPDATE'),
      ('lobbystack_worker', 'billing_top_up_draws', 'SELECT'), ('lobbystack_worker', 'billing_top_up_draws', 'INSERT'), ('lobbystack_worker', 'billing_top_up_draws', 'UPDATE'),
      ('lobbystack_readonly', 'billing_top_ups', 'SELECT'), ('lobbystack_readonly', 'billing_top_up_draws', 'SELECT')
    ) as expected(role_name, table_name, privilege_type)
    where not has_table_privilege(role_name, 'public.' || table_name, privilege_type)
    union all
    select role_name || ':' || table_name || ':DELETE'
    from unnest(array['lobbystack_app', 'lobbystack_worker', 'lobbystack_dispatcher', 'lobbystack_readonly']) as role_name
    cross join unnest(array['billing_top_ups', 'billing_top_up_draws']) as table_name
    where exists (select 1 from pg_roles where rolname = role_name)
      and has_table_privilege(role_name, 'public.' || table_name, 'DELETE')
    union all
    select 'lobbystack_app:' || table_name || ':' || privilege_type
    from unnest(array['billing_top_ups', 'billing_top_up_draws']) as table_name
    cross join unnest(array['INSERT', 'UPDATE']) as privilege_type
    where has_table_privilege('lobbystack_app', 'public.' || table_name, privilege_type)
    union all
    select role_name || ':' || function_name || ':EXECUTE'
    from unnest(array['lobbystack_app', 'lobbystack_worker', 'lobbystack_dispatcher', 'lobbystack_readonly']) as role_name
    cross join unnest(array['app.billing_top_up_code(text)', 'app.redeem_billing_top_up_code(text)']) as function_name
    where exists (select 1 from pg_roles where rolname = role_name)
      and has_function_privilege(role_name, function_name, 'EXECUTE') <> (role_name = 'lobbystack_app')
  `);
  return result.rows.map((row) => row.failure);
}

/** The grant checks that features brought with them, each under the name its failures are reported by. */
async function assertFeatureGrants(client: ReturnType<typeof createDatabaseClient>): Promise<void> {
  const checks = [["Receptionist", verifyReceptionistGrants], ["Top-up", verifyTopUpGrants], ["Business activity", verifyActivityGrants], ["Starter knowledge", verifyStarterKnowledgeGrants], ["Survey", verifySurveyGrants], ["Info package", verifyInfoPackageGrants], ["Text reply", verifyTextReplyGrants]] as const;
  for (const [feature, verify] of checks) {
    const failures = await verify(client);
    if (failures.length > 0) throw new Error(`${feature} grant verification failed for: ${failures.join(", ")}`);
  }
}

/**
 * The All businesses page's tables and functions (migration 0157). The
 * rollup and its coverage are written only by app.refresh_business_activity,
 * as its owner, so every role reads them and none writes them. Only the
 * worker may run the count, and only the app may run the read, which answers
 * the signed-in account alone.
 */
async function verifyActivityGrants(client: ReturnType<typeof createDatabaseClient>): Promise<string[]> {
  const result = await client.db.execute<{ failure: string }>(sql`
    with roles as (
      select role_name from unnest(array['lobbystack_app', 'lobbystack_worker', 'lobbystack_dispatcher', 'lobbystack_readonly']) as role_name
      where exists (select 1 from pg_roles where rolname = role_name)
    ), tables as (
      select table_name from unnest(array['business_activity_daily', 'business_activity_coverage']) as table_name
    ), functions as (
      select * from (values
        ('app.refresh_business_activity(boolean, integer)', 'lobbystack_worker'),
        ('app.list_account_business_stats(uuid, varchar)', 'lobbystack_app')
      ) as expected(function_name, runner)
    )
    select role_name || ':' || table_name || ':SELECT' as failure
    from roles cross join tables
    where role_name <> 'lobbystack_dispatcher' and not has_table_privilege(role_name, 'public.' || table_name, 'SELECT')
    union all
    select role_name || ':' || table_name || ':' || privilege_type
    from roles cross join tables cross join unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) as privilege_type
    where has_table_privilege(role_name, 'public.' || table_name, privilege_type)
    union all
    select role_name || ':' || function_name || ':EXECUTE'
    from roles cross join functions
    where has_function_privilege(role_name, function_name, 'EXECUTE') <> (role_name = runner)
    union all
    select 'PUBLIC:' || function_name || ':EXECUTE'
    from functions
    where exists (
      select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
      where p.oid = to_regprocedure(function_name) and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
    )
  `);
  return result.rows.map((row) => row.failure);
}

/**
 * The starter knowledge tables (migration 0160): the app records and removes
 * loads and items, the worker writes both, and the read-only role reads them.
 * The dispatcher, which only moves the outbox, has no use for them.
 */
async function verifyStarterKnowledgeGrants(client: ReturnType<typeof createDatabaseClient>): Promise<string[]> {
  const result = await client.db.execute<{ failure: string }>(sql`
    select role_name || ':' || table_name || ':' || privilege_type as failure
    from unnest(array['starter_knowledge_loads', 'starter_knowledge_items']) as table_name
    cross join (values
      ('lobbystack_app', 'SELECT', true), ('lobbystack_app', 'INSERT', true), ('lobbystack_app', 'UPDATE', true), ('lobbystack_app', 'DELETE', true),
      ('lobbystack_worker', 'SELECT', true), ('lobbystack_worker', 'INSERT', true), ('lobbystack_worker', 'UPDATE', true), ('lobbystack_worker', 'DELETE', true),
      ('lobbystack_readonly', 'SELECT', true), ('lobbystack_readonly', 'INSERT', false), ('lobbystack_dispatcher', 'SELECT', false)
    ) as expected(role_name, privilege_type, granted)
    where exists (select 1 from pg_roles where rolname = expected.role_name)
      and has_table_privilege(expected.role_name, 'public.' || table_name, expected.privilege_type) <> expected.granted
  `);
  return result.rows.map((row) => row.failure);
}

/** A PostgreSQL error's SQLSTATE, whether Drizzle passed it on as it is or wrapped it. */
function sqlState(error: unknown): string | undefined {
  const failure = error as { code?: unknown; cause?: { code?: unknown } } | null | undefined;
  const code = failure?.code ?? failure?.cause?.code;
  return typeof code === "string" ? code : undefined;
}

async function verifyRlsBehavior(client: ReturnType<typeof createDatabaseClient>): Promise<void> {
  await client.db.transaction(async (tx) => {
    const ids = (await tx.execute<{
      business_a: string;
      business_b: string;
      user_id: string;
    }>(sql`select gen_random_uuid() as business_a, gen_random_uuid() as business_b, gen_random_uuid() as user_id`)).rows[0];
    if (!ids) throw new Error("Could not create RLS verification identifiers.");

    await tx.execute(sql`
      insert into public.businesses (id, slug, name, timezone, business_type)
      values
        (${ids.business_a}::uuid, ${`rls-a-${ids.business_a}`} , 'RLS Verification A', 'UTC', 'test'),
        (${ids.business_b}::uuid, ${`rls-b-${ids.business_b}`} , 'RLS Verification B', 'UTC', 'test')
    `);
    await tx.execute(sql`
      insert into public.users (id, email, normalized_email)
      values (${ids.user_id}::uuid, ${`rls-${ids.user_id}@example.invalid`}, ${`rls-${ids.user_id}@example.invalid`})
    `);
    await tx.execute(sql`
      insert into public.business_memberships (business_id, user_id, role)
      values (${ids.business_a}::uuid, ${ids.user_id}::uuid, 'business_owner')
    `);
    await tx.execute(sql`
      insert into public.services (business_id, name, slug, duration_minutes)
      values
        (${ids.business_a}::uuid, 'RLS Service A', ${`rls-service-a-${ids.business_a}`}, 30),
        (${ids.business_b}::uuid, 'RLS Service B', ${`rls-service-b-${ids.business_b}`}, 30)
    `);

    try {
      await tx.execute(sql.raw("set local role lobbystack_app"));
      await tx.execute(sql`select set_config('app.business_id', ${ids.business_a}, true)`);
      await tx.execute(sql`select set_config('app.user_id', ${ids.user_id}, true)`);
      await tx.execute(sql`select set_config('app.actor_type', 'operator', true)`);
      const ownBusiness = (await tx.execute<{ count: string }>(sql`select count(*)::text as count from public.businesses`)).rows[0]?.count;
      const foreignServices = (await tx.execute<{ count: string }>(sql`select count(*)::text as count from public.services where business_id = ${ids.business_b}::uuid`)).rows[0]?.count;
      if (ownBusiness !== "1" || foreignServices !== "0") {
        throw new Error(`RLS visibility check failed for app role (own=${ownBusiness ?? "missing"}, foreign=${foreignServices ?? "missing"}).`);
      }

      await tx.execute(sql`select set_config('app.business_id', ${ids.business_b}, true)`);
      const unauthorizedBusiness = (await tx.execute<{ count: string }>(sql`select count(*)::text as count from public.businesses`)).rows[0]?.count;
      if (unauthorizedBusiness !== "0") {
        throw new Error(`RLS cross-tenant check failed (unauthorized business count=${unauthorizedBusiness}).`);
      }

      await tx.execute(sql`select set_config('app.actor_type', 'worker', true)`);
      const spoofedWorkerServices = (await tx.execute<{ count: string }>(sql`select count(*)::text as count from public.services where business_id = ${ids.business_b}::uuid`)).rows[0]?.count;
      await tx.execute(sql`select set_config('app.actor_type', 'dispatcher', true)`);
      const spoofedDispatcherServices = (await tx.execute<{ count: string }>(sql`select count(*)::text as count from public.services where business_id = ${ids.business_b}::uuid`)).rows[0]?.count;
      if (spoofedWorkerServices !== "0" || spoofedDispatcherServices !== "0") {
        throw new Error(`RLS role spoofing check failed (worker=${spoofedWorkerServices ?? "missing"}, dispatcher=${spoofedDispatcherServices ?? "missing"}).`);
      }

      await tx.execute(sql.raw("set local role lobbystack_worker"));
      await tx.execute(sql`select set_config('app.actor_type', 'worker', true)`);
      const workerBusiness = (await tx.execute<{ count: string }>(sql`select count(*)::text as count from public.businesses`)).rows[0]?.count;
      if (workerBusiness !== "1") {
        throw new Error(`RLS worker-context check failed (count=${workerBusiness ?? "missing"}).`);
      }

      // The control panel's role reads every business, whatever context the
      // session claims, and is refused any write.
      await tx.execute(sql.raw(`set local role ${CONTROL_ROLE}`));
      const controlBusinesses = (await tx.execute<{ count: string }>(sql`select count(*)::text as count from public.businesses where id in (${ids.business_a}::uuid, ${ids.business_b}::uuid)`)).rows[0]?.count;
      if (controlBusinesses !== "2") {
        throw new Error(`RLS control panel read check failed (count=${controlBusinesses ?? "missing"}).`);
      }
      await tx.execute(sql`savepoint control_write`);
      let writeError: unknown;
      try {
        await tx.execute(sql`update public.businesses set name = name where id = ${ids.business_a}::uuid`);
      } catch (error) {
        writeError = error;
      }
      await tx.execute(sql`rollback to savepoint control_write`);
      if (sqlState(writeError) !== "42501") {
        throw new Error(`RLS control panel write check failed (${writeError === undefined ? "the update ran" : `SQLSTATE ${sqlState(writeError) ?? "unknown"}`}).`);
      }
    } finally {
      await tx.execute(sql.raw("reset role"));
      await tx.execute(sql`delete from public.businesses where id in (${ids.business_a}::uuid, ${ids.business_b}::uuid)`);
      await tx.execute(sql`delete from public.users where id = ${ids.user_id}::uuid`);
    }
  });
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
