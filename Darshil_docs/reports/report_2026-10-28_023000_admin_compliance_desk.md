# Super Admin Console Phase 7: Compliance Desk, DPDP Requests, Authority Register, Access Review & Backup Posture

**Date:** 2026-10-28T02:30:00+05:30  
**Branch:** `feat/m2-kitchen-ops`  
**Milestone:** Super Admin Console · Phase 7 (Compliance Desk: DPDP Statutory Data Requests, Legal & Regulatory Register, Quarterly Admin Access Review & Transparent Backup Posture Report)

---

## WHAT WAS DELIVERED

Phase 7 completes the compliance and governance surface for the Kullina Super Admin Console. Guided by §7 (P7-1 to P7-4) of `docs/SUPER_ADMIN_BUILD_SHEET.md`, this milestone implements rigorous statutory compliance with the Digital Personal Data Protection (DPDP) Act 2023, formalizes the legal notice and regulatory summons register, institutes mandatory quarterly admin access reviews with cryptographic spine certification, and delivers an honest, unvarnished backup and restore posture report.

### 1. Database Schema & Security Definer RPCs (`database/migrations/029_admin_compliance.sql`)
- **Schema Additions:**
  - `public.compliance_data_requests`:
    - Tracks DPDP data subject requests (`access`, `erasure`, `correction`, `objection`).
    - Enforces Invariant I1 & I9: Mandates `guest_identifier_hash` (e.g. SHA-256); raw customer phone numbers, emails, or names are strictly prohibited in the console database.
    - Statutory SLA tracking: Default `due_at` set to 30 days from receipt.
    - Status lifecycle: `received` -> `forwarded_to_hub` -> `completed` / `rejected`.
  - `public.compliance_authority_requests`:
    - Formal statutory register for government inquiries, tax inspection orders (e.g. State GST notices), and law enforcement summonses.
    - Scope, authority name, official notice reference, target restaurant (or platform-wide), and outcome tracking.
    - Status lifecycle: `received` -> `in_review` -> `counsel_cleared` -> `fulfilled` / `refused`.
  - `public.compliance_access_reviews`:
    - Quarterly certification records (`quarter` in `YYYY-Q[1-4]` format).
    - Tracks active super administrator counts, MFA enforcement counts, certified timestamp, and certified founder ID.
- **Security Definer RPCs:**
  - `admin_log_data_request(p_restaurant_id, p_request_type, p_guest_identifier_hash, p_channel, p_notes, p_reason)`: Logs DPDP request, asserts reason >= 10 chars, writes spine event `compliance.data_request_logged`.
  - `admin_update_data_request_status(p_request_id, p_status, p_notes, p_reason)`: Updates DPDP lifecycle status, sets `completed_at` on terminal status, writes spine event `compliance.data_request_status_updated`.
  - `admin_list_data_requests(p_status, p_limit)`: Queries DPDP requests with restaurant name, days remaining, and statutory breach indicator.
  - `admin_log_authority_request(p_authority_name, p_request_ref, p_scope_description, p_restaurant_id, p_reason)`: Logs authority summons with reason >= 10 chars, writes spine event `compliance.authority_request_logged`.
  - `admin_update_authority_request(p_request_id, p_status, p_outcome_summary, p_reason)`: Updates legal review status with reason >= 10 chars, writes spine event `compliance.authority_request_updated`.
  - `admin_list_authority_requests(p_limit)`: Queries legal summonses with target restaurant name and handling admin.
  - `admin_get_access_review_data()`: Evaluates active super administrators from `public.admin_users`, calculates 90-day login activity, verifies TOTP MFA enforcement (`aal2`), and returns historical review certifications.
  - `admin_certify_access_review(p_quarter, p_notes, p_reason)`: Certifies quarterly review, updates review ledger, and writes global spine event `compliance.access_review_certified`.
  - `admin_get_backup_status()`: Evaluates provable database backup posture (PITR 7-day window, continuous WAL archiving, automated daily 02:00 UTC physical snapshot, managed cloud standby) and hub fleet persistence metrics (total tracked, online last 15m, pending sync queues, quarantined events), and explicitly discloses unmonitored host dimensions.
- **Access Control & Invariant Protections:**
  - Revoked from `PUBLIC`, `anon`, `authenticated`, and `service_role`.
  - Granted exclusively to `kullina_admin` with mandatory MFA (`aal2`) enforced via `spine_assert_admin()`.
  - Invariant I1: Zero queries touching tenant operational tables (`invoices`, `orders`, `order_items`, `guest_feedback`, etc.).

### 2. Admin API Endpoints (`admin_api/lib/app.js`)
- **DPDP Data Requests (P7-1):**
  - `GET /api/compliance/data-requests`: Lists data subject requests with optional status filter.
  - `POST /api/compliance/data-requests`: Logs new request with validated hash and Invariant I4 reason.
  - `PUT /api/compliance/data-requests/:id/status`: Updates lifecycle state with audit justification.
- **Authority Register (P7-2):**
  - `GET /api/compliance/authority-requests`: Lists formal legal and regulatory inquiries.
  - `POST /api/compliance/authority-requests`: Logs authority notice with mandatory reference and audit reason.
  - `PUT /api/compliance/authority-requests/:id`: Updates legal review state and counsel clearance.
