# Super Admin Console Phase 5: Billing Ops & Subscription Management

**Date:** 2026-10-28T00:45:00+05:30  
**Branch:** `feat/m2-kitchen-ops`  
**Milestone:** Super Admin Console · Phase 5 (Billing Ops, MRR/Churn Metrics, Dunning Recovery Queue & Internal Signed Routes)

---

## WHAT WAS DELIVERED

Phase 5 equips the Super Admin Console with comprehensive billing visibility, dunning recovery workflows, and secure, audited subscription management. Built strictly to the Darshil Docs standard and §8 / Gate D5 of the Super Admin specification, it implements rigorous financial metrics with transparent formulas, dunning tracking against standard grace periods, and an internal signed service-to-service bridge so `admin_api` never holds third-party payment secrets.

### 1. Database Schema & Security Definer RPCs (`database/migrations/027_admin_billing.sql`)
- **`admin_billing_metrics()`:**
  - Evaluates platform-level subscription economics across all registered restaurants.
  - **MRR (Monthly Recurring Revenue):** Computed as `Sum(active paid Pro @ Rs 2,499/mo + Enterprise @ Rs 5,999/mo)`. Active comp overrides (`plan_overrides`) are explicitly excluded to keep recognized revenue authentic.
  - **ARR (Annualized Run Rate):** `MRR * 12`.
  - **Tenant Breakdown:** Counts of `active`, `trialing`, `past_due`, `suspended`, `cancelled`, and active `comped` overrides.
  - **30-Day Churn Rate Formula:** `(churned_tenants_30d / (paid_active + churned_30d)) * 100`, evaluated against `subscription_events` cancellations and halts.
  - **Trial-to-Paid Conversion Rate Formula:** `(converted_tenants / total_matured_trials) * 100`.
  - **Explicit Definitions:** Returns structured metadata defining every formula and threshold directly in the response payload.
  - Granted exclusively to `kullina_admin` with mandatory MFA (`aal2`) verification via `spine_assert_admin()`.
- **`admin_dunning_queue(p_limit)`:**
  - Aggregates accounts in `past_due` status or with failed/halted subscriptions.
  - Computes `days_in_grace` from `current_period_end` against the 7-day standard grace window (`PAST_DUE_GRACE_DAYS = 7`).
  - Sets boolean `in_grace` flag (`days_in_grace <= 7`).
  - Evaluates recommended next actions:
    - Days 0–3: `Razorpay auto-retry scheduled (retry 1-2)`
    - Days 4–7: `Manual follow-up required (grace expiring)`
    - Days > 7: `Grace expired - degraded to Starter limits`
  - Invariant I1 Compliance: Never touches tenant operational tables (`staff_users`, `invoices`, `orders`). Resolves contact person and emergency phone strictly from `tenant_admin_meta` and `restaurants`.
  - Granted exclusively to `kullina_admin`.

### 2. Internal Signed Route in Operator Service (`signup_server/lib/internalAdminRoutes.js` & `server.js`)
- **HMAC-SHA256 Cryptographic Authentication:**
  - Implements `signInternalRequest` and `verifyInternalSignature` using a shared service secret (`INTERNAL_ADMIN_SECRET`).
  - Header contract: `X-Admin-Signature`, `X-Admin-Timestamp`, `X-Admin-Actor`.
  - Constant-time signature verification (`crypto.timingSafeEqual`) and strict 300-second maximum timestamp drift protection against replay attacks.
- **Dedicated Subscription Management Endpoints:**
  - `POST /internal/subscriptions/:restaurantId/cancel`: Admin-initiated cancellation on Razorpay. Marks `cancel_requested_at` in `subscriptions` and writes an audit event to `subscription_events` (which automatically triggers the `tenant_events` spine logger).
  - `POST /internal/subscriptions/:restaurantId/change-plan`: Schedules or executes tier changes on Razorpay (`pro` or `enterprise`).
  - `POST /internal/subscriptions/:restaurantId/sync`: Directly queries Razorpay for latest status and updates cloud subscription records.
