# Super Admin Console Phase 6: In-Console Provisioning, Go-Live Checklist, KOT Diagnostic & Partner Reports

**Date:** 2026-10-28T01:30:00+05:30  
**Branch:** `feat/m2-kitchen-ops`  
**Milestone:** Super Admin Console · Phase 6 (Onboarding Board, 8-Step Go-Live Checklist, KOT Multi-Station Routing Diagnostic & Reseller Partner Reports)

---

## WHAT WAS DELIVERED

Phase 6 delivers end-to-end tenant onboarding and go-live operations directly inside the Super Admin Console. Guided by §6 (P6-1 to P6-4) of `docs/SUPER_ADMIN_BUILD_SHEET.md`, this milestone replaces script-based signups with a guided in-console provisioning wizard, standardizes the 8-step go-live verification checklist with immutable spine audit trails, implements KOT multi-station routing diagnostics to eliminate kitchen/bar misdispatch failures, and provides referral partner attribution reporting.

### 1. Database Schema & Security Definer RPCs (`database/migrations/028_admin_onboarding.sql`)
- **Schema Extension:**
  - Extended `public.tenant_admin_meta` with `onboarding_checklist JSONB NOT NULL DEFAULT '{}'::jsonb`.
- **`admin_get_onboarding(p_restaurant_id)`:**
  - Returns 8-step go-live checklist state:
    1. `hub_installed` (Debian/NUC mini PC connected on LAN)
    2. `pairing_done` (Handset tablets and waiter terminals paired)
    3. `menu_imported` (Categories and priced menu items verified)
    4. `printers_mapped` (Station routing and kitchen vs bar printers mapped)
    5. `gst_verified` (GSTIN and tax rates verified)
    6. `test_bill_settled` (Offline print and UPI settlement verified)
    7. `staff_invited` (Captains and waiters configured with PIN codes)
    8. `owner_trained` (Owner and manager trained on closing shifts and reports)
  - Evaluates `completed_count` (0 to 8) and `ready_for_golive` boolean (`completed_count = 8`).
  - Surfaces hub runtime state (`online`, `silent`, `never`), version, device count, waiter count, and contact lead.
  - Invariant I1 Compliance: Reads strictly from `restaurants`, `tenant_admin_meta`, and `hub_status`.
- **`admin_update_onboarding_item(p_restaurant_id, p_key, p_completed, p_notes, p_reason)`:**
  - Updates individual checklist step status and freeform notes.
  - Enforces Invariant I4: Rejects reasons under 10 characters.
  - Records an immutable event on the spine: `type: 'admin.onboarding_step_updated'`.
- **`admin_list_onboarding(p_limit)`:**
  - Lists all restaurants ordered by go-live readiness (`(completed_count = 8) ASC, created_at DESC`), surfacing tenants currently in onboarding first.
- **`admin_partner_report()`:**
  - Aggregates tenant referrals by `tenant_admin_meta.referred_by` (or `'Direct / Organic'`).
  - Computes referral totals, active subscriptions, trials, past due, and active MRR contribution in INR.
- **Access Control:**
  - Revoked from all public, anon, and authenticated roles; granted exclusively to `kullina_admin` with mandatory MFA (`aal2`).

### 2. Admin API Endpoints (`admin_api/lib/app.js`)
- **`POST /api/provision` (P6-1):**
  - Accepts restaurant details (`name`, `city`, `cuisine`, `plan`, `address`, `phone`, `referred_by`, `contact_person`, `contact_phone`, `reason`).
  - Enforces Invariant I4: Audit justification of at least 10 characters.
  - Proxies to operator service `POST /signup` with `Authorization: Bearer <operatorToken>`.
  - On 201 creation:
    - Attaches `referred_by`, `contact_person`, and `contact_phone` to `tenant_admin_meta` via `admin_update_tenant_meta`.
    - Returns one-time `pairing_code` and `hub_provisioning_secret` with installation instructions.
- **`GET /api/tenants/:id/onboarding` (P6-2):**
  - Fetches single tenant onboarding checklist, completion ratio, and hub status.
- **`PUT /api/tenants/:id/onboarding/:key` (P6-2):**
  - Updates step completion and notes with mandatory 10-character reason.
- **`GET /api/onboarding`:**
  - Returns global onboarding table of all tenants.
- **`GET /api/partners` (P6-4):**
  - Returns reseller partner referral report and attributed MRR.

### 3. Admin Web UI & Client (`admin_web/src/`)
- **API Client Extensions (`admin_web/src/lib/api.js`):**
  - Added `provisionTenant()`, `getOnboarding()`, `updateOnboardingItem()`, `listOnboarding()`, `partnerReport()`.
- **Onboarding Board Screen (`admin_web/src/screens/OnboardingBoard.jsx`):**
  - **Tenants Board Tab:** Table of restaurants with search filter, plan, hub state badge, partner attribution, visual progress bar (`X/8 steps`), and readiness badge (`Ready for Go-Live` vs `In Progress`).
  - **Provisioning Modal (P6-1):** Clean in-console modal replacing script signups. On completion, presents one-time copyable pairing code and provisioning secret with engineer setup instructions.
  - **Tenant Go-Live Checklist Dialog (P6-2):** Detailed checklist for the 8 standard steps with update modal enforcing write-dialog contract and audit reasons.
  - **KOT Multi-Station Routing Diagnostic (P6-3):** Visual diagnostic panel displaying the PR 15 station architecture (`hot` / Hot line, `cold` / Cold line, `bar` / Bar). Surfaces warning notices if hub has never reported or if KOT printer mapping has not been certified.
  - **Partner Referral Report Tab (P6-4):** Table summarizing reseller attribution: Total referrals, Active, Trialing, Past Due counts, and generated MRR in INR.
- **Navigation Integration (`admin_web/src/screens/Console.jsx`):**
  - Mounted as top-level console tab `Onboarding` in `PLACES`.

---

## VERIFICATION & TEST RESULTS

1. **Schema & RPC Verification (`hub_server/test/adminOnboardingSchema.test.mjs`):**
   - 6/6 tests passing (MFA denial, uninitialized defaults, key validation, 10-char reason check, step updates with spine event emission, list ordering, partner MRR aggregation).
2. **Pinned Admin Surface & Invariant I1 Verification (`hub_server/test/adminSpineSchema.test.mjs`):**
   - 56/56 tests passing. Added `admin_get_onboarding`, `admin_list_onboarding`, `admin_partner_report`, `admin_update_onboarding_item` to `ADMIN_RPCS`. Invariant I1 regex confirmed zero contact with tenant operational tables.
3. **API Integration Tests (`hub_server/test/adminApiOnboarding.test.mjs`):**
   - 3/3 tests passing against live PGlite and operator service mock. Validates `/api/provision`, `/api/tenants/:id/onboarding`, and `/api/partners`.
4. **Admin API Pinned Routes & Actor Auth (`hub_server/test/adminApi.test.mjs`):**
   - 39/39 tests passing.
5. **Vitest Frontend Test Suite (`admin_web/test/`):**
   - 12/12 test files passing, 202/202 unit and interaction tests passing.
   - `admin_web/test/OnboardingBoard.test.jsx`: 4/4 passing (table rendering, partner tab switch, provisioning modal with secret display, checklist inspection & KOT routing diagnostic).
   - `admin_web/test/api.test.js`: 35/35 passing.
6. **Backend Test Suite (`hub_server/test/admin*.test.mjs`):**
   - 339/339 tests passing across all admin backend suites.
7. **Production Build (`npm run build:admin`):**
   - Built successfully in 9.21s (Vite v6.4.3, 1,852 modules transformed, zero bundle errors).
