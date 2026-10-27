-- =====================================================================
-- MIGRATION 027: SUPER ADMIN BILLING OPERATIONS (Phase 5)
-- =====================================================================
-- Provides aggregate billing metrics (MRR, ARR, tenant counts, churn,
-- conversion rate with explicit formulas) and the dunning queue for
-- past_due accounts with days in grace and actionable status.
--
-- Invariant I1 Compliance:
--   Never touches tenant operational data (guest bills, personnel, orders).
--   Reads billing facts from restaurants, subscriptions, subscription_events,
--   plan_overrides, and tenant_admin_meta only.
--
-- Security:
--   Revoked from public, anon, authenticated, service_role.
--   Granted exclusively to kullina_admin.
--   Asserts MFA (aal2) via spine_assert_admin().
-- =====================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_billing_metrics()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_active_count INTEGER;
    v_trialing_count INTEGER;
    v_past_due_count INTEGER;
    v_suspended_count INTEGER;
    v_cancelled_count INTEGER;
    v_comped_count INTEGER;
    v_paid_active_count INTEGER;
    v_mrr_inr NUMERIC;
    v_arr_inr NUMERIC;
    v_churn_rate_pct NUMERIC;
    v_conversion_rate_pct NUMERIC;
    v_churned_30d INTEGER;
    v_converted_count INTEGER;
    v_total_trials INTEGER;
