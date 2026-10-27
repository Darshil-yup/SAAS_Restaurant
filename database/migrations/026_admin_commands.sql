-- ============================================================================
-- Migration 026: Super Admin Hub Commands & Acknowledgement (Phase 4, P4-1)
--
-- Table:
--   - admin_commands: tracks commands requested by founders, delivered to hubs via
--     heartbeat, and acknowledged or failed by the hub executor.
--
-- RPC Functions:
--   - admin_create_command(restaurant_id, command, payload, reason, expires_in_hours)
--   - admin_list_commands(restaurant_id, status, limit)
--   - admin_expire_commands()
--   - hub_poll_commands(restaurant_id)
--   - hub_ack_command(command_id, status, result)
--
-- Invariants enforced:
--   - I1: No command ever touches or edits bills, invoices, cash-ups, guests, or orders.
--   - I3: Every command requested is attributed to a founder user.
--   - I4: Every command carries a reason >= 10 characters and logs to the spine in-transaction.
--   - I5: Spine events are append-only.
--   - I6: Actions on a hub are requests: requested -> delivered -> acked/failed/expired.
--   - I9: Counts, times, configurations, and redacted logs only (never secrets, PINs, or guest data).
-- ============================================================================

-- 1. Table: admin_commands
CREATE TABLE IF NOT EXISTS public.admin_commands (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    command VARCHAR(60) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'delivered', 'acked', 'failed', 'expired')),
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    result JSONB,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    delivered_at TIMESTAMPTZ,
    acked_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    reason TEXT NOT NULL CHECK (length(trim(reason)) >= 10),
    requested_by UUID NOT NULL REFERENCES auth.users(id)
);

CREATE INDEX IF NOT EXISTS idx_admin_commands_tenant_status 
    ON public.admin_commands(restaurant_id, status);

CREATE INDEX IF NOT EXISTS idx_admin_commands_pending 
    ON public.admin_commands(restaurant_id, expires_at) 
    WHERE status IN ('requested', 'delivered');

-- RLS: Default-deny
ALTER TABLE public.admin_commands ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.admin_commands FROM PUBLIC, anon, authenticated, kullina_admin;
GRANT SELECT, INSERT, UPDATE ON public.admin_commands TO service_role;

