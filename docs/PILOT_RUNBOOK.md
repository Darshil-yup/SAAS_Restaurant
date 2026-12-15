# Pilot runbook — one restaurant, 1 to 2 weeks

*What to do, in order, to run Kullina at one real restaurant. Steps marked ☐ are to tick on the day. Write up what happened in
[pilot-report-template.md](pilot-report-template.md) when it ends.*

**Shape of the pilot.** The hub runs on the restaurant's own reception laptop and serves the waiter, kitchen and reception screens over the
restaurant's Wi-Fi. Supabase holds the restaurant, its staff and a synced copy of the data. The super admin side (console, admin API, operator
service, alert worker) runs elsewhere and only watches. The hub is not hosted in the cloud: it prints to local printers and accepts only
requests from the local network ([DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)).

---

## 0. Decide before you start

| Decision | Default for the pilot |
|---|---|
| Billing | **Run alongside the restaurant's existing billing.** Our bills can now carry the restaurant's GSTIN under a "TAX INVOICE" heading and show the rounding, but they still have no HSN/SAC code, no place of supply, no financial-year invoice series and no credit note, and the tax rules were never checked by a CA ([the GST audit](../Darshil_docs/reports/report_2026-10-26_133000_gst_audit.md)). Until a CA signs off, use Kullina for orders, kitchen tickets and table status, and let the restaurant keep issuing its own legal bills. A restaurant on the composition scheme or without a GSTIN must not collect GST on a bill at all: leave the GSTIN empty. |
| Payment for Kullina | None. Give a complimentary plan (§2). Razorpay is not set up. |
| Supabase plan | The organisation is on the **free plan**. Check Supabase's current terms: free projects may pause when idle and have no automatic backups. Either upgrade for the pilot or follow the daily backup in §5. |
| Where the admin side runs | Your PC with the launcher (`scripts\kullina-start.ps1`, add `-Tunnel` to reach it from outside) or a small paid host. If it is your PC, alerts stop whenever the PC sleeps. |
| Who is on site | Someone from us at the first full service, start to finish. |

---

## 1. Dress rehearsal on our own hardware (a day, before going to the restaurant)

Use a spare Windows laptop, a phone, and if possible the same printer model the restaurant has.

1. Build the package on a development machine (not the machine running the live hub):
   ```powershell
   npm ci
   npm run build
   npm run package:hub
   ```
   This makes `release/kullina-hub-<version>/`. Copy that folder to the laptop.
2. On the laptop, double-click **Install Kullina Hub.cmd**. Pass the cloud settings on the command line if the package does not have them:
   `install.ps1 -SupabaseUrl … -SupabaseAnonKey … -OperatorServiceUrl …`. `-DryRun` shows the plan first. Data, settings and logs live in
   `C:\ProgramData\Kullina\Hub`.
3. Create a rehearsal restaurant from the console's onboarding screen (or `POST /signup` on the operator service, see
   [TRY_THE_ADMIN_WORKFLOW.md](TRY_THE_ADMIN_WORKFLOW.md) §5) and pair the laptop's hub with its pairing code.
4. Run the checklist:

| ☐ | Check | Expected |
|---|---|---|
| ☐ | **Fleet** in the console | The restaurant shows a live hub within a minute |
| ☐ | Load a real menu (Admin → Menu, import or by hand) and the table layout | Prices and categories match the restaurant's card |
| ☐ | Phone on the same Wi-Fi opens `http://<laptop-ip>:4000/waiter.html`, add to home screen | Waiter app loads and signs in with a PIN |
| ☐ | Place an order for a table | Ticket on the kitchen screen in about a second; table changes colour |
| ☐ | Admin → Printers: add the printer, press the test button | Test page prints |
| ☐ | Mark the ticket ready, close the bill | Table frees; the bill prints if a bill printer is set |
| ☐ | **Unplug the internet** (keep the Wi-Fi router on); take three more orders | Orders, kitchen and printing keep working |
| ☐ | Plug the internet back in | The sync indicator catches up; Owner view totals match the hub's |
| ☐ | Restart the laptop | The hub comes back by itself; open tickets are still there |
| ☐ | Stop the hub during "opening hours" (set them in the console) | "Hub silent in service" alert after about 16 minutes, if the alert worker is running |

