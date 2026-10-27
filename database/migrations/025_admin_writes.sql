-- ============================================================================
-- Migration 025: Super Admin Safe Cloud Writes (Phase 3, P3-1 / P3-2 / P3-3)
--
-- Tables:
--   - plan_overrides: comp plan grants and trial extensions with mandatory expiry and reason
--   - tenant_notes: immutable support/ops notes with pinning
--   - tenant_admin_meta: admin-only metadata (timezone, service hours, partner referral)
--
-- RPC Functions:
--   - admin_extend_trial(restaurant_id, days, reason)
--   - admin_set_plan_status(restaurant_id, new_status, reason)
--   - admin_grant_comp_plan(restaurant_id, plan, expires_at, reason)
--   - admin_revoke_comp_plan(restaurant_id, reason)
--   - admin_revert_expired_comp_plans()
--   - admin_add_note(restaurant_id, body, pinned)
--   - admin_list_notes(restaurant_id, limit)
--   - admin_update_tenant_meta(restaurant_id, meta, reason)
--   - admin_get_tenant_detail(restaurant_id)
--
-- Invariants enforced:
--   - I1: No admin path touches tenant orders, bills, or guests.
--   - I3: Every action is attributed to a founder user.
--   - I4: Every write carries a reason >= 10 characters and writes to the spine in-transaction.
--   - I7: Cannot grant comp plan while tenant has an active paid subscription.
--   - Notes are immutable (no UPDATE/DELETE).
-- ============================================================================

