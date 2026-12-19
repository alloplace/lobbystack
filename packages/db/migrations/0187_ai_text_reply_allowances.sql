-- AI replies to texts get an allowance of their own (docs/features/sms.md,
-- docs/roadmap/sms-ai-replies.md): segments a plan includes each month, and
-- a pack for its whole length, counted apart from the alert texts the team
-- gets, which keep theirs. billing.json gives the numbers, and the next
-- catalog apply writes them:
--
-- 1. billing_plans gains ai_sms_seg, the AI reply segments included a month,
--    and ai_sms_rate, the cents each segment past them costs where the
--    billing provider bills them. Neither is in terms_hash: a plan's product
--    never priced them, so a plan with subscribers takes them, and an apply
--    refuses only a lower number or a higher rate on one. A row from before
--    this migration has neither, and reads its tier's built-in numbers until
--    the apply writes the file's; a custom plan's stay null, with no limit.
-- 2. billing_pack_plans gains ai_sms_seg, the segments a pack gives for its
--    whole length: 0 until the apply writes the file's, and always 0 on a
--    top-up, which gives none. Outside terms_hash too: a pack bought before
--    reads its pack's number, which an apply can only raise once the pack has
--    been bought.
-- 3. billing_packs gains ai_sms_used, what replies drew from the pack.
-- 4. billing_pack_draws takes ai_sms_segments as a kind; top-up draws don't.
-- 5. billing_usage_months gains ai_sms_segments_used and ai_sms_blocked, as
--    each other kind has.
-- 6. billing_offers and app.billing_code_offers, which a promo code's
--    checkout reads, carry the plan's two columns too, and
--    billing_pack_offers the pack's.
-- 7. lobbystack_control reads the new allowance and usage columns, as it
--    reads the others (0153).
--
-- No row is rewritten and nothing counts AI replies yet: a deployment without
-- AI_TEXT_REPLIES_ENABLED sees nothing change. Undoing this file drops the
-- seven columns, the check on top-ups and the grants, puts back 0151's check
-- on the pack draws' kinds, and makes the views and the function as 0147,
-- 0149 and 0155 left them.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

ALTER TABLE public.billing_plans
  ADD COLUMN IF NOT EXISTS ai_sms_seg integer CHECK (ai_sms_seg >= 0),
  ADD COLUMN IF NOT EXISTS ai_sms_rate integer CHECK (ai_sms_rate >= 0);

ALTER TABLE public.billing_pack_plans
  ADD COLUMN IF NOT EXISTS ai_sms_seg integer NOT NULL DEFAULT 0 CHECK (ai_sms_seg >= 0);

ALTER TABLE public.billing_pack_plans DROP CONSTRAINT IF EXISTS billing_pack_plans_top_up_ai_sms;
ALTER TABLE public.billing_pack_plans ADD CONSTRAINT billing_pack_plans_top_up_ai_sms
  CHECK (kind = 'pack' OR ai_sms_seg = 0);

ALTER TABLE public.billing_packs
  ADD COLUMN IF NOT EXISTS ai_sms_used integer NOT NULL DEFAULT 0 CHECK (ai_sms_used >= 0);

ALTER TABLE public.billing_pack_draws DROP CONSTRAINT IF EXISTS billing_pack_draws_usage_kind;
ALTER TABLE public.billing_pack_draws ADD CONSTRAINT billing_pack_draws_usage_kind
  CHECK (usage_kind IN ('voice_seconds', 'alert_sms_segments', 'outbound_call_attempts', 'chat_ai_tokens', 'ai_sms_segments'));

ALTER TABLE public.billing_usage_months
  ADD COLUMN IF NOT EXISTS ai_sms_segments_used double precision NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ai_sms_blocked boolean NOT NULL DEFAULT false;

-- The plans on offer and the plans a code unlocks, as 0147 and 0149 made
-- them, with the two plan columns last: the function returns what the view
-- holds, so both are made again.
DROP FUNCTION IF EXISTS app.billing_code_offers(text);
DROP VIEW IF EXISTS public.billing_offers;

CREATE VIEW public.billing_offers WITH (security_invoker = true) AS
SELECT p.code, p.tier, p.access, p.sold, p.custom, p.overage, p.names,
  p.voice_sec, p.sms_seg, p.calls_out, p.chat_units, p.kb_bytes, p.numbers,
  p.voice_rate, p.sms_rate, p.call_rate, p.months, p.ends, p.offer_end,
  p.discount, p.sort,
  r.period, r.currency, r.cents, r.per_month,
  p.receptionists,
  p.provider_disc, r.provider_ref,
  p.ai_sms_seg, p.ai_sms_rate
FROM public.billing_plans p
LEFT JOIN public.billing_prices r ON r.plan = p.code AND r.retired_at IS NULL
WHERE p.status = 'active' AND (p.offer_end IS NULL OR p.offer_end > now());

COMMENT ON VIEW public.billing_offers IS 'Plans on offer now: active, offer not ended, with their live prices. Reads with the caller''s row-level security.';
REVOKE ALL ON public.billing_offers FROM PUBLIC;
GRANT SELECT ON public.billing_offers TO lobbystack_app, lobbystack_worker, lobbystack_readonly;