- **Quarterly Access Review (P7-3):**
  - `GET /api/compliance/access-review`: Fetches administrator roster, MFA compliance, and review history.
  - `POST /api/compliance/access-review/certify`: Certifies quarter (e.g. `2026-Q4`) with audit justification.
- **Backup & Restore Posture (P7-4):**
  - `GET /api/compliance/backup-status`: Returns honest posture report and disclosed limitations.

### 3. Admin Web UI & Client (`admin_web/src/`)
- **API Client Extensions (`admin_web/src/lib/api.js`):**
  - Added `listDataRequests()`, `logDataRequest()`, `updateDataRequestStatus()`, `listAuthorityRequests()`, `logAuthorityRequest()`, `updateAuthorityRequest()`, `getAccessReviewData()`, `certifyAccessReview()`, `getBackupStatus()`.
- **Compliance Desk Screen (`admin_web/src/screens/ComplianceDesk.jsx`):**
  - **Header & Navigation Tabs:** Data Subject Requests, Authority Register, Quarterly Access Review, Backup & Restore Posture.
  - **Tab 1: Data Subject Requests (DPDP):**
    - Explanatory banner clarifying that erasure execution is performed on on-premises hub storage; cloud console tracks status and 30-day SLA only.
    - Requests table with restaurant name, request type badge, pseudonymized hash, channel, status badge, SLA countdown, and action button.
    - Modals for logging new requests and updating lifecycle state, enforcing Invariant I4 audit justification.
  - **Tab 2: Authority Register:**
    - Notice clarifying that platform disclosures require external counsel clearance.
    - Register table showing authority name, official reference, inquiry scope, target, status, and action button.
    - Modals for logging summonses and updating counsel review / fulfillment outcome.
  - **Tab 3: Quarterly Access Review:**
    - Active super administrator roster displaying user names, emails, roles, TOTP MFA `aal2` enforcement badges, last sign-in timestamps, and 90-day sign-in frequencies.
    - Historical certification ledger detailing past quarters, certified dates, certified by, and notes.
    - Modal for certifying quarterly reviews with audit justification.
  - **Tab 4: Backup & Restore Posture:**
    - Honest posture cards: Cloud Database Recovery (PITR enabled, 7-day retention, WAL archiving, 02:00 UTC snapshot) and Hub Fleet Sync Posture (monitored hubs, online hubs, pending queues, quarantined counts).
    - Transparently Disclosed Unmonitored Dimensions panel highlighting unmonitored host-level NVMe SMART wear and local offline hardware backup health.
- **Console Shell Mounting (`admin_web/src/screens/Console.jsx`):**
  - Mounted as top-level tab `Compliance` in `PLACES`.

---

## VERIFICATION & TEST RESULTS

1. **Schema & Security Definer RPC Verification (`hub_server/test/adminComplianceSchema.test.mjs`):**
   - 5/5 tests passing with real PGlite:
     - MFA denial on non-admin / non-MFA caller.
     - DPDP request logging, 10-char reason enforcement, pseudonymization validation, and spine event emission.
     - Authority request logging, status transitions, and spine event recording.
     - Quarterly access review evaluation and certification recording.
     - Backup posture reporting and unmonitored aspects disclosure.
2. **Pinned Admin Surface & Invariant I1 Verification (`hub_server/test/adminSpineSchema.test.mjs`):**
   - 56/56 tests passing. Added all 9 compliance RPCs to pinned `ADMIN_RPCS`. Invariant I1 regex verified zero access to tenant operational tables.
3. **API Integration Tests (`hub_server/test/adminApiCompliance.test.mjs`):**
   - 3/3 tests passing against live PGlite:
     - REST CRUD on DPDP data requests.
     - REST CRUD on authority requests.
     - REST access review and backup posture reporting.
4. **Admin Web Client Suite (`admin_web/test/api.test.js`):**
   - 35/35 tests passing, validating all compliance client methods with query parameter formatting.
5. **Compliance Desk Screen Tests (`admin_web/test/ComplianceDesk.test.jsx`):**
   - 7/7 tests passing:
     - Initial load and DPDP table rendering.
     - Logging new data request with I4 reason and I1 pseudonymization.
     - Updating request status to completed.
     - Switching to Authority Register, viewing summonses, logging new inquiry.
     - Updating authority review to counsel-cleared.
     - Switching to Quarterly Access Review, inspecting MFA enforcement, certifying 2026-Q4.
     - Switching to Backup & Restore posture, verifying PITR and unmonitored dimensions.
6. **Full Suite Regression Runs:**
   - `admin_web/test/`: 13 test files, 209/209 tests passing.
   - `hub_server/test/admin*.test.mjs`: 347/347 tests passing.
   - Production Vite build: 0 errors, built cleanly in 8.48s.

---

## SUMMARY STATUS

Phase 7 Compliance Desk is **DONE · PROVEN**. All code complies strictly with Darshil Docs standards: hermetic PGlite verification, immutable spine audit logging, zero diner PII retention, default-deny authorization, and transparent governance reporting.
