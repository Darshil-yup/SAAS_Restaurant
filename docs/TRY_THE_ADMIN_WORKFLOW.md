# Try the admin workflow on your own machine

For a teammate who has pulled the repo and wants to run and test the super admin console and the operator service end to end. It uses **your own free Supabase project**, so nothing here touches anyone else's data. About 30 minutes the first time.

You need: Node 20.6 or newer (for `--env-file`), a free Supabase account, and an authenticator app on your phone.

```
browser ──> admin_web (5174) ──> admin_api (4600) ──> Supabase (as role kullina_admin)
                                      └──> signup_server (4500, operator, holds the service key) ──> Supabase
```

## 1. Install and check the tests pass

```powershell
git fetch origin
git checkout feat/m2-kitchen-ops
npm install
npm run test:hub
npm run test:web
```

Both should finish with no failures (about 2,200 hub tests and 1,380 web tests). If they don't, stop and say so.

## 2. Make a free Supabase project and load the database

1. supabase.com → New project (free plan is fine). Note its **project ref** (the part before `.supabase.co`).
2. Open **SQL Editor** and run these files from this repo **in this order**, one at a time: `database/supabase_schema.sql`, then `database/migrations/001_...sql` through `032_...sql` in numeric order. Stop at the first error and report it.
3. Authentication → Users → **Add user** with your own email and a password (tick "auto confirm"). Authentication → Multi-Factor: make sure **TOTP** is enabled.
4. Authentication → **Sign In / Providers** → turn on **Allow anonymous sign-ins**. A restaurant's hub signs in anonymously before it pairs, so without this a hub can never pair ("CLOUD_UNREACHABLE").
5. SQL Editor, to put yourself on the allowlist (two admins at most) and give the two service roles their passwords:
   ```sql
   select public.seed_admin_user('you@example.com', 'Your Name');
   alter role kullina_admin login password '<a long random password, saved only in your own files>';
   alter role kullina_alerts login password '<a different long random password>';
   ```

## 3. Configure the four services

Copy each example file and fill it in. The real `.env` files are git-ignored. **Never commit them, and never paste secrets into chat or a PR.**

| Copy | To | Fill in |
|---|---|---|
| `admin_api/.env.example` | `admin_api/.env` | database URL (Supabase → Connect → Session pooler, user `kullina_admin.<ref>`), the JWKS URL, the shared `INTERNAL_ADMIN_SECRET` |
| `signup_server/.env.example` | `signup_server/.env` | project URL, the **secret key** (Settings → API Keys), three random tokens (the command is in the file) |
| `admin_web/.env.example` | `admin_web/.env` | `VITE_ADMIN_API_URL=http://localhost:4600`, project URL, the **publishable** key |
| `alert_worker/.env.example` | `alert_worker/.env` | database URL for the role `kullina_alerts` (the password from step 2) |

`INTERNAL_ADMIN_SECRET` must be identical in `admin_api/.env` and `signup_server/.env`.

If the API stops with "self-signed certificate in certificate chain", download Supabase's CA certificate (Settings → Database → SSL) and set `NODE_EXTRA_CA_CERTS` to its path.

## 4. Run it (four terminals, from the repo root)

```powershell
node --env-file=signup_server/.env signup_server/server.js
node --env-file=admin_api/.env admin_api/server.js
node --env-file=alert_worker/.env alert_worker/server.js
npm run admin:web
```

Expected: `Operator service on :4500`, `listening on :4600 as kullina_admin`, `running as kullina_alerts, every 60 s`, and Vite on `http://localhost:5174`.

**Or start it all with one command:** `powershell -ExecutionPolicy Bypass -File scripts\kullina-start.ps1` (add `-Tunnel` for public
addresses, `-Hub` for a test restaurant hub on 4596, `-Stop` to stop everything it started). It keeps the settings outside the repo, in
`kullina-operator.env`, `kullina-admin.env` and `kullina-alerts.env` in your home folder (or `$env:KULLINA_ENV_DIR`); the top of the
script says which keys go in each.

