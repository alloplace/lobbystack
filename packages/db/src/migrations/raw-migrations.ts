// Hand-written SQL migrations that run in order after the Drizzle generated
// migrations. They are tracked in `__lobbystack_migrations` so each file is
// applied at most once; replaying them would take ACCESS EXCLUSIVE locks on
// live tables (RLS bootstrap, policy rewrites) and can deadlock against running
// workers. Keep this list and `packages/db/migrations/*.sql` in sync; the
// accompanying test fails when a file is missing or extra.
export const MIGRATION_JOURNAL_TABLE = "__lobbystack_migrations";

export const ROLE_MIGRATION = "0000_roles.sql";

export const SCHEMA_MIGRATIONS = [
  "0002_rls.sql",
  "0003_resolvers.sql",
  "0004_vector.sql",
  "0005_booking_concurrency.sql",
  "0006_auth.sql",
  "0007_outbox_dlq.sql",
  "0008_dispatcher_business_listing.sql",
  "0009_knowledge_url_unique.sql",
  "0010_provider_pricing.sql",
  "0011_billing_affiliate_ledger.sql",
  "0012_dispatcher_runtime.sql",
  "0013_billing_checkout.sql",
  "0014_worker_affiliate_user_access.sql",
  "0015_actor_role_enforcement.sql",
  "0016_conversation_session_summaries.sql",
  "0017_prospect_demo_isolation.sql",
  "0018_fractional_usage_quantity.sql",
  "0019_web_voice_policy.sql",
  "0020_prospect_demo_lifecycle.sql",
  "0021_prospect_demo_operator_resolvers.sql",
  "0022_operator_notification_preferences.sql",
  "0023_operator_notification_deliveries.sql",
  "0024_phone_onboarding.sql",
  "0025_phone_claims.sql",
  "0026_phone_replacement.sql",
  "0027_operator_notification_resolver.sql",
  "0028_message_callback_resolver.sql",
  "0029_sms_consent.sql",
  "0030_billing_usage_caps.sql",
  "0031_feedback_submissions.sql",
  "0032_unit_economics.sql",
  "0033_notification_provider_pricing.sql",
  "0034_call_billing_exclusion.sql",
  "0035_app_user_profile_columns.sql",
  "0036_replacement_import_ids.sql",
  "0037_onboarding_attribution.sql",
  "0038_website_chat_widget.sql",
  "0039_website_chat_runtime.sql",
  "0040_embedding_fingerprints.sql",
  "0041_ui_functional_parity.sql",
  "0042_knowledge_document_tags.sql",
  "0043_phone_number_revisit.sql",
  "0044_operator_sms_consent_version.sql",
  "0045_verified_phone_market.sql",
  "0046_knowledge_document_activity.sql",
  "0047_website_import_document_link.sql",
  "0048_knowledge_keyword_search.sql",
  "0049_finance_usage_metadata.sql",
  "0050_phone_verification_resends.sql",
  "0051_knowledge_content_hash_index.sql",
  "0052_calendar_sync_freshness.sql",
  "0053_legacy_email_verified_backfill.sql",
  "0054_finance_billing_transactions.sql",
  "0055_product_event_retention_index.sql",
  "0056_phone_verified_email_backfill.sql",
  "0057_query_plan_indexes.sql",
  "0058_web_call_media_started_at.sql",
  "0059_remove_onboarding_phone_verification.sql",
  "0060_onboarding_followup_recipient.sql",
  "0061_website_ingestion_page_limit.sql",
  "0062_calendar_connection_per_business.sql",
  "0063_default_staff.sql",
  "0064_booking_mode.sql",
  "0065_finance_billed_voice_seconds.sql",
  "0066_public_api.sql",
  "0069_mcp_oauth.sql",
  "0070_product_events_compact.sql",
  "0071_prospect_demo_operator_detach.sql",
  "0072_detach_closed_prospect_demo_operators.sql",
  "0073_widget_chat_contacts.sql",
  "0074_receptionist_summary_source.sql",
  "0075_operator_phone_verification_code.sql",
  "0076_business_hours_source.sql",
  "0077_service_deletion.sql",
  "0078_shared_sms_sender_opt_out.sql",
  "0079_team_and_workspace_lists.sql",
  "0080_billing_usage_period_index.sql",
  "0081_dispatcher_membership_listing.sql",
  "0084_number_claim_in_progress.sql",
  "0085_business_snapshot_cleanup.sql",
  "0086_drop_unused_definer_functions.sql",
  "0087_drop_unused_indexes.sql",
  "0088_orphaned_recording_expiry.sql",
  "0089_billing_transaction_refunded_amount.sql",
  "0090_scheduler_activity_listing.sql",
  "0091_calls_open_live_started_index.sql",
  "0092_platform_api_keys.sql",
  "0093_platform_business_listing.sql",
  "0094_api_number_claims.sql",
  "0095_ownership_claims.sql",
  "0096_widget_key_value.sql",
  "0097_contact_passcodes.sql",
  "0098_deployment_branding.sql",
  "0099_widget_live_chat.sql",
  "0100_business_public_profiles.sql",
  "0101_phone_number_snapshot_refresh.sql",
  "0102_placeholder_summary_name.sql",
  "0103_call_twilio_sid.sql",
  "0104_appointment_change_verification_call.sql",
  "0105_platform_key_records.sql",
  "0106_ai_traces.sql",
  "0107_sms_number_snapshot_refresh.sql",
  "0108_billing_catalog.sql",
  "0109_billing_codes.sql",
  "0110_promo_plan_allowances.sql",
  "0111_promo_ending.sql",
  "0112_number_claims_by_allowance.sql",
  "0113_billing_code_redemptions.sql",
  "0114_billing_sweep.sql",
  "0115_billing_email.sql",
  "0116_billing_edges.sql",
  "0117_call_transcript_emails.sql",
  "0118_call_recording_notice.sql",
  "0119_whole_annual_per_month.sql",
  "0120_invitation_resolver_any_status.sql",
  "0121_clear_unused_password_hashes.sql",
  "0122_drop_business_memberships_business_index.sql",
  "0123_transcripts_business_expiry_index.sql",
  "0124_phone_numbers_e164_unreclaimed_unique.sql",
  "0125_backfill_business_listings.sql",
  "0126_clear_expired_call_summaries.sql",
  "0127_knowledge_chunks_reembed_pending_index.sql",
  "0128_call_archiving.sql",
  "0129_business_deletion.sql",
  "0130_business_cancellation.sql",
  "0131_unanswered_questions.sql",
  "0132_conversation_archiving.sql",
  "0133_receptionists.sql",
  "0134_billing_receptionists.sql",
  "0135_knowledge_documents_business_key.sql",
  "0136_knowledge_audience.sql",
  "0137_receptionist_entry_points.sql",
  "0138_calls_receptionist_index.sql",
  "0139_conversations_receptionist_index.sql",
  "0140_entry_links.sql",
  "0141_knowledge_documents_ranking_index.sql",
  "0142_knowledge_snippets_ranking_index.sql",
  "0143_receptionists_cleanup.sql",
  "0144_knowledge_status_checks.sql",
  "0145_knowledge_search_words.sql",
  "0146_billing_provider.sql",
  "0147_billing_provider_contract.sql",
  "0148_billing_packs.sql",
  "0149_billing_pack_checkout_terms.sql",
  "0150_account_business_plans.sql",
  "0151_billing_pack_allowances.sql",
  "0152_audit_logs_outlive_business.sql",
  "0153_control_panel_role.sql",
  "0154_billing_top_ups.sql",
  "0155_billing_top_up_sales.sql",
  "0156_workspace_list_linear.sql",
  "0157_business_activity.sql",
  "0158_conversations_business_waiting_index.sql",
  "0159_conversation_translations.sql",
  "0160_starter_knowledge.sql",
  "0161_surveys.sql",
  "0162_survey_responses.sql",
  "0163_survey_answers.sql",
  "0164_survey_cohorts.sql",
  "0165_survey_repeat_window.sql",
  "0166_public_profile_widget_mode.sql",
  "0167_info_packages.sql",
  "0168_info_package_deliveries.sql",
  "0169_info_package_requests.sql",
  "0170_info_package_texts.sql",
  "0171_info_package_kept_counts.sql",
  "0172_scheduler_connections.sql",
  "0173_info_package_chat_links.sql",
  "0174_info_package_call_links.sql",
  "0175_info_package_send_again.sql",
  "0176_onboarding_business_details.sql",
  "0178_receptionist_locations.sql",
  "0179_business_address_snapshot_refresh.sql",
  "0180_listings_snapshot_refresh.sql",
  "0181_receptionist_listing_details.sql",
  "0182_receptionist_hours.sql",
  "0183_receptionist_context_snapshots.sql",
  "0184_external_entry_links.sql",
  "0186_text_replies.sql",
  "0187_ai_text_reply_allowances.sql",
  "0188_text_reply_runs_reply_index.sql",
  "0189_text_reply_receptionists.sql",
  "0190_text_reply_deployment_count.sql",
  "0191_info_package_texts.sql",
  "0192_text_reply_runs_writing.sql",
  "0193_operator_alert_text_opt_out.sql",
] as const;

