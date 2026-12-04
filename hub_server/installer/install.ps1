<#
  Installs Kullina Hub on this laptop (§4.9). Double-click "Install Kullina Hub.cmd", which asks for administrator rights, or as
  administrator:

    powershell -ExecutionPolicy Bypass -File install.ps1 [-Port 4000] [-SupabaseUrl <url>] [-SupabaseAnonKey <key>]
                                                         [-OperatorServiceUrl <url>] [-ImportFrom <folder of a hub run by hand>]
                                                         [-UpdateUrl <https address of the signed releases>]

  What it does:
    - copies the hub, with its own Node, to the program folder (the version before is kept beside it, as "Kullina Hub.previous");
    - keeps the restaurant's data, settings (.env) and logs in the home folder, readable only by administrators, the system and the
      hub's account, so updating or removing the program never touches them;
    - registers a startup task that runs the hub at boot as LOCAL SERVICE (before anyone signs in, on battery too), restarts it if it
      stops, and logs to home\logs;
    - registers an update task, as SYSTEM, daily at 04:00 and a few minutes after boot, that runs update.ps1: with an UPDATE_URL it
      installs a newer release only when it is signed with Kullina's key (updater.js), otherwise it does nothing;
    - opens the hub's port in the firewall to the local network only, and only for the hub's own node.exe;
    - starts the hub and waits until it answers.

  Running it again over an installed hub updates the program and keeps the data and settings. -ImportFrom copies the data and .env of
  a hub that was run by hand (`npm run hub` in a copy of the repo) into a home that has none yet. -DryRun prints what it would do and
  changes nothing (no administrator rights needed).
#>
[CmdletBinding()]
param(
  [int]$Port = 0,
  [string]$SupabaseUrl = '',
  [string]$SupabaseAnonKey = '',
  [string]$OperatorServiceUrl = '',
  [string]$ImportFrom = '',
  [string]$UpdateUrl = '',
  [string]$InstallDir = (Join-Path $env:ProgramFiles 'Kullina Hub'),
  [string]$HomeDir = (Join-Path $env:ProgramData 'Kullina\Hub'),
  [switch]$DryRun,
  [switch]$Pause
)
$ErrorActionPreference = 'Stop'
$TaskName = 'Kullina Hub'
$Package = $PSScriptRoot
$manifest = Get-Content (Join-Path $Package 'manifest.json') -Raw | ConvertFrom-Json
$dataDir = Join-Path $HomeDir 'data'
$envFile = Join-Path $HomeDir '.env'
$node = Join-Path $InstallDir 'node\node.exe'
$supervisor = Join-Path $InstallDir 'app\hub_server\supervisor.js'

function Step([string]$text) { if ($DryRun) { Write-Output "Would: $text" } else { Write-Output "- $text" } }
function Done([int]$code) { if ($Pause) { Read-Host 'Press Enter to close' | Out-Null }; exit $code }
function Read-EnvLines([string]$file) { if (Test-Path -LiteralPath $file) { return @(Get-Content -LiteralPath $file) } else { return @() } }
function Stop-Hub {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  # Stopping the task ends the supervisor, not the hub it started; both run on the hub's own node.exe, so that finds them all.
  $procs = @(Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($InstallDir, [StringComparison]::OrdinalIgnoreCase) })
  $procs | Stop-Process -Force
  # Stop-Process returns before Windows lets go of node.exe; the folder cannot be renamed until it has.
  $procs | Wait-Process -Timeout 20 -ErrorAction SilentlyContinue
}
# Renames, retried for a few seconds (an antivirus scan can hold a file that was just copied). True when it was done.
function Move-Folder([string]$from, [string]$to) {
  for ($try = 0; $try -lt 15; $try++) {
    try { Rename-Item -LiteralPath $from -NewName (Split-Path $to -Leaf); return $true } catch { $script:moveError = $_.Exception.Message; Start-Sleep -Seconds 1 }
  }
  return $false
}

# Once the hub has been stopped, anything that goes wrong starts it again before giving up: a restaurant is never left without it.
# (A trap applies to the scope it is declared in, so it is here at the top and not beside Stop-Hub.)
$hubStopped = $false
trap {
  Write-Output "The install stopped: $($_.Exception.Message)"
  if ($hubStopped) { Start-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue }
  Done 1
}

Write-Output "Kullina Hub $($manifest.version) (Node $($manifest.node))"
if ($DryRun) {
  Write-Output 'Dry run: nothing will be changed.'
} elseif (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Output "Run this as administrator: double-click 'Install Kullina Hub.cmd'."
  Done 1
}

