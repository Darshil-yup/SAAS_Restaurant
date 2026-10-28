# Darshil Audit Report: Route Fixes, Vite Proxy, and Diagnostic of User Screenshots

- **Date:** 2026-10-28 04:15:00 IST
- **Git Commit:** `322f5ca`
- **Branch:** `feat/m2-kitchen-ops`
- **Lead Developer:** Antigravity / Team Lead

---

## 1. Executive Summary

When running the software and opening the system URLs, five screenshots were captured and inspected. Two screens rendered in full working operational condition, while three encountered route or proxy issues:
1. **`http://192.168.31.156:4000/dashboard`** — **100% Working**: Live operational dashboard displaying live LAN data for *Hotel Mejwani* (₹40,176 sales, 1 active KOT, 1/12 floor occupancy, T1–T12 floor grid, billed orders, cloud sync queue).
2. **`http://192.168.31.156:4000/admin`** — **100% Working**: Reception Admin console displaying full catalog navigation (Menu, Tables, Bookings, Cash & Payments, Sales, Stock, Kitchen, Printers, Staff, Feedback, Plan).
3. **`http://192.168.31.156:4000/station`** — **Resolved**: Express route previously matched only `/station/:station`. Visiting `/station` returned `Cannot GET /station`. Resolved by registering `['/station', '/station/:station']` so the client UI renders the station selector prompt.
4. **`http://192.168.31.156:4000/owner`** — **Resolved**: Express lacked a dedicated clean route for `/owner` and `/reserve`. Added static routes serving `dist/owner.html` and `dist/reserve.html`.
5. **`http://localhost:3000/diner`** — **Resolved**: Opened on port 3000 (Vite dev server) where `/public/menu` was not proxied to the Hub (port 4000). Added dev server reverse proxy for `/public`, `/dashboard-data`, `/api`, and `/live` WebSocket in `vite.config.js`.

---

## 2. Root Cause Analysis & Implementations

### A. Screenshot 1 (`/dashboard` on Port 4000)
- **Observed:** Fully functioning operational hub dashboard.
- **Verification:** Live LAN metrics, active KOTs, table occupancy, and cloud sync queue correctly retrieved and rendered via `GET /dashboard-data`.

### B. Screenshot 2 (`/admin` on Port 4000)
- **Observed:** Fully functioning reception admin console.
- **Verification:** Reception loopback security checks passed; all navigation categories operational.

