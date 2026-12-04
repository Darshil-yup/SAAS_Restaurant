-- =====================================================================
-- MIGRATION 026: THE OWNER RESETS A MANAGER'S FORGOTTEN PIN (§4.7)
-- =====================================================================
-- Run once in the Supabase SQL editor after 025; safe to re-run.
--
-- A manager's PIN approves voids, refunds, cancelling the subscription and staff changes at the reception laptop. If the only
-- manager forgets it, nobody at the restaurant can approve those, and nobody there should be able to get round that. The owner can,
-- from the owner view:
--
--   1. The owner's page makes a one-time code, shows it to the owner, and sends a REQUEST: the manager's name and the code's sha256.
--   2. The restaurant's hub collects the request (pending_manager_pin_resets()), clears that manager's PIN, and puts the hash on them
--      as an invite. It marks the request done or failed, with a sentence for the owner, and wipes the hash.
--   3. The manager types the code on a waiter handset and chooses a new PIN.
--
-- No PIN, and no hash of a PIN, is ever in the cloud. The CODE's hash is, until the hub collects it, and it is readable by no login:
-- the hub and the owner share the `authenticated` role, so the column is taken out of what that role may SELECT and the hub is handed
-- it by a SECURITY DEFINER function that answers only the restaurant's own hub identity (role 'kitchen').
--
-- Only an owner may ask (not a manager: one manager does not reset another), only for their own restaurant, and only the hub may mark
-- a request handled. `requested_by` is filled in by the database.
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.manager_pin_resets (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id  UUID NOT NULL REFERENCES public.restaurants(id) ON DELETE CASCADE,
    manager_name   VARCHAR(60) NOT NULL,
    code_hash      TEXT,
    requested_by   UUID DEFAULT auth.uid(),
    status         TEXT NOT NULL DEFAULT 'pending',
    result         VARCHAR(200),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    handled_at     TIMESTAMPTZ,

    CONSTRAINT manager_pin_resets_name_check   CHECK (length(trim(manager_name)) BETWEEN 1 AND 60),
    CONSTRAINT manager_pin_resets_hash_check   CHECK (code_hash IS NULL OR code_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT manager_pin_resets_status_check CHECK (status IN ('pending', 'done', 'failed')),
    -- A request waiting for the hub has a code to give it; a handled one has had its hash wiped.
    CONSTRAINT manager_pin_resets_hash_state   CHECK ((status = 'pending') = (code_hash IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_manager_pin_resets_restaurant
    ON public.manager_pin_resets (restaurant_id, created_at);

ALTER TABLE public.manager_pin_resets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.manager_pin_resets FROM anon, authenticated;
GRANT SELECT (id, restaurant_id, manager_name, requested_by, status, result, created_at, handled_at) ON public.manager_pin_resets TO authenticated;
GRANT INSERT (restaurant_id, manager_name, code_hash) ON public.manager_pin_resets TO authenticated;
GRANT UPDATE (status, result, handled_at, code_hash) ON public.manager_pin_resets TO authenticated;

DROP POLICY IF EXISTS "Tenant read for manager_pin_resets"   ON public.manager_pin_resets;
DROP POLICY IF EXISTS "Owner asks for manager_pin_resets"    ON public.manager_pin_resets;
DROP POLICY IF EXISTS "Hub settles manager_pin_resets"       ON public.manager_pin_resets;

CREATE POLICY "Tenant read for manager_pin_resets" ON public.manager_pin_resets FOR SELECT
    USING (restaurant_id = public.current_restaurant_id());
CREATE POLICY "Owner asks for manager_pin_resets" ON public.manager_pin_resets FOR INSERT
    WITH CHECK (restaurant_id = public.current_restaurant_id() AND public.current_staff_role() = 'owner');
CREATE POLICY "Hub settles manager_pin_resets" ON public.manager_pin_resets FOR UPDATE
    USING (restaurant_id = public.current_restaurant_id() AND public.current_staff_role() = 'kitchen')
    WITH CHECK (restaurant_id = public.current_restaurant_id() AND public.current_staff_role() = 'kitchen');

-- The one way to the hash: the requests waiting for THIS hub, to this hub's identity only. Anyone else gets no rows.
CREATE OR REPLACE FUNCTION public.pending_manager_pin_resets()
RETURNS TABLE (id UUID, manager_name VARCHAR, code_hash TEXT, created_at TIMESTAMPTZ)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT m.id, m.manager_name, m.code_hash, m.created_at
      FROM public.manager_pin_resets m
     WHERE public.current_staff_role() = 'kitchen'
       AND m.restaurant_id = public.current_restaurant_id()
       AND m.status = 'pending'
     ORDER BY m.created_at
     LIMIT 50;
$$;

REVOKE ALL ON FUNCTION public.pending_manager_pin_resets() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pending_manager_pin_resets() TO authenticated;

COMMIT;
