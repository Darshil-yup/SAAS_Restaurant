# Changelog

All notable changes to Kullina are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

There are no tagged releases yet, so everything since the first commit is grouped by the milestone it belongs to, newest
first, and the work not yet merged to `main` is under **Unreleased**. Each entry points at the report in
`Darshil_docs/reports/` that has the reasoning, the tests and the numbers; `docs/ROADMAP.md` is the map of what is shipped
and what is not.

## [Unreleased]

Everything on `feat/m2-kitchen-ops` (pull request #1) that is not yet on `main`.

### Added
- **A Windows installer for the hub** (ROADMAP §4.9; `hub_server/installer/`, `hub_server/supervisor.js`, `hub_server/scripts/package-hub.mjs`, `npm run package:hub`): a folder with its own Node and only the hub's packages; double-click "Install Kullina Hub.cmd" and the hub runs at boot as LOCAL SERVICE (on battery too), is restarted when it stops, logs to a rolling file, and is reachable only from the local network, with the restaurant's data, settings and logs in `C:\ProgramData\Kullina\Hub` apart from the program. Installing again updates it and keeps the data; `-ImportFrom` moves a hub that was run by hand; uninstalling keeps the data unless asked. 8 hub tests; the packaged supervisor and hub were run by hand and restarted the hub after it was killed. Not yet installed with administrator rights on a real laptop; updates are not signed or fetched.
- **A captcha on the public booking page** (ROADMAP §4.6; `signup_server/lib/turnstile.js`): Cloudflare Turnstile. With `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` set on the operator service, the page shows Cloudflare's widget and a request is taken only with a token Cloudflare accepts; if Cloudflare cannot be asked, nothing is taken. A failed check costs the guest none of their turns, a mistake in the form keeps their token, and the page's security policy lets in Cloudflare only while the check is on. Without the keys nothing changes. 12 hub tests, 6 page tests; tried in a browser with Cloudflare's test keys.
- **Opening hours on the public booking page** (ROADMAP §4.6; migration `027_booking_hours.sql`, `hub_server/lib/openingHours.js`, `src/admin/BookingHours.jsx`): reception sets the times a guest may ask for, day by day (lunch and dinner, a night past midnight) and the dates the restaurant is closed, in the Bookings tab. The hub adds its own time zone and keeps them on the page in the cloud (`PUT /admin/booking-page/hours`); the operator service refuses a request outside them and the guest's page lists them and checks before sending. None set is any time, as before. 9 rule tests, 15 hub and service tests, 1 on the real schema, 11 page tests.
- **The owner resets a forgotten manager PIN** (ROADMAP §4.7; migration `026_manager_pin_resets.sql`, `hub_server/lib/pinResets.js`, `src/owner/ManagerPinReset.jsx`): from the owner view, the owner names the manager and gets a one-time code; only its hash goes to the cloud, readable by the restaurant's own hub alone. The hub collects it every two minutes, clears that manager's PIN and lets them set a new one with the code on a waiter handset. Only an owner may ask. The owner view's header no longer says read-only, since this is its one write. 8 tests on a real Postgres engine, 5 page tests; the test cloud client gains `rpc()`.
- **A manager's PIN before reception's money decisions** (ROADMAP §4.7): once the restaurant has a manager with a PIN, voiding or refunding a bill, cancelling the subscription and changing the staff list need it (`hub_server/lib/managerPin.js`, `src/services/managerPin.js`, `src/components/ManagerPinPrompt.jsx`). One masked prompt on the kitchen display and reception asks when the hub does; the bill records the manager who approved it. Settling and splitting do not ask. 11 hub tests, 5 page tests; `staffAccess.test.mjs` now sends the manager's PIN for its later staff changes.
- **Experiment: vanilla palette, Playfair headings, hard corners** (`report_2026-12-03_010000_vanilla_playfair_corners.md`): three switchable stylesheets (`src/admin/vanilla.css`, `playfair.css`, `corners.css`) loaded by all six consoles: neutral greys and near-black (a black, high-contrast dark theme) in place of the brand colours, status colours kept; Playfair for display, heading and title text; corners 2–16px by element size. Literal colours and corners now go through variables that fall back to the old values, so removing the imports restores the previous look. Presentation only; frontend and console tests pass. 2026-12-04, the waiter handset's leftovers: a dish in the order, a picked option and the CUSTOMIZE / REQUIRED tags were amber (a selection, not a status) and are now neutral (`--kl-picked-bg` / `--kl-picked-border`, amber when the theme is off); text on the primary colour was hard-coded white, so in the dark theme the + button and the cart badge were white on white (`design-system/css/components.css` and two waiter files now use `--color-on-primary`, which is white in every token set, so the brand look is unchanged); and the phone's address bar follows the page instead of Brand Red. Walked through on a phone-sized screen in light and dark: floor, menu, options sheet, cart. The red-orange of delete and 86'd is the shared danger colour and stays. 2026-12-04, the owner view and the operator console load the same three stylesheets (`src/owner_main.jsx`, `src/ops_main.jsx`); checked in a browser against the real operator service on a stand-in cloud: Playfair headings, 6px controls, neutral chips, the font served under the console's CSP, no console errors. Later the same day, the diner menu and the public booking page too (`src/diner_main.jsx`, `src/reserve_main.jsx`): they are standalone and keep their own variables, so `vanilla.css` now sets those (`--d-*`, `--r-*`, light and, by the phone's own setting, dark; as `:root:root`, because the build loads the shared experiment files before the page's stylesheet), and their fixed corners, white-on-accent text and heading font now go through variables that fall back to the old values (`--kl-radius-*`, `--d-accent-ink`, `--font-display`). Veg / non-veg marks and error red keep their colours; the address bar follows the page. Checked on a phone-sized screen in light and dark: the menu on a scratch hub, the booking page on the real operator service.
- **The consoles' new look** (`report_2026-11-28_003000_console_redesign.md`): the hub dashboard, reception (a grouped sidebar and every section's cards), the kitchen display, the station screens and the waiter handset redone in the style guide's language: white cards on a soft grey floor, Cabinet Grotesk figures, Brand Dark for the one dark card and the chosen segment, pills, links between the consoles, no hover colour. Subtle entrance motion, and five calm loops that each mean something (late, new, ready to send, waiting on someone, quiet board), all off for reduced motion. Presentation only; 1112 frontend tests pass. Motion and dark mode on the three service consoles not seen live.
- **One restaurant's timeline (super admin console, Phase 2 task P2-1)** (`report_2026-10-28_170000_tenant_timeline.md`): migration `025` (`admin_tenant_timeline`, read-only, the console's role alone), `GET /api/tenants/:id/timeline`, `common/eventWords.js` (what an event says, in words, and which kind it is) and a **Timeline** under a restaurant in the console: newest first, by day, a filter by kind done in the database, paging back in time, read again as it changes. The inbox's restaurant names now open that restaurant. 59 new hub tests, 46 new frontend tests, and 117 mutants: all caught but 3 equivalent ones. Looked at in a real browser. **Never run against a hosted project.**
- **The alerts inbox (super admin console, Phase 2 task P2-4)** (`report_2026-10-27_160000_alerts_inbox.md`): `GET /api/alerts` and `POST /api/alerts/:id/ack` and `/resolve` on the admin API, and an **Alerts** place in the console. It lists what is waiting and what is taken on (and, by a filter, what is closed), ranked, each alert named by restaurant and said in words, with how far the paging has got. A person can acknowledge or resolve an alert with a reason of at least ten characters (invariant I4, checked by the page, the API and the database); the administrator is asked before the body is read, a double tap is one request, and a refusal keeps what was typed. Migration `024` gives "already resolved" and "not found" their own error codes so the API can answer 409 and 404. 31 new hub tests, 75 new page tests, and 96 mutants of the inbox: all caught but 4 equivalent ones (one survivor exposed a real bug, now fixed). **Never run against a hosted project.**
- **The alert engine (super admin console, Phase 2 task P2-2)** (`report_2026-10-27_120000_alert_engine.md`): six alert rules (a silent hub while the restaurant is open, shelved orders, a long silence, a sync backlog, an overdue payment, hours not set), an alert lifecycle (open, acknowledged, resolved, deduplicated by key, resolved by itself when the condition clears), escalation (re-notify every 10 minutes, three times, then flagged unattended) and quiet hours (a P2 never pages overnight). Migration `024` adds the worker's own database role (no table, four functions), the `alerts` and `tenant_admin_meta` tables, the owner's `set_tenant_service_hours`, and the console's `admin_alerts`, `admin_ack_alert` and `admin_resolve_alert` (reason of 10+ characters, event in the same transaction). `alert_worker/` is one pass of the worker. Every change leaves an event on the spine. 157 new tests, and 163 mutants of the rules, the engine, the worker and the migration, all caught but 8 equivalent ones. **Nothing sends a message yet, there is no entry point to run it, and none of it has met a hosted project.**
- **The super admin console's page, `admin_web/`** (`report_2026-10-26_194500_admin_web.md`): sign-in with Supabase Auth, authenticator setup and challenge, then Fleet, one restaurant and the Audit log (filters, paging, CSV export, a check that the history has not been tampered with). A static page on its own host: the session lives in memory only, every figure says when it was read, a failed read is said and what is shown is marked as older, it can change nothing, and its build refuses a service key and writes an exact content-security policy. 165 page tests, 13 build tests that run the real production build, 179 mutations, and a look in a real browser. **Never run against a real Supabase project.**
- **The super admin console, Phase 1: the database spine and the admin API** (migration 023 `admin_spine`, `admin_api/`, `common/opsRules.js`, `docs/SUPER_ADMIN.md`; `report_2026-10-26_173000_admin_console_phase1_foundation.md`): a dedicated database role that can run only the listed `admin_*` functions and holds no privilege on any table; an allowlist of at most two founders; an append-only, hash-chained event log that also takes in subscription events and notable hub changes; and an API that verifies a founder's token and second factor, is default-deny, and shows every figure with the moment it was read. Decisions D1-D4 confirmed. **The page (`admin_web`) is not built**, so no founder can yet sign in with a second factor; nothing has run on a hosted project.
- **The history of each bill** (migration 022 `invoice_events`, `hub_server/lib/invoiceEvents*.js`; `report_2026-10-26_150000_invoice_events.md`): every change to a bill leaves a hash-chained event, kept on the hub and replicated to an append-only cloud table that refuses edits, deletes, gaps and forks. It records who paid, voided, refunded and split a bill, which the cloud copy never held. Never run against a hosted project; the chain does not show events cut off the end.
- **Two read-only audits** (documentation only; `report_2026-10-26_133000_gst_audit.md` and `report_2026-10-26_134500_ledger_analysis.md`): the invoice generator's GST gaps, and how a bill is overwritten in place with an append-only `invoice_events` proposal. No code changed.
- **Roadmap status, 2026-10-26** (documentation only; `Darshil_docs/reports/report_2026-10-26_125000_roadmap_status.md`): Supabase and Razorpay test credentials are in progress (G0-1 and G0-2 have not run), the LICENSE is deferred, and Cabinet Grotesk + Instrument Sans with `lucide-react` is reconfirmed.
- **The plan for the super admin console** (`docs/SUPER_ADMIN_BUILD_SHEET.md`, summarised in ROADMAP §4.9a and milestone M5): named MFA access, an append-only event spine, push alerting, attributed and reasoned tenant writes, hub commands with acknowledgement, billing operations, onboarding and a compliance desk, in phases, with invariants and a never-build list. **Nothing is built yet.** It keeps the product's fonts (Cabinet Grotesk, Instrument Sans) and `lucide-react`.
- **The operator console, read-only** (`/ops` on the operator service, `src/ops/`): where the person running Kullina looks at every
  restaurant at once. Counts (active, on trial, overdue or suspended, hubs live), a list of who to look at and why (ten rules: payment
  overdue, suspended, trial ended or ending, asked to cancel, hub never reported, hub silent for 36 hours and for a week, orders shelved, a
  long sync backlog, a wrong clock), every restaurant in a searchable table, the latest subscription events, and one restaurant's whole
  picture. It sits behind its own token (`OPS_TOKEN`, off unless set, kept in memory only, ten wrong tries turn an address away) and
  cannot change anything. A hub now tells the cloud it is alive every five minutes (`hub_status`, counts and times only, stamped with the
  database's clock) and two views that span every restaurant are readable by the service role alone (migration 021). Runbook:
  `docs/OPERATOR_SERVICE.md`. Not run against a hosted project.
- **A public page where a guest asks for a table** (`/book/<code>`, served by the operator service). A restaurant switches it on in the
  Bookings tab and gets an address for a card or a screen. The guest only *asks* (name, number, how many, when, an optional note); the
  request waits in the cloud (migration 020, closed to `anon`) until the hub collects it, and reception accepts it (booked through the
  usual check against the real layout, asking before overbooking) or declines it, then tells the guest from their own phone. The
  service is where a stranger can write, so it is where abuse is dealt with: a trap field, limits per address and per number, a cap
  per restaurant, a small body, no inline script. No captcha, no check that the number is the guest's, and no opening hours yet.
  Runbook: `docs/OPERATOR_SERVICE.md`.
- **Changing a booking, or someone in the queue** (rules and routes; no screen yet): a booking still to come can be moved, resized,
  renamed or given a note without being cancelled and taken again, and someone waiting can be given a new wait. A change that could
  cost a table is checked as taking the booking was (and refused unless reception says it knows); a name or a note never is; moving a
  booking forgets the reminder that was for the old time and keeps the reward. `PUT /admin/bookings/:id`, `PUT /admin/waitlist/:id`.
- **The reward for coming back, for a guest at the door**: a walk-in who left a number and has been here before is offered the same reward as a booking, under the same rule, in the queue ("3rd visit: a free lassi"); the host records that it was given, and can take it back (migration 019). A guest who gave no number cannot be recognised and is offered nothing.
- **Subscribing from the Plan tab**: the owner starts a subscription (and is sent to Razorpay's page to authorise payment; nothing
  is charged until they do), switches plan or cancels, the last two after an "are you sure" and at the end of the paid period. The
  hub only forwards (`/admin/billing…`, reception only); the operator service decides and calls Razorpay, and the restaurant comes
  from the hub's own cloud sign-in, never from a request. Webhooks are now applied in order and once (migration 018), and the
  `subscriptions` and `subscription_events` tables from migration 010 are finally written to. Runbook: `docs/OPERATOR_SERVICE.md`.
  Built against stand-ins; Razorpay has never been called for real.
- **A reward for coming back**, set by the restaurant: "every Nth visit, <what the guest gets>", off until set (Rewards panel in the
  Bookings tab). The booking says when a visit earns it and the host records that it was given (migration 017). No points, no tiers,
  nothing taken off the bill automatically.
- **Booking reminders**: the Bookings tab lists tomorrow's bookings that nobody has reminded, each with a ready-written WhatsApp
  link; the host presses "I sent it" and the hub records that, and when (migration 016). The hub still sends nothing by itself.
- **Remote owner view** (`owner.html`, `src/owner/`): sign in and see sales against the period before, the till, stock, guest
  feedback and how long ago the hub last synced. The database enforces that it is read-only (migration 015).
- **Sales analytics**: a reception Sales tab (today / week / month / custom, each against the same stretch before it), guests
  new vs returning, cohorts, and daily and weekly summaries the hub prepares and freezes.
- **Guest feedback replication** to the cloud (migration 013), insert-only, with a boot backfill and restore.
- **Order cancellation**, with ingredients returned only if nothing was cooked; costing, stock-up-to levels and a shopping
  list (migration 012); out-of-stock extras said before the order, not after it.
- **Customer surfaces**: read-only QR diner menu, opt-in guest ordering, recognised repeat visits, reservations and a walk-in
  queue with WhatsApp click-to-chat (migration 011).
- **Role-scoped devices**: a `kitchen` device token reaches five routes only; the live feed now tells it the board and not the
  bill (`hub_server/lib/liveFeed.js`).
- **SQL on a real Postgres engine** (PGlite) in the test suite: migrations 001–021, privileges, pairing, the owner's access, and
  the hub's own push and restore code round-tripped against the schema.
- **Tests for every reception surface**: the frontend suite grew from none to 1,112 tests, including the whole Kitchen Display
  rendered against a fake hub and socket (`src/test/kitchen/`).

### Changed
- The demo-era waitlist that lived in the browser (its state, demo rows and two operations in `PosContext`) is deleted; the hub queue replaced it long ago.
- The Kitchen Display is no longer one 1,950-line file: `src/kitchen_main.jsx` is 360 lines and the rest is in `src/kitchen/`
  (a `useBill` hook and seven components), with 100+ tests behind it.
- A kitchen token is sent only what a station screen draws: an allow-list of event keys, ticket fields and line fields, not a
  list of the fields to hide.
- Structured logging (`HUB_LOG_FORMAT=json`) and an optional OpenTelemetry export of logs (`OTEL_EXPORTER_OTLP_ENDPOINT`), both off by
  default; records are redacted at the source. See `docs/LOGGING.md`.
- The sync queue's journal line is synced to disk before the snapshot is written, so a power cut no longer loses the newest unsent
  takings (`HUB_QUEUE_FSYNC=0` turns it off).
- **Money decisions are reception's alone.** Void, refund, mark-paid, the three splits, undo split and settle share, and closing
  a table with a discount or service-charge override, are refused (`403 RECEPTION_ONLY`) from a waiter's handset.
- The Kitchen Display's billing logic and board are plain functions (`src/lib/kitchenBill.js`, `src/lib/kitchenBoard.js`).
- Migration 014 states each role's table privileges explicitly instead of relying on Supabase defaults.

### Fixed
- **A closed Kitchen Display kept reconnecting, which made its tests flaky** (2026-12-04). The page's cleanup closed its live socket, and the close handler then scheduled a reconnect three seconds later for a page that was gone. In the test file that ghost socket appeared in whichever test was running by then, and the test opened or messaged it instead of its own, so the connection-light and live-feed tests failed now and then under load. The display now marks itself closed and cancels the retry, as the station screen already did. 1 new test, failing first; the kitchen file passes 62 of 62.
- **The Kitchen Display worked only on the reception laptop** (2026-12-04, `docs/ROADMAP.md` §3a). It sent no device token, so opened on any other machine every request was refused and the live feed with it. It now asks once for the enrollment code and enrols as a `kitchen` screen, as a station tablet does (board and ticket buttons, no bills), and sends the token on every request (`authFetch`, also in `src/kitchen/useBill.js`) and on the live feed; a token the hub no longer accepts is dropped and the code asked for again. The reception laptop needs no token and is unchanged. The station screen's enrolment form is now shared (`src/components/EnrollForm.jsx`), and the header no longer reads "(undefined)" where the hub keeps the pairing code to reception. 6 new tests in `src/test/kitchen/KitchenDisplay.test.jsx`, four failing first; enrolled and used on a scratch hub with loopback trust off (board, live feed, the bill refused in the hub's words).
- **The hub dashboard was tied to the demo restaurant and port 4000** (2026-12-03, `docs/ROADMAP.md` §3a). It read the hub at `<host>:4000`, and its cloud fallback read and listened for the demo restaurant's id, so for any real restaurant remote mode showed the wrong restaurant or nothing. It now reads the hub that served the page (`hubBase()`, the same as reception, including the per-browser hub address), remembers the restaurant the hub reports and uses only that in the cloud (whose live updates are now filtered to it), guesses no restaurant when the browser has never seen its hub and says so, and drops the demo name and pairing code it showed when it had none. `fetchCloudDashboardData` no longer defaults to a restaurant. 10 new tests (`src/test/dashboard/HubDashboardView.test.jsx`, `src/test/services/cloudDataService.test.js`), each failing first; checked on a running hub. Not run against a hosted cloud.
- **A test went stale on 2026-10-28.** `hub_server/test/pairing.test.mjs` fixed a "live trial" to end on `2026-10-28T00:00:00Z`; from that day the trial was over and the test (and CI) failed. The fixture is now 14 days from whenever the test runs.
- **CI was red from 2026-10-24 to 2026-10-27 because of one test, not a fault in the product.** In `bookingInboxRunner.test.mjs`, a test waited on `withinMs`'s timer, which is `unref`'d on purpose so a slow cloud read never holds the hub open. With nothing else keeping the event loop alive, Node 20 and 22 on Linux ended the process with the test still waiting and the runner cancelled it and the six tests after it (`# fail 0`, `# cancelled 7`, exit 1); Node 24 on Windows kept the loop alive, so it passed locally. The test now holds the process open itself while it waits. Because the hub step failed first, CI's frontend suite and production build had not run since the 24th; both were run here with `TZ=UTC` as CI does and pass. With the hub step fixed, the frontend step then failed on Node 20 on one timing-sensitive test (the owner page with 20,000 bills waited the default one second; it takes about 0.6 s here and longer on CI's runner, and passed on Node 22), so that wait now fits the size of the input.
- **The default `Button` and the operator console's buttons were unfilled.** The design system's base reset for `button` sat outside Tailwind's `base` layer, so it beat every Tailwind utility (`bg-primary`, `border`, ...): a primary button rendered as white text on nothing. It is now inside `@layer base`, pinned by `hub_server/test/designSystemCss.test.mjs` (`report_2026-10-26_190000_design_system_button_layer.md`). **Then looked at across the product in a browser: only `/ops` ("Open console" filled) and the station sound toggle (a faint outline) change visibly; reception and owner already worked around it; diner and reserve do not load the file. The `:focus-visible` rule beside it is still unlayered and remains open.**
- A freshly provisioned restaurant's hub could never pair (migration 015, `restaurant_for_pairing_code()`).
- A tenant's own login could set its plan, or edit and delete its cash-ups and feedback (migration 014).
- Voided bills, and a refund's time and a void's reason, never reached the cloud.
- A handset could close a table with a 100% discount and get a zero bill.
- Closing a bill straight after typing a discount could wipe the issued invoice from the Kitchen Display.
- The menu importer could stay on Replace over a merge's numbers when the hub failed to answer.
- A waiter's order retry made a second ticket; the floor grid's draft badge was never drawn; a reconnecting handset could leak a
  socket, read the floor out of order, and show double totals.
