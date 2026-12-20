-- A team member who texts an opt-out word (STOP, ARRÊT, OPT OUT and the
-- rest) to a number their alerts come from stops getting alerts by text
-- from it (docs/features/sms.md#know-the-opt-out-words).
--
-- The reply job's worker receives the text, but the alert settings belong
-- to the team member: the row-level policy lets only them change their own
-- row, and the shared sender, which texts the alerts of every business
-- without a number of its own, belongs to no business at all. This function
-- does only the revocation, for the worker: it marks the consent revoked and
-- records an operator_alert_consent_revoked event for each business whose
-- alerts the phone agreed to get from that number.
--
-- p_business_id: the business whose own number was texted. Null for the
-- shared sender: then each business that texts its alerts from it, one
-- without an active number of its own that sends texts.
--
-- The revocation is dated no earlier than the consent it ends, so a clock a
-- little behind the app's still ends it. Consent already revoked is left as
-- it is, so a repeated opt-out changes nothing.

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION app.revoke_operator_alert_texts(p_phone text, p_source text, p_business_id uuid)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_stopped integer;
BEGIN
  IF session_user <> 'lobbystack_worker' OR NULLIF(current_setting('app.actor_type', true), '') IS DISTINCT FROM 'worker' THEN
    RAISE EXCEPTION 'only the worker revokes alert texts' USING ERRCODE = '42501';
  END IF;
  IF p_phone IS NULL OR p_phone = '' THEN
    RETURN 0;
  END IF;
  WITH revoked AS (
    UPDATE public.operator_notification_preferences p
    SET sms_consent_revoked_at = GREATEST(clock_timestamp(), p.sms_consent_granted_at),
        sms_consent_source = left(p_source, 64),
        updated_at = clock_timestamp()
    WHERE p.sms_consent_phone = p_phone
      AND p.sms_consent_granted_at IS NOT NULL
      AND (p.sms_consent_revoked_at IS NULL OR p.sms_consent_granted_at > p.sms_consent_revoked_at)
      AND CASE
        WHEN p_business_id IS NOT NULL THEN p.business_id = p_business_id
        ELSE NOT EXISTS (
          SELECT 1 FROM public.phone_numbers n
          WHERE n.business_id = p.business_id AND n.status = 'active' AND n.sms_enabled
        )
      END
    RETURNING p.business_id
  ), logged AS (
    INSERT INTO public.sms_consent_events (business_id, phone, recipient_type, action, source)
    SELECT revoked.business_id, p_phone, 'operator', 'operator_alert_consent_revoked', left(p_source, 160)
    FROM revoked
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_stopped FROM logged;
  RETURN v_stopped;
END;
$$;

REVOKE ALL ON FUNCTION app.revoke_operator_alert_texts(text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.revoke_operator_alert_texts(text, text, uuid) TO lobbystack_worker;

COMMENT ON FUNCTION app.revoke_operator_alert_texts(text, text, uuid) IS 'Revokes the alert texts a team member''s phone agreed to get from a number it texted an opt-out word to: the business''s own (p_business_id) or the shared sender (null). Only the worker runs it.';
