-- =====================================================================
-- MIGRATION 027: THE BOOKING PAGE KNOWS WHEN THE RESTAURANT IS OPEN (§4.6)
-- =====================================================================
-- Run once in the Supabase SQL editor after 026; safe to re-run.
--
-- Until now a guest could ask for a table at three in the morning or on a day the restaurant is shut, and staff had to decline it.
-- The restaurant now sets the times a guest may ask for (and the dates it is closed) in the Bookings tab; the hub writes them here,
-- on its own page's row, and the operator service reads them to refuse a request outside them and to show them on the page.
--
--   hours  JSONB, or NULL for "any time" (as before):
--          { "time_zone": "Asia/Kolkata", "days": { "sun": [["12:00","15:00"],["19:00","23:00"]], "mon": [], ... },
--            "closed": ["2026-12-25"] }
--          The hub checks the shape (hub_server/lib/openingHours.js); the database only insists it is an object and a small one, and
--          the operator service reads it with the same rules and ignores hours it cannot read rather than turning every guest away.
--
-- Who may do what is unchanged from 020: the hub (role 'kitchen') writes its own page's row, an owner or manager may read it, anon
-- nothing. The grants there are on the whole table, so they cover the new column.
-- =====================================================================

BEGIN;

ALTER TABLE public.booking_pages ADD COLUMN IF NOT EXISTS hours JSONB;

ALTER TABLE public.booking_pages DROP CONSTRAINT IF EXISTS booking_pages_hours_check;
ALTER TABLE public.booking_pages ADD CONSTRAINT booking_pages_hours_check
    CHECK (hours IS NULL OR (jsonb_typeof(hours) = 'object' AND octet_length(hours::text) <= 4000));

COMMIT;
