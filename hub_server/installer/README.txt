Kullina Hub for Windows
=======================

The hub is the restaurant's own server: the reception laptop runs it, and the waiters' phones, the kitchen screens
and reception all talk to it over the restaurant's Wi-Fi, with or without the internet.

Install
-------
1. Copy this folder to the reception laptop (Windows 10 or 11).
2. Double-click "Install Kullina Hub.cmd" and allow it to make changes.
3. When it says "Kullina Hub is running", open http://localhost:4000/admin on the laptop.

Nothing else needs installing: the hub brings its own Node. It starts by itself whenever the laptop starts, before
anyone signs in, keeps running on battery, and is restarted if it stops.

To connect it to the cloud, or use another port, run as administrator in this folder:
  powershell -ExecutionPolicy Bypass -File install.ps1 -SupabaseUrl <url> -SupabaseAnonKey <key> -OperatorServiceUrl <url> -Port 4000
To see what it would do first, add -DryRun.

Moving a hub that was run by hand (npm run hub) to this: stop it, then
  powershell -ExecutionPolicy Bypass -File install.ps1 -ImportFrom <the folder it ran from>
which copies its hub_server\data and .env into the new home (only if the new home has no restaurant yet).

Where things are
----------------
  C:\Program Files\Kullina Hub            the program (replaced by every update; the one before is kept as "Kullina Hub.previous")
  C:\ProgramData\Kullina\Hub\data         the restaurant's data: menu, tables, bills, bookings
  C:\ProgramData\Kullina\Hub\.env         the hub's settings
  C:\ProgramData\Kullina\Hub\logs         hub.log, and older logs as hub.log.1 to hub.log.5; update.log
Only administrators and the hub itself can read the data folder.

Update
------
Installed with -UpdateUrl <address>, the hub updates itself: the "Kullina Hub Updater" task checks daily at 04:00
and after the laptop starts, and installs a newer version only when it is signed by Kullina. The data and settings
are kept; logs\update.log says what it did. By hand: run "Install Kullina Hub.cmd" from the new version's folder.

Remove
------
Double-click "Uninstall Kullina Hub.cmd" in C:\Program Files\Kullina Hub. The restaurant's data is kept in
C:\ProgramData\Kullina\Hub; to delete it as well, run uninstall.ps1 with -RemoveData.

If phones cannot reach the hub
------------------------------
The installer opens the hub's port to the local network only, on networks Windows treats as Private. If the
restaurant's Wi-Fi is set to Public, the installer says so and shows the command that makes it Private.
