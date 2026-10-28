-- =====================================================================
-- MIGRATION 028: SUPER ADMIN ONBOARDING & PARTNER REPORTS (Phase 6)
-- =====================================================================
-- Provides tenant go-live checklist tracking (8 standard steps),
-- onboarding progress reporting, and partner referral attribution.
--
-- Invariant I1 Compliance:
--   Never touches tenant operational data (bills, guest details, orders).
--   Reads from restaurants, tenant_admin_meta, and hub_status only.
--
-- Security:
--   Revoked from public, anon, authenticated, service_role.
--   Granted exclusively to kullina_admin.
--   Asserts MFA (aal2) via spine_assert_admin().
-- =====================================================================

BEGIN;

-- 1. Extend tenant_admin_meta with onboarding checklist storage
ALTER TABLE public.tenant_admin_meta
    ADD COLUMN IF NOT EXISTS onboarding_checklist JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2. Read single tenant onboarding state
CREATE OR REPLACE FUNCTION public.admin_get_onboarding(p_restaurant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_restaurant RECORD;
    v_meta RECORD;
    v_hub RECORD;
    v_hub_state TEXT;
    v_checklist JSONB;
    v_completed_count INTEGER := 0;
    v_key TEXT;
    v_keys TEXT[] := ARRAY[
        'hub_installed',
        'pairing_done',
        'menu_imported',
        'printers_mapped',
        'gst_verified',
        'test_bill_settled',
        'staff_invited',
        'owner_trained'
    ];
BEGIN
    SELECT id, name, plan, plan_status, created_at
      INTO v_restaurant
      FROM public.restaurants
     WHERE id = p_restaurant_id;

    IF v_restaurant IS NULL THEN
        RAISE EXCEPTION 'Restaurant not found' USING ERRCODE = 'P0002';
    END IF;

    SELECT referred_by, contact_person, contact_phone, onboarding_checklist
      INTO v_meta
      FROM public.tenant_admin_meta
     WHERE restaurant_id = p_restaurant_id;

    SELECT version, reported_at, received_at, devices, waiters
      INTO v_hub
      FROM public.hub_status
     WHERE restaurant_id = p_restaurant_id;

    IF v_hub.received_at IS NULL THEN
        v_hub_state := 'never';
    ELSIF v_hub.received_at < now() - interval '15 minutes' THEN
        v_hub_state := 'silent';
    ELSE
        v_hub_state := 'online';
    END IF;

    v_checklist := COALESCE(v_meta.onboarding_checklist, '{}'::jsonb);

    FOREACH v_key IN ARRAY v_keys LOOP
        IF (v_checklist->v_key->>'completed')::boolean IS TRUE THEN
            v_completed_count := v_completed_count + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object(
        'restaurant_id', v_restaurant.id,
        'restaurant_name', v_restaurant.name,
        'plan', v_restaurant.plan,
        'plan_status', v_restaurant.plan_status,
        'referred_by', v_meta.referred_by,
        'contact_person', v_meta.contact_person,
        'contact_phone', v_meta.contact_phone,
        'checklist', v_checklist,
        'completed_count', v_completed_count,
        'total_count', array_length(v_keys, 1),
        'ready_for_golive', (v_completed_count = array_length(v_keys, 1)),
        'hub', jsonb_build_object(
            'state', v_hub_state,
            'version', v_hub.version,
            'seen_at', v_hub.received_at,
            'reported_at', v_hub.reported_at,
            'devices_count', COALESCE(v_hub.devices, 0),
            'waiters_count', COALESCE(v_hub.waiters, 0)
        )
    );
END;
$$;

-- 3. Update single onboarding checklist step with audit justification (Invariant I4)
CREATE OR REPLACE FUNCTION public.admin_update_onboarding_item(
    p_restaurant_id UUID,
    p_key TEXT,
    p_completed BOOLEAN,
    p_notes TEXT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_allowed_keys TEXT[] := ARRAY[
        'hub_installed',
        'pairing_done',
        'menu_imported',
        'printers_mapped',
        'gst_verified',
        'test_bill_settled',
        'staff_invited',
        'owner_trained'
    ];
    v_item JSONB;
    v_checklist JSONB;
    v_event_id BIGINT;
BEGIN
    IF NOT (p_key = ANY(v_allowed_keys)) THEN
        RAISE EXCEPTION 'Invalid onboarding checklist item: %', p_key USING ERRCODE = '22023';
    END IF;

    IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
        RAISE EXCEPTION 'A reason of at least 10 characters is required (Invariant I4)' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.restaurants WHERE id = p_restaurant_id) THEN
        RAISE EXCEPTION 'Restaurant not found' USING ERRCODE = 'P0002';
    END IF;

    -- Upsert tenant_admin_meta if it does not exist yet
    INSERT INTO public.tenant_admin_meta (restaurant_id, updated_at, updated_by)
    VALUES (p_restaurant_id, now(), v_user)
    ON CONFLICT (restaurant_id) DO NOTHING;

    v_item := jsonb_build_object(
        'completed', p_completed,
        'updated_at', now(),
        'updated_by', v_user,
        'notes', p_notes
    );

    UPDATE public.tenant_admin_meta
       SET onboarding_checklist = jsonb_set(
               COALESCE(onboarding_checklist, '{}'::jsonb),
               ARRAY[p_key],
               v_item,
               true
           ),
           updated_at = now(),
           updated_by = v_user
     WHERE restaurant_id = p_restaurant_id;

    -- Record on immutable spine (Invariant I4)
    v_event_id := public.record_tenant_event(
        p_restaurant_id,
        'admin',
        'onboarding_step_updated',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'key', p_key,
            'completed', p_completed,
            'notes', p_notes,
            'reason', p_reason
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'restaurant_id', p_restaurant_id,
        'event_id', v_event_id,
        'key', p_key,
        'item', v_item
    );
END;
$$;

-- 4. List onboarding status across all tenants
CREATE OR REPLACE FUNCTION public.admin_list_onboarding(p_limit INTEGER DEFAULT 100)
RETURNS TABLE (
    restaurant_id UUID,
    restaurant_name TEXT,
    plan TEXT,
    plan_status TEXT,
    referred_by TEXT,
    completed_count INTEGER,
    total_count INTEGER,
    ready_for_golive BOOLEAN,
    hub_state TEXT,
    hub_seen_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ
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
    WITH scored AS (
        SELECT
            r.id AS restaurant_id,
            r.name::text AS restaurant_name,
            r.plan::text AS plan,
            r.plan_status::text AS plan_status,
            tam.referred_by::text AS referred_by,
            (
                (CASE WHEN (tam.onboarding_checklist->'hub_installed'->>'completed')::boolean IS TRUE THEN 1 ELSE 0 END) +
                (CASE WHEN (tam.onboarding_checklist->'pairing_done'->>'completed')::boolean IS TRUE THEN 1 ELSE 0 END) +
                (CASE WHEN (tam.onboarding_checklist->'menu_imported'->>'completed')::boolean IS TRUE THEN 1 ELSE 0 END) +
                (CASE WHEN (tam.onboarding_checklist->'printers_mapped'->>'completed')::boolean IS TRUE THEN 1 ELSE 0 END) +
                (CASE WHEN (tam.onboarding_checklist->'gst_verified'->>'completed')::boolean IS TRUE THEN 1 ELSE 0 END) +
                (CASE WHEN (tam.onboarding_checklist->'test_bill_settled'->>'completed')::boolean IS TRUE THEN 1 ELSE 0 END) +
                (CASE WHEN (tam.onboarding_checklist->'staff_invited'->>'completed')::boolean IS TRUE THEN 1 ELSE 0 END) +
                (CASE WHEN (tam.onboarding_checklist->'owner_trained'->>'completed')::boolean IS TRUE THEN 1 ELSE 0 END)
            )::integer AS completed_count,
            8::integer AS total_count,
            COALESCE(
                CASE
                    WHEN hs.received_at IS NULL THEN 'never'
                    WHEN hs.received_at < now() - interval '15 minutes' THEN 'silent'
                    ELSE 'online'
                END,
                'never'
            )::text AS hub_state,
            hs.received_at AS hub_seen_at,
            r.created_at AS created_at
        FROM public.restaurants r
        LEFT JOIN public.tenant_admin_meta tam ON tam.restaurant_id = r.id
        LEFT JOIN public.hub_status hs ON hs.restaurant_id = r.id
    )
    SELECT
        s.restaurant_id,
        s.restaurant_name,
        s.plan,
        s.plan_status,
        s.referred_by,
        s.completed_count,
        s.total_count,
        (s.completed_count = 8) AS ready_for_golive,
        s.hub_state,
        s.hub_seen_at,
        s.created_at
    FROM scored s
    ORDER BY (s.completed_count = 8) ASC, s.created_at DESC
    LIMIT LEAST(COALESCE(p_limit, 100), 200);
END;
$$;

-- 5. Partner referral aggregation report
CREATE OR REPLACE FUNCTION public.admin_partner_report()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_report JSONB;
BEGIN
    WITH partner_data AS (
        SELECT
            COALESCE(NULLIF(btrim(tam.referred_by), ''), 'Direct / Organic') AS partner,
            COUNT(r.id)::integer AS total_referrals,
            COUNT(r.id) FILTER (WHERE r.plan_status = 'active')::integer AS active_tenants,
            COUNT(r.id) FILTER (WHERE r.plan_status = 'trialing')::integer AS trialing_tenants,
            COUNT(r.id) FILTER (WHERE r.plan_status = 'past_due')::integer AS past_due_tenants,
            COALESCE(SUM(
                CASE
                    WHEN r.plan_status = 'active' AND r.plan = 'enterprise' THEN 5999
                    WHEN r.plan_status = 'active' AND r.plan = 'pro' THEN 2499
                    ELSE 0
                END
            ), 0)::numeric AS mrr_inr,
            jsonb_agg(
                jsonb_build_object(
                    'restaurant_id', r.id,
                    'name', r.name,
                    'plan', r.plan,
                    'plan_status', r.plan_status,
                    'created_at', r.created_at
                ) ORDER BY r.created_at DESC
            ) AS tenants
        FROM public.restaurants r
        LEFT JOIN public.tenant_admin_meta tam ON tam.restaurant_id = r.id
        GROUP BY COALESCE(NULLIF(btrim(tam.referred_by), ''), 'Direct / Organic')
    )
    SELECT jsonb_agg(
        jsonb_build_object(
            'partner_name', partner,
            'total_referrals', total_referrals,
            'active_tenants', active_tenants,
            'trialing_tenants', trialing_tenants,
            'past_due_tenants', past_due_tenants,
            'mrr_inr', mrr_inr,
            'tenants', tenants
        ) ORDER BY mrr_inr DESC, total_referrals DESC
    )
    INTO v_report
    FROM partner_data;

    RETURN COALESCE(v_report, '[]'::jsonb);
END;
$$;

-- Explicit privilege revokes and grants
REVOKE ALL ON FUNCTION public.admin_get_onboarding(UUID) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_update_onboarding_item(UUID, TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_list_onboarding(INTEGER) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_partner_report() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_get_onboarding(UUID) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_update_onboarding_item(UUID, TEXT, BOOLEAN, TEXT, TEXT) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_list_onboarding(INTEGER) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_partner_report() TO kullina_admin;

COMMIT;
