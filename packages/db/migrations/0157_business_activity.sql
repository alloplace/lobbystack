-- The All businesses page (docs/features/all-businesses.md): every business an
-- account belongs to on one page, with its numbers, for an account that has
-- hundreds, such as a strata management company with a business for each
-- building. Home counts one business from its calls and messages on every
-- visit; doing that for 500 businesses is 3,000 statements and half a minute.
-- This page reads all of them in one statement and about 50 ms.
--
-- 1. business_activity_daily is a rollup: one row for each business and each
--    day of its own calendar that had activity, counted ahead by the worker.
-- 2. business_activity_coverage says, for each business, when its days were
--    last counted and in which time zone, so a count that stopped for a while,
--    a new business and a changed time zone are each caught up by themselves.
-- 3. app.refresh_business_activity counts. The worker runs it every five
--    minutes for the whole deployment (activity.refresh).
-- 4. app.list_account_business_stats reads: each open business of the
--    signed-in account with its numbers. What is open now (chats waiting,
--    follow-ups, questions, calls in progress) is counted live, from sets an
--    index keeps small; the 30-day numbers come from the rollup.
--
-- Nothing existing changes: no table, policy or function of any other feature.

SET LOCAL lock_timeout = '5s';

CREATE TABLE public.business_activity_daily (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  day date NOT NULL,
  calls integer NOT NULL DEFAULT 0,
  call_seconds integer NOT NULL DEFAULT 0,
  messages integer NOT NULL DEFAULT 0,
  chat_messages integer NOT NULL DEFAULT 0,
  appointments integer NOT NULL DEFAULT 0,
  last_activity_at timestamptz NOT NULL,
  counted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, day)
);

COMMENT ON TABLE public.business_activity_daily IS 'What happened in each business on each day of its own calendar, counted ahead by app.refresh_business_activity. Only days with activity have a row, and rows older than 400 days go.';
COMMENT ON COLUMN public.business_activity_daily.day IS 'The day in the business''s time zone as it was when the day was counted (business_activity_coverage.timezone).';
COMMENT ON COLUMN public.business_activity_daily.calls IS 'Calls that started that day, as Home counts them.';
COMMENT ON COLUMN public.business_activity_daily.call_seconds IS 'How long those calls lasted, by Home''s rule: the provider''s duration, else start to end.';
COMMENT ON COLUMN public.business_activity_daily.messages IS 'Messages saved that day on every channel, as Home and Analytics count them.';
COMMENT ON COLUMN public.business_activity_daily.chat_messages IS 'Those in a text or website chat conversation, as Analytics counts SMS and Website chat: a message counts with its conversation''s channel.';
COMMENT ON COLUMN public.business_activity_daily.appointments IS 'Appointments booked that day, whenever they take place, as Home counts them.';
COMMENT ON COLUMN public.business_activity_daily.last_activity_at IS 'The last call started, message saved or appointment booked that day.';
COMMENT ON COLUMN public.business_activity_daily.counted_at IS 'When the row last changed.';

CREATE TABLE public.business_activity_coverage (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  timezone varchar(64) NOT NULL,
  counted_at timestamptz NOT NULL
);

COMMENT ON TABLE public.business_activity_coverage IS 'For each business, when app.refresh_business_activity last counted its days and in which time zone. A business without a row has not been counted yet.';
COMMENT ON COLUMN public.business_activity_coverage.timezone IS 'The time zone its days were counted in: the business''s, or UTC when PostgreSQL does not know that name.';
COMMENT ON COLUMN public.business_activity_coverage.counted_at IS 'When its days were last counted, to within half an hour: the next count starts the day before.';