const CONCURRENT_INDEX_DIRECTIVE = /^-- lobbystack:concurrent-index ([a-z][a-z0-9_]*)$/m;

export function concurrentIndexName(contents: string): string | undefined {
  return CONCURRENT_INDEX_DIRECTIVE.exec(contents)?.[1];
}

/**
 * A migration that takes something away — a column, a table, or the freedom to
 * leave a column null — breaks the release that is still serving while the
 * deploy finishes, unless that release had already stopped using it. Expand and
 * contract is how that is avoided: one release adds the replacement, the next
 * one takes the old thing away.
 *
 * Nothing used to record which release had to run in between (AUDIT-024), and
 * nothing stopped both from landing in one run, which is exactly what happens
 * when a deployment that follows a branch catches up after several merges. Each
 * contract migration names its expand half here, and `migrate` refuses to apply
 * the two together on a database that is already serving.
 *
 * `expand: null` means the file takes away nothing a running release could be
 * using; `why` says how that was established. Every migration that drops a
 * column or a table, or sets a column NOT NULL, must appear here: a test reads
 * the files and fails on one that doesn't.
 */
export const CONTRACT_MIGRATIONS: Record<string, { expand: string | null; why: string }> = {
  "0040_embedding_fingerprints.sql": {
    expand: null,
    why: "The same file adds embedding_status, fills it and gives it a default, so a release that doesn't know the column still inserts rows.",
  },
  "0119_whole_annual_per_month.sql": {
    expand: null,
    why: "per_month is dropped and added again in one transaction, because PostgreSQL 16 can't change a generated column's expression. No release ever sees it missing.",
  },
  "0143_receptionists_cleanup.sql": {
    expand: "0137_receptionist_entry_points.sql",
    why: "Removes what 0133 and 0137 kept for the release before them, whose code still named a business's own summary and recording notice.",
  },
  "0147_billing_provider_contract.sql": {
    expand: "0146_billing_provider.sql",
    why: "Drops the Polar columns 0146 kept beside their provider-neutral twins. A release older than 0146's still reads the Polar ones.",
  },
};

