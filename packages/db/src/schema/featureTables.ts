// Tables that features keep in modules of their own, so index.ts, which is
// at its size limit, takes a new feature's tables without growing: add the
// module here.
import { billingUsageTables } from "./billingUsage";
import { businessActivityTables } from "./businessActivity";
import { infoPackageTables } from "./infoPackages";
import { receptionistHourTables } from "./receptionistHours";
import { receptionistLocationTables } from "./receptionistLocations";
import { receptionistSnapshotTables } from "./receptionistSnapshots";
import { schedulerTables } from "./schedulers";
import { surveyTables } from "./surveys";
import { textReplyTables } from "./textReplies";

export * from "./billingUsage";
export * from "./businessActivity";
export * from "./infoPackages";
export * from "./receptionistHours";
export * from "./receptionistLocations";
export * from "./receptionistSnapshots";
export * from "./schedulers";
export * from "./surveys";
export * from "./textReplies";

/** Every table of those modules, for index.ts's schema object. */
export const featureTables = { ...billingUsageTables, ...businessActivityTables, ...infoPackageTables, ...receptionistHourTables, ...receptionistLocationTables, ...receptionistSnapshotTables, ...schedulerTables, ...surveyTables, ...textReplyTables };
