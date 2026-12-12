# How the production project was built

This is the record behind task D-4 in Aman's 2026-12-12 note: what was run on the hosted project, in what order, and what was done by hand. It holds no passwords, keys or database addresses. Update it whenever the project is changed.

| | |
|---|---|
| Project | `kullina-admin-console` |
| Reference | `vszfitwuztmcltuzobco` |
| Region | ap-south-1 (Mumbai) |
| Built | 2026-12-10 (schema), 2026-12-11 (alert worker) |
| Old project | `hotel-mejwani-pos` is the earlier project. It is not used by the console and is not touched. |

## 1. Schema, in order

Every file was applied once, in this order, with the Supabase tool that records a migration by name. The project's own list (`list_migrations`) shows them in this order.

| Order | Name on the project | File in this repo |
|---|---|---|
| 1 | `base_schema` | `database/supabase_schema.sql` |
| 2 to 23 | `001_secure_hub_provisioning` to `022_invoice_events` | `database/migrations/001_...sql` to `022_...sql` |
| 24 | `023_admin_spine` | `023_admin_spine.sql` |
| 25 | `024_admin_alerts` | `024_admin_alerts.sql` |
| 26 | `025_admin_writes` | `025_admin_writes.sql` |
| 27 | `026_admin_commands` | `026_admin_commands.sql` |
| 28 | `027_admin_billing` | `027_admin_billing.sql` |
| 29 | `028_admin_onboarding` | `028_admin_onboarding.sql` |
| 30 | `029_admin_compliance` | `029_admin_compliance.sql` |
| 31 | `030_manager_pin_resets` | `030_manager_pin_resets.sql` |
| 32 | `031_booking_hours` | `031_booking_hours.sql` |
| 33 | `alert_worker` (2026-12-11) | `032_alert_worker.sql` |

Notes:
- `001` and `007` in the repo carry the fix that lets the provisioning functions find `pgcrypto` on a fresh Supabase project (commit `19198e3`).
- Migrations `030` and `031` were `026` and `027` on Aman's branch. They were renumbered when the two lines were merged (commit `c251aa6`) so that this branch's `024` to `029` come first.
- The project's migration list names the last file `alert_worker`, not `032_alert_worker`. The content is the repo's `032_alert_worker.sql`.

## 2. Steps done by hand (not in any migration)

| Step | Where | When |
|---|---|---|
| Allow anonymous sign-ins turned **on**. A hub signs in anonymously before it can use its pairing code, so a project that serves hubs needs this. | Supabase dashboard, Authentication | 2026-12-11 |
| Two founders on the admin allowlist (`admin_users`, at most two). Checked 2026-12-12: both active, both with a verified authenticator app. | SQL, then the console | 2026-12-10 and after |
| Password set for the `kullina_admin` login role (the role the admin API uses). Rotated by Darshil on 2026-12-11 after the old one was shown in a terminal. Aman also reset it earlier the same day, per his note. | SQL (`alter role ... password`) | 2026-12-11 |
| Password set for the `kullina_alerts` login role (created without a login by migration `032`). | SQL (`alter role ... password`) | 2026-12-11 |

Settings reported by Aman but **not checked by this record**: the Auth Site URL is `http://localhost:3000` and the redirect allow list is empty (task D-6). The console has no password-recovery screen, so "forgot password" leads nowhere useful.

## 3. Checked against the migrations (2026-12-12)

- **Database against the repo:** all 77 functions and 24 tables that the migrations define exist in the `public` schema; none are missing and none extra among the `admin_` and `alert_` functions.
- **`npm run cloud:check`, read-only:** 27 tables readable with every column the code needs, and 6 closed to every role on purpose (`admin_users`, `tenant_events`, `admin_alerts`, `compliance_data_requests`, `compliance_authority_requests`, `compliance_access_reviews`). Result: "Every table and column the hub writes is there."
- **Not checked:** row-level security policies and unique indexes (the tool cannot see them; unique indexes are covered by the repo's schema test), and the Auth settings above.

## 4. Data on the project

- `Scratch Hub Cafe` is a test restaurant with a real paired hub running on Darshil's computer. It is safe to delete.
- An earlier test restaurant, `Kullina Test Kitchen (delete me)`, was deleted on 2026-12-11. It had no events, alerts or staff.
- No payment keys are set up. The first test key pair was refused by Razorpay (401) and payments were set aside.

## 5. Rebuilding from nothing

On an empty Supabase project: turn on anonymous sign-ins, run `database/supabase_schema.sql` and then `001` to `032` in numeric order, stopping at the first error, set the two role passwords, seed the two founders. `docs/TRY_THE_ADMIN_WORKFLOW.md` has these steps with the exact commands.

## 6. Two alert designs, and which one is live

On 2026-10-27 two versions of Phase 2 were built in parallel.

| | Aman's `main` | This branch (and the production project) |
|---|---|---|
| Alerts table | `alerts`, number ids (`024_alerts.sql`) | `admin_alerts`, uuid ids (`024_admin_alerts.sql`) |
| Worker | `alert_worker/lib/worker.js`, with functions for paging | `alert_worker/` (migration `032`), which opens and closes alerts but pages nobody |
| Rest of the admin tables | `025_tenant_timeline.sql` | `025_admin_writes.sql` to `029_admin_compliance.sql` |

They define `tenant_admin_meta` differently, so one database cannot hold both. The merge on 2026-12-11 (`c251aa6`) kept this branch's design, and the production project runs it: the database matches this branch's migrations exactly (section 3). Merging this branch into `main` therefore replaces `main`'s Phase 2 with this one. Anything in `main`'s design that is still wanted, mainly the paging functions, has to be added on top of this branch's tables, and the build sheet's P2-3 row says paging is not connected yet.