### C. Screenshot 3 (`/station` on Port 4000)
- **Observed:** `Cannot GET /station`.
- **Root Cause:** In [hub_server/server.js](file:///d:/project/SAAS%20RESTRO/hub_server/server.js#L2630), the route was defined strictly as `app.get('/station/:station', ...)`. Visiting `/station` without a subpath returned 404. However, [src/station_main.jsx](file:///d:/project/SAAS%20RESTRO/src/station_main.jsx#L19-L25) already had fallback JSX designed specifically to instruct the user: *"Which station is this? Open /station/hot, /station/cold or /station/bar"*.
- **Fix:** Changed route definition to `app.get(['/station', '/station/:station'], ...)`:
  ```javascript
  app.get(['/station', '/station/:station'], (req, res) => {
    const station = req.params.station ? String(req.params.station).toLowerCase() : null;
    if (station && !STATION_IDS.includes(station)) {
      return res.status(404).type('text/plain').send(`No such station. Use one of: ${STATION_IDS.join(', ')}.`);
    }
    const page = path.join(distPath, 'station.html');
    if (!fs.existsSync(page)) return res.status(404).type('text/plain').send('The station screen has not been built yet (run npm run build).');
    res.sendFile(page);
  });
  ```
- **Test:** Added automated regression tests in [hub_server/test/stationScreens.test.mjs](file:///d:/project/SAAS%20RESTRO/hub_server/test/stationScreens.test.mjs) verifying `GET /station` returns `station.html` with status 200.

### D. Screenshot 4 (`/owner` on Port 4000)
- **Observed:** `Cannot GET /owner`.
- **Root Cause:** [hub_server/server.js](file:///d:/project/SAAS%20RESTRO/hub_server/server.js) had clean route mappings for `/dashboard`, `/admin`, `/diner`, and `/waiter`, but omitted `/owner` and `/reserve`.
- **Fix:** Registered clean routes in [hub_server/server.js](file:///d:/project/SAAS%20RESTRO/hub_server/server.js):
  ```javascript
  app.get('/owner', (req, res) => {
    const ownerHtml = path.join(distPath, 'owner.html');
    if (fs.existsSync(ownerHtml)) return res.sendFile(ownerHtml);
    res.sendFile(path.join(distPath, 'index.html'));
  });

  app.get('/reserve', (req, res) => {
    const reserveHtml = path.join(distPath, 'reserve.html');
    if (fs.existsSync(reserveHtml)) return res.sendFile(reserveHtml);
    res.sendFile(path.join(distPath, 'index.html'));
  });
  ```

### E. Screenshot 5 (`/diner` on Port 3000)
- **Observed:** `"The menu could not be loaded. Please ask a member of staff."`
- **Root Cause:**
  1. Port 3000 is the Vite development server (`npm run dev`), whereas the Hub Server is on port 4000.
  2. In [src/diner/DinerMenu.jsx](file:///d:/project/SAAS%20RESTRO/src/diner/DinerMenu.jsx#L86), the menu is fetched via `fetch('/public/menu')`.
  3. In [vite.config.js](file:///d:/project/SAAS%20RESTRO/vite.config.js#L33-L36), Vite only proxied `/public/booking` to the operator service; `/public/menu` was unproxied and returned 404 from Vite.
- **Fix:** Added reverse proxy rules in [vite.config.js](file:///d:/project/SAAS%20RESTRO/vite.config.js):
  ```javascript
  proxy: {
    '/public/booking': process.env.OPERATOR_DEV_URL || 'http://localhost:4500',
    '/ops/api': process.env.OPERATOR_DEV_URL || 'http://localhost:4500',
    '/public': process.env.HUB_DEV_URL || 'http://localhost:4000',
    '/dashboard-data': process.env.HUB_DEV_URL || 'http://localhost:4000',
    '/api': process.env.HUB_DEV_URL || 'http://localhost:4000',
    '/live': {
      target: process.env.HUB_DEV_URL || 'http://localhost:4000',
      ws: true
    }
  }
  ```

---

## 3. Test & Build Verification

| Suite | Scope | Result |
| :--- | :--- | :--- |
| `npm run test:hub` | 57 test files, 2,144 tests | **2,144 / 2,144 passing (0 failed)** |
| `stationScreens.test.mjs` | Station routes & /owner verification | **25 / 25 passing (0 failed)** |
| `KitchenDisplay.test.jsx` | KDS board, billing, and preview suite | **55 / 55 passing (0 failed)** |
| `MenuTab.test.jsx` & `ImportDialog.test.jsx` | Menu catalog & import dialogs | **69 / 69 passing (0 failed)** |
| `npm run build` | Production Vite build | **Passes cleanly (21.62s)** |
| `npm run build:admin` | Super Admin console production build | **Passes cleanly (7.19s)** |

---

## 4. Complete Application URL Directory for User Review

| Screen | Hub URL (Port 4000) | Vite Dev URL (Port 3000) | Purpose |
| :--- | :--- | :--- | :--- |
| **Kitchen Hub Display (KDS)** | `http://192.168.31.156:4000/` | `http://localhost:3000/` | Central Kitchen display & live order tickets |
| **Live Operations Dashboard** | `http://192.168.31.156:4000/dashboard` | `http://localhost:3000/dashboard` | Sales, KOTs, occupancy & cloud sync status |
| **Reception Admin Console** | `http://192.168.31.156:4000/admin` | `http://localhost:3000/admin` | Menu, tables, bookings, staff, printers |
| **Station Screens** | `http://192.168.31.156:4000/station` (Chooser)<br>`http://192.168.31.156:4000/station/hot`<br>`http://192.168.31.156:4000/station/cold`<br>`http://192.168.31.156:4000/station/bar` | `http://localhost:3000/station.html` | Station-specific prep screens (Hot, Cold, Bar) |
| **Owner View** | `http://192.168.31.156:4000/owner` | `http://localhost:3000/owner.html` | Remote owner metrics & analytics |
| **Waiter App (PWA)** | `http://192.168.31.156:4000/waiter` | `http://localhost:3000/waiter.html` | Waiter table ordering & PIN login |
| **Diner QR Ordering** | `http://192.168.31.156:4000/diner?t=T1` | `http://localhost:3000/diner?t=T1` | Guest table QR menu & ordering |
| **Table Reservations** | `http://192.168.31.156:4000/reserve` | `http://localhost:3000/reserve.html` | Guest online reservation page |