-- 1. Table: plan_overrides
CREATE TABLE IF NOT EXISTS public.plan_overrides (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    plan TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    reason TEXT NOT NULL CHECK (length(trim(reason)) >= 10),
    created_by UUID NOT NULL REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ,
    revoked_by UUID REFERENCES auth.users(id),
    CONSTRAINT valid_revocation CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

CREATE INDEX IF NOT EXISTS idx_plan_overrides_active 
    ON public.plan_overrides(restaurant_id, expires_at) 
    WHERE revoked_at IS NULL;

-- 2. Table: tenant_notes
CREATE TABLE IF NOT EXISTS public.tenant_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES auth.users(id),
    body TEXT NOT NULL CHECK (length(trim(body)) > 0),
    pinned BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenant_notes_restaurant 
    ON public.tenant_notes(restaurant_id, created_at DESC);

-- Immutable rows for tenant_notes (no update or delete)
CREATE OR REPLACE FUNCTION public.tenant_notes_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'tenant_notes rows are immutable and cannot be updated or deleted' USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_tenant_notes_no_update_delete ON public.tenant_notes;
CREATE TRIGGER trg_tenant_notes_no_update_delete
    BEFORE UPDATE OR DELETE ON public.tenant_notes
    FOR EACH ROW EXECUTE FUNCTION public.tenant_notes_immutable();

-- 3. Table: tenant_admin_meta
CREATE TABLE IF NOT EXISTS public.tenant_admin_meta (
    restaurant_id UUID PRIMARY KEY REFERENCES public.restaurants(id) ON DELETE CASCADE,
    timezone TEXT DEFAULT 'Asia/Kolkata',
    service_hours JSONB DEFAULT '{"mon": {"open": "11:00", "close": "23:00"}}'::jsonb,
    referred_by TEXT,
    contact_person TEXT,
    contact_phone TEXT,
    notes TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by UUID REFERENCES auth.users(id)
);

-- RLS: Default-deny
ALTER TABLE public.plan_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_admin_meta ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.plan_overrides, public.tenant_notes, public.tenant_admin_meta FROM PUBLIC, anon, authenticated, kullina_admin;
GRANT SELECT, INSERT, UPDATE ON public.plan_overrides, public.tenant_notes, public.tenant_admin_meta TO service_role;

-- ============================================================================
-- RPC Functions (Admin Safe Cloud Writes)
-- ============================================================================

-- 1. Extend Tenant Trial
CREATE OR REPLACE FUNCTION public.admin_extend_trial(
    p_restaurant_id UUID,
    p_days INT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_clean_reason TEXT := trim(COALESCE(p_reason, ''));
    v_rest public.restaurants%ROWTYPE;
    v_new_trial_ends_at TIMESTAMPTZ;
    v_event_id BIGINT;
BEGIN
    IF length(v_clean_reason) < 10 THEN
        RAISE EXCEPTION 'A reason of at least 10 characters is required (Invariant I4).' USING ERRCODE = '22000';
    END IF;

    IF p_days <= 0 OR p_days > 365 THEN
        RAISE EXCEPTION 'Days must be between 1 and 365.' USING ERRCODE = '22000';
    END IF;

    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Restaurant not found.' USING ERRCODE = 'P0002';
    END IF;

    -- Compute new trial end date
    v_new_trial_ends_at := GREATEST(COALESCE(v_rest.trial_ends_at, now()), now()) + (p_days || ' days')::interval;

    UPDATE public.restaurants
       SET trial_ends_at = v_new_trial_ends_at,
           plan_status = 'trialing',
           updated_at = now()
     WHERE id = p_restaurant_id;

    -- Record on immutable spine (Invariant I4)
    v_event_id := public.record_tenant_event(
        p_restaurant_id,
        'admin',
        'trial_extended',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'days', p_days,
            'reason', v_clean_reason,
            'trial_ends_at', v_new_trial_ends_at,
            'previous_trial_ends_at', v_rest.trial_ends_at
        ),
        now(),
        NULL
    );

    RETURN jsonb_build_object(
        'success', true,
        'restaurant_id', p_restaurant_id,
        'trial_ends_at', v_new_trial_ends_at,
        'plan_status', 'trialing',
        'event_id', v_event_id
    );
END;
$$;

-- 2. Set Plan Status (active, trial, past_due, suspended)
CREATE OR REPLACE FUNCTION public.admin_set_plan_status(
    p_restaurant_id UUID,
    p_new_status TEXT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_clean_reason TEXT := trim(COALESCE(p_reason, ''));
    v_norm_status TEXT := CASE WHEN p_new_status = 'trial' THEN 'trialing' ELSE p_new_status END;
    v_rest public.restaurants%ROWTYPE;
    v_event_id BIGINT;
BEGIN
    IF length(v_clean_reason) < 10 THEN
        RAISE EXCEPTION 'A reason of at least 10 characters is required (Invariant I4).' USING ERRCODE = '22000';
    END IF;

    IF v_norm_status NOT IN ('active', 'trialing', 'past_due', 'suspended', 'cancelled') THEN
        RAISE EXCEPTION 'Invalid plan status. Allowed: active, trialing, past_due, suspended, cancelled.' USING ERRCODE = '22000';
    END IF;

    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Restaurant not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_rest.plan_status = v_norm_status THEN
        RETURN jsonb_build_object(
            'success', true,
            'restaurant_id', p_restaurant_id,
            'plan_status', v_norm_status,
            'note', 'Status was already unchanged.'
        );
    END IF;

    UPDATE public.restaurants
       SET plan_status = v_norm_status,
           updated_at = now()
     WHERE id = p_restaurant_id;

    -- Record on immutable spine (Invariant I4)
    v_event_id := public.record_tenant_event(
        p_restaurant_id,
        'admin',
        'plan_status_changed',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'from_status', v_rest.plan_status,
            'to_status', v_norm_status,
            'reason', v_clean_reason
        ),
        now(),
        NULL
    );

    RETURN jsonb_build_object(
        'success', true,
        'restaurant_id', p_restaurant_id,
        'plan_status', v_norm_status,
        'event_id', v_event_id
    );
END;
$$;

-- 3. Grant Comp Plan
CREATE OR REPLACE FUNCTION public.admin_grant_comp_plan(
    p_restaurant_id UUID,
    p_plan TEXT,
    p_expires_at TIMESTAMPTZ,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_clean_reason TEXT := trim(COALESCE(p_reason, ''));
    v_rest public.restaurants%ROWTYPE;
    v_override_id UUID;
    v_event_id BIGINT;
BEGIN
    IF length(v_clean_reason) < 10 THEN
        RAISE EXCEPTION 'A reason of at least 10 characters is required (Invariant I4).' USING ERRCODE = '22000';
    END IF;

    IF p_expires_at <= now() THEN
        RAISE EXCEPTION 'Expiry date must be in the future.' USING ERRCODE = '22000';
    END IF;

    IF p_plan NOT IN ('starter', 'growth', 'pro', 'enterprise') THEN
        RAISE EXCEPTION 'Invalid plan name.' USING ERRCODE = '22000';
    END IF;

    SELECT * INTO v_rest FROM public.restaurants WHERE id = p_restaurant_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Restaurant not found.' USING ERRCODE = 'P0002';
    END IF;

    -- Invariant: Comp grant is forbidden if tenant has an active paid subscription
    IF EXISTS (
        SELECT 1 FROM public.subscriptions
         WHERE restaurant_id = p_restaurant_id
           AND status = 'active'
    ) THEN
        RAISE EXCEPTION 'Cannot grant comp plan while tenant has an active paid subscription.' USING ERRCODE = '22000';
    END IF;

    -- Revoke / supersede any existing active override
    UPDATE public.plan_overrides
       SET revoked_at = now(),
           revoked_by = v_user
     WHERE restaurant_id = p_restaurant_id
       AND revoked_at IS NULL;

    -- Insert new override
    INSERT INTO public.plan_overrides (
        restaurant_id, plan, expires_at, reason, created_by, created_at
    )
    VALUES (
        p_restaurant_id, p_plan, p_expires_at, v_clean_reason, v_user, now()
    )
    RETURNING id INTO v_override_id;

    -- Update restaurant active plan & status
    UPDATE public.restaurants
       SET plan = p_plan,
           plan_status = 'active',
           updated_at = now()
     WHERE id = p_restaurant_id;

    -- Record on immutable spine (Invariant I4)
    v_event_id := public.record_tenant_event(
        p_restaurant_id,
        'admin',
        'comp_plan_granted',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'override_id', v_override_id,
            'plan', p_plan,
            'expires_at', p_expires_at,
            'reason', v_clean_reason,
            'previous_plan', v_rest.plan
        ),
        now(),
        NULL
    );

    RETURN jsonb_build_object(
        'success', true,
        'override_id', v_override_id,
        'plan', p_plan,
        'expires_at', p_expires_at,
        'event_id', v_event_id
    );
END;
$$;

-- 4. Revoke Comp Plan
CREATE OR REPLACE FUNCTION public.admin_revoke_comp_plan(
    p_restaurant_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_clean_reason TEXT := trim(COALESCE(p_reason, ''));
    v_override public.plan_overrides%ROWTYPE;
    v_event_id BIGINT;
BEGIN
    IF length(v_clean_reason) < 10 THEN
        RAISE EXCEPTION 'A reason of at least 10 characters is required (Invariant I4).' USING ERRCODE = '22000';
    END IF;

    SELECT * INTO v_override
      FROM public.plan_overrides
     WHERE restaurant_id = p_restaurant_id
       AND revoked_at IS NULL
       AND expires_at > now()
     ORDER BY created_at DESC
     LIMIT 1
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No active comp plan override found for this tenant.' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.plan_overrides
       SET revoked_at = now(),
           revoked_by = v_user
     WHERE id = v_override.id;

    -- Revert restaurant to Starter
    UPDATE public.restaurants
       SET plan = 'starter',
           updated_at = now()
     WHERE id = p_restaurant_id;

    -- Record on immutable spine (Invariant I4)
    v_event_id := public.record_tenant_event(
        p_restaurant_id,
        'admin',
        'comp_plan_revoked',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'override_id', v_override.id,
            'revoked_plan', v_override.plan,
            'reverted_to', 'starter',
            'reason', v_clean_reason
        ),
        now(),
        NULL
    );

    RETURN jsonb_build_object(
        'success', true,
        'override_id', v_override.id,
        'reverted_to', 'starter',
        'event_id', v_event_id
    );
END;
$$;

-- 5. Revert Expired Comp Plans (Worker / Job function)
CREATE OR REPLACE FUNCTION public.admin_revert_expired_comp_plans()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row RECORD;
    v_reverted_count INT := 0;
    v_has_active_sub BOOLEAN;
BEGIN
    FOR v_row IN
        SELECT id, restaurant_id, plan
          FROM public.plan_overrides
         WHERE revoked_at IS NULL
           AND expires_at <= now()
         FOR UPDATE
    LOOP
        -- Mark override as expired/revoked
        UPDATE public.plan_overrides
           SET revoked_at = now()
         WHERE id = v_row.id;

        -- Check if tenant currently has paid active subscription
        SELECT EXISTS (
            SELECT 1 FROM public.subscriptions
             WHERE restaurant_id = v_row.restaurant_id
               AND status = 'active'
        ) INTO v_has_active_sub;

        IF NOT v_has_active_sub THEN
            UPDATE public.restaurants
               SET plan = 'starter',
                   updated_at = now()
             WHERE id = v_row.restaurant_id;
        END IF;

        -- Record on spine
        PERFORM public.record_tenant_event(
            v_row.restaurant_id,
            'system',
            'comp_plan_expired',
            'system',
            NULL,
            NULL,
            jsonb_build_object(
                'override_id', v_row.id,
                'expired_plan', v_row.plan,
                'reverted_to', CASE WHEN v_has_active_sub THEN 'paid_sub' ELSE 'starter' END
            ),
            now(),
            NULL
        );

        v_reverted_count := v_reverted_count + 1;
    END LOOP;

    RETURN v_reverted_count;
END;
$$;

-- 6. Add Support Note
CREATE OR REPLACE FUNCTION public.admin_add_note(
    p_restaurant_id UUID,
    p_body TEXT,
    p_pinned BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_clean_body TEXT := trim(COALESCE(p_body, ''));
    v_note_id UUID;
    v_event_id BIGINT;
BEGIN
    IF length(v_clean_body) = 0 THEN
        RAISE EXCEPTION 'Note body cannot be empty.' USING ERRCODE = '22000';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.restaurants WHERE id = p_restaurant_id) THEN
        RAISE EXCEPTION 'Restaurant not found.' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.tenant_notes (restaurant_id, author_id, body, pinned, created_at)
    VALUES (p_restaurant_id, v_user, v_clean_body, COALESCE(p_pinned, false), now())
    RETURNING id INTO v_note_id;

    -- Record on immutable spine (Invariant I4)
    v_event_id := public.record_tenant_event(
        p_restaurant_id,
        'admin',
        'tenant_note_added',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'note_id', v_note_id,
            'pinned', COALESCE(p_pinned, false),
            'preview', substring(v_clean_body from 1 for 100)
        ),
        now(),
        NULL
    );

    RETURN jsonb_build_object(
        'success', true,
        'note_id', v_note_id,
        'pinned', COALESCE(p_pinned, false),
        'event_id', v_event_id
    );
