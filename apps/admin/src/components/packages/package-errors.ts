// What the Autoresponders pages say when the server refuses a change, by the
// code it sends, as keys in the packages namespace. The server's own words are
// English, so a code the pages don't know gets a general message, with the
// error ID a logged failure came with.

type Translate = (key: string, options: Record<string, string | number>) => string;

/** The variables a package's subject and text may hold, as the words name them: passed as values, since a sentence's own {{...}} would be filled. */
export const TEXT_VARIABLES = { firstName: "{{first_name}}", businessName: "{{business_name}}", packageName: "{{package_name}}" };

const keysByCode: Record<string, string> = {
  info_package_not_found: "errors.notFound",
  info_package_archived: "errors.archived",
  info_package_conflict: "errors.conflict",
  info_package_name_taken: "errors.nameTaken",
  info_package_plan_limit: "errors.planLimit",
  info_package_storage_limit: "errors.storageLimit",
  info_package_incomplete: "errors.incomplete",
  info_package_status: "errors.status",
  info_package_sent: "errors.sent",
  info_package_paused: "errors.sendingPaused",
  info_package_rate_limited: "errors.rateLimited",
  info_package_not_ready: "errors.notReady",
  info_package_email_off: "errors.emailOff",
  info_package_unsubscribed: "errors.unsubscribed",
  info_package_blocked: "errors.blocked",
  info_package_monthly_limit: "errors.monthlyLimit",
  info_package_test_limit: "errors.testLimit",
  info_package_delivery_test: "errors.deliveryTest",
  info_package_delivery_not_found: "errors.deliveryNotFound",
  info_package_request_not_found: "errors.requestNotFound",
  info_package_request_not_sent: "errors.requestNotSent",
  invalid_email: "errors.email",
  invalid_firstName: "errors.firstName",
  invalid_package: "errors.choosePackage",
  invalid_name: "errors.name",
  invalid_items: "errors.items",
  invalid_displayName: "fields.itemName",
  invalid_url: "errors.url",
  invalid_emailSubject: "errors.variables",
  invalid_emailBody: "errors.variables",
  invalid_emailTranslations: "errors.translations",
  invalid_replyTo: "errors.replyTo",
  invalid_privacyUrl: "errors.privacyUrl",
  invalid_linkDays: "errors.linkDays",
  invalid_receptionists: "errors.receptionists",
};

export function packageErrorMessage(error: unknown, t: Translate, fallback = "errors.generic"): string {
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  if (typeof code === "string" && Object.hasOwn(keysByCode, code)) return t(keysByCode[code]!, TEXT_VARIABLES);
  const errorId = typeof error === "object" && error !== null ? (error as { errorId?: unknown }).errorId : undefined;
  if (typeof errorId === "string" && errorId) return t("errors.withErrorId", { message: t(fallback, {}), errorId });
  return t(fallback, {});
}