BEGIN
    -- Plan status counts across all registered restaurants
    SELECT
        COUNT(*) FILTER (WHERE plan_status = 'active'),
        COUNT(*) FILTER (WHERE plan_status = 'trialing'),
        COUNT(*) FILTER (WHERE plan_status = 'past_due'),
        COUNT(*) FILTER (WHERE plan_status = 'suspended'),
        COUNT(*) FILTER (WHERE plan_status = 'cancelled')
    INTO
        v_active_count,
        v_trialing_count,
        v_past_due_count,
        v_suspended_count,
        v_cancelled_count
    FROM public.restaurants;

    -- Count active complimentary plan overrides
    SELECT COUNT(*)
      INTO v_comped_count
      FROM public.plan_overrides
     WHERE revoked_at IS NULL
       AND expires_at > now();

    -- Count active paid subscriptions (active plan status on a billable plan without an active comp override)
    SELECT COUNT(DISTINCT r.id),
           COALESCE(SUM(
               CASE
                   WHEN r.plan = 'enterprise' THEN 5999
                   WHEN r.plan = 'pro' THEN 2499
                   ELSE 0
               END
           ), 0)
      INTO v_paid_active_count, v_mrr_inr
      FROM public.restaurants r
     WHERE r.plan_status = 'active'
       AND r.plan IN ('pro', 'enterprise')
       AND NOT EXISTS (
           SELECT 1
             FROM public.plan_overrides po
            WHERE po.restaurant_id = r.id
              AND po.revoked_at IS NULL
              AND po.expires_at > now()
       );

    v_arr_inr := v_mrr_inr * 12;

    -- Churn in last 30 days: restaurants that cancelled or suspended in the last 30 days
    SELECT COUNT(DISTINCT restaurant_id)
      INTO v_churned_30d
      FROM public.subscription_events
     WHERE received_at >= now() - interval '30 days'
       AND (
           event LIKE '%cancelled%'
           OR event LIKE '%halted%'
           OR applied_plan_status IN ('cancelled', 'suspended')
       );

    -- Churn rate: churned / (active paid + churned)
    IF (v_paid_active_count + v_churned_30d) > 0 THEN
        v_churn_rate_pct := ROUND((v_churned_30d::numeric / (v_paid_active_count + v_churned_30d)::numeric) * 100, 2);
    ELSE
        v_churn_rate_pct := 0.00;
    END IF;

    -- Conversion: restaurants that transitioned to paid vs total evaluated restaurants
    SELECT COUNT(DISTINCT restaurant_id)
      INTO v_converted_count
      FROM public.subscription_events
     WHERE event IN ('subscription.authenticated', 'subscription.activated', 'subscription.charged')
        OR applied_plan_status = 'active';

    SELECT COUNT(DISTINCT id)
      INTO v_total_trials
      FROM public.restaurants
     WHERE trial_ends_at < now()
        OR plan_status IN ('active', 'past_due', 'cancelled');

    IF v_total_trials > 0 THEN
        v_conversion_rate_pct := ROUND((v_converted_count::numeric / v_total_trials::numeric) * 100, 2);
    ELSE
        v_conversion_rate_pct := 0.00;
    END IF;

    RETURN jsonb_build_object(
        'mrr_inr', v_mrr_inr,
        'arr_inr', v_arr_inr,
        'active_count', COALESCE(v_active_count, 0),
        'trialing_count', COALESCE(v_trialing_count, 0),
        'past_due_count', COALESCE(v_past_due_count, 0),
        'suspended_count', COALESCE(v_suspended_count, 0),
        'cancelled_count', COALESCE(v_cancelled_count, 0),
        'comped_count', COALESCE(v_comped_count, 0),
        'paid_active_count', COALESCE(v_paid_active_count, 0),
        'churn_rate_pct', COALESCE(v_churn_rate_pct, 0.00),
        'conversion_rate_pct', COALESCE(v_conversion_rate_pct, 0.00),
        'definitions', jsonb_build_object(
            'mrr', 'Sum of active paid Pro (Rs 2,499/mo) and Enterprise (Rs 5,999/mo) subscriptions, excluding active comp overrides.',
            'arr', 'Annualized Run Rate calculated as MRR * 12.',
            'churn_rate', 'Percentage of paying tenant base that cancelled or halted subscription within the last 30 days: churned / (paid_active + churned) * 100.',
            'conversion_rate', 'Percentage of completed trials that converted to a paid subscription: converted / total_matured_trials * 100.',
            'dunning_grace_days', '7-day standard grace window before unserviced past_due subscription payments degrade hub capabilities to Starter tier.'
        )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_dunning_queue(p_limit INTEGER DEFAULT 50)
RETURNS TABLE (
    restaurant_id UUID,
    restaurant_name TEXT,
    plan TEXT,
    plan_status TEXT,
    current_period_end TIMESTAMPTZ,
    days_in_grace INTEGER,
    grace_period_days INTEGER,
    in_grace BOOLEAN,
    last_payment_event TEXT,
    last_event_at TIMESTAMPTZ,
    next_action TEXT,
    contact_person TEXT,
    contact_phone TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
    v_user UUID := public.spine_assert_admin();
BEGIN
    RETURN QUERY
    WITH latest_failed_event AS (
        SELECT DISTINCT ON (se.restaurant_id)
               se.restaurant_id,
               se.event,
               se.received_at
          FROM public.subscription_events se
         WHERE se.event LIKE '%fail%' OR se.event LIKE '%halt%' OR se.applied_plan_status = 'past_due'
         ORDER BY se.restaurant_id, se.received_at DESC
    )
    SELECT
        r.id AS restaurant_id,
        r.name::text AS restaurant_name,
        r.plan::text AS plan,
        r.plan_status::text AS plan_status,
        r.current_period_end AS current_period_end,
        GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - COALESCE(r.current_period_end, now()))) / 86400)::integer) AS days_in_grace,
        7 AS grace_period_days,
        (GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - COALESCE(r.current_period_end, now()))) / 86400)::integer) <= 7) AS in_grace,
        COALESCE(lfe.event, 'past_due')::text AS last_payment_event,
        lfe.received_at AS last_event_at,
        CASE
            WHEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - COALESCE(r.current_period_end, now()))) / 86400)::integer) <= 3
                THEN 'Razorpay auto-retry scheduled (retry 1-2)'
            WHEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - COALESCE(r.current_period_end, now()))) / 86400)::integer) <= 7
                THEN 'Manual follow-up required (grace expiring)'
            ELSE 'Grace expired - degraded to Starter limits'
        END::text AS next_action,
        COALESCE(tam.contact_person, 'Management')::text AS contact_person,
        COALESCE(tam.contact_phone, 'Not recorded')::text AS contact_phone
    FROM public.restaurants r
    LEFT JOIN latest_failed_event lfe ON lfe.restaurant_id = r.id
    LEFT JOIN public.tenant_admin_meta tam ON tam.restaurant_id = r.id
    WHERE r.plan_status = 'past_due'
       OR EXISTS (
           SELECT 1
             FROM public.subscriptions s
            WHERE s.restaurant_id = r.id
              AND s.status IN ('halted', 'pending')
       )
    ORDER BY days_in_grace DESC, r.created_at DESC
    LIMIT LEAST(COALESCE(p_limit, 50), 200);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_billing_metrics() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_dunning_queue(INTEGER) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_billing_metrics() TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_dunning_queue(INTEGER) TO kullina_admin;

COMMIT;
