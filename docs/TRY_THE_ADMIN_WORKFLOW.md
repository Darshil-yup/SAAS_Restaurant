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
2. Open **SQL Editor** and run these files from this repo **in this order**, one at a time: `database/supabase_schema.sql`, then `database/migrations/001_...sql` through `031_...sql` in numeric order. Stop at the first error and report it.
3. Authentication → Users → **Add user** with your own email and a password (tick "auto confirm"). Authentication → Multi-Factor: make sure **TOTP** is enabled.
4. SQL Editor, to put yourself on the allowlist (two admins at most):
   ```sql
   select public.seed_admin_user('you@example.com', 'Your Name');
   alter role kullina_admin login password '<a long random password, saved only in your own files>';
   ```

## 3. Configure the three services

Copy each example file and fill it in. The real `.env` files are git-ignored. **Never commit them, and never paste secrets into chat or a PR.**

| Copy | To | Fill in |
|---|---|---|
| `admin_api/.env.example` | `admin_api/.env` | database URL (Supabase → Connect → Session pooler, user `kullina_admin.<ref>`), the JWKS URL, the shared `INTERNAL_ADMIN_SECRET` |
| `signup_server/.env.example` | `signup_server/.env` | project URL, the **secret key** (Settings → API Keys), three random tokens (the command is in the file) |
| `admin_web/.env.example` | `admin_web/.env` | `VITE_ADMIN_API_URL=http://localhost:4600`, project URL, the **publishable** key |

`INTERNAL_ADMIN_SECRET` must be identical in `admin_api/.env` and `signup_server/.env`.

If the API stops with "self-signed certificate in certificate chain", download Supabase's CA certificate (Settings → Database → SSL) and set `NODE_EXTRA_CA_CERTS` to its path.

## 4. Run it (three terminals, from the repo root)

```powershell
node --env-file=signup_server/.env signup_server/server.js
node --env-file=admin_api/.env admin_api/server.js
npm run admin:web
```

Expected: `Operator service on :4500`, `listening on :4600 as kullina_admin`, and Vite on `http://localhost:5174`.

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
5. Optional: put the hub secret and pairing code into a hub's `.env` (see the root `.env.example`) to pair a real hub.

Also worth checking: a request to `/signup` with no token or a wrong token must return 401.

## Not covered here

Razorpay payments and the booking-page captcha need their own free accounts; leave those variables out and subscriptions simply stay off. To let someone else reach your console, use a Cloudflare quick tunnel (`cloudflared tunnel --url http://localhost:5174`) and add the page's address as `ADMIN_WEB_ORIGIN`. The addresses change on every run.

## When something fails

- Sign-in says "not accepted": wrong password for that Supabase project's Auth user.
- "This account is not an administrator": you skipped `seed_admin_user`, or used a different email.
- Console shows no data and the browser reports a CORS error: `ADMIN_WEB_ORIGIN` doesn't exactly match the page's address.
- `gen_salt(unknown) does not exist` while loading SQL: you have an old copy of the schema files; pull again (the fix is in `19198e3`).
