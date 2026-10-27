-- =====================================================================
-- MIGRATION 024: SUPER ADMIN ALERTS & UNIFIED TIMELINE (Phase 2, P2-1 / P2-2 / P2-4)
-- =====================================================================
-- docs/SUPER_ADMIN_BUILD_SHEET.md, Phase 2.
--
--  1. THE ALERTS TABLE: `admin_alerts` tracks operational and fleet health alerts.
--     State machine: open -> acked -> resolved.
--     Deduplication by `dedupe_key` (e.g. "hub_silent_service:<restaurant_id>").
--
--  2. UNIFIED TENANT TIMELINE: `admin_tenant_timeline()` reads over the spine
--     (`tenant_events`), delivering chronological events with actors and "as of" stamps.
--
--  3. RPCs FOR DEDICATED ROLE `kullina_admin`:
--     - admin_list_alerts
--     - admin_ack_alert
--     - admin_resolve_alert
--     - admin_tenant_timeline
--     - admin_open_or_update_alert
--     - admin_auto_resolve_alert
--     - admin_token_ack_alert
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1. The Alerts Table
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID REFERENCES public.restaurants(id) ON DELETE CASCADE,
    rule TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('P1', 'P2')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acked', 'resolved')),
    dedupe_key TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    acked_at TIMESTAMPTZ,
    acked_by UUID REFERENCES public.admin_users(user_id) ON DELETE SET NULL,
    acked_by_email TEXT,
    ack_note TEXT,
    resolved_at TIMESTAMPTZ,
    resolved_by UUID REFERENCES public.admin_users(user_id) ON DELETE SET NULL,
    resolved_by_email TEXT,
    resolved_reason TEXT,
    escalation_level INTEGER NOT NULL DEFAULT 0,
    last_notified_at TIMESTAMPTZ,
    ack_token TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_alerts_status_idx ON public.admin_alerts(status, severity, opened_at DESC);
CREATE INDEX IF NOT EXISTS admin_alerts_restaurant_idx ON public.admin_alerts(restaurant_id, opened_at DESC);

