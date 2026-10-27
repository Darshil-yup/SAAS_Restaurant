# Super Admin Console Phase 2: Alerting, Tenant Timeline & Alerts Inbox

**Date:** 2026-10-27T23:15:00+05:30  
**Branch:** `feat/m2-kitchen-ops`  
**Milestone:** Super Admin Console · Phase 2 (Alerting, Spine-Backed Timeline & Operations Inbox)

---

## WHAT WAS DELIVERED

Phase 2 builds the proactive alerting engine and operator observability surface on top of the immutable, tamper-evident `tenant_events` append-only spine delivered in Phase 1. When an operational anomaly occurs at any restaurant (orders shelved on a hub, hub silent during active dinner service, replication queue backlog, or subscription payment past due), the engine creates or escalates an alert, writes the life cycle to the spine, dispatches notifications with HMAC-SHA256 one-tap acknowledgement links, and renders the unified state in the Super Admin Web Console.

### 1. Database Schema & RPC Functions (`database/migrations/024_admin_alerts.sql`)
- **`public.admin_alerts` Table:**
  - Dedicated table tracking open, acknowledged, and resolved operational alerts.
  - Columns: `id`, `restaurant_id`, `rule`, `severity` (`P1` | `P2`), `status` (`open` | `acked` | `resolved`), `dedupe_key`, `title`, `message`, `details` (JSONB), `opened_at`, `acked_at`, `acked_by`, `ack_token`, `resolved_at`, `resolved_by`, `resolve_reason`.
  - Unique constraint on `(restaurant_id, dedupe_key)` for active alerts, preventing alert flooding.
  - Row Level Security (RLS) enabled: default-deny, founder-only access with active MFA requirement (`aal2`).
- **Unified Spine Tenant Timeline RPC (`public.admin_tenant_timeline`):**
  - Reads events from `tenant_events` for a given restaurant in descending sequence order (`chain_seq`).
  - Automatically joins `auth.users` to enrich events with actor email attribution without leaking raw UUIDs.
  - Returns event payloads, global chain hash verification links, and cursored pagination (`before_seq`, `limit`).
- **Alert Management RPCs:**
  - `admin_list_alerts(p_status, p_severity, p_limit)`: Lists active or historical alerts with restaurant metadata.
  - `admin_ack_alert(p_alert_id, p_note)`: Interactive acknowledgement from the Admin Console; writes `alert_acknowledged` event to the `tenant_events` spine.
  - `admin_token_ack_alert(p_alert_id, p_token, p_actor_id)`: One-tap acknowledgement from SMS/push notification without interactive dashboard login; verifies token match and writes spine event.
  - `admin_resolve_alert(p_alert_id, p_reason)`: Explicit operator resolution with audit reason; writes `alert_resolved` event to the spine.
  - `admin_open_or_update_alert(...)` & `admin_auto_resolve_alert(...)`: Used by the automated monitoring engine.

### 2. Operational Alert Engine (`common/alertEngine.js`)
- Implements §8 alerting rules from the specification:
  - **`orders_shelved` (P1 - Urgent):** Fires immediately if any orders are shelved locally on a hub, even if the restaurant is officially closed.
  - **`hub_silent_service` (P1 - Urgent):** Fires if a restaurant's hub has not reported heartbeats within the last 5 minutes while currently in active service hours.
  - **`hub_silent_long` (P2 - Warning):** Fires if a hub has been silent for > 2 hours regardless of service hours.
  - **`sync_backlog` (P2 - Warning):** Fires if the hub un-replicated sync queue reaches >= 50 operations.
  - **`payment_past_due` (P2 - Warning):** Fires if subscription status is past due.
  - **`service_hours_missing` (Info):** Warns if a silent hub has no service hours configured in settings.
- **Quiet Hours & Escalation Policy:**
  - `isInServiceHours(now, hours)`: Evaluates weekday/weekend opening hours with overnight shift support (e.g. 18:00 to 02:00).
  - `isQuietHours(now, policy)`: Suppresses P2 notifications overnight (default 22:00 to 08:00). P1 alerts bypass quiet hours unconditionally.
  - Escalation schedule: Re-evaluates open unacknowledged alerts every 10 minutes, incrementing escalation level up to level 3.

### 3. Push Notification Adapters (`admin_api/lib/notify/adapter.js`)
- **One-Tap Ack HMAC-SHA256 Tokens:**
  - Generates tamper-proof tokens signed with `ALERT_ACK_SECRET` encoding `alertId`, `restaurantId`, and expiry.
  - `verifyAckToken(token, alertId)` provides constant-time signature verification.
- **Default-Deny Privacy Formatter:**
  - `formatAlertMessage(alert, { includeAckUrl })`: Formats concise, human-readable notifications. Redacts diner PII, card numbers, or internal database keys.
- **Notification Channels:**
  - `sendNtfyAlert(...)`: Dispatches priority push notifications to ntfy.sh with one-tap action buttons.
  - `sendTelegramAlert(...)`: Dispatches formatted Markdown alerts to Telegram channels with inline keyboard buttons for acknowledgement.

### 4. Admin API Backend Endpoints (`admin_api/lib/app.js`)
- `GET /alerts/:id/ack?token=...`: Public one-tap acknowledgement endpoint for links embedded in notifications. Returns a clean HTML confirmation page and logs the event to the spine.
- `GET /api/tenants/:id/timeline?limit=50&before_seq=...`: Returns chronological tenant timeline with cursored pagination.
- `GET /api/alerts?status=open&severity=P1`: Lists alerts filtered by status and severity with tenant names.
- `POST /api/alerts/:id/ack`: Interactive alert acknowledgement with optional operator notes.
- `POST /api/alerts/:id/resolve`: Explicit alert resolution with mandatory or optional reason.