## 5. The workflow to test

1. Open http://localhost:5174, sign in, scan the QR code with your authenticator app, and enter the code.
2. **Audit log** should show `admin.user_added` and your `admin.signin`.
3. Create a test restaurant (the console's onboarding screen, or directly):
   ```powershell
   $t = '<SIGNUP_OPERATOR_TOKEN from signup_server/.env>'
   Invoke-RestMethod -Method Post http://localhost:4500/signup -Headers @{Authorization="Bearer $t"} -ContentType 'application/json' -Body '{"name":"My Test Kitchen","city":"Pune"}'
   ```
   It returns a pairing code and a one-time hub secret.
4. **Fleet** → Refresh: the restaurant should appear on a 14-day trial.
5. **Run a test hub and pair it** (a fourth terminal; it uses its own empty folder and port, so it never touches another hub's data or `.env`):
   ```powershell
   $d = "$env:TEMP\kullina-test-hub"; New-Item -ItemType Directory -Force $d | Out-Null
   $env:HUB_DATA_DIR = $d; $env:PORT = '4596'
   $env:SUPABASE_URL = 'https://<your-ref>.supabase.co'; $env:SUPABASE_ANON_KEY = '<the publishable key>'
   $env:HUB_PROVISIONING_SECRET = '<the one-time secret from step 3>'
   $env:HUB_HEARTBEAT_FIRST_MS = '5000'; $env:HUB_HEARTBEAT_MS = '30000'
   Set-Location $d
   node '<path to this repo>\hub_server\server.js'
   ```
   Then, from another terminal, pair it with the code from step 3:
   ```powershell
   Invoke-RestMethod -Method Post http://localhost:4596/pair -ContentType 'application/json' -Body '{"pairing_code":"<the code>"}'
   ```
   Within a minute **Fleet** shows the restaurant with a live hub, and the **Timeline** shows its first report.
6. **Try an alert.** Mark the restaurant's payment overdue in the SQL editor, wait about a minute, and press Refresh on **Alerts**: "Payment Past Due" appears. Set it back and the alert closes by itself.
   ```sql
   update public.restaurants set plan_status = 'past_due' where pairing_code = '<the code>';   -- raises the alert
   update public.restaurants set plan_status = 'active'   where pairing_code = '<the code>';   -- clears it
   ```
   To see the main one, "Hub silent in service": give the restaurant opening hours, stop the test hub, and wait 16 minutes.
   ```sql
   insert into public.tenant_admin_meta (restaurant_id, service_hours)
   select id, '{"open":"00:00","close":"23:59"}'::jsonb from public.restaurants where pairing_code = '<the code>'
   on conflict (restaurant_id) do update set service_hours = excluded.service_hours;
   ```
   A restaurant whose hub has never reported raises no alert: it shows as "never seen" on Fleet.

Also worth checking: a request to `/signup` with no token or a wrong token must return 401.

**Deploying it for real, not just on your own machine:** see [DEPLOYING_THE_ADMIN_SIDE.md](DEPLOYING_THE_ADMIN_SIDE.md).

## Not covered here

Razorpay payments and the booking-page captcha need their own free accounts; leave those variables out and subscriptions simply stay off. To let someone else reach your console, use a Cloudflare quick tunnel (`cloudflared tunnel --url http://localhost:5174`) and add the page's address as `ADMIN_WEB_ORIGIN`. The addresses change on every run.

## When something fails

- Sign-in says "not accepted": wrong password for that Supabase project's Auth user.
- "This account is not an administrator": you skipped `seed_admin_user`, or used a different email.
- Console shows no data and the browser reports a CORS error: `ADMIN_WEB_ORIGIN` doesn't exactly match the page's address.
- `gen_salt(unknown) does not exist` while loading SQL: you have an old copy of the schema files; pull again (the fix is in `19198e3`).