-- ---------------------------------------------------------------------
-- 2. Unified Tenant Timeline RPC (P2-1)
-- ---------------------------------------------------------------------
-- Reads over the spine (tenant_events) for one restaurant, newest first.
CREATE OR REPLACE FUNCTION public.admin_tenant_timeline(
    p_restaurant_id UUID,
    p_limit INTEGER DEFAULT 50,
    p_before_seq BIGINT DEFAULT NULL
)
RETURNS TABLE (
    id BIGINT,
    chain_seq BIGINT,
    occurred_at TIMESTAMPTZ,
    source TEXT,
    type TEXT,
    actor_type TEXT,
    actor_id UUID,
    actor_email TEXT,
    request_id TEXT,
    source_ref TEXT,
    payload JSONB,
    row_hash TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_limit INTEGER := least(greatest(COALESCE(p_limit, 50), 1), 200);
BEGIN
    RETURN QUERY
    SELECT t.id, t.chain_seq, t.occurred_at, t.source::text, t.type::text,
           t.actor_type::text, t.actor_id, u.email::text, t.request_id::text,
           t.source_ref::text, t.payload, t.row_hash::text
      FROM public.tenant_events t
      LEFT JOIN public.admin_users u ON u.user_id = t.actor_id AND t.actor_type = 'admin'
     WHERE t.restaurant_id = p_restaurant_id
       AND (p_before_seq IS NULL OR t.chain_seq < p_before_seq)
     ORDER BY t.chain_seq DESC
     LIMIT v_limit;
END;
$$;

-- ---------------------------------------------------------------------
-- 3. Alert Management RPCs (P2-2, P2-4)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_alerts(
    p_status TEXT DEFAULT NULL,
    p_severity TEXT DEFAULT NULL,
    p_restaurant_id UUID DEFAULT NULL,
    p_limit INTEGER DEFAULT 100
)
RETURNS TABLE (
    id UUID,
    restaurant_id UUID,
    restaurant_name TEXT,
    rule TEXT,
    severity TEXT,
    status TEXT,
    dedupe_key TEXT,
    title TEXT,
    message TEXT,
    details JSONB,
    opened_at TIMESTAMPTZ,
    acked_at TIMESTAMPTZ,
    acked_by_email TEXT,
    ack_note TEXT,
    resolved_at TIMESTAMPTZ,
    resolved_by_email TEXT,
    resolved_reason TEXT,
    escalation_level INTEGER,
    last_notified_at TIMESTAMPTZ,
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
    v_limit INTEGER := least(greatest(COALESCE(p_limit, 100), 1), 500);
BEGIN
    RETURN QUERY
    SELECT a.id, a.restaurant_id, r.name::text AS restaurant_name,
           a.rule::text, a.severity::text, a.status::text, a.dedupe_key::text,
           a.title::text, a.message::text, a.details, a.opened_at, a.acked_at,
           a.acked_by_email::text, a.ack_note::text, a.resolved_at,
           a.resolved_by_email::text, a.resolved_reason::text,
           a.escalation_level, a.last_notified_at, a.created_at
      FROM public.admin_alerts a
      LEFT JOIN public.restaurants r ON r.id = a.restaurant_id
     WHERE (p_status IS NULL OR a.status = p_status)
       AND (p_severity IS NULL OR a.severity = p_severity)
       AND (p_restaurant_id IS NULL OR a.restaurant_id = p_restaurant_id)
     ORDER BY
        CASE WHEN a.status = 'open' THEN 0 WHEN a.status = 'acked' THEN 1 ELSE 2 END,
        CASE WHEN a.severity = 'P1' THEN 0 ELSE 1 END,
        a.opened_at DESC
     LIMIT v_limit;
END;
$$;

-- Acknowledge an alert interactively (must be active admin with MFA)
CREATE OR REPLACE FUNCTION public.admin_ack_alert(
    p_alert_id UUID,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_email TEXT;
    v_alert public.admin_alerts%ROWTYPE;
BEGIN
    SELECT email INTO v_email FROM public.admin_users WHERE user_id = v_user;
    SELECT * INTO v_alert FROM public.admin_alerts WHERE id = p_alert_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Alert not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_alert.status = 'resolved' THEN
        RAISE EXCEPTION 'Cannot acknowledge a resolved alert.' USING ERRCODE = '22000';
    END IF;

    UPDATE public.admin_alerts
       SET status = 'acked',
           acked_at = now(),
           acked_by = v_user,
           acked_by_email = v_email,
           ack_note = COALESCE(p_note, ack_note),
           updated_at = now()
     WHERE id = p_alert_id;

    -- Record on the spine (invariant I4)
    PERFORM public.record_tenant_event(
        v_alert.restaurant_id,
        'admin',
        'alert_acked',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'alert_id', p_alert_id,
            'rule', v_alert.rule,
            'severity', v_alert.severity,
            'note', p_note
        ),
        now(),
        NULL
    );

    RETURN jsonb_build_object('success', true, 'status', 'acked');
END;
$$;

-- Resolve an alert interactively
CREATE OR REPLACE FUNCTION public.admin_resolve_alert(
    p_alert_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_email TEXT;
    v_alert public.admin_alerts%ROWTYPE;
BEGIN
    SELECT email INTO v_email FROM public.admin_users WHERE user_id = v_user;
    SELECT * INTO v_alert FROM public.admin_alerts WHERE id = p_alert_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Alert not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_alert.status = 'resolved' THEN
        RETURN jsonb_build_object('success', true, 'status', 'resolved');
    END IF;

    UPDATE public.admin_alerts
       SET status = 'resolved',
           resolved_at = now(),
           resolved_by = v_user,
           resolved_by_email = v_email,
           resolved_reason = COALESCE(p_reason, 'Resolved by administrator.'),
           updated_at = now()
     WHERE id = p_alert_id;

    -- Record on the spine
    PERFORM public.record_tenant_event(
        v_alert.restaurant_id,
        'admin',
        'alert_resolved',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'alert_id', p_alert_id,
            'rule', v_alert.rule,
            'severity', v_alert.severity,
            'reason', COALESCE(p_reason, 'Resolved by administrator.')
        ),
        now(),
        NULL
    );

    RETURN jsonb_build_object('success', true, 'status', 'resolved');
END;
$$;

-- ---------------------------------------------------------------------
-- 4. Engine Helper RPCs (for Alert Engine Worker)
-- ---------------------------------------------------------------------
-- Open or update an alert
CREATE OR REPLACE FUNCTION public.admin_open_or_update_alert(
    p_restaurant_id UUID,
    p_rule TEXT,
    p_severity TEXT,
    p_dedupe_key TEXT,
    p_title TEXT,
    p_message TEXT,
    p_details JSONB DEFAULT '{}'::jsonb,
    p_ack_token TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_existing public.admin_alerts%ROWTYPE;
    v_id UUID;
    v_is_new BOOLEAN := false;
BEGIN
    SELECT * INTO v_existing FROM public.admin_alerts WHERE dedupe_key = p_dedupe_key FOR UPDATE;

    IF FOUND THEN
        IF v_existing.status = 'resolved' THEN
            -- Re-open if previously resolved and condition reoccurs
            UPDATE public.admin_alerts
               SET status = 'open',
                   severity = p_severity,
                   title = p_title,
                   message = p_message,
                   details = p_details,
                   opened_at = now(),
                   acked_at = NULL,
                   acked_by = NULL,
                   acked_by_email = NULL,
                   ack_note = NULL,
                   resolved_at = NULL,
                   resolved_by = NULL,
                   resolved_by_email = NULL,
                   resolved_reason = NULL,
                   escalation_level = 0,
                   last_notified_at = NULL,
                   ack_token = COALESCE(p_ack_token, ack_token),
                   updated_at = now()
             WHERE id = v_existing.id
             RETURNING id INTO v_id;
             v_is_new := true;
        ELSE
            -- Update details while open or acked
            UPDATE public.admin_alerts
               SET message = p_message,
                   details = p_details,
                   ack_token = COALESCE(p_ack_token, ack_token),
                   updated_at = now()
             WHERE id = v_existing.id
             RETURNING id INTO v_id;
        END IF;
    ELSE
        INSERT INTO public.admin_alerts (
            restaurant_id, rule, severity, dedupe_key, title, message, details, ack_token
        ) VALUES (
            p_restaurant_id, p_rule, p_severity, p_dedupe_key, p_title, p_message, p_details, p_ack_token
        )
        RETURNING id INTO v_id;
        v_is_new := true;
    END IF;

    IF v_is_new THEN
        -- Record on the spine
        PERFORM public.record_tenant_event(
            p_restaurant_id,
            'system',
            'alert_opened',
            'system',
            NULL,
            NULL,
            jsonb_build_object(
                'alert_id', v_id,
                'rule', p_rule,
                'severity', p_severity,
                'title', p_title
            ),
            now(),
            p_dedupe_key
        );
    END IF;

    RETURN jsonb_build_object('id', v_id, 'is_new', v_is_new);
END;
$$;

-- Auto-resolve an alert when condition clears
CREATE OR REPLACE FUNCTION public.admin_auto_resolve_alert(
    p_dedupe_key TEXT,
    p_reason TEXT DEFAULT 'Condition cleared.'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_alert public.admin_alerts%ROWTYPE;
BEGIN
    SELECT * INTO v_alert FROM public.admin_alerts WHERE dedupe_key = p_dedupe_key FOR UPDATE;
    IF NOT FOUND OR v_alert.status = 'resolved' THEN
        RETURN jsonb_build_object('resolved', false);
    END IF;

    UPDATE public.admin_alerts
       SET status = 'resolved',
           resolved_at = now(),
           resolved_reason = p_reason,
           updated_at = now()
     WHERE id = v_alert.id;

    -- Record auto-resolve on spine
    PERFORM public.record_tenant_event(
        v_alert.restaurant_id,
        'system',
        'alert_resolved',
        'system',
        NULL,
        NULL,
        jsonb_build_object(
            'alert_id', v_alert.id,
            'rule', v_alert.rule,
            'severity', v_alert.severity,
            'reason', p_reason
        ),
        now(),
        NULL
    );

    RETURN jsonb_build_object('resolved', true, 'alert_id', v_alert.id);
END;
$$;

-- Signed one-tap acknowledge (token verification)
CREATE OR REPLACE FUNCTION public.admin_token_ack_alert(
    p_alert_id UUID,
    p_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_alert public.admin_alerts%ROWTYPE;
BEGIN
    IF p_token IS NULL OR trim(p_token) = '' THEN
        RAISE EXCEPTION 'Invalid token.' USING ERRCODE = '28000';
    END IF;

    SELECT * INTO v_alert FROM public.admin_alerts WHERE id = p_alert_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Alert not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_alert.ack_token IS NULL OR v_alert.ack_token <> p_token THEN
        RAISE EXCEPTION 'Token does not match.' USING ERRCODE = '28000';
    END IF;

    IF v_alert.status = 'resolved' THEN
        RETURN jsonb_build_object('success', true, 'status', 'resolved');
    END IF;

    UPDATE public.admin_alerts
       SET status = 'acked',
           acked_at = now(),
           acked_by_email = 'one-tap-link',
           ack_note = 'Acknowledged via one-tap link',
           updated_at = now()
     WHERE id = p_alert_id;

    -- Record on the spine
    PERFORM public.record_tenant_event(
        v_alert.restaurant_id,
        'system',
        'alert_acked',
        'system',
        NULL,
        NULL,
        jsonb_build_object(
            'alert_id', p_alert_id,
            'rule', v_alert.rule,
            'severity', v_alert.severity,
            'channel', 'one_tap_link'
        ),
        now(),
        NULL
    );

    RETURN jsonb_build_object('success', true, 'status', 'acked');
END;
$$;

-- ---------------------------------------------------------------------
-- 5. Privileges and Access Control
-- ---------------------------------------------------------------------
ALTER TABLE public.admin_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_alerts FROM PUBLIC, anon, authenticated, service_role, kullina_admin;

REVOKE ALL ON FUNCTION public.admin_tenant_timeline(UUID, INTEGER, BIGINT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_list_alerts(TEXT, TEXT, UUID, INTEGER) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_ack_alert(UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_resolve_alert(UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_open_or_update_alert(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_auto_resolve_alert(TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_token_ack_alert(UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.admin_tenant_timeline(UUID, INTEGER, BIGINT) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_list_alerts(TEXT, TEXT, UUID, INTEGER) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_ack_alert(UUID, TEXT) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_resolve_alert(UUID, TEXT) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_open_or_update_alert(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB, TEXT) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_auto_resolve_alert(TEXT, TEXT) TO kullina_admin;
GRANT EXECUTE ON FUNCTION public.admin_token_ack_alert(UUID, TEXT) TO kullina_admin;

COMMIT;
