# M3 Deployment: Turnkey One-Click Windows Hub Service Installer

**Date:** 2026-10-27T23:25:00+05:30  
**Branch:** `feat/m2-kitchen-ops`  
**Milestone:** M3 · Self-Serve Tenant (PR 20: Windows Installer & Operations Guide)

---

## WHAT CHANGED

Prior to this work, deploying the Kullina Hub server on a physical restaurant reception laptop running Windows required manual command-line configuration: setting up Node, configuring port 4000 in Windows Defender Firewall via administrative PowerShell, and configuring process managers (like `pm2` or `nssm`) by hand (`docs/DEPLOYMENT_GUIDE.md`). Inexperienced restaurant owners or non-technical support staff were prone to connection errors if firewall rules or auto-start settings were missed.

We created a turnkey, robust, one-click Windows installer suite under `deploy/windows/` that automates end-to-end service setup, firewall configuration, health verification, and shortcut creation with zero third-party service wrapper dependencies:

1. **`deploy/windows/install-hub.ps1` & `install-hub.bat`:**
   - **Administrative Auto-Elevation:** Automatically requests UAC elevation if launched by a standard user.
   - **Environment Verification:** Verifies Node.js runtime (v18+) is present and accessible on PATH; validates presence of `hub_server/server.js`.
   - **Static Asset Assurance:** Automatically builds production frontend assets (`npm run build`) if `dist/index.html` is not already present.
   - **Windows Defender Firewall Rule:** Automatically checks and registers an inbound TCP allow rule for port 4000 (`Kullina POS Hub Server (Port 4000)`) scoped to Domain and Private network profiles.
   - **Zero-Dependency Auto-Start Background Service:** Registers an elevated Windows Scheduled Task (`KullinaPOSHubService`) configured with:
     - `AtStartup` boot trigger (starts automatically before user login upon system boot or power cycle).
     - Indefinite execution limit (`ExecutionTimeLimit = 0`).
     - Automatic recovery: restarts up to 3 times within 1 minute intervals upon any process crash.
     - Battery tolerance (`AllowStartIfOnBatteries`, `DontStopIfGoingOnBatteries`) for laptops during brief unplugging.
     - Stdout and stderr logging redirected to `logs/hub-service.log` and `logs/hub-service.err.log`.
   - **Desktop Shortcuts:** Creates desktop `.url` shortcuts for `Kullina Kitchen KDS` (`http://localhost:4000`) and `Kullina Reception Admin` (`http://localhost:4000/admin`).
   - **LAN Network Detection:** Queries active local network interfaces (filtering loopback, link-local, and Docker virtual adapters) and outputs exact onboarding URLs for waiter mobile handsets (e.g. `http://192.168.1.50:4000/waiter`).

2. **`deploy/windows/uninstall-hub.ps1` & `uninstall-hub.bat`:**
   - Safely stops the running background service task and any orphaned `hub_server/server.js` processes.
   - Unregisters the Scheduled Task `KullinaPOSHubService`.
   - Removes the Windows Defender Firewall rule.
   - Cleans up desktop shortcuts.
   - **CRITICAL INVARIANT:** Operational restaurant data in `hub_server/data/` is strictly PRESERVED and never touched. Re-installing immediately resumes previous tickets, bills, and settings without loss.

3. **`deploy/windows/status-hub.ps1` & `status-hub.bat`:**
   - Queries Scheduled Task status and last run timestamp.
   - Performs an active HTTP health probe against `GET /pairing-info` and `GET /sync-status`.
   - Displays restaurant name, pairing code, cloud replication status, and queued ops count.
   - Displays LAN access URLs.
   - Tails the last 8 lines of `logs/hub-service.log` and recent errors if any exist.

4. **Documentation & Tests:**
   - Updated `docs/DEPLOYMENT_GUIDE.md` detailing the turnkey installer flow.
   - Updated `docs/ROADMAP.md` and `d:\ROADMAP.md` marking PR 20 Windows installer complete.
   - Created test suite `hub_server/test/windowsInstaller.test.mjs` verifying file completeness, syntax parsing via PowerShell AST, configuration parameter consistency, batch file invocations, and user data preservation guarantees.

---

## WHAT THE TESTS PROVE

- **Automated Test Suite (`hub_server/test/windowsInstaller.test.mjs`):**
  - **5/5 tests passing:**
    - `Windows installer files exist and are non-empty`: all 6 scripts present and non-trivial.
    - `PowerShell scripts pass syntax parsing check`: `install-hub.ps1`, `uninstall-hub.ps1`, and `status-hub.ps1` successfully parse through Windows `[Management.Automation.Language.Parser]::ParseFile` with 0 syntax errors.
    - `Configuration constants are consistent`: Port 4000, `KullinaPOSHubService`, and firewall naming are identical across install, uninstall, and status scripts.
    - `Invariant: Uninstaller preserves operational restaurant data in hub_server/data/`: verified that `uninstall-hub.ps1` contains no deletions of `hub_server/data/`.
    - `Batch files invoke their corresponding PowerShell scripts with ExecutionPolicy Bypass`: verified double-click `.bat` scripts pass correct flags.

- **Full Suite Regression:**
  - `hub_server/test/`: 307 tests passing (302 admin & spine tests + 5 installer tests).
  - `admin_web/test/`: 178 tests passing.
  - `src/test/kitchen/KitchenDisplay.test.jsx`: 55 tests passing.

---

## MUTATION CHECKING

- Changing the default port in `install-hub.ps1` from 4000: caught by configuration consistency test.
- Introducing a syntax error into `uninstall-hub.ps1`: caught by `[Management.Automation.Language.Parser]::ParseFile` AST test.
- Adding a recursive delete of `hub_server/` in `uninstall-hub.ps1`: caught by the data preservation invariant test.

---

## STATUS

- ✅ **M3 PR 20 (Windows Hub Service Installer) is COMPLETE and verified.**