- **Architectural Boundary Invariant:** `admin_api` never holds Razorpay key credentials and never calls external payment gateways directly; all operations route through the operator service.

### 3. Admin API Endpoints (`admin_api/lib/app.js`)
- `GET /api/billing/metrics`: Returns financial aggregates, plan status distributions, and transparent formula definitions.
- `GET /api/billing/dunning`: Returns prioritized dunning recovery queue.
- `POST /api/tenants/:id/subscription/cancel`: Validates 10-character reason (Invariant I4), signs internal request to operator service, and returns result.
- `POST /api/tenants/:id/subscription/change-plan`: Validates tier and audit justification, signs request, and records change.
- `POST /api/tenants/:id/subscription/sync`: Triggers live gateway reconciliation.

### 4. Admin Web API Client & UI (`admin_web/`)
- **Client Methods (`admin_web/src/lib/api.js`):**
  - `billingMetrics()`, `dunningQueue({ limit })`, `cancelSubscription(id, opts)`, `changePlan(id, opts)`, `syncSubscription(id)`.
- **Billing Ops Screen (`admin_web/src/screens/BillingOps.jsx`):**
  - **Metrics Deck:** Clear cards for MRR (`₹X,XXX / mo`), ARR, Paid Active Count, Tenant status breakdown, 30-Day Churn (`%`), and Trial Conversion (`%`).
  - **Formulas Explainer:** Interactive toggle revealing verbatim calculation rules and formulas.
  - **Dunning Recovery Table:** Lists overdue accounts with days in grace, visual status badge (`In Grace` vs `Grace Expired`), last payment failure code, actionable recommendations, and one-click tenant inspection.
  - **Statutory GST Invoicing Compliance Gate Card (P5-4 / Gate D5):** Prominently displays locked status pending formal Chartered Accountant clearance. Explicitly enumerates required parameters: Corporate Entity GSTIN, SAC Code (998313 / SaaS Hosting), Place of Supply rules, B2B E-Invoicing applicability, and financial year invoice numbering series.
- **Console Navigation (`admin_web/src/screens/Console.jsx`):** Mounted under primary top-level navigation tab `Billing ops`.

---

## VERIFICATION & TEST RESULTS

1. **Database Schema & Security Definer RPCs (`hub_server/test/adminBillingSchema.test.mjs`):**
   - 5/5 tests passing on in-memory PGlite with real PostgreSQL engine.
   - Verified MRR calculation accuracy and exclusion of complimentary overrides.
   - Verified 30-day churn and trial-to-paid conversion calculations.
   - Verified dunning queue tracking and grace period degradation.
   - Verified default-deny access control (non-admin and non-MFA callers denied).
2. **Spine Security Privileges Regression (`hub_server/test/adminSpineSchema.test.mjs`):**
   - 56/56 tests passing. Verified pinned `ADMIN_RPCS` list and confirmed Invariant I1 compliance (zero tenant operational tables touched).
3. **Internal Signed Routes & Admin API Integration (`hub_server/test/adminApiBilling.test.mjs`):**
   - 6/6 tests passing covering metrics retrieval, dunning listing, signature verification, timestamp replay prevention, and Razorpay subscription actions.
4. **Web API Client Unit Tests (`admin_web/test/api.test.js`):**
   - 35/35 tests passing including all Phase 5 client methods.
5. **Billing Ops UI Component Tests (`admin_web/test/BillingOps.test.jsx`):**
   - 6/6 tests passing covering metrics rendering, formula toggle, dunning table, Gate D5 card, and error states.
6. **Console Navigation Tests (`admin_web/test/Console.test.jsx`):**
   - 19/19 tests passing.
7. **Full Suite Regression:**
   - Admin Web Vitest suite: **198/198 tests passing across all 11 test files**.
   - Backend Node test suite: **367/367 tests passing**.
   - Production Vite bundle (`npm run build:admin`): Clean build, zero errors.