-- A business's rows, with the policy every tenant table has. Only
-- app.refresh_business_activity writes them, as its owner, so no role is
-- granted a write.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['business_activity_daily', 'business_activity_coverage'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('CREATE POLICY %I_tenant_isolation ON public.%I USING (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id))) WITH CHECK (business_id = app.current_business_id() AND (app.current_actor_type() IN (''system'', ''worker'', ''dispatcher'') OR app.has_business_membership(business_id)))', table_name, table_name);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', table_name);
    EXECUTE format('GRANT SELECT ON public.%I TO lobbystack_app, lobbystack_worker, lobbystack_readonly', table_name);
  END LOOP;
END
$$;

-- Counts the days of businesses again and returns how many it counted and how
-- many still wait to be caught up.
--
-- A business is up to date when its days were last counted today or
-- yesterday, by its own calendar, in the time zone it has now. The regular
-- pass (p_catch_up false) counts every such business again from the day
-- before it was last counted, which is the last two or three days: a call
-- that ends after midnight still changes the day it started. That is one
-- index range scan for each business and table.
--
-- Every other open business waits to be caught up: one never counted (a new
-- business, or every business right after this migration), one whose time
-- zone changed, whose days are thrown away and counted again in the new one,
-- and one last counted before yesterday, as after the worker was stopped for
-- a while. The catch-up pass (p_catch_up true) takes up to p_limit of them,
-- the longest waiting first, and counts each from the day before it was last
-- counted, 400 days back at most. The worker calls it until none waits, each
-- call in its own transaction, so a large deployment is caught up in steps
-- and a failure loses one step.
--
-- A day that no longer holds anything loses its row, and so does a day older
-- than 400 days. A time zone name PostgreSQL does not know, which the
-- dashboard can accept since it asks the browser's list, counts in UTC
-- rather than stop the count for every business.
--
-- A pass never waits for another transaction. It holds the row of each
-- business it counts until it ends, so none of them is deleted while its
-- days are written, and it leaves a business that another transaction holds
-- at that moment, as one being deleted, for the next pass. Without that, a
-- pass and a deletion of the same business could each wait for the other
-- (the pass for the business's row, the deletion for a day the pass had
-- written), and PostgreSQL would stop one of them with a deadlock. Deleting
-- a business waits for a pass that counts it, which is short.
CREATE FUNCTION app.refresh_business_activity(p_catch_up boolean DEFAULT false, p_limit integer DEFAULT 100)
RETURNS TABLE (counted integer, waiting integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_ids uuid[];
  v_zones text[];
  v_from date[];
  v_moved_flags boolean[];
  v_moved uuid[];
  v_gone_ids uuid[];
  v_gone_days date[];
BEGIN
  IF NULLIF(current_setting('app.actor_type', true), '') IS DISTINCT FROM 'worker' THEN
    RAISE EXCEPTION 'Only the worker counts business activity.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  counted := 0;
  waiting := 0;
  -- One pass at a time: a second worker's pass finds the lock taken and leaves.
  IF NOT pg_try_advisory_xact_lock(hashtextextended('business-activity', 0)) THEN
    RETURN NEXT;
    RETURN;
  END IF;

  WITH zoned AS (
    SELECT business.id, coalesce(known.name, 'UTC') AS tz, coverage.timezone AS counted_tz, coverage.counted_at
    FROM public.businesses business
    LEFT JOIN pg_catalog.pg_timezone_names known ON known.name = business.timezone
    LEFT JOIN public.business_activity_coverage coverage ON coverage.business_id = business.id
    WHERE business.status = 'active'
  ), dated AS (
    SELECT zoned.id, zoned.tz, zoned.counted_tz, zoned.counted_at,
      (now() AT TIME ZONE zoned.tz)::date AS today,
      -- Null for a business never counted, or counted in another time zone.
      CASE WHEN zoned.counted_tz = zoned.tz THEN (zoned.counted_at AT TIME ZONE zoned.tz)::date END AS counted_day
    FROM zoned
  ), due AS (
    SELECT dated.id, dated.tz, dated.counted_at,
      coalesce(dated.counted_day >= dated.today - 1, false) AS up_to_date,
      GREATEST(dated.today - 399, coalesce(dated.counted_day - 1, dated.today - 399)) AS from_day,
      dated.counted_tz IS NOT NULL AND dated.counted_day IS NULL AS moved
    FROM dated
  ), picked AS (
    SELECT due.id, due.tz, due.from_day, due.moved
    FROM due
    WHERE due.up_to_date = NOT p_catch_up
    ORDER BY due.counted_at NULLS FIRST, due.id
    LIMIT CASE WHEN p_catch_up THEN GREATEST(coalesce(p_limit, 0), 0) END
  )
  SELECT array_agg(picked.id), array_agg(picked.tz), array_agg(picked.from_day), array_agg(picked.moved),
    (SELECT count(*)::int FROM due WHERE NOT due.up_to_date)
  INTO v_ids, v_zones, v_from, v_moved_flags, waiting
  FROM picked;

  -- Holds each picked business until the pass ends, and goes on with those
  -- it could hold: one deleted since it was picked is gone, and one another
  -- transaction holds right now is skipped rather than waited for.
  SELECT array_agg(held.id), array_agg(held.tz), array_agg(held.from_day),
    array_agg(held.id) FILTER (WHERE held.moved),
    count(*)::int
  INTO v_ids, v_zones, v_from, v_moved, counted
  FROM (
    SELECT picked.id, picked.tz, picked.from_day, picked.moved
    FROM unnest(v_ids, v_zones, v_from, v_moved_flags) AS picked(id, tz, from_day, moved)
    INNER JOIN public.businesses business ON business.id = picked.id AND business.status = 'active'
    FOR KEY SHARE OF business SKIP LOCKED
  ) held;
  IF p_catch_up THEN
    waiting := waiting - counted;
  END IF;

  IF counted = 0 THEN
    RETURN NEXT;
    RETURN;
  END IF;

  -- Days counted in the time zone a business had before mean other days now.
  IF v_moved IS NOT NULL THEN
    DELETE FROM public.business_activity_daily daily WHERE daily.business_id = ANY (v_moved);
  END IF;

  WITH scope AS MATERIALIZED (
    SELECT picked.business_id, picked.tz, picked.from_day,
      (picked.from_day::timestamp AT TIME ZONE picked.tz) AS since,
      (now() AT TIME ZONE picked.tz)::date AS today
    FROM unnest(v_ids, v_zones, v_from) AS picked(business_id, tz, from_day)
  ), call_days AS (
    SELECT scope.business_id, days.day, days.calls, days.seconds, days.last_at
    FROM scope
    CROSS JOIN LATERAL (
      SELECT (call.started_at AT TIME ZONE scope.tz)::date AS day, count(*)::int AS calls,
        coalesce(sum(COALESCE(call.provider_duration_seconds, CASE WHEN call.ended_at IS NULL THEN 0 ELSE GREATEST(0, ROUND(EXTRACT(EPOCH FROM (call.ended_at - call.started_at))))::int END)), 0)::int AS seconds,
        max(call.started_at) AS last_at
      FROM public.calls call
      WHERE call.business_id = scope.business_id AND call.started_at >= scope.since
      GROUP BY 1
    ) days
  ), message_days AS (
    SELECT scope.business_id, days.day, days.messages, days.chat_messages, days.last_at
    FROM scope
    CROSS JOIN LATERAL (
      -- A message counts with its conversation's channel, as in Analytics. The
      -- subquery is one primary key probe for each message; a join would read
      -- every conversation the business ever had.
      SELECT (message.created_at AT TIME ZONE scope.tz)::date AS day, count(*)::int AS messages,
        count(*) FILTER (WHERE lower(coalesce(
          (SELECT conversation.channel FROM public.conversations conversation WHERE conversation.id = message.conversation_id AND conversation.business_id = message.business_id),
          message.channel)) IN ('sms', 'web_chat', 'widget'))::int AS chat_messages,
        max(message.created_at) AS last_at
      FROM public.messages message
      WHERE message.business_id = scope.business_id AND message.created_at >= scope.since
      GROUP BY 1
    ) days
  ), appointment_days AS (
    SELECT scope.business_id, days.day, days.appointments, days.last_at
    FROM scope
    CROSS JOIN LATERAL (
      SELECT (appointment.created_at AT TIME ZONE scope.tz)::date AS day, count(*)::int AS appointments,
        max(appointment.created_at) AS last_at
      FROM public.appointments appointment
      WHERE appointment.business_id = scope.business_id AND appointment.created_at >= scope.since
      GROUP BY 1
    ) days
  ), keyed AS (
    SELECT call_days.business_id, call_days.day FROM call_days
    UNION SELECT message_days.business_id, message_days.day FROM message_days
    UNION SELECT appointment_days.business_id, appointment_days.day FROM appointment_days
  ), fresh AS MATERIALIZED (
    SELECT keyed.business_id, keyed.day,
      coalesce(call_days.calls, 0) AS calls, coalesce(call_days.seconds, 0) AS call_seconds,
      coalesce(message_days.messages, 0) AS messages, coalesce(message_days.chat_messages, 0) AS chat_messages,
      coalesce(appointment_days.appointments, 0) AS appointments,
      GREATEST(call_days.last_at, message_days.last_at, appointment_days.last_at) AS last_activity_at
    FROM keyed
    LEFT JOIN call_days USING (business_id, day)
    LEFT JOIN message_days USING (business_id, day)
    LEFT JOIN appointment_days USING (business_id, day)
  ), written AS (
    INSERT INTO public.business_activity_daily AS daily
      (business_id, day, calls, call_seconds, messages, chat_messages, appointments, last_activity_at, counted_at)
    SELECT fresh.business_id, fresh.day, fresh.calls, fresh.call_seconds, fresh.messages, fresh.chat_messages,
      fresh.appointments, fresh.last_activity_at, now()
    FROM fresh
    ON CONFLICT (business_id, day) DO UPDATE SET
      calls = excluded.calls, call_seconds = excluded.call_seconds, messages = excluded.messages,
      chat_messages = excluded.chat_messages, appointments = excluded.appointments,
      last_activity_at = excluded.last_activity_at, counted_at = excluded.counted_at
    -- A day that counts the same is left alone, which is nearly all of them.
    WHERE (daily.calls, daily.call_seconds, daily.messages, daily.chat_messages, daily.appointments, daily.last_activity_at)
      IS DISTINCT FROM (excluded.calls, excluded.call_seconds, excluded.messages, excluded.chat_messages, excluded.appointments, excluded.last_activity_at)
  ), expired AS (
    DELETE FROM public.business_activity_daily daily
    USING scope
    WHERE daily.business_id = scope.business_id AND daily.day < scope.today - 399
  ), covered AS (
    INSERT INTO public.business_activity_coverage AS coverage (business_id, timezone, counted_at)
    SELECT scope.business_id, scope.tz, now() FROM scope
    ON CONFLICT (business_id) DO UPDATE SET timezone = excluded.timezone, counted_at = excluded.counted_at
    -- Half an hour is close enough for the next count's start, and saves a write for each business on each pass.
    WHERE coverage.timezone <> excluded.timezone OR coverage.counted_at < excluded.counted_at - interval '30 minutes'
  )
  -- The days counted before, as they were when the statement began, that hold
  -- nothing now, as after a day's calls were all erased. OFFSET 0 keeps the
  -- read one primary key range for each business, whatever the planner guesses.
  SELECT array_agg(before.business_id), array_agg(before.day)
  INTO v_gone_ids, v_gone_days
  FROM scope
  CROSS JOIN LATERAL (
    SELECT daily.business_id, daily.day
    FROM public.business_activity_daily daily
    WHERE daily.business_id = scope.business_id AND daily.day >= scope.from_day
    OFFSET 0
  ) before
  WHERE NOT EXISTS (SELECT 1 FROM fresh WHERE fresh.business_id = before.business_id AND fresh.day = before.day);

  IF v_gone_ids IS NOT NULL THEN
    DELETE FROM public.business_activity_daily daily
    USING unnest(v_gone_ids, v_gone_days) AS gone(business_id, day)
    WHERE daily.business_id = gone.business_id AND daily.day = gone.day;
  END IF;

  RETURN NEXT;
END
$$;

COMMENT ON FUNCTION app.refresh_business_activity(boolean, integer) IS 'Counts business_activity_daily again: every up-to-date business''s last days, or with p_catch_up up to p_limit businesses that were never counted, changed time zone or fell behind. Returns how many it counted and how many still wait.';

REVOKE ALL ON FUNCTION app.refresh_business_activity(boolean, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.refresh_business_activity(boolean, integer) TO lobbystack_worker;

-- Each open business the signed-in account belongs to, as the workspace list
-- gives them (app.list_user_businesses), with the All businesses page's
-- numbers, in one statement. It answers only the account in the transaction,
-- and only the dashboard (the operator actor): any other account or actor
-- gets no row.
--
-- Every LATERAL below is an index probe for one business, so the plan is the
-- same whatever the planner guesses about how many businesses an account has.
-- The numbers:
--
--   - calls and chat_messages over the last 30 days of the business's
--     calendar, today included, and over the 30 before, from the rollup;
--   - last_activity_at, the latest day's in the rollup, up to 400 days back;
--   - activity_counted_at, when the rollup last counted the business, null
--     before its first count;
--   - what is open now, counted live: website chats waiting for a person
--     (as Home lists them), voice follow-ups (as Home groups them), questions
--     nobody answered (owners and admins only, as on Home) and calls in
--     progress;
--   - its active phone numbers, the oldest first;
--   - the month's voice seconds and whether calls are blocked, as usage last
--     saved them (billing_usage_months), with the plan they were saved under;
--   - the billing account's plan columns, the terms of a plan of its own (a
--     promo plan), and the live packs and top-ups, from which the app works
--     out the plan in force and the minutes it includes, the way usage does
--     (usage.ts). No rule of billing is repeated here.
CREATE FUNCTION app.list_account_business_stats(p_user_id uuid, p_period_key varchar)
RETURNS TABLE (
  business_id uuid,
  name text,
  slug varchar,
  role varchar,
  timezone varchar,
  onboarding_stage varchar,
  deployment_mode varchar,
  phone_numbers varchar[],
  calls_30d integer,
  calls_prev_30d integer,
  chat_messages_30d integer,
  chat_messages_prev_30d integer,
  last_activity_at timestamptz,
  activity_counted_at timestamptz,
  chats_waiting integer,
  follow_ups_open integer,
  questions_open integer,
  calls_live integer,
  voice_seconds_used double precision,
  voice_blocked boolean,
  usage_plan varchar,
  plan varchar,
  plan_code varchar,
  subscription_state varchar,
  subscription_id text,
  replaced_subscription_id text,
  own_plan jsonb,
  packs jsonb,
  top_ups jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  WITH live AS MATERIALIZED (
    -- Calls in progress across the deployment are few, and a partial index lists them.
    SELECT call.business_id, count(*)::int AS calls
    FROM public.calls call
    WHERE call.ended_at IS NULL AND call.provider = 'openai_live' AND call.status = 'started'
    GROUP BY call.business_id
  )
  SELECT mine.business_id, mine.name, mine.slug, mine.role, mine.timezone, mine.onboarding_stage,
    business.deployment_mode, phone.numbers,
    coalesce(activity.calls_30d, 0), coalesce(activity.calls_prev_30d, 0),
    coalesce(activity.chat_messages_30d, 0), coalesce(activity.chat_messages_prev_30d, 0),
    latest.last_activity_at, coverage.counted_at,
    waiting.chats, follow_ups.open,
    CASE WHEN mine.role IN ('business_owner', 'business_admin') THEN questions.open END,
    coalesce(live.calls, 0),
    coalesce(usage.voice_seconds_used, 0), coalesce(usage.voice_blocked, false), usage.plan_at_snapshot,
    account.plan, account.plan_code, account.subscription_state, account.subscription_id, account.replaced_subscription_id,
    CASE WHEN own_plan.code IS NOT NULL THEN jsonb_build_object('tier', own_plan.tier, 'names', own_plan.names, 'voiceSec', own_plan.voice_sec, 'numbers', own_plan.numbers) END,
    pack_list.held, top_up_list.held
  FROM app.list_user_businesses(p_user_id) mine
  INNER JOIN public.businesses business ON business.id = mine.business_id
  LEFT JOIN public.business_activity_coverage coverage ON coverage.business_id = mine.business_id
  CROSS JOIN LATERAL (
    -- The rollup's days are those of the time zone they were counted in.
    -- OFFSET 0 works the date out once for a business, not once for each day read.
    SELECT (now() AT TIME ZONE coalesce(coverage.timezone, 'UTC'))::date AS today
    OFFSET 0
  ) calendar
  CROSS JOIN LATERAL (
    SELECT sum(daily.calls) FILTER (WHERE daily.day > calendar.today - 30)::int AS calls_30d,
      sum(daily.calls) FILTER (WHERE daily.day <= calendar.today - 30)::int AS calls_prev_30d,
      sum(daily.chat_messages) FILTER (WHERE daily.day > calendar.today - 30)::int AS chat_messages_30d,
      sum(daily.chat_messages) FILTER (WHERE daily.day <= calendar.today - 30)::int AS chat_messages_prev_30d
    FROM public.business_activity_daily daily
    WHERE daily.business_id = mine.business_id AND daily.day > calendar.today - 60
  ) activity
  LEFT JOIN LATERAL (
    SELECT daily.last_activity_at
    FROM public.business_activity_daily daily
    WHERE daily.business_id = mine.business_id
    ORDER BY daily.day DESC
    LIMIT 1
  ) latest ON true
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS chats
    FROM public.conversations conversation
    WHERE conversation.business_id = mine.business_id AND conversation.automation_state = 'human_handoff'
      AND conversation.status = 'open' AND conversation.archived_at IS NULL
  ) waiting
  CROSS JOIN LATERAL (
    -- One follow-up for a call's messages, and one for each request (voice.ts).
    SELECT count(DISTINCT CASE WHEN item.metadata->>'request' IS NULL THEN coalesce(item.related_call_id, item.id) ELSE item.id END)::int AS open
    FROM public.inbox_items item
    WHERE item.business_id = mine.business_id AND item.kind = 'voice_message' AND item.status = 'open'
  ) follow_ups
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS open
    FROM public.unanswered_questions question
    WHERE question.business_id = mine.business_id AND question.status = 'open'
  ) questions
  CROSS JOIN LATERAL (
    SELECT array_agg(number.e164 ORDER BY number.created_at, number.id) AS numbers
    FROM public.phone_numbers number
    WHERE number.business_id = mine.business_id AND number.status = 'active' AND number.reclaim_scheduled_at IS NULL
  ) phone
  LEFT JOIN live ON live.business_id = mine.business_id
  LEFT JOIN public.billing_usage_months usage ON usage.business_id = mine.business_id AND usage.period_key = p_period_key
  LEFT JOIN public.billing_accounts account ON account.business_id = mine.business_id
  -- A plan with terms of its own, as the limit book keeps them (billingPlans.ts): not a tier's row, and not a custom plan.
  LEFT JOIN public.billing_plans own_plan ON own_plan.code = account.plan_code AND own_plan.code <> own_plan.tier AND NOT own_plan.custom
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('secondsTotal', pack.seconds_total, 'secondsUsed', pack.seconds_used, 'amountCents', pack.amount_cents, 'refundedCents', pack.refunded_cents, 'numbers', pack.numbers)) AS held
    FROM public.billing_packs pack
    WHERE pack.business_id = mine.business_id AND pack.status = 'active' AND (pack.ends_at IS NULL OR pack.ends_at > now())
  ) pack_list
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('voiceSec', top_up.voice_sec, 'voiceUsed', top_up.voice_used, 'amountCents', top_up.amount_cents, 'refundedCents', top_up.refunded_cents)) AS held
    FROM public.billing_top_ups top_up
    WHERE top_up.business_id = mine.business_id AND top_up.status = 'active' AND top_up.starts_at <= now()
      AND (top_up.ends_at IS NULL OR top_up.ends_at > now())
  ) top_up_list
  -- current_user is this function's owner in here, so the actor is read from its setting.
  WHERE NULLIF(current_setting('app.actor_type', true), '') = 'operator'
$$;

COMMENT ON FUNCTION app.list_account_business_stats(uuid, varchar) IS 'Each open business the signed-in account belongs to, with the All businesses page''s numbers. Returns nothing for any other account or actor.';

REVOKE ALL ON FUNCTION app.list_account_business_stats(uuid, varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.list_account_business_stats(uuid, varchar) TO lobbystack_app;