- A queue file that would not parse was answered with an empty queue and overwritten; it is now salvaged and kept.

### Known gaps
- Migrations 004–021 have not run against a hosted Supabase project (no credentials on the build machine), and the Razorpay calls
  have never been made against Razorpay itself (no keys). A subscription runs for 12 billing periods and then ends; whether that
  is the right length is undecided.
- The owner view is not deployed; the waiter's QR scanner needs a camera and is untested; nothing drives a real browser in CI.

## M4 — Customer surfaces (2026-10-16 → 2026-10-22)
- Diner QR menu, printable table codes, guest feedback at bill-close, ordering from the table code, regulars recognised by phone.
- Reservations, walk-in queue and "your table is ready" by WhatsApp click-to-chat.

## M3 — Self-serve tenant (2026-10-02 → 2026-10-21)
- Plan entitlements enforced in the hub; owner console Plan tab; staff invites, roles, PIN rotation and device revocation.
- One-call restaurant provisioning (migration 007) and an operator service for signup and Razorpay webhooks.

## M2 — Menu depth (2026-10-01 → 2026-10-14)
- Variants, modifiers, day-part pricing, 86'd items, station routing; per-station kitchen screens, course firing, recall and
  prep telemetry; stock, recipes and stock-driven 86'd (migration 009); course state reaches the cloud (migration 008).
- The reception admin console: menu and table editing with a CSV and Excel importer, revision-guarded and atomic.

## M1 — Payments-ready (2026-09-30)
- Invoices with tax breakdown, discounts and service charge, split bills, refunds, USB thermal printing, payment
  reconciliation, waiter PIN login, device-token auth on every mutating hub route, server-side pricing, CI.
- Invoices and cash-ups replicate to the cloud (migrations 005, 006) and restore onto an empty hub.

## Foundations (2026-08-17 → 2026-09-21)
- LAN-first Node hub with an offline queue and Supabase cloud sync; waiter PWA, kitchen display and dashboard; the Kullina
  design system and shadcn/ui components.
- Security: the cross-tenant takeover closed, hub device authentication, and server-side pricing.