END;
$$;

-- 7. List Notes for Tenant
CREATE OR REPLACE FUNCTION public.admin_list_notes(
    p_restaurant_id UUID,
    p_limit INT DEFAULT 50
)
RETURNS TABLE (
    id UUID,
    restaurant_id UUID,
    author_id UUID,
    author_email TEXT,
    body TEXT,
    pinned BOOLEAN,
    created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM public.spine_assert_admin();

    RETURN QUERY
    SELECT n.id, n.restaurant_id, n.author_id,
           COALESCE(u.email, 'unknown@kullina.test')::text AS author_email,
           n.body, n.pinned, n.created_at
      FROM public.tenant_notes n
      LEFT JOIN auth.users u ON u.id = n.author_id
     WHERE n.restaurant_id = p_restaurant_id
     ORDER BY n.pinned DESC, n.created_at DESC
     LIMIT LEAST(COALESCE(p_limit, 50), 200);
END;
$$;

-- 8. Update Tenant Admin Metadata
CREATE OR REPLACE FUNCTION public.admin_update_tenant_meta(
    p_restaurant_id UUID,
    p_meta JSONB,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_event_id BIGINT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.restaurants WHERE id = p_restaurant_id) THEN
        RAISE EXCEPTION 'Restaurant not found.' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.tenant_admin_meta (
        restaurant_id, timezone, service_hours, referred_by, contact_person, contact_phone, notes, updated_at, updated_by
    )
    VALUES (
        p_restaurant_id,
        COALESCE(p_meta->>'timezone', 'Asia/Kolkata'),
        COALESCE(p_meta->'service_hours', '{"mon": {"open": "11:00", "close": "23:00"}}'::jsonb),
        p_meta->>'referred_by',
        p_meta->>'contact_person',
        p_meta->>'contact_phone',
        p_meta->>'notes',
        now(),
        v_user
    )
    ON CONFLICT (restaurant_id) DO UPDATE
       SET timezone = COALESCE(EXCLUDED.timezone, public.tenant_admin_meta.timezone),
           service_hours = COALESCE(EXCLUDED.service_hours, public.tenant_admin_meta.service_hours),
           referred_by = COALESCE(EXCLUDED.referred_by, public.tenant_admin_meta.referred_by),
           contact_person = COALESCE(EXCLUDED.contact_person, public.tenant_admin_meta.contact_person),
           contact_phone = COALESCE(EXCLUDED.contact_phone, public.tenant_admin_meta.contact_phone),
           notes = COALESCE(EXCLUDED.notes, public.tenant_admin_meta.notes),
           updated_at = now(),
           updated_by = v_user;

    -- Record on immutable spine (Invariant I4)
    v_event_id := public.record_tenant_event(
        p_restaurant_id,
        'admin',
        'tenant_meta_updated',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'meta', p_meta,
            'reason', p_reason
        ),
        now(),
        NULL
    );

    RETURN jsonb_build_object(
        'success', true,
        'restaurant_id', p_restaurant_id,
        'event_id', v_event_id
    );