-- ============================================================================
-- Internal Authorization Helper for Hub Endpoints
-- ============================================================================
CREATE OR REPLACE FUNCTION public.hub_assert_tenant(p_restaurant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_claims JSONB;
    v_role TEXT;
    v_rest_claim TEXT;
BEGIN
    IF current_user = 'service_role' THEN
        RETURN;
    END IF;

    BEGIN
        v_claims := NULLIF(current_setting('request.jwt.claims', true), '')::jsonb;
    EXCEPTION WHEN OTHERS THEN
        v_claims := NULL;
    END;

    v_role := v_claims ->> 'role';
    v_rest_claim := v_claims ->> 'restaurant_id';

    IF v_role = 'kitchen' AND v_rest_claim = p_restaurant_id::text THEN
        RETURN;
    END IF;

    IF auth.uid() IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.staff_users WHERE restaurant_id = p_restaurant_id AND user_id = auth.uid() AND role IN ('owner', 'manager')
    ) THEN
        RETURN;
    END IF;

    RAISE EXCEPTION 'access denied: device not authorized for restaurant %', p_restaurant_id USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.hub_assert_tenant(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_assert_tenant(UUID) TO authenticated, service_role;

-- ============================================================================
-- RPC Functions
-- ============================================================================

-- 1. Create Command (Founder Only, MFA Required)
CREATE OR REPLACE FUNCTION public.admin_create_command(
    p_restaurant_id UUID,
    p_command VARCHAR,
    p_payload JSONB DEFAULT '{}'::jsonb,
    p_reason TEXT DEFAULT '',
    p_expires_in_hours INT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
    v_clean_reason TEXT := trim(COALESCE(p_reason, ''));
    v_cmd_id UUID;
    v_expires_at TIMESTAMPTZ;
    v_event_id BIGINT;
    v_hours INT;
BEGIN
    IF length(v_clean_reason) < 10 THEN
        RAISE EXCEPTION 'A reason of at least 10 characters is required (Invariant I4).' USING ERRCODE = '22000';
    END IF;

    IF p_command NOT IN ('force_resync', 'request_diagnostics') THEN
        RAISE EXCEPTION 'Command % is not in the allowed command set.', p_command USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.restaurants WHERE id = p_restaurant_id) THEN
        RAISE EXCEPTION 'Restaurant not found' USING ERRCODE = 'P0002';
    END IF;

    v_hours := COALESCE(p_expires_in_hours, CASE WHEN p_command = 'request_diagnostics' THEN 24 ELSE 1 END);
    v_expires_at := now() + (v_hours || ' hours')::interval;

    INSERT INTO public.admin_commands (
        restaurant_id,
        command,
        status,
        payload,
        expires_at,
        reason,
        requested_by
    ) VALUES (
        p_restaurant_id,
        p_command,
        'requested',
        COALESCE(p_payload, '{}'::jsonb),
        v_expires_at,
        v_clean_reason,
        v_user
    ) RETURNING id INTO v_cmd_id;

    v_event_id := public.record_tenant_event(
        p_restaurant_id,
        'admin',
        'command_requested',
        'admin',
        v_user,
        NULL,
        jsonb_build_object(
            'command_id', v_cmd_id,
            'command', p_command,
            'payload', COALESCE(p_payload, '{}'::jsonb),
            'reason', v_clean_reason,
            'expires_at', v_expires_at
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'command_id', v_cmd_id,
        'event_id', v_event_id,
        'status', 'requested',
        'expires_at', v_expires_at
    );
END;
$$;

-- 2. Sweep Expired Commands
CREATE OR REPLACE FUNCTION public.admin_expire_commands()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row RECORD;
    v_count INT := 0;
BEGIN
    FOR v_row IN
        UPDATE public.admin_commands
        SET status = 'expired'
        WHERE status IN ('requested', 'delivered')
          AND expires_at < now()
        RETURNING id, restaurant_id, command
    LOOP
        PERFORM public.record_tenant_event(
            v_row.restaurant_id,
            'system',
            'command_expired',
            'system',
            NULL,
            NULL,
            jsonb_build_object(
                'command_id', v_row.id,
                'command', v_row.command
            )
        );
        v_count := v_count + 1;
    END LOOP;

    RETURN v_count;
END;
$$;

-- 3. List Commands (Founder Only, MFA Required)
CREATE OR REPLACE FUNCTION public.admin_list_commands(
    p_restaurant_id UUID,
    p_status VARCHAR DEFAULT NULL,
    p_limit INT DEFAULT 50
)
RETURNS TABLE (
    id UUID,
    restaurant_id UUID,
    command VARCHAR,
    status VARCHAR,
    payload JSONB,
    result JSONB,
    requested_at TIMESTAMPTZ,
    delivered_at TIMESTAMPTZ,
    acked_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    reason TEXT,
    requested_by_email TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_user UUID := public.spine_assert_admin();
BEGIN
    -- Sweep expired commands first
    PERFORM public.admin_expire_commands();

    RETURN QUERY
    SELECT 
        c.id,
        c.restaurant_id,
        c.command,
        c.status,
        c.payload,
        c.result,
        c.requested_at,
        c.delivered_at,
        c.acked_at,
        c.expires_at,
        c.reason,
        u.email::TEXT AS requested_by_email
    FROM public.admin_commands c
    LEFT JOIN auth.users u ON u.id = c.requested_by
    WHERE c.restaurant_id = p_restaurant_id
      AND (p_status IS NULL OR c.status = p_status)
    ORDER BY c.requested_at DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
END;
$$;

-- 4. Hub Poll Commands (Callable by authenticated kitchen device or service_role)
CREATE OR REPLACE FUNCTION public.hub_poll_commands(p_restaurant_id UUID)
RETURNS TABLE (
    id UUID,
    command VARCHAR,
    payload JSONB,
    expires_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_row RECORD;
BEGIN
    -- Assert authorization
    PERFORM public.hub_assert_tenant(p_restaurant_id);

    -- Sweep expired commands
    PERFORM public.admin_expire_commands();

    -- Mark requested commands as delivered and log to spine
    FOR v_row IN
        SELECT c.id, c.command
        FROM public.admin_commands c
        WHERE c.restaurant_id = p_restaurant_id
          AND c.status = 'requested'
          AND c.expires_at >= now()
        ORDER BY c.requested_at ASC
    LOOP
        UPDATE public.admin_commands
        SET status = 'delivered',
            delivered_at = now()
        WHERE public.admin_commands.id = v_row.id;

        PERFORM public.record_tenant_event(
            p_restaurant_id,
            'hub',
            'command_delivered',
            'system',
            NULL,
            NULL,
            jsonb_build_object(
                'command_id', v_row.id,
                'command', v_row.command
            )
        );
    END LOOP;

    -- Return all pending/active commands (requested or delivered) that haven't been acked yet
    RETURN QUERY
    SELECT c.id, c.command, c.payload, c.expires_at
    FROM public.admin_commands c
    WHERE c.restaurant_id = p_restaurant_id
      AND c.status IN ('requested', 'delivered')
      AND c.expires_at >= now()
    ORDER BY c.requested_at ASC;
END;
$$;

-- 5. Hub Acknowledge Command (Callable by authenticated kitchen device or service_role)
CREATE OR REPLACE FUNCTION public.hub_ack_command(
    p_command_id UUID,
    p_status VARCHAR,
    p_result JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_cmd public.admin_commands%ROWTYPE;
BEGIN
    IF p_status NOT IN ('acked', 'failed') THEN
        RAISE EXCEPTION 'Invalid ack status %: must be acked or failed', p_status USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_cmd FROM public.admin_commands WHERE id = p_command_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Command % not found', p_command_id USING ERRCODE = 'P0002';
    END IF;

    -- Assert authorization
    PERFORM public.hub_assert_tenant(v_cmd.restaurant_id);

    UPDATE public.admin_commands
    SET status = p_status,
        acked_at = now(),
        result = COALESCE(p_result, '{}'::jsonb)
    WHERE id = p_command_id;

    PERFORM public.record_tenant_event(
        v_cmd.restaurant_id,
        'hub',
        CASE WHEN p_status = 'acked' THEN 'command_acked' ELSE 'command_failed' END,
        'hub',
        NULL,
        NULL,
        jsonb_build_object(
            'command_id', p_command_id,
            'command', v_cmd.command,
            'status', p_status,
            'result', COALESCE(p_result, '{}'::jsonb)
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'command_id', p_command_id,
        'status', p_status
    );
END;
$$;

-- ============================================================================
-- Explicit Permissions
-- ============================================================================
REVOKE ALL ON FUNCTION public.admin_create_command, public.admin_list_commands, public.admin_expire_commands FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_create_command, public.admin_list_commands, public.admin_expire_commands TO kullina_admin;

REVOKE ALL ON FUNCTION public.hub_poll_commands, public.hub_ack_command FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hub_poll_commands, public.hub_ack_command TO authenticated, service_role;
