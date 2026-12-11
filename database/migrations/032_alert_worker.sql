-- =====================================================================
-- MIGRATION 032: THE ALERT WORKER'S OWN ROLE (Phase 2, P2-3)
-- =====================================================================
-- Migration 024 built the alert inbox and the admin_* functions, but every one of them starts with spine_assert_admin(), which wants a
-- signed-in human at the second factor. A background process has no such session, so nothing could ever open an alert.
--
-- This gives the worker its own identity, as decision D1 gave the console one:
--   * `kullina_alerts` is NOLOGIN here. A person gives it a password by hand, once, and never in the repository:
--         ALTER ROLE kullina_alerts LOGIN PASSWORD '...';
--   * It holds no privilege on any table. It may run exactly four functions: read the fleet, list the alerts still unresolved, open or
--     update one, and close one. It cannot call anything the console can (admin_*), and the console's role cannot call these.
--   * Every alert it opens or closes leaves an event on the restaurant's chain, as the console's own actions do (invariant I4).
--
-- Not here: paging. There is no channel to send through yet (docs/SUPER_ADMIN.md, "Never run on a hosted project").
-- =====================================================================

BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kullina_alerts') THEN
        CREATE ROLE kullina_alerts NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO kullina_alerts;

-- The whole fleet, one JSON object per restaurant: what the rules read, plus the hours the restaurant is open.
CREATE OR REPLACE FUNCTION public.alert_worker_fleet()
RETURNS SETOF JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT to_jsonb(t) || jsonb_build_object('service_hours', m.service_hours, 'timezone', m.timezone)
      FROM public.ops_tenants t
      LEFT JOIN public.tenant_admin_meta m ON m.restaurant_id = t.restaurant_id
$$;

-- The keys of the alerts that are still open or acknowledged, so the worker can close the ones whose condition has cleared.
CREATE OR REPLACE FUNCTION public.alert_worker_unresolved()
RETURNS SETOF TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT dedupe_key FROM public.admin_alerts WHERE status <> 'resolved'
$$;

-- Opens an alert, or refreshes one that is already open or acknowledged. A resolved one whose condition has come back is opened again.
-- (admin_open_or_update_alert records its event under the alert's key as the unique reference, so a second opening of the same alert
-- would collide; here the reference carries the time of the opening.)
CREATE OR REPLACE FUNCTION public.alert_worker_open(
    p_restaurant_id UUID, p_rule TEXT, p_severity TEXT, p_dedupe_key TEXT,
    p_title TEXT, p_message TEXT, p_details JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_existing public.admin_alerts%ROWTYPE;
    v_id UUID;
    v_opened BOOLEAN := false;
BEGIN
    SELECT * INTO v_existing FROM public.admin_alerts WHERE dedupe_key = p_dedupe_key FOR UPDATE;

    IF FOUND AND v_existing.status <> 'resolved' THEN
        UPDATE public.admin_alerts SET message = p_message, details = COALESCE(p_details, '{}'::jsonb), updated_at = now()
         WHERE id = v_existing.id RETURNING id INTO v_id;
    ELSIF FOUND THEN
        UPDATE public.admin_alerts
           SET status = 'open', severity = p_severity, title = p_title, message = p_message, details = COALESCE(p_details, '{}'::jsonb),
               opened_at = now(), acked_at = NULL, acked_by = NULL, acked_by_email = NULL, ack_note = NULL,
               resolved_at = NULL, resolved_by = NULL, resolved_by_email = NULL, resolved_reason = NULL,
               escalation_level = 0, last_notified_at = NULL, updated_at = now()
         WHERE id = v_existing.id RETURNING id INTO v_id;
        v_opened := true;
    ELSE
        INSERT INTO public.admin_alerts (restaurant_id, rule, severity, dedupe_key, title, message, details)
        VALUES (p_restaurant_id, p_rule, p_severity, p_dedupe_key, p_title, p_message, COALESCE(p_details, '{}'::jsonb))
        RETURNING id INTO v_id;
        v_opened := true;
    END IF;

    IF v_opened THEN
        PERFORM public.record_tenant_event(
            p_restaurant_id, 'system', 'alert_opened', 'system', NULL, NULL,
            jsonb_build_object('alert_id', v_id, 'rule', p_rule, 'severity', p_severity, 'title', p_title),
            now(), p_dedupe_key || '@' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint
        );
    END IF;

    RETURN jsonb_build_object('id', v_id, 'is_new', v_opened);
END;
$$;

-- Closes an alert whose condition has cleared. One already resolved, or unknown, is left as it is.
CREATE OR REPLACE FUNCTION public.alert_worker_resolve(p_dedupe_key TEXT, p_reason TEXT DEFAULT 'Condition cleared.')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_alert public.admin_alerts%ROWTYPE;
BEGIN
    SELECT * INTO v_alert FROM public.admin_alerts WHERE dedupe_key = p_dedupe_key FOR UPDATE;
    IF NOT FOUND OR v_alert.status = 'resolved' THEN
        RETURN jsonb_build_object('resolved', false);
    END IF;

    UPDATE public.admin_alerts
       SET status = 'resolved', resolved_at = now(), resolved_reason = p_reason, updated_at = now()
     WHERE id = v_alert.id;

    PERFORM public.record_tenant_event(
        v_alert.restaurant_id, 'system', 'alert_resolved', 'system', NULL, NULL,
        jsonb_build_object('alert_id', v_alert.id, 'rule', v_alert.rule, 'severity', v_alert.severity, 'reason', p_reason),
        now(), NULL
    );
    RETURN jsonb_build_object('resolved', true, 'alert_id', v_alert.id);
END;
$$;

-- The role may run these four and nothing else: every other caller is shut out, whatever a project's default privileges say.
REVOKE ALL ON FUNCTION public.alert_worker_fleet() FROM PUBLIC, anon, authenticated, service_role, kullina_admin;
REVOKE ALL ON FUNCTION public.alert_worker_unresolved() FROM PUBLIC, anon, authenticated, service_role, kullina_admin;
REVOKE ALL ON FUNCTION public.alert_worker_open(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated, service_role, kullina_admin;
REVOKE ALL ON FUNCTION public.alert_worker_resolve(TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role, kullina_admin;

GRANT EXECUTE ON FUNCTION public.alert_worker_fleet() TO kullina_alerts;
GRANT EXECUTE ON FUNCTION public.alert_worker_unresolved() TO kullina_alerts;
GRANT EXECUTE ON FUNCTION public.alert_worker_open(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO kullina_alerts;
GRANT EXECUTE ON FUNCTION public.alert_worker_resolve(TEXT, TEXT) TO kullina_alerts;

COMMIT;
