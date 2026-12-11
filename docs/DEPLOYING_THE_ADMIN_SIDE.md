# Deploying the admin side: what runs where, what is ready, what is not

The restaurant hub (the POS on a restaurant's laptop) is installed by `deploy/windows/` and is covered in [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md). This page is about the **cloud side**: the super admin console and the services behind it. For running it on your own machine first, see [TRY_THE_ADMIN_WORKFLOW.md](TRY_THE_ADMIN_WORKFLOW.md).

## What there is to deploy

| Piece | What it is | Holds | Where it may run |
|---|---|---|---|
| **Supabase project** | The database, sign-in and the hubs' cloud. Managed by Supabase. | everything | Supabase |
| **`admin_web/`** | The console page. A static build (`npm run build:admin` makes `admin_web/dist`). | public settings only | any static host (`admin_web/vercel.json` is written for Vercel) |
| **`admin_api/`** | The console's API. Node. | login for the role `kullina_admin` | its own host; **never** on the same host as the operator service |
| **`alert_worker/`** | Opens and closes alerts every minute. Node. | login for the role `kullina_alerts` | anywhere that is not the operator host |
| **`signup_server/`** | The operator service: creates restaurants, subscriptions, Razorpay webhooks, the public booking page. Node. | the Supabase **service key**, Razorpay keys | its own host, locked down |
| **Restaurant hubs** | One per restaurant, on their laptop. | that restaurant's one-time secret | the restaurant |

Why the split: each piece holds only the credentials its job needs, so a leak of one is not a leak of the database. `admin_api` and `alert_worker` refuse to start if they find a service key in their environment.

## Three ways to run it

1. **On your own machine (works today).** Four terminals, as in the guide. Use this to develop and to let a colleague test. Each person should use **their own free Supabase project**.
2. **Shared for a demo, free (works today).** Cloudflare quick tunnels give the console and the API temporary public addresses with no account and no domain: `cloudflared tunnel --url http://localhost:5174` and the same for `4600`. Set the API's `ADMIN_WEB_ORIGIN` to the console's tunnel address and the console's `VITE_ADMIN_API_URL` to the API's. The addresses change on every run and there is no uptime guarantee, so this is for a meeting, not for customers.
3. **Real hosting (not built yet).** See below.

## What real hosting needs

Nothing in the repository yet builds a server image or starts these services for you, so a first deployment is manual work:

- **A small Linux server** running `signup_server`, `admin_api` and `alert_worker` as three separate services (for example systemd units), with an HTTPS reverse proxy in front of the two that face the internet. The operator service should not share a host with the admin API (docs/SUPER_ADMIN.md); two small servers, or one server and a stricter split, meets that.
- **A domain name**, so the console, the API and the operator service have stable HTTPS addresses. Cloudflare Tunnel with a named tunnel avoids opening any port.
- **The console's static build** on a static host, built with `VITE_ADMIN_API_URL` pointing at the API's real address.
- **A Supabase plan that suits production.** The free plan pauses idle projects and has no daily backups; paid plans add backups. Decide before real customers.
- **Secrets in the host's own secret store or env files** (never the repository). The variables for each service are in its `.env.example`.

## Go-live checklist

1. All migrations applied, `database/supabase_schema.sql` then `001` to `032`, with no errors.
2. **Allow anonymous sign-ins** turned on in Supabase Auth (hubs need it to pair) **and** captcha or rate limits on sign-ups, since anyone can then create throwaway anonymous users.
3. TOTP multi-factor enabled; the two admins created and seeded with `seed_admin_user`.
4. Passwords set for `kullina_admin` and `kullina_alerts`, by hand, each different, saved only in the host's secrets.
5. `ADMIN_WEB_ORIGIN` equals the console's exact address; `ADMIN_TRUST_PROXY` set to the number of proxies in front of the API.
6. Optional but wise: `ADMIN_IP_ALLOWLIST`, so only your addresses can reach the API.
7. Razorpay live keys and plans, the webhook pointed at the operator service, and Turnstile keys, only when billing is switched on.
8. Test with a real hub: pair it, watch it on Fleet, break something, see the alert, fix it, see it close.
9. Restart each service and confirm it comes back by itself.

## What is not finished (so nobody is surprised)

- **No paging.** Alerts appear in the console's inbox. Nobody is texted or emailed yet: there is no channel configured.
- **Backup screen is misleading.** `admin_get_backup_status()` (migration 029) returns fixed text such as "PITR enabled", which is not true on every plan. Do not show it to a customer as fact until it reads the real state.
- **Alerts read opening hours in India time** whatever time zone a restaurant names.
- **No deployment automation**: no container image, process manager files, or CI deploy for these services.
- **Payments untested**: Razorpay test mode was started but not completed.
- **Windows installer and signed hub updates** were merged from the colleague's branch but have not been run on a real restaurant laptop.
