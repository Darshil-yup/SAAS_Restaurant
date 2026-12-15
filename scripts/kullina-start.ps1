# Starts the Kullina admin stack on any Windows machine: operator service (4500), admin API (4600), admin console (5174),
# and the alert worker if its settings exist.
#   powershell -ExecutionPolicy Bypass -File scripts\kullina-start.ps1            local only: http://localhost:5174
#   powershell -ExecutionPolicy Bypass -File scripts\kullina-start.ps1 -Tunnel    also free public addresses (Cloudflare quick tunnels)
#   powershell -ExecutionPolicy Bypass -File scripts\kullina-start.ps1 -Hub       also start a test restaurant hub on 4596
#   powershell -ExecutionPolicy Bypass -File scripts\kullina-start.ps1 -Stop      stop all of it (the test hub only by its port, 4596: a real hub on 4000 is never touched)
#
# Settings live OUTSIDE the repo, in -EnvDir (default: $env:KULLINA_ENV_DIR, else your home folder), one file per service:
#   kullina-operator.env  the keys in signup_server/.env.example   (the only file with the Supabase service key)
#   kullina-admin.env     ADMIN_DATABASE_URL (+ NODE_EXTRA_CA_CERTS) from admin_api/.env.example; the rest is set below
#   kullina-alerts.env    the keys in alert_worker/.env.example    (optional: no file, no alert worker)
#   kullina-testhub.env   SUPABASE_URL, SUPABASE_ANON_KEY, HUB_PROVISIONING_SECRET, OPERATOR_SERVICE_URL, PORT=4596   (only for -Hub)
# Each service only gets the settings it needs: the admin API must never see the Supabase service key.
param(
  [switch]$Tunnel, [switch]$Stop, [switch]$Hub,
  [string]$EnvDir = $(if ($env:KULLINA_ENV_DIR) { $env:KULLINA_ENV_DIR } else { $HOME }),
  [string]$Role = 'main', [string]$WebUrl = 'http://localhost:5174', [string]$ApiUrl = 'http://localhost:4600'
)
$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent $PSScriptRoot
$AdminEnv = Join-Path $EnvDir 'kullina-admin.env'
$OpEnv = Join-Path $EnvDir 'kullina-operator.env'
$AlertsEnv = Join-Path $EnvDir 'kullina-alerts.env'
$HubEnv = Join-Path $EnvDir 'kullina-testhub.env'
$HubHome = Join-Path $EnvDir 'kullina-testhub'   # the test hub's own data folder and an empty working folder, so no other .env is ever read

function Import-EnvFile($path, $only) {
  Get-Content $path | ForEach-Object {
    if ($_ -match '^\s*([A-Z_][A-Z0-9_]*)=(.*)$' -and (-not $only -or $only -contains $Matches[1])) {
      [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim(), 'Process')
    }
  }
}

# The Supabase project comes from the operator's SUPABASE_URL, so no project is written into this script.
function Get-ProjectRef {
  $line = Get-Content $OpEnv | Where-Object { $_ -match '^\s*SUPABASE_URL=https://([a-z0-9]+)\.supabase\.co' } | Select-Object -First 1
  if (-not $line) { throw "SUPABASE_URL=https://<ref>.supabase.co not found in $OpEnv" }
  [void]($line -match 'https://([a-z0-9]+)\.supabase\.co'); $Matches[1]
}

# --- each service, started in its own window by the main run below ---
switch ($Role) {
  'operator' { Import-EnvFile $OpEnv; Set-Location $Repo; node signup_server/server.js; return }
  'api' {
    Import-EnvFile $AdminEnv
    Import-EnvFile $OpEnv @('INTERNAL_ADMIN_SECRET')
    $env:ADMIN_JWKS_URL = "https://$(Get-ProjectRef).supabase.co/auth/v1/.well-known/jwks.json"
    $env:ADMIN_WEB_ORIGIN = $WebUrl
    $env:OPERATOR_SERVICE_URL = 'http://127.0.0.1:4500'
    if ($WebUrl -like 'https://*') { $env:ADMIN_TRUST_PROXY = '1' }
    Set-Location $Repo; node admin_api/server.js; return
  }
  'alerts' { Import-EnvFile $AlertsEnv; Set-Location $Repo; node alert_worker/server.js; return }
  'hub' {
    Import-EnvFile $HubEnv
    $env:HUB_DATA_DIR = Join-Path $HubHome 'data'
    New-Item -ItemType Directory -Force (Join-Path $HubHome 'data'), (Join-Path $HubHome 'cwd') | Out-Null
    Set-Location (Join-Path $HubHome 'cwd'); node (Join-Path $Repo 'hub_server\server.js'); return
  }
  'web' { $env:VITE_ADMIN_API_URL = $ApiUrl; Set-Location $Repo; npm run admin:web; return }
}