# The port: as given, else the installed hub's (from its .env, or the one being imported), else 4000.
$existingEnv = Read-EnvLines $envFile
if ($existingEnv.Count -eq 0 -and $ImportFrom) { $existingEnv = Read-EnvLines (Join-Path $ImportFrom '.env') }
if ($Port -eq 0) {
  $Port = 4000
  $line = $existingEnv | Where-Object { $_ -match '^\s*PORT\s*=\s*(\d+)\s*$' } | Select-Object -First 1
  if ($line -and $line -match '(\d+)\s*$') { $Port = [int]$Matches[1] }
}
if ($Port -lt 1 -or $Port -gt 65535) { Write-Output 'The port must be between 1 and 65535.'; Done 1 }

# Something else on the port (often a hub still run by hand) would keep the installed one from starting.
$listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) {
  $owner = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
  if (-not ($owner -and $owner.Path -and $owner.Path.StartsWith($InstallDir, [StringComparison]::OrdinalIgnoreCase))) {
    Write-Output "Port $Port is in use by $($owner.ProcessName) (process $($listener.OwningProcess)). Stop it, or choose another port with -Port."
    Done 1
  }
}

Step 'Stop the running hub, if there is one'
if (-not $DryRun) { Stop-Hub; $hubStopped = $true }

Step "Copy the hub to $InstallDir"
if (-not $DryRun) {
  $staging = "$InstallDir.new"
  $previous = "$InstallDir.previous"
  Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Path $staging -Force | Out-Null
  foreach ($item in 'node', 'app', 'manifest.json', 'uninstall.ps1', 'update.ps1', 'Uninstall Kullina Hub.cmd', 'README.txt') {
    Copy-Item -LiteralPath (Join-Path $Package $item) -Destination $staging -Recurse -Force
  }
  # An update that cannot swap the folders leaves the installed version in place and running: a restaurant is never left without its hub.
  $hadOne = Test-Path -LiteralPath $InstallDir
  if ($hadOne) {
    Remove-Item -LiteralPath $previous -Recurse -Force -ErrorAction SilentlyContinue
    if (-not (Move-Folder $InstallDir $previous)) {
      Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue
      Start-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
      Write-Output "Could not replace the program in $InstallDir ($script:moveError). The installed version is unchanged and running again; close anything open in that folder and try again."
      Done 1
    }
  }
  if (-not (Move-Folder $staging $InstallDir)) {
    if ($hadOne) { [void](Move-Folder $previous $InstallDir); Start-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue }
    Write-Output "Could not put the new version in $InstallDir ($script:moveError). The installed version is unchanged."
    Done 1
  }
}

Step "Keep the restaurant's data in $dataDir, and the logs in $(Join-Path $HomeDir 'logs')"
if (-not $DryRun) {
  New-Item -ItemType Directory -Path $dataDir, (Join-Path $HomeDir 'logs') -Force | Out-Null
  # On the home only, by SID so it works whatever the language of Windows: Administrators, SYSTEM full; LOCAL SERVICE (the hub) modify;
  # nobody else. What is already inside is reset to inherit that (on an update), never given the folder's entries one by one: done
  # with /T, that left files no one could open, an administrator included.
  & icacls.exe $HomeDir /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-19:(OI)(CI)M' /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "icacls could not set the permissions on $HomeDir" }
  if (Get-ChildItem -LiteralPath $HomeDir -Force) {
    & icacls.exe (Join-Path $HomeDir '*') /reset /T /C /Q | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "icacls could not reset the permissions inside $HomeDir" }
  }
}

if ($ImportFrom) {
  $from = Join-Path $ImportFrom 'hub_server\data'
  if (-not (Test-Path -LiteralPath (Join-Path $from 'hub_config.json'))) { Write-Output "No hub data in $from."; Done 1 }
  if (Test-Path -LiteralPath (Join-Path $dataDir 'hub_config.json')) {
    Write-Output "$dataDir already has a restaurant's data; it is kept and nothing is imported."
  } else {
    Step "Import the data in $from, and its .env if this hub has none"
    if (-not $DryRun) {
      Copy-Item -Path (Join-Path $from '*') -Destination $dataDir -Recurse -Force
      $oldEnv = Join-Path $ImportFrom '.env'
      if ((-not (Test-Path -LiteralPath $envFile)) -and (Test-Path -LiteralPath $oldEnv)) { Copy-Item -LiteralPath $oldEnv -Destination $envFile }
    }
  }
}

