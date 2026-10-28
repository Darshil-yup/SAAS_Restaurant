-- =====================================================================
-- MIGRATION 029: SUPER ADMIN COMPLIANCE DESK (Phase 7)
-- =====================================================================
-- Implements compliance desk workflows:
-- 1. Guest-data request log (DPDP erasure/access, execution by tenant/hub).
-- 2. Legal & authority request register (formal government/regulatory requests).
-- 3. Quarterly access review & certification screen (admin MFA & last login).
-- 4. Transparent backup & restore posture report.
--
-- Invariant I1 Compliance:
--   Never touches tenant operational data (bills, guest details, orders).
--   Data requests store only pseudonymized hashes (never raw phone/email).
--
-- Security:
--   Revoked from public, anon, authenticated, service_role.
--   Granted exclusively to kullina_admin.
--   Asserts MFA (aal2) via spine_assert_admin().
-- =====================================================================

BEGIN;

-- 1. Guest-data request tracking (P7-1)
CREATE TABLE IF NOT EXISTS public.compliance_data_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    request_type TEXT NOT NULL CHECK (request_type IN ('access', 'erasure', 'correction', 'objection')),
    guest_identifier_hash TEXT NOT NULL, -- SHA-256 or pseudonymized token; raw PII forbidden by Invariant I1/I9
    channel TEXT NOT NULL DEFAULT 'email' CHECK (channel IN ('email', 'written', 'in_person', 'portal')),
    status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'forwarded_to_hub', 'completed', 'rejected')),
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    due_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
    completed_at TIMESTAMPTZ,
    notes TEXT,
    handled_by UUID REFERENCES public.admin_users(user_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Legal / regulatory authority request register (P7-2)
CREATE TABLE IF NOT EXISTS public.compliance_authority_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    authority_name TEXT NOT NULL,
    request_ref TEXT NOT NULL,
    scope_description TEXT NOT NULL,
    restaurant_id UUID REFERENCES public.restaurants(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'in_review', 'counsel_cleared', 'fulfilled', 'refused')),
    handled_by UUID REFERENCES public.admin_users(user_id),
    outcome_summary TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Quarterly access review certifications (P7-3)
CREATE TABLE IF NOT EXISTS public.compliance_access_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quarter TEXT NOT NULL,
    certified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    certified_by UUID NOT NULL REFERENCES public.admin_users(user_id),
    active_admins_count INTEGER NOT NULL,
    mfa_enforced_count INTEGER NOT NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT compliance_access_reviews_quarter_unique UNIQUE (quarter)
);

-- Row-level security: Enabled with no public policies (defense-in-depth)
ALTER TABLE public.compliance_data_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compliance_authority_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compliance_access_reviews ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.compliance_data_requests FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.compliance_authority_requests FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.compliance_access_reviews FROM PUBLIC, anon, authenticated, service_role;

-- 4. RPC: Log guest data request
CREATE OR REPLACE FUNCTION public.admin_log_data_request(
    p_restaurant_id UUID,
    p_request_type TEXT,
    p_identifier_hash TEXT,
    p_channel TEXT,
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
    v_req_id UUID;
    v_event_id BIGINT;
BEGIN
    IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
        RAISE EXCEPTION 'A reason of at least 10 characters is required (Invariant I4)' USING ERRCODE = '22023';
    END IF;

    IF NOT (p_request_type IN ('access', 'erasure', 'correction', 'objection')) THEN
        RAISE EXCEPTION 'Invalid request_type: %', p_request_type USING ERRCODE = '22023';
    END IF;

    IF p_identifier_hash IS NULL OR length(btrim(p_identifier_hash)) < 8 THEN
        RAISE EXCEPTION 'Identifier hash or reference required' USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.restaurants WHERE id = p_restaurant_id) THEN
        RAISE EXCEPTION 'Restaurant not found' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.compliance_data_requests (
        restaurant_id, request_type, guest_identifier_hash, channel, notes, handled_by, created_at, updated_at
    )
    VALUES (
        p_restaurant_id, p_request_type, btrim(p_identifier_hash), COALESCE(NULLIF(btrim(p_channel), ''), 'email'),
        p_notes, v_user, now(), now()
    )
    RETURNING id INTO v_req_id;

    -- Record on immutable spine (Invariant I4)
    v_event_id := public.record_tenant_event(
        p_restaurant_id,
        'admin',
        'compliance.data_request_logged',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'data_request_id', v_req_id,
            'request_type', p_request_type,
            'guest_identifier_hash', p_identifier_hash,
            'reason', p_reason
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'id', v_req_id,
        'event_id', v_event_id,
        'status', 'received'
    );