CREATE FUNCTION app.billing_code_offers(p_code text)
RETURNS TABLE (
  code_id uuid, plan varchar, tier varchar, names jsonb, discount jsonb,
  months smallint, ends varchar,
  voice_sec integer, sms_seg integer, calls_out integer, chat_units integer, kb_bytes bigint, numbers smallint,
  overage boolean, voice_rate integer, sms_rate integer, call_rate integer,
  period varchar, currency char(3), cents integer, per_month integer,
  receptionists smallint,
  provider_disc text, provider_ref text,
  ai_sms_seg integer, ai_sms_rate integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
  SELECT c.id, o.code, o.tier, o.names, o.discount, o.months, o.ends,
    o.voice_sec, o.sms_seg, o.calls_out, o.chat_units, o.kb_bytes, o.numbers,
    o.overage, o.voice_rate, o.sms_rate, o.call_rate,
    o.period, o.currency, o.cents, o.per_month,
    o.receptionists,
    o.provider_disc, o.provider_ref,
    o.ai_sms_seg, o.ai_sms_rate
  FROM public.billing_codes c
  JOIN public.billing_offers o ON o.code = c.plan
  WHERE c.code = p_code
    AND c.status = 'active'
    AND (c.expires_at IS NULL OR c.expires_at > now())
    AND (c.max_uses IS NULL OR c.uses + (
      SELECT count(DISTINCT q.business_id)
      FROM public.billing_checkout_requests q
      WHERE q.code_id = c.id
        AND q.business_id IS DISTINCT FROM app.current_business_id()
        AND q.status IN ('pending', 'processing', 'ready', 'changed')
        AND q.created_at > now() - interval '25 hours'
        AND NOT EXISTS (
          SELECT 1 FROM public.billing_code_redemptions r
          WHERE r.code_id = c.id AND r.business_id = q.business_id
        )
    ) < c.max_uses)
    AND (c.business_id IS NULL OR c.business_id = app.current_business_id())
    AND (
      NOT EXISTS (
        SELECT 1 FROM public.billing_code_redemptions r
        WHERE r.code_id = c.id AND r.business_id = app.current_business_id()
      )
      OR EXISTS (
        SELECT 1 FROM public.billing_accounts a
        WHERE a.business_id = app.current_business_id()
          AND a.plan_code = c.plan
          AND a.subscription_state IN ('active', 'trialing', 'past_due')
          AND (a.replaced_subscription_id IS NULL OR a.replaced_subscription_id IS DISTINCT FROM a.subscription_id)
      )
    )
    AND o.access = 'code'
    AND o.sold
    AND o.period IS NOT NULL
  ORDER BY o.period
$$;

REVOKE ALL ON FUNCTION app.billing_code_offers(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.billing_code_offers(text) TO lobbystack_app, lobbystack_worker;

-- The packs and top-ups on sale, as 0155 made the view, with the pack's
-- segments last: a view made again may only gain columns at its end, and it
-- keeps its grants.
CREATE OR REPLACE VIEW public.billing_pack_offers WITH (security_invoker = true) AS
SELECT p.code, p.names, p.voice_sec, p.days, p.sms_seg, p.calls_out, p.chat_units,
  p.kb_bytes, p.numbers, p.receptionists, p.sort,
  r.id AS price_id, r.currency, r.cents, r.provider_ref, p.kind,
  p.ai_sms_seg
FROM public.billing_pack_plans p
JOIN public.billing_pack_prices r ON r.pack = p.code AND r.retired_at IS NULL
WHERE p.status = 'active';

GRANT SELECT (ai_sms_seg) ON public.billing_plans TO lobbystack_control;
GRANT SELECT (ai_sms_used) ON public.billing_packs TO lobbystack_control;
GRANT SELECT (ai_sms_segments_used, ai_sms_blocked) ON public.billing_usage_months TO lobbystack_control;

COMMENT ON COLUMN public.billing_plans.ai_sms_seg IS 'AI reply segments included a month; null on a custom plan (no limit), and on a row from before 0187, which reads its tier''s built-in number. Not part of terms_hash.';
COMMENT ON COLUMN public.billing_plans.ai_sms_rate IS 'Overage cents per AI reply segment where the billing provider bills them; null on Free and custom plans. Not part of terms_hash.';
COMMENT ON COLUMN public.billing_pack_plans.ai_sms_seg IS 'AI reply segments included for the pack''s whole length; 0 on a top-up. Not part of terms_hash: a bought pack reads it now.';
COMMENT ON COLUMN public.billing_packs.ai_sms_used IS 'AI reply segments replies have drawn; the pack''s own number is its pack plan''s ai_sms_seg.';
COMMENT ON COLUMN public.billing_pack_draws.usage_kind IS 'The usage row''s kind: voice_seconds for a call, alert_sms_segments for a text, outbound_call_attempts for a transfer, chat_ai_tokens for a website chat, ai_sms_segments for an AI reply to a text.';
COMMENT ON COLUMN public.billing_usage_months.ai_sms_segments_used IS 'AI reply segments the month counts against the plan.';
COMMENT ON COLUMN public.billing_usage_months.ai_sms_blocked IS 'AI replies to texts are used up for the month and stop.';