/** The statements that take something away. A file holding one must be declared above. */
const NARROWING_STATEMENT = /\bdrop\s+column\b|\bdrop\s+table\b|\bset\s+not\s+null\b|\brename\s+(?:column|to)\b/i;

export function narrowsTheSchema(contents: string): boolean {
  return NARROWING_STATEMENT.test(contents);
}

/**
 * The contract migrations in `pending` whose expand half is pending too. On a
 * database that is already serving, applying both in one run leaves the release
 * still answering requests without the columns it reads, and takes the rollback
 * away with it.
 */
export function contractsWithoutTheirExpand(pending: readonly string[]): Array<{ contract: string; expand: string }> {
  const pendingSet = new Set(pending);
  return pending.flatMap((file) => {
    const expand = CONTRACT_MIGRATIONS[file]?.expand;
    return expand && pendingSet.has(expand) ? [{ contract: file, expand }] : [];
  });
}

export const RAW_MIGRATIONS = [ROLE_MIGRATION, ...SCHEMA_MIGRATIONS] as const;

// The migration journal was introduced after 0052. Databases that predate the
// journal may baseline only that fixed history; later migrations must execute.
// Never extend this list when adding a migration.
export const LEGACY_BASELINE_MIGRATIONS = [
  ROLE_MIGRATION,
  ...SCHEMA_MIGRATIONS.slice(
    0,
    SCHEMA_MIGRATIONS.indexOf("0053_legacy_email_verified_backfill.sql"),
  ),
] as const;