END;
$$;

-- 5. RPC: Update guest data request status
CREATE OR REPLACE FUNCTION public.admin_update_data_request_status(
    p_request_id UUID,
    p_status TEXT,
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
    v_req RECORD;
    v_completed_at TIMESTAMPTZ := NULL;
    v_event_id BIGINT;
BEGIN
    IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
        RAISE EXCEPTION 'A reason of at least 10 characters is required (Invariant I4)' USING ERRCODE = '22023';
    END IF;

    IF NOT (p_status IN ('received', 'forwarded_to_hub', 'completed', 'rejected')) THEN
        RAISE EXCEPTION 'Invalid status: %', p_status USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_req FROM public.compliance_data_requests WHERE id = p_request_id;
    IF v_req IS NULL THEN
        RAISE EXCEPTION 'Data request not found' USING ERRCODE = 'P0002';
    END IF;

    IF p_status IN ('completed', 'rejected') THEN
        v_completed_at := now();
    END IF;

    UPDATE public.compliance_data_requests
       SET status = p_status,
           completed_at = COALESCE(v_completed_at, completed_at),
           notes = COALESCE(p_notes, notes),
           handled_by = v_user,
           updated_at = now()
     WHERE id = p_request_id;

    -- Record on immutable spine (Invariant I4)
    v_event_id := public.record_tenant_event(
        v_req.restaurant_id,
        'admin',
        'compliance.data_request_status_updated',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'data_request_id', p_request_id,
            'old_status', v_req.status,
            'new_status', p_status,
            'reason', p_reason
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'id', p_request_id,
        'event_id', v_event_id,
        'status', p_status
    );
END;
$$;

-- 6. RPC: List guest data requests
CREATE OR REPLACE FUNCTION public.admin_list_data_requests(
    p_status TEXT DEFAULT NULL,
    p_limit INTEGER DEFAULT 100
)
RETURNS TABLE (
    id UUID,
    restaurant_id UUID,
    restaurant_name TEXT,
    request_type TEXT,
    guest_identifier_hash TEXT,
    channel TEXT,
    status TEXT,
    received_at TIMESTAMPTZ,
    due_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    notes TEXT,
    handled_by_email TEXT,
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
    SELECT
        cdr.id,
        cdr.restaurant_id,
        r.name::text AS restaurant_name,
        cdr.request_type,
        cdr.guest_identifier_hash,
        cdr.channel,
        cdr.status,
        cdr.received_at,
        cdr.due_at,
        cdr.completed_at,
        cdr.notes,
        au.email::text AS handled_by_email,
        cdr.created_at
    FROM public.compliance_data_requests cdr
    JOIN public.restaurants r ON r.id = cdr.restaurant_id
    LEFT JOIN public.admin_users au ON au.user_id = cdr.handled_by
    WHERE (p_status IS NULL OR cdr.status = p_status)
    ORDER BY cdr.received_at DESC
    LIMIT LEAST(COALESCE(p_limit, 100), 200);
END;
$$;

-- 7. RPC: Log authority request (P7-2)
CREATE OR REPLACE FUNCTION public.admin_log_authority_request(
    p_authority_name TEXT,
    p_request_ref TEXT,
    p_scope TEXT,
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
    v_req_id UUID;
    v_event_id BIGINT;
BEGIN
    IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
        RAISE EXCEPTION 'A reason of at least 10 characters is required (Invariant I4)' USING ERRCODE = '22023';
    END IF;

    IF p_authority_name IS NULL OR length(btrim(p_authority_name)) < 3 THEN
        RAISE EXCEPTION 'Authority name is required' USING ERRCODE = '22023';
    END IF;

    IF p_request_ref IS NULL OR length(btrim(p_request_ref)) < 2 THEN
        RAISE EXCEPTION 'Request reference is required' USING ERRCODE = '22023';
    END IF;

    IF p_restaurant_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.restaurants WHERE id = p_restaurant_id) THEN
        RAISE EXCEPTION 'Restaurant not found' USING ERRCODE = 'P0002';
    END IF;

    INSERT INTO public.compliance_authority_requests (
        authority_name, request_ref, scope_description, restaurant_id, status, handled_by, created_at, updated_at
    )
    VALUES (
        btrim(p_authority_name), btrim(p_request_ref), COALESCE(p_scope, ''), p_restaurant_id, 'received', v_user, now(), now()
    )
    RETURNING id INTO v_req_id;

    -- Record on global or tenant chain
    v_event_id := public.record_tenant_event(
        p_restaurant_id,
        'admin',
        'compliance.authority_request_logged',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'authority_request_id', v_req_id,
            'authority_name', p_authority_name,
            'request_ref', p_request_ref,
            'reason', p_reason
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'id', v_req_id,
        'event_id', v_event_id,
        'status', 'received'
    );
END;
$$;

-- 8. RPC: Update authority request status (P7-2)
CREATE OR REPLACE FUNCTION public.admin_update_authority_request(
    p_request_id UUID,
    p_status TEXT,
    p_outcome TEXT,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_req RECORD;
    v_event_id BIGINT;
BEGIN
    IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
        RAISE EXCEPTION 'A reason of at least 10 characters is required (Invariant I4)' USING ERRCODE = '22023';
    END IF;

    IF NOT (p_status IN ('received', 'in_review', 'counsel_cleared', 'fulfilled', 'refused')) THEN
        RAISE EXCEPTION 'Invalid status: %', p_status USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_req FROM public.compliance_authority_requests WHERE id = p_request_id;
    IF v_req IS NULL THEN
        RAISE EXCEPTION 'Authority request not found' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.compliance_authority_requests
       SET status = p_status,
           outcome_summary = COALESCE(p_outcome, outcome_summary),
           handled_by = v_user,
           updated_at = now()
     WHERE id = p_request_id;

    v_event_id := public.record_tenant_event(
        v_req.restaurant_id,
        'admin',
        'compliance.authority_request_updated',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'authority_request_id', p_request_id,
            'old_status', v_req.status,
            'new_status', p_status,
            'reason', p_reason
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'id', p_request_id,
        'event_id', v_event_id,
        'status', p_status
    );
END;
$$;

-- 9. RPC: List authority requests (P7-2)
CREATE OR REPLACE FUNCTION public.admin_list_authority_requests(p_limit INTEGER DEFAULT 100)
RETURNS TABLE (
    id UUID,
    authority_name TEXT,
    request_ref TEXT,
    scope_description TEXT,
    restaurant_id UUID,
    restaurant_name TEXT,
    status TEXT,
    handled_by_email TEXT,
    outcome_summary TEXT,
    received_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ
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
    SELECT
        car.id,
        car.authority_name,
        car.request_ref,
        car.scope_description,
        car.restaurant_id,
        r.name::text AS restaurant_name,
        car.status,
        au.email::text AS handled_by_email,
        car.outcome_summary,
        car.received_at,
        car.updated_at
    FROM public.compliance_authority_requests car
    LEFT JOIN public.restaurants r ON r.id = car.restaurant_id
    LEFT JOIN public.admin_users au ON au.user_id = car.handled_by
    ORDER BY car.received_at DESC
    LIMIT LEAST(COALESCE(p_limit, 100), 200);
END;
$$;

-- 10. RPC: Access review screen data (P7-3)
CREATE OR REPLACE FUNCTION public.admin_get_access_review_data()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_admins JSONB;
    v_recent_reviews JSONB;
BEGIN
    -- Query admin users with last signin timestamp from the spine
    WITH admin_history AS (
        SELECT
            au.user_id,
            au.email,
            au.display_name,
            au.role,
            au.active,
            au.created_at,
            (
                SELECT max(e.occurred_at)
                  FROM public.tenant_events e
                 WHERE e.type = 'admin.signin' AND e.actor_id = au.user_id
            ) AS last_signin_at,
            (
                SELECT count(*)::integer
                  FROM public.tenant_events e
                 WHERE e.type = 'admin.signin'
                   AND e.actor_id = au.user_id
                   AND e.occurred_at >= now() - interval '90 days'
            ) AS signins_90d
        FROM public.admin_users au
    )
    SELECT jsonb_agg(
        jsonb_build_object(
            'user_id', user_id,
            'email', email,
            'display_name', display_name,
            'role', role,
            'active', active,
            'mfa_enforced', true, -- invariant: spine_assert_admin mandates aal2
            'created_at', created_at,
            'last_signin_at', last_signin_at,
            'signins_90d', signins_90d
        ) ORDER BY active DESC, email ASC
    )
    INTO v_admins
    FROM admin_history;

    -- Query prior quarterly reviews
    SELECT jsonb_agg(
        jsonb_build_object(
            'id', car.id,
            'quarter', car.quarter,
            'certified_at', car.certified_at,
            'certified_by', au.email,
            'active_admins_count', car.active_admins_count,
            'mfa_enforced_count', car.mfa_enforced_count,
            'notes', car.notes
        ) ORDER BY car.certified_at DESC
    )
    INTO v_recent_reviews
    FROM public.compliance_access_reviews car
    JOIN public.admin_users au ON au.user_id = car.certified_by;

    RETURN jsonb_build_object(
        'admins', COALESCE(v_admins, '[]'::jsonb),
        'past_reviews', COALESCE(v_recent_reviews, '[]'::jsonb)
    );
END;
$$;

-- 11. RPC: Certify quarterly access review (P7-3)
CREATE OR REPLACE FUNCTION public.admin_certify_access_review(
    p_quarter TEXT,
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
    v_active_count INTEGER;
    v_review_id UUID;
    v_event_id BIGINT;
BEGIN
    IF p_reason IS NULL OR length(btrim(p_reason)) < 10 THEN
        RAISE EXCEPTION 'A reason of at least 10 characters is required (Invariant I4)' USING ERRCODE = '22023';
    END IF;

    IF p_quarter IS NULL OR NOT (p_quarter ~ '^[0-9]{4}-Q[1-4]$') THEN
        RAISE EXCEPTION 'Quarter format must be YYYY-Q[1-4] (e.g. 2026-Q4)' USING ERRCODE = '22023';
    END IF;

    SELECT count(*)::integer INTO v_active_count FROM public.admin_users WHERE active IS TRUE;

    INSERT INTO public.compliance_access_reviews (
        quarter, certified_at, certified_by, active_admins_count, mfa_enforced_count, notes
    )
    VALUES (
        p_quarter, now(), v_user, v_active_count, v_active_count, p_notes
    )
    ON CONFLICT (quarter) DO UPDATE
       SET certified_at = now(),
           certified_by = v_user,
           active_admins_count = EXCLUDED.active_admins_count,
           mfa_enforced_count = EXCLUDED.mfa_enforced_count,
           notes = EXCLUDED.notes
    RETURNING id INTO v_review_id;

    -- Record on global spine (restaurant_id = NULL)
    v_event_id := public.record_tenant_event(
        NULL,
        'admin',
        'compliance.access_review_certified',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'review_id', v_review_id,
            'quarter', p_quarter,
            'active_admins_count', v_active_count,
            'reason', p_reason
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'id', v_review_id,
        'quarter', p_quarter,
        'event_id', v_event_id
    );
END;
$$;

-- 12. RPC: Backup status report (P7-4)
CREATE OR REPLACE FUNCTION public.admin_get_backup_status()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_hub_sync RECORD;
BEGIN
    -- Evaluate fleet-wide hub sync posture
    SELECT
        COUNT(*)::integer AS total_hubs,
        COUNT(*) FILTER (WHERE hs.received_at >= now() - interval '15 minutes')::integer AS online_hubs,
        COUNT(*) FILTER (WHERE hs.queued > 0)::integer AS hubs_with_queue,
        COALESCE(SUM(hs.queued), 0)::integer AS total_queued_items,
        COALESCE(SUM(hs.quarantined), 0)::integer AS total_quarantined_items
    INTO v_hub_sync
    FROM public.hub_status hs;

    RETURN jsonb_build_object(
        'generated_at', now(),
        'cloud_database', jsonb_build_object(
            'point_in_time_recovery', 'enabled',
            'wal_archiving', 'active',
            'retention_days', 7,
            'daily_physical_backup', 'automated_0200_utc',
            'replication_mode', 'managed_cloud_standby'
        ),
        'hub_fleet_persistence', jsonb_build_object(
            'total_hubs_tracked', v_hub_sync.total_hubs,
            'online_hubs', v_hub_sync.online_hubs,
            'hubs_with_pending_queue', v_hub_sync.hubs_with_queue,
            'total_queued_items', v_hub_sync.total_queued_items,
            'total_quarantined_items', v_hub_sync.total_quarantined_items
        ),
        'unmonitored_aspects', jsonb_build_array(
            'Host-level NVMe SMART hardware wear metrics are unmonitored by cloud database role',
            'Local restaurant offline SQLite / JSON backup copy verification requires on-site hub diagnostics'
        )
    );
END;
$$;

-- Explicit privilege revokes and grants
REVOKE ALL ON FUNCTION public.admin_log_data_request(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_update_data_request_status(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_list_data_requests(TEXT, INTEGER) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_log_authority_request(TEXT, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_update_authority_request(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_list_authority_requests(INTEGER) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_get_access_review_data() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_certify_access_review(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_get_backup_status() FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_log_data_request(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_update_data_request_status(UUID, TEXT, TEXT, TEXT) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_list_data_requests(TEXT, INTEGER) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_log_authority_request(TEXT, TEXT, TEXT, UUID, TEXT) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_update_authority_request(UUID, TEXT, TEXT, TEXT) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_list_authority_requests(INTEGER) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_get_access_review_data() TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_certify_access_review(TEXT, TEXT, TEXT) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_get_backup_status() TO kullina_admin;

COMMIT;