if ($Stop) {
  Get-CimInstance Win32_Process | Where-Object {
    $_.ProcessId -ne $PID -and (
      ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'signup_server|admin_api|admin_web|alert_worker') -or
      ($_.Name -eq 'cloudflared.exe' -and $_.CommandLine -match 'localhost:(4600|5174)') -or
      ($_.Name -eq 'powershell.exe' -and $_.CommandLine -match 'kullina-start\.ps1.* -Role ')
    )
  } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; "stopped $($_.Name) ($($_.ProcessId))" }
  # The test hub runs the same command as a real hub, so it is found by its port, 4596, and nothing else.
  Get-NetTCPConnection -State Listen -LocalPort 4596 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
    if ((Get-CimInstance Win32_Process -Filter "ProcessId=$_").CommandLine -match 'hub_server') { Stop-Process -Id $_ -Force; "stopped test hub ($_)" }
  }
  return
}

foreach ($f in $AdminEnv, $OpEnv) { if (-not (Test-Path $f)) { throw "Missing $f (see the top of this script for what goes in it)" } }
if ($Hub -and -not (Test-Path $HubEnv)) { throw "Missing $HubEnv" }
if (-not (Test-Path (Join-Path $Repo 'node_modules'))) { throw "Run 'npm ci' in $Repo first." }
$ports = @(4500, 4600, 5174); if ($Hub) { $ports += 4596 }
foreach ($p in $ports) {
  if (Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue) {
    throw "Port $p is already in use. Run this script with -Stop first, or close the old windows."
  }
}

function Start-Role($role, $extra) {
  Start-Process powershell -WindowStyle Minimized -ArgumentList (@('-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-File', "`"$PSCommandPath`"", '-Role', $role, '-EnvDir', "`"$EnvDir`"") + $extra)
}

function Start-Tunnel($port) {
  $cf = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
  if (-not $cf) { $cf = 'C:\Program Files (x86)\cloudflared\cloudflared.exe' }
  if (-not (Test-Path $cf)) { throw 'cloudflared not found. Install it (winget install Cloudflare.cloudflared) or run without -Tunnel.' }
  $log = Join-Path $env:TEMP "kullina-tunnel-$port.log"
  Remove-Item $log -ErrorAction SilentlyContinue
  Start-Process $cf -WindowStyle Minimized -ArgumentList 'tunnel', '--url', "http://localhost:$port", '--logfile', $log
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep 1
    $m = if (Test-Path $log) { Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1 }
    if ($m) { return $m.Matches[0].Value }
  }
  throw "No tunnel address for port $port after 40 seconds."
}

# Tunnel addresses change on every run, so they are made first and handed to the services that need them.
if ($Tunnel) { $WebUrl = Start-Tunnel 5174; $ApiUrl = Start-Tunnel 4600 }

Start-Role 'operator' @()
Start-Role 'api' @('-WebUrl', $WebUrl)
Start-Role 'web' @('-ApiUrl', $ApiUrl)
if (Test-Path $AlertsEnv) { Start-Role 'alerts' @(); 'alert worker: started (its window shows each pass)' } else { "alert worker: skipped, no $AlertsEnv" }

if ($Hub) { Start-Role 'hub' @() }

$up = @{}
for ($i = 0; $i -lt 60 -and $up.Count -lt $ports.Count; $i++) {
  Start-Sleep 1
  foreach ($p in $ports) {
    if (-not $up[$p] -and (Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue)) { $up[$p] = $true }
  }
}
"operator 4500: $(if ($up[4500]) {'up'} else {'NOT UP, check its window'})"
"admin API 4600: $(if ($up[4600]) {'up'} else {'NOT UP, check its window'})"
"console   5174: $(if ($up[5174]) {'up'} else {'NOT UP, check its window'})"
if ($Hub) { "test hub  4596: $(if ($up[4596]) {'up'} else {'NOT UP, check its window'})" }
''
"Open: $WebUrl"
if ($Hub) { "Restaurant screens (test hub): http://localhost:4596/admin  /dashboard  /  /waiter.html  /station.html" }
if ($Tunnel) { "(public address, changes on every run; API is at $ApiUrl)" }
