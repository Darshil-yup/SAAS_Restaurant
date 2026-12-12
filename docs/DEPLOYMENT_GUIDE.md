# Production Deployment & Operations Guide

## Overview

This guide details the procedure for deploying the **LAN-First Restaurant POS Hub** in a physical restaurant setting (e.g. Hotel Mejwani).

---

## 1. Network Infrastructure Setup

### Wi-Fi Router Requirements
- A dedicated Wi-Fi router (e.g. TP-Link, Netgear, or Ubiquiti) installed inside the restaurant.
- **SSID Recommendation**: `Mejwani-POS-Internal` (Password protected).
- **Subnet Reservation**: Assign a Static IP reservation for the Reception Laptop (e.g. `192.168.1.50`).

### Windows Firewall Configuration (Reception Laptop)
The installer (§2) adds the rule: the hub's port, for the hub's own `node.exe`, from the local network only, on networks Windows treats as
Private. If the restaurant's Wi-Fi is set to Public, phones cannot reach the hub; the installer says so and prints the command that makes it
Private.

---

## 2. Server Startup & Service Management

### Recommended: One-Click Windows Service Installer (Turnkey)
For Windows reception laptops, a turnkey installer script is provided in `deploy/windows/`:
1. Double-click `deploy/windows/install-hub.bat` (or run PowerShell as Administrator: `powershell -ExecutionPolicy Bypass -File deploy\windows\install-hub.ps1`).
2. The installer automatically:
   - Verifies Node.js runtime (v18+).
   - Builds static frontend assets (`npm run build`).
   - Configures the Windows Defender Firewall inbound rule for port 4000.
   - Registers an auto-restart Windows background service (`KullinaPOSHubService`) that starts on system boot.
   - Creates desktop shortcuts for **Kullina Kitchen KDS** and **Kullina Reception Admin**.
   - Detects active LAN IP addresses and displays Waiter PWA links.

**Management Commands:**
- **Check Status:** `deploy\windows\status-hub.bat` (or `powershell -File deploy\windows\status-hub.ps1`)
- **Uninstall Service:** `deploy\windows\uninstall-hub.bat` (or `powershell -File deploy\windows\uninstall-hub.ps1` — restaurant data in `hub_server/data/` is strictly preserved).
- **Service Logs:** `logs\hub-service.log` and `logs\hub-service.err.log`

### Manual Startup (Development & Testing)
### Installing on the reception laptop (Windows)
Build the package on a development machine, then copy the folder to the laptop:
```bash
npm run build
npm run package:hub          # makes release/kullina-hub-<version>/
```
On the laptop, double-click **Install Kullina Hub.cmd** in that folder and allow it to make changes. It brings its own Node, runs the hub at
boot (before anyone signs in, on battery too), restarts it when it stops, and keeps the restaurant's data, settings and logs in
`C:\ProgramData\Kullina\Hub`. Cloud settings and another port go on the command line (`install.ps1 -SupabaseUrl … -SupabaseAnonKey …
-OperatorServiceUrl … -Port …`); `-DryRun` shows the plan first; `-ImportFrom <folder>` moves a hub that was run by hand. Installing a newer
package the same way updates it and keeps the data. Everything is in the package's `README.txt`.

### Signed updates
Build a release with the signing key (kept off the repo; back it up, since a lost key means hubs can only be updated by hand):
```bash
npm run package:hub -- --sign <path to hub-update-signing-key.pem>   # or KULLINA_UPDATE_SIGNING_KEY=<that path>
```
Besides the folder, `release/` gets `kullina-hub-<version>.tar.gz` and `latest.json`; put both at one https address. Install with
`install.ps1 -UpdateUrl <that address>` and the "Kullina Hub Updater" task (SYSTEM, daily at 04:00 and after boot) installs each newer
release signed with the key, keeping the data. What it did or refused is in `C:\ProgramData\Kullina\Hub\logs\update.log`.

### Manual Startup (development)
```bash
cd /path/to/SAAS_Restaurant
npm run build
npm run hub
```

### Auto-Start on Windows Boot
The installer above does this. (`pm2 startup` does not support Windows, which is why the earlier pm2 instructions are gone.)

---

## 3. Waiter Handset PWA Onboarding

1. Connect waiter mobile phone to `Mejwani-POS-Internal` Wi-Fi.
2. Scan the QR code displayed on the Kitchen KDS screen or open `http://<hub-ip>:4000/waiter`.
3. In Chrome/Safari, tap **"Add to Home Screen"**.
4. Launch the installed PWA app from the home screen.

---

## 4. Verification Checklist

| Step | Action | Expected Behavior | Pass/Fail |
|---|---|---|---|
| 1 | Open Waiter App on phone | Displays pairing code input or auto-pairs to Hub LAN IP | [ ] |
| 2 | Place order for Table 4 | Order arrives on KDS in < 1 second. Table 4 turns Amber ("In Kitchen") | [ ] |
| 3 | Mark Ready on Kitchen KDS | KDS ticket marks ready. Table 4 turns Blue ("Bill Ready") on phone | [ ] |
| 4 | Disconnect Laptop Internet (WAN) | Keep router Wi-Fi active. Orders continue flowing LAN-side without error | [ ] |
| 5 | Reconnect Internet (WAN) | Cloud sync indicator updates. Pending tickets sync silently to Supabase | [ ] |

---

## 5. The admin side (super admin console)

The console, its API, the operator service and the alert worker are not part of the restaurant install above. They run on the operator's own machine or host and talk to the hosted Supabase project, never to a hub. Start with `docs/TRY_THE_ADMIN_WORKFLOW.md` (run it yourself, step by step) and `docs/DEPLOYING_THE_ADMIN_SIDE.md` (what runs where, and what is not finished). How the production project was built is in `docs/PRODUCTION_BUILD_RECORD.md`.

Two settings the admin API and the alert worker refuse to start without:

| Setting | What to do |
|---|---|
| Database address | Use the **session pooler** on port **5432** (Supabase → Connect → Session pooler), with the user `kullina_admin.<project ref>` for the API and `kullina_alerts.<project ref>` for the worker. This is the one that was tested; the transaction pooler (port 6543) was not tried. |
| Supabase certificate | Both connect over strict TLS, so Node must trust Supabase's root certificate. Download it (Supabase → Settings → Database → SSL, "Supabase Root 2021 CA", `prod-ca-2021.crt`) and set `NODE_EXTRA_CA_CERTS` to its full path before starting the service. Without it the service stops with "self-signed certificate in certificate chain". |

Do not turn TLS checks off to get past that error.