Anything that fails here gets fixed before the restaurant, not on the day.

---

## 2. Cloud side, the day before

| ☐ | Step |
|---|---|
| ☐ | `npm run cloud:check` against production says every table and column the hub writes is there |
| ☐ | Supabase Auth: Site URL and redirect list set (it was `http://localhost:3000`), so password reset works |
| ☐ | Create the pilot restaurant (console onboarding). Note the pairing code and the one-time hub secret somewhere private, never in chat or the repo |
| ☐ | Console → the restaurant → **Grant Complimentary Plan**, until the pilot's end date plus a week, reason "pilot" |
| ☐ | Admin side running and reachable; you can sign in to the console with your authenticator code |
| ☐ | Decide who watches the **Alerts** page each day. Nothing pages anyone yet: the worker opens alerts but sends no message |

---

## 3. Install day at the restaurant

| ☐ | Step |
|---|---|
| ☐ | The reception laptop is on mains power, sleep disabled while plugged in |
| ☐ | The restaurant's Wi-Fi is set to **Private** on the laptop (on Public, phones cannot reach the hub; the installer says so) |
| ☐ | Give the laptop a fixed address on the router (DHCP reservation), so the waiter link does not change |
| ☐ | Install the package (§1 step 2) and pair it with the pilot restaurant's code |
| ☐ | Admin → Printers → **Bill details**: enter the restaurant's GSTIN if it has one (a mistyped number is refused). Print a test bill and check the heading and the number |
| ☐ | Load the real menu and tables; the owner checks every price |
| ☐ | Add staff: waiters with PINs, kitchen screens paired |
| ☐ | Printers added and the test page prints from each |
| ☐ | Every waiter phone opens the waiter app from the home screen |
| ☐ | Run three test orders end to end, then **delete or void them** so they do not count as sales |
| ☐ | Do the unplug-the-internet test once, with staff watching, so they know what it looks like |
| ☐ | Leave the old way of taking orders (order pad, old POS) ready as a fallback |

---

## 4. During the pilot

**First service:** someone from us on site the whole time. Write down every problem with the time it happened.

**Every day:**

| ☐ | Check |
|---|---|
| ☐ | Console → **Alerts**: anything open for this restaurant, and why |
| ☐ | Console → **Fleet**: hub seen in the last few minutes during opening hours |
| ☐ | Owner view totals vs the restaurant's own bills for yesterday; note any difference |
| ☐ | Backup done (§5) |
| ☐ | A two-line message from the owner or manager: what went wrong, what they liked |

**When something breaks:**
- *Hub down:* restart the laptop. The hub starts at boot and restarts itself when it stops. Logs are in `C:\ProgramData\Kullina\Hub\logs`.
- *Phones cannot connect:* check the phone is on the restaurant Wi-Fi (not mobile data) and the laptop's address has not changed.
- *Printer silent:* Admin → Printers → test page. Check paper, power and the printer's IP on its self-test page.
- *Anything that blocks service:* switch to the fallback, then fix. Do not debug in front of a full room.

---

## 5. Backups

The restaurant's data is the folder `C:\ProgramData\Kullina\Hub\data` on the laptop. Every night after closing, copy that folder to a USB
stick or a cloud drive, dated. Supabase has a synced copy, but on the free plan there are no automatic Supabase backups, so the folder copy is
the one to trust.

---

## 6. Ending the pilot

| ☐ | Step |
|---|---|
| ☐ | Final backup of the data folder |
| ☐ | Decide with the owner: keep using it, pause, or remove |
| ☐ | To remove: run **Uninstall Kullina Hub.cmd** from the package; the data folder is kept unless deleted by hand |
| ☐ | Revoke or extend the complimentary plan in the console |
| ☐ | Write the pilot report from [pilot-report-template.md](pilot-report-template.md) |

---

## Not covered or not yet tested

- Printing, the unplug test and the restart test have **not been run on real restaurant hardware**; §1 exists to do that first.
- GST-valid invoices, Razorpay payments and paging (SMS, WhatsApp or email alerts) are not built or not connected.
- The console has no password-recovery screen: an admin who loses their password needs a reset done in Supabase.