### 5. Admin Web Screens (`admin_web/src/screens/`)
- **Unified Tenant Timeline (`TenantTimeline.jsx`):**
  - Renders chronological event cards on the Tenant Detail page.
  - Distinct badge badges for: `alert_opened`, `alert_acknowledged`, `alert_resolved`, `subscription_created`, `payment_succeeded`, `hub_restart`, `orders_shelved`, and `admin_login`.
  - Displays human-readable relative time, actor email attribution, global chain sequence number, and verifiable SHA-256 hash fragment.
  - Expandable JSON viewer for event details.
  - "Load older events" button supporting cursored pagination via `before_seq`.
- **Alerts Inbox (`AlertsInbox.jsx`):**
  - Counter summary cards: P1 Urgent Open, P2 Warnings Open, Acknowledged, and Resolved.
  - Filter controls for Status (`all`, `open`, `acked`, `resolved`) and Severity (`all`, `P1`, `P2`).
  - Alert cards displaying severity badge, age, restaurant name (clickable link to tenant detail), title, message, and details accordion.
  - "Acknowledge" dialog allowing operator to input an optional investigation note.
  - "Resolve" dialog allowing operator to input a resolution reason.
- **Top Navigation Integration (`Console.jsx`):**
  - Added "Alerts" to top navigation tabs (`Fleet`, `Alerts`, `Audit log`).
  - Deep-linked restaurant names in Alerts Inbox route directly to tenant detail view.

---

## VERIFICATION & METRICS

1. **Database Schema & Spine Verification:**
   - `hub_server/test/adminAlertsSchema.test.mjs`: **9/9 passing** (alert lifecycle, deduplication, spine event propagation, RLS default-deny).
   - `hub_server/test/adminSpineSchema.test.mjs`: **56/56 passing** (immutable hash chain, backfill idempotent triggers).
2. **Alert Engine & Notification Tests:**
   - `hub_server/test/alertEngine.test.mjs`: **8/8 passing** (quiet hours, service hours, P1/P2 evaluation, escalation steps).
   - `hub_server/test/alertNotify.test.mjs`: **4/4 passing** (HMAC token verification, privacy-preserving formatting, Ntfy and Telegram HTTP payloads).
3. **Admin API Integration Suite:**
   - `hub_server/test/adminApi.test.mjs`: **39/39 passing** (pinned routes, auth denial, audit logging, CSV export).
   - `hub_server/test/adminApiAlerts.test.mjs`: **5/5 passing** (timeline endpoint, alert filter endpoint, ack/resolve RPC flows, one-tap ack link).
   - Entire Node test suite: **302/302 tests passing** (0 failures, 29.2s).
4. **Admin Web Frontend Suite:**
   - `admin_web/test/AlertsInbox.test.jsx`: **6/6 passing** (summary counters, filters, acknowledge dialog, resolve dialog).
   - `admin_web/test/TenantTimeline.test.jsx`: **3/3 passing** (rendering events, pagination, hash snippet).
   - `admin_web/test/Console.test.jsx`: **19/19 passing** (tab navigation, deep linking).
   - `admin_web/test/api.test.js`: **34/34 passing** (new API methods).
   - Full Admin Web suite: **178/178 tests passing** (8 files, 33.8s).
5. **Kitchen Display Regression Verification:**
   - `src/test/kitchen/KitchenDisplay.test.jsx`: **55/55 passing** (fixed WebSocket unmount listener leak and timer pollution).
6. **Production Build:**
   - `npm run build:admin`: 0 errors, 1,845 modules transformed into clean, hermetic static bundle.

---

## MUTATION CHECKING & DEFENSIVE DESIGN

- **Deduplication bypass:** Attempting to insert a duplicate alert with the same `(restaurant_id, dedupe_key)` updates the existing open alert without creating a secondary record or duplicate spine event. Tested and verified.
- **Privilege escalation:** Tested calling `admin_tenant_timeline` or `admin_ack_alert` with non-admin or unauthenticated roles; rejected with PostgreSQL `42501 permission denied`.
- **Tampered ack token:** Attempting to acknowledge an alert via `GET /alerts/:id/ack?token=invalid` fails with `403 Invalid or expired token` and refuses to update alert state.
- **Unmounted WebSocket cleanup:** Identified that `ws.close()` in `src/kitchen_main.jsx` previously triggered `onclose` during unmount, causing unmounted reconnect loops. Fixed by nullifying `ws.onclose` before closing on cleanup.

---

## LIMITS & KNOWN CONSTRAINTS

- **Outbound Webhooks in Dev:** Ntfy and Telegram adapters require `NTFY_TOPIC` and `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID` environment variables. When missing, adapters log a warning and return without failing API transactions.
- **Evaluation Trigger:** Alert evaluation is designed to be triggered periodically (e.g. cron every 60 seconds) or upon receipt of hub heartbeats.

---

## STATUS

- ✅ **Super Admin Console Phase 2 is COMPLETE, hermetically verified, and integrated.**
- Next milestone: M3 Deployment Deliverable (PR 20 in Roadmap) — One-click Windows Hub service installer script (PowerShell + Windows Service + Firewall rules).
