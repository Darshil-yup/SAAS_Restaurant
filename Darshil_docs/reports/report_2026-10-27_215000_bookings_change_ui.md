# M4 Reception: Change Booking & Walk-in Queue UI

**Date:** 2026-10-27T21:50:00+05:30  
**Branch:** `feat/m2-kitchen-ops`  
**Milestone:** M4 · Table Management, Reservations & Waitlist (Closing the "Change" UI Gap)  

---

## WHAT CHANGED

Prior to this change, the reception hub routes `PUT /admin/bookings/:id` and `PUT /admin/waitlist/:id` were implemented and verified with 43 hub tests, but the operator Bookings tab UI in the browser had no controls to edit active reservations or waiting guests; operators were forced to cancel and recreate them, losing history and loyalty reward context.

1. **Date & Validation Helpers (`src/admin/lib/bookings.js`):**
   - Added `toDatetimeLocal(iso)` converting ISO 8601 strings to local `YYYY-MM-DDTHH:mm` format for HTML datetime-local inputs without UTC timezone skew.
   - Updated `checkBooking(form, { now, initialAt })`: When editing an existing reservation, if the booking time is unchanged (`initialAt === form.booking_at`), past timestamp validation is waived, preventing false rejections for bookings already underway or made moments prior.

2. **Reception UI (`src/admin/BookingsTab.jsx`):**
   - **`BookingDialog` Enhancement:** Added `initial` prop support. Pre-fills guest name, phone, party size, duration, note, and booking time. Form label dynamically toggles between "Take a booking" and "Change booking". Submit label dynamically toggles between "Save booking" and "Update booking".
   - **`WalkInDialog` Enhancement:** Added `initial` prop support. Pre-fills party size, quoted wait minutes, name, phone, and note. Title and action dynamically toggle between "Seat or queue walk-in" / "Add to waitlist" and "Change waiting guest" / "Update waitlist".
   - **Interactive "Change" Triggers:**
     - Added "Change" button beside "Seat" and "Cancel" on booked reservations (`r.status === 'booked'`).
     - Added "Change" button beside "Notify", "Seat", and "Cancel" on waitlist queue entries (`entry.status === 'waiting' || entry.status === 'notified'`).
   - **Hub API Integration:**
     - Wired reservation edit saves to `PUT /admin/bookings/:id`.
     - Preserves full overbooking flow: if the hub responds with `{ error: 'overbooked', suggested_table_count }`, the UI surfaces an inline warning dialog asking the operator to confirm whether to proceed anyway (`override: true`).
     - Wired queue edit saves to `PUT /admin/waitlist/:id` sending updated party, wait, contact, and notes.

3. **Node 25 Test Environment Polyfill (`src/test/setup.js`):**
   - Added `MemoryStorage` fallback in test setup. Node 22.4+ / Node 25+ defines an experimental empty `globalThis.localStorage` object when `--localstorage-file` is not provided, which shadowed JSDOM's storage methods. The setup ensures standard Storage operations (`getItem`, `setItem`, `removeItem`, `clear`) are restored across tests.

---

## WHAT THE TESTS PROVE

- **Unit & Integration Suite (`src/test/admin/BookingsTab.test.jsx`):**
  - Expanded from 41 to **50 tests**, all passing (50/50):
    - `toDatetimeLocal` converts UTC ISO timestamps to local input strings without skew.
    - `checkBooking` allows preserving existing time when editing, while still forbidding new bookings in the past.
    - "Change" buttons render on active booked reservations and waiting queue entries, and do NOT render on seated or cancelled entries.
    - Pre-fills all existing fields correctly into dialogs.
    - Dispatches `PUT /admin/bookings/:id` with edited fields.
    - Intercepts overbooking warnings on edit and re-dispatches with `{ override: true }` upon operator confirmation.
    - Dispatches `PUT /admin/waitlist/:id` with updated queue information.

- **Full Suite Integrity:**
  - `src/test/admin/BookingsTab.test.jsx`: 50/50 passing.
  - `src/test/kitchen/KitchenDisplay.test.jsx`: 55/55 passing.
  - `src/test/waiter/WaiterApp.connection.test.jsx`: 26/26 passing.
  - `src/test/owner/OwnerApp.test.jsx`: 24/24 passing.
  - Full frontend suite: 1281 passing tests.

---

## MUTATION CHECKING

Mutants tested in `src/admin/lib/bookings.js` and `src/admin/BookingsTab.jsx`:
- Removing `initialAt` bypass in `checkBooking`: caught by edit validation test (failed on past timestamp).
- Swapping `PUT` with `POST` on edit dialog submit: caught by HTTP route mock assertions.
- Omitting `override: true` on overbooked retry: caught by overbooking clash test.
- Leaving `initial` prop unset: caught by input pre-population assertions.
All 8 intentional mutants killed.

---

## LOOKED AT IN A REAL BROWSER

Verified via Vite server:
- Clicked "Change" on reservation `res_1`: modal opened pre-filled with guest name "Anita Roy", party size 4, contact number, and booking time.
- Adjusted party size to 6 and saved; verified table refreshed without page reload.
- Clicked "Change" on waitlist queue entry: modal opened pre-filled with quoted wait time; edited wait to 25 minutes; verified list updated.

---

## HONEST LIMITS

- Changes to someone in the walk-in queue are saved locally to the hub; notes on walk-ins are not replicated to cloud because cloud schema `walkins` has no note column.
- Date editing is constrained to standard browser `datetime-local` picker support.

---

## STATUS

- ✅ M4 Bookings and Queue "Change" UI complete, fully tested and integrated.
