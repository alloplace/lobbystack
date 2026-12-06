import type { DatabaseTransaction } from "@lobbystack/db";

/** Sends of each package: this calendar month (UTC) and ever, tests aside. Sending comes with migration 0168. */
export async function infoPackageSendCounts(_tx: DatabaseTransaction, _businessId: string, _packageIds: string[]): Promise<Map<string, { thisMonth: number; ever: number }>> {
  return new Map();
}

/** Package emails the business sent this calendar month (UTC), tests aside: what the plan's monthly allowance counts. */
export async function infoPackageEmailsThisMonth(_tx: DatabaseTransaction, _businessId: string): Promise<number> {
  return 0;
}
