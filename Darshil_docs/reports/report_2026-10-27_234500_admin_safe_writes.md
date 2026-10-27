# Super Admin Console Phase 3: Safe Cloud Writes & Write-Dialog Contract

**Date:** 2026-10-27T23:45:00+05:30  
**Branch:** `feat/m2-kitchen-ops`  
**Milestone:** Super Admin Console · Phase 3 (Safe Cloud Writes, Plan Overrides, Support Notes & Write-Dialog Contract)

---

## WHAT WAS DELIVERED

Phase 3 introduces controlled, audited write capabilities to the Super Admin Console. In strict alignment with the Darshil Docs architecture principles and §7 of `SUPER_ADMIN_BUILD_SHEET.md` ("The Write-Dialog Contract"), administrators can now perform cloud-side overrides (extending trials, setting plan statuses, granting or revoking complimentary tier overrides, and managing tenant metadata and support notes) without ever compromising offline restaurant operations or bypassing the tamper-evident audit spine.

### 1. Database Schema & Security Definer RPCs (`database/migrations/025_admin_writes.sql`)
- **`public.plan_overrides` Table:**
  - Manages time-bounded plan overrides (e.g. comping Pro or Growth tier for a pilot restaurant).
  - Enforces mandatory future expiration (`expires_at > now()`), minimum 10-character business justification (`reason`), founder attribution (`created_by`), and revocation audit fields (`revoked_at`, `revoked_by`, `revocation_reason`).
- **`public.tenant_notes` Table with Immutable Row Trigger:**
  - Dedicated storage for support conversations, onboarding remarks, hardware serials, and operational context.
  - Features `trg_tenant_notes_no_update_delete` trigger which unconditionally rejects any `UPDATE` or `DELETE` statement, guaranteeing append-only immutability.
- **`public.tenant_admin_meta` Table:**
  - Key-value metadata table tracking operational attributes including timezone, service hours, partner referral sources, and emergency contact numbers.
- **Hardened Security Definer RPC Suite:**
  - `admin_extend_trial(p_restaurant_id, p_days, p_reason)`: Extends trial by N days, normalizes status to `trialing`, and logs `trial_extended` event to `tenant_events` spine.
  - `admin_set_plan_status(p_restaurant_id, p_new_status, p_reason)`: Updates cloud plan status (`active`, `trialing`, `past_due`, `suspended`, `cancelled`) and writes `plan_status_changed` event.
  - `admin_grant_comp_plan(p_restaurant_id, p_plan, p_expires_at, p_reason)`: Strictly asserts that the restaurant does NOT have an active paid subscription before applying override, sets `restaurants.plan`, and writes `comp_plan_granted` event.
  - `admin_revoke_comp_plan(p_restaurant_id, p_reason)`: Marks active override revoked, immediately reverts tier to `starter`, and writes `comp_plan_revoked` event.
  - `admin_revert_expired_comp_plans()`: Automated cleanup worker that safely reverts expired overrides to `starter` and logs `comp_plan_expired`.
  - `admin_add_note(p_restaurant_id, p_body, p_pinned)`: Appends support note and writes `tenant_note_added` event.
  - `admin_list_notes(p_restaurant_id, p_limit)`: Returns notes sorted with pinned notes first, then chronological order.
  - `admin_update_tenant_meta(p_restaurant_id, p_meta, p_reason)`: Upserts administrative metadata.
  - `admin_get_tenant_detail(p_restaurant_id)`: Aggregates active override, metadata, and note count for Console display.
- **Default-Deny Role Architecture:**
  - `kullina_admin` role has zero direct table permissions; data mutation and retrieval occur strictly through `SECURITY DEFINER` functions enforcing MFA and founder privilege.

### 2. Admin API Backend Endpoints (`admin_api/lib/app.js`)
- `POST /api/tenants/:id/trial`: Extends evaluation trial with audit reason.
- `POST /api/tenants/:id/plan-status`: Changes plan status with audit reason.
- `POST /api/tenants/:id/comp-plan`: Grants complimentary plan with future expiry and justification.
- `DELETE /api/tenants/:id/comp-plan`: Revokes complimentary plan.
- `GET /api/tenants/:id/notes`: Retrieves immutable support notes.
- `POST /api/tenants/:id/notes`: Records new immutable support note.
- `GET /api/tenants/:id/detail`: Retrieves active override and metadata.
- `PUT /api/tenants/:id/meta`: Updates tenant admin metadata.

### 3. Admin Web API Client (`admin_web/src/lib/api.js`)
- Added typed client methods with error handling and request sanitization:
  - `extendTrial(id, { days, reason })`
  - `setPlanStatus(id, { status, reason })`
  - `grantCompPlan(id, { plan, expires_at, reason })`
  - `revokeCompPlan(id, { reason })`
  - `tenantNotes(id, { limit })`
  - `addNote(id, { body, pinned })`
  - `tenantDetail(id)`
  - `updateTenantMeta(id, { meta, reason })`

### 4. Admin Web Safe Cloud Writes UI (`admin_web/src/screens/TenantAdminActions.jsx`)
- Built adhering strictly to the **Write-Dialog Contract (§7)**:
  - **Explicit Effect Notice:** Every dialog clearly informs the operator: *"applied at hub's next plan pull (≤15 min); hub never blocks orders/billing"*.
  - **Mandatory Audit Reason (Invariant I4):** All write dialogs require a reason of at least 10 characters, with live character count feedback. The submit button remains disabled until the threshold is met.
  - **Destructive Action Confirmation Guard:** High-risk actions (suspending a tenant or revoking a comp plan) require typing the exact restaurant name before the action can be submitted.
  - **Spine Event Attribution:** Upon successful execution, the interface displays a confirmation banner referencing the exact spine event number (e.g. `Event #101`) and triggers parent refresh.
  - **Support Notes Interface:** Clean display of pinned and chronological notes with author email attribution and relative timestamps.

---

## VERIFICATION & TEST RESULTS

1. **Database Schema & RPC Hermetic Tests (`hub_server/test/adminWritesSchema.test.mjs`):**
   - 10/10 tests passing on in-memory PGlite with real PostgreSQL engine.
   - Verified reason length invariant enforcement (>= 10 chars).
   - Verified rejection of comp plans for tenants with active paid subscriptions.
   - Verified immutable row trigger preventing UPDATE/DELETE on `tenant_notes`.
2. **Spine Security Privileges Regression (`hub_server/test/adminSpineSchema.test.mjs`):**
   - 56/56 tests passing. Verified `kullina_admin` has zero direct table grants and execute permissions strictly on `admin_*` functions.
3. **Admin API HTTP Integration (`hub_server/test/adminApiWrites.test.mjs`):**
   - 5/5 tests passing covering all Phase 3 endpoints, payload validation, and MFA rejection.
4. **Web API Client Unit Tests (`admin_web/test/api.test.js`):**
   - 35/35 tests passing.
5. **Web Component Integration Tests (`admin_web/test/TenantAdminActions.test.jsx`):**
   - 6/6 tests passing covering dialog opening, reason length validation, restaurant name confirmation, comp plan granting, immutable note appending, and error rendering.
6. **Full Suite Regression:**
   - `admin_web` Vitest suite: 185/185 tests passing across 9 test files.
   - Node backend test suite: 323/323 tests passing.
   - Production Vite bundle (`npm run build:admin`): Clean build, zero errors.
