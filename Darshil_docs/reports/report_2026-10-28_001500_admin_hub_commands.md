# Super Admin Console Phase 4: Hub Commands with Acknowledgement & Diagnostics

**Date:** 2026-10-28T00:15:00+05:30  
**Branch:** `feat/m2-kitchen-ops`  
**Milestone:** Super Admin Console · Phase 4 (Hub Commands with Acknowledgement, Diagnostics Bundle & Redacted Logs)

---

## WHAT WAS DELIVERED

Phase 4 bridges the cloud Super Admin Console with on-premise kitchen hubs. In strict adherence to Darshil Docs architecture principles and the Super Admin specification (§6 & §7), the system enables authorized administrators to safely dispatch operations (`force_resync` and `request_diagnostics`) to local restaurant hubs and receive guaranteed execution outcomes without violating tenant isolation or diner privacy.

### 1. Database Schema & Security Definer RPCs (`database/migrations/026_admin_commands.sql`)
- **`public.admin_commands` Table:**
  - Manages asynchronous hub commands with state lifecycle: `requested -> delivered -> acked | failed | expired`.
  - Pinned command allowlist: `command IN ('force_resync', 'request_diagnostics')`.
  - Foreign key bound to `public.restaurants(id) ON DELETE CASCADE`.
  - Records execution duration, error message, execution outcome, and structured payload/result.
- **Strict Role-Separated Security Definer RPCs:**
  - `admin_create_command(p_restaurant_id, p_command, p_payload, p_reason)`:
    - Verifies admin credentials and MFA level (`aal2`).
    - Validates command against pinned allowlist and enforces minimum 10-character reason.
    - Emits `hub_command_requested` spine event to `public.tenant_events`.
    - Granted exclusively to `kullina_admin`.
  - `admin_list_commands(p_restaurant_id, p_limit)`:
    - Lists recent commands with status, execution time, and outcome for admin review.
    - Granted exclusively to `kullina_admin`.
  - `admin_expire_commands(p_timeout_interval)`:
    - Sweeper transitioning stale `requested` or `delivered` commands to `expired`.
    - Emits `hub_command_expired` spine event.
    - Granted exclusively to `kullina_admin`.
  - `hub_poll_commands(p_restaurant_id)`:
    - Executed during hub heartbeat; atomically fetches pending `requested` commands and marks them `delivered`.
    - Enforces tenant isolation via `hub_assert_tenant`: verifies caller is an active staff user (`owner` or `manager`) or `service_role`.
    - Granted to `authenticated` and `service_role`.
  - `hub_ack_command(p_command_id, p_restaurant_id, p_status, p_result, p_error_message)`:
    - Records completion outcome (`acked` or `failed`) with execution duration.
    - Emits `hub_command_acked` or `hub_command_failed` spine event with result summary.
    - Granted to `authenticated` and `service_role`.

### 2. Hub Diagnostics Collector & Command Executor (`hub_server/lib/`)
- **`diagnostics.js`:**
  - Collects environment metrics (Node.js version, platform, architecture, memory usage, uptime).
  - Collects sync status (queue length, sync cursor, offline state).
  - Collects floor state (active devices, enrolled waiters).
  - Collects config flags without exposing secret keys.
  - **Invariant I9 Privacy Enforcement:** Incorporates `sanitizeLogs` and `sanitizeLogLine` which strictly redacts bearer tokens, API keys, PINs, passwords, Indian mobile numbers (`+91` / 10-digit), and customer email addresses before any log tail is exported.
- **`commandExecutor.js`:**
  - Enforces pinned command allowlist: rejects unrecognised commands loudly and marks status `failed`.
  - Handles `force_resync`: signals the sync engine to immediately flush pending queues.
  - Handles `request_diagnostics`: bundles sanitized system health metrics and recent redacted logs.
  - Enforces execution idempotency via an in-memory execution cache to prevent re-running already acknowledged commands.

### 3. Fail-Soft Heartbeat Integration (`hub_server/lib/heartbeat.js` & `server.js`)
- Extended `createHeartbeatRunner` to accept an optional `executor` instance.
- On each heartbeat, polls pending commands via `hub_poll_commands`, runs them through `commandExecutor`, and acknowledges results via `hub_ack_command`.
- **Fail-Soft Principle:** Any network blip or command failure during heartbeat command execution is caught and logged as a warning; the heartbeat reporting itself never fails or aborts.

### 4. Admin API Endpoints (`admin_api/lib/app.js`)
- `POST /api/tenants/:id/commands`: Validates admin session, checks reason length, and dispatches command.
- `GET /api/tenants/:id/commands`: Returns command history for the tenant.

### 5. Admin Web API Client & UI (`admin_web/`)
- **`admin_web/src/lib/api.js`:** Added typed client methods `sendCommand(id, { command, payload, reason })` and `listCommands(id, { limit })`.
- **`admin_web/src/screens/TenantCommands.jsx`:**
  - **Disconnected Hub Banner:** Clearly warns the administrator if the hub is currently offline/silent (`commands cannot be delivered until the hub reconnects`).
  - **Action Dialogs:** Features dedicated modals for "Force Resync" and "Request Diagnostics", both enforcing the 10-character reason rule with live counter.
  - **Lifecycle Table:** Real-time visibility into command statuses (`requested`, `delivered`, `acked`, `failed`, `expired`) with execution duration and author attribution.
  - **Diagnostics Bundle Inspector:** Modal viewer allowing inspection of collected environment metrics, queue stats, and monospace view of redacted log tails.

---

## VERIFICATION & TEST RESULTS

1. **Database Schema & RPC Hermetic Tests (`hub_server/test/adminCommandsSchema.test.mjs`):**
   - 10/10 tests passing on in-memory PGlite with real PostgreSQL engine.
   - Verified allowlist enforcement (`force_resync`, `request_diagnostics`).
   - Verified reason length invariant (>= 10 chars).
   - Verified tenant isolation (`hub_assert_tenant`) preventing unauthorized restaurants from polling/acking foreign commands.
   - Verified tamper-evident spine event logging for requested, acked, and failed commands.
2. **Spine Security Privileges Regression (`hub_server/test/adminSpineSchema.test.mjs`):**
   - 56/56 tests passing. Verified `kullina_admin` RPC list is strictly pinned and matches all migrations.
3. **Hub Diagnostics & Command Executor Tests (`hub_server/test/commandExecutor.test.mjs`):**
   - 8/8 tests passing. Verified log sanitization (PINs, phones, emails, tokens), unknown command rejection, and execution idempotency.
4. **Heartbeat Command Runner Integration (`hub_server/test/heartbeatCommands.test.mjs`):**
   - 3/3 tests passing. Verified polling, execution, acknowledgement, and fail-soft error handling.
5. **Admin API HTTP Integration (`hub_server/test/adminApiCommands.test.mjs`):**
   - 4/4 tests passing covering authorization, validation, dispatch, and history listing.
6. **Web Client & UI Integration Tests (`admin_web/test/TenantCommands.test.jsx`):**
   - 7/7 tests passing covering disconnected banner, reason validation, command dispatch, diagnostics modal, and error states.
7. **Full Suite Regression:**
   - Admin Web Vitest suite: **192/192 tests passing across all 10 test files**.
   - Backend Node test suite: **356/356 tests passing**.
   - Production Vite bundle (`npm run build:admin`): Clean build, zero errors.