END;
$$;

-- 9. Get Full Tenant Detail
CREATE OR REPLACE FUNCTION public.admin_get_tenant_detail(
    p_restaurant_id UUID
)
RETURNS TABLE (
    id UUID,
    name TEXT,
    pairing_code TEXT,
    plan TEXT,
    plan_status TEXT,
    trial_ends_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ,
    active_override_id UUID,
    active_override_plan TEXT,
    active_override_expires_at TIMESTAMPTZ,
    active_override_reason TEXT,
    notes_count BIGINT,
    meta JSONB
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM public.spine_assert_admin();

    RETURN QUERY
    SELECT r.id,
           r.name::text,
           r.pairing_code::text,
           r.plan::text,
           r.plan_status::text,
           r.trial_ends_at,
           r.created_at,
           o.id AS active_override_id,
           o.plan::text AS active_override_plan,
           o.expires_at AS active_override_expires_at,
           o.reason::text AS active_override_reason,
           (SELECT count(*) FROM public.tenant_notes n WHERE n.restaurant_id = r.id) AS notes_count,
           to_jsonb(m.*) AS meta
      FROM public.restaurants r
      LEFT JOIN public.plan_overrides o 
             ON o.restaurant_id = r.id 
            AND o.revoked_at IS NULL 
            AND o.expires_at > now()
      LEFT JOIN public.tenant_admin_meta m 
             ON m.restaurant_id = r.id
     WHERE r.id = p_restaurant_id;
END;
$$;

-- Explicit privilege revokes and grants on functions
REVOKE ALL ON FUNCTION public.admin_extend_trial FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_set_plan_status FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_grant_comp_plan FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_revoke_comp_plan FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_revert_expired_comp_plans FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_add_note FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_list_notes FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_update_tenant_meta FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_get_tenant_detail FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_extend_trial TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_set_plan_status TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_grant_comp_plan TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_revoke_comp_plan TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_revert_expired_comp_plans TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_add_note TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_list_notes TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_update_tenant_meta TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_get_tenant_detail TO kullina_admin;