# Settings: PORT always, the others only when given; any other line in .env is left as it is. Names only on screen, never values.
$settings = [ordered]@{ PORT = "$Port" }
if ($SupabaseUrl) { $settings.SUPABASE_URL = $SupabaseUrl }
if ($SupabaseAnonKey) { $settings.SUPABASE_ANON_KEY = $SupabaseAnonKey }
if ($OperatorServiceUrl) { $settings.OPERATOR_SERVICE_URL = $OperatorServiceUrl }
if ($UpdateUrl) { $settings.UPDATE_URL = $UpdateUrl }
Step ("Write $envFile with PORT=$Port" + $(if ($settings.Count -gt 1) { ' and ' + (@($settings.Keys | Select-Object -Skip 1) -join ', ') } else { '' }))
if (-not $DryRun) {
  $lines = [System.Collections.Generic.List[string]]::new()
  foreach ($l in (Read-EnvLines $envFile)) { $lines.Add($l) }
  foreach ($key in $settings.Keys) {
    $i = -1
    for ($j = 0; $j -lt $lines.Count; $j++) { if ($lines[$j] -match "^\s*$key\s*=") { $i = $j } }
    if ($i -ge 0) { $lines[$i] = "$key=$($settings[$key])" } else { $lines.Add("$key=$($settings[$key])") }
  }
  [IO.File]::WriteAllLines($envFile, $lines)   # UTF-8 without a byte-order mark, which dotenv would read as part of the first name
}

$account = (New-Object Security.Principal.SecurityIdentifier 'S-1-5-19').Translate([Security.Principal.NTAccount]).Value
Step "Register the startup task ""$TaskName"" as $account, at boot, restarted if it stops: ""$node"" ""$supervisor"" --home ""$HomeDir"""
if (-not $DryRun) {
  $action = New-ScheduledTaskAction -Execute $node -Argument """$supervisor"" --home ""$HomeDir""" -WorkingDirectory $HomeDir
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId $account -LogonType ServiceAccount -RunLevel Limited
  # A laptop on battery is a restaurant in a power cut: the hub keeps running. No time limit; one copy at a time.
  $taskSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $taskSettings `
    -Description "Kullina Hub $($manifest.version): the restaurant's local server. Data in $HomeDir." -Force | Out-Null
}

$updaterTask = 'Kullina Hub Updater'
$updateArgs = "-NoProfile -ExecutionPolicy Bypass -File ""$(Join-Path $InstallDir 'update.ps1')"" -HomeDir ""$HomeDir"""
Step "Register the update task ""$updaterTask"" as SYSTEM, daily at 04:00 and at boot: powershell.exe $updateArgs"
# Not while it runs: then this install is the update it started, and re-registering could end it part-way.
if (-not $DryRun -and (Get-ScheduledTask -TaskName $updaterTask -ErrorAction SilentlyContinue).State -ne 'Running') {
  $system = (New-Object Security.Principal.SecurityIdentifier 'S-1-5-18').Translate([Security.Principal.NTAccount]).Value
  $boot = New-ScheduledTaskTrigger -AtStartup
  $boot.Delay = 'PT3M'   # after the hub is up
  $updateSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $updaterTask -Trigger @((New-ScheduledTaskTrigger -Daily -At '04:00'), $boot) `
    -Action (New-ScheduledTaskAction -Execute (Join-Path $PSHOME 'powershell.exe') -Argument $updateArgs -WorkingDirectory $env:SystemRoot) `
    -Principal (New-ScheduledTaskPrincipal -UserId $system -LogonType ServiceAccount -RunLevel Highest) -Settings $updateSettings `
    -Description 'Installs a newer Kullina Hub when one signed with Kullina''s key is at UPDATE_URL. Log: home\logs\update.log.' -Force | Out-Null
}

$ruleName = "Kullina Hub (TCP $Port)"
Step "Add the firewall rule ""$ruleName"": inbound TCP $Port to the hub's node.exe, from the local network only (Private and Domain networks)"
if (-not $DryRun) {
  Get-NetFirewallRule -DisplayName 'Kullina Hub (TCP *' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -RemoteAddress LocalSubnet `
    -Program $node -Profile Private, Domain | Out-Null
}
foreach ($net in @(Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -eq 'Public' })) {
  Write-Output "Note: Windows treats the network '$($net.Name)' as Public, so phones on it cannot reach the hub. If it is the restaurant's own Wi-Fi, make it Private:"
  Write-Output "  Set-NetConnectionProfile -InterfaceAlias '$($net.InterfaceAlias)' -NetworkCategory Private"
}

Step 'Start the hub and wait for it to answer'
if (-not $DryRun) {
  Start-ScheduledTask -TaskName $TaskName
  $up = $false
  for ($t = 0; $t -lt 45 -and -not $up; $t++) {
    Start-Sleep -Seconds 1
    try { Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -UseBasicParsing -TimeoutSec 3 | Out-Null; $up = $true } catch { }
  }
  if (-not $up) {
    Write-Output "The hub did not answer within 45 seconds. Its log: $(Join-Path $HomeDir 'logs\hub.log')"
    Done 1
  }
  Write-Output ''
  Write-Output "Kullina Hub is running. On this laptop: http://localhost:$Port/admin"
  Write-Output 'It starts by itself when the laptop starts. To remove it, run "Uninstall Kullina Hub.cmd" in the program folder.'
}
Done 0
