#Requires -Version 5.1
<#
.SYNOPSIS
    One-Click Windows Hub Service Installer for Kullina Restaurant POS & KDS.

.DESCRIPTION
    Installs the Kullina Hub server as an automatic background service on Windows:
    1. Checks Node.js runtime environment (Node >= 18).
    2. Builds production frontend assets if not present.
    3. Creates a Windows Defender Firewall rule for port 4000 (LAN access).
    4. Registers an auto-restart Windows Scheduled Task running on system boot.
    5. Generates desktop shortcuts for Kitchen KDS and Reception Admin.
    6. Displays active LAN IP and Waiter PWA access URLs.

.PARAMETER Port
    TCP port for the Hub server (default: 4000).

.PARAMETER TaskName
    Name of the Windows Scheduled Task (default: KullinaPOSHubService).

.PARAMETER SkipBuild
    Skip running npm run build if frontend assets are already pre-built.
#>

[CmdletBinding()]
param (
    [int]$Port = 4000,
    [string]$TaskName = "KullinaPOSHubService",
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

# -----------------------------------------------------------------------------
# 0. Self-Elevation to Administrator
# -----------------------------------------------------------------------------
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "Elevating to Administrator privileges..." -ForegroundColor Cyan
    $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    if ($Port -ne 4000) { $arguments += " -Port $Port" }
    if ($TaskName -ne "KullinaPOSHubService") { $arguments += " -TaskName `"$TaskName`"" }
    if ($SkipBuild) { $arguments += " -SkipBuild" }

    Start-Process powershell -Verb RunAs -ArgumentList $arguments
    exit
}

Clear-Host
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "   KULLINA RESTAURANT POS & KDS - WINDOWS HUB INSTALLER   " -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
Write-Host ""

# Determine Project Root (parent of deploy/windows/)
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = (Resolve-Path (Join-Path $ScriptDir "..\..")).Path
Set-Location $ProjectDir
Write-Host "[1/6] Working directory: $ProjectDir" -ForegroundColor Gray

# -----------------------------------------------------------------------------
# 1. Environment & Node.js Verification
# -----------------------------------------------------------------------------
Write-Host "[2/6] Checking Node.js runtime..." -ForegroundColor Cyan
try {
    $nodeVersionRaw = & node -v 2>$null
    if (-not $nodeVersionRaw) { throw "Node.js not found" }
    $nodeVersion = [version]($nodeVersionRaw.TrimStart('v').Split('-')[0])
    if ($nodeVersion.Major -lt 18) {
        Write-Warning "Node.js version $nodeVersionRaw detected. Node 18+ is recommended."
    } else {
        Write-Host "      Found Node.js $nodeVersionRaw" -ForegroundColor Green
    }
} catch {
    Write-Error "CRITICAL: Node.js is not installed or not available on PATH.`nPlease install Node.js (v18 or higher) from https://nodejs.org and re-run this installer."
    exit 1
}

$NodePath = (Get-Command node).Source
$ServerScript = Join-Path $ProjectDir "hub_server\server.js"
if (-not (Test-Path $ServerScript)) {
    Write-Error "CRITICAL: Server script not found at $ServerScript"
    exit 1
}

# Ensure logs directory exists
$LogsDir = Join-Path $ProjectDir "logs"
if (-not (Test-Path $LogsDir)) {
    New-Item -ItemType Directory -Path $LogsDir -Force | Out-Null
    Write-Host "      Created logs directory: $LogsDir" -ForegroundColor Gray
}

# -----------------------------------------------------------------------------
# 2. Build Production Static Assets
# -----------------------------------------------------------------------------
Write-Host "[3/6] Checking frontend assets..." -ForegroundColor Cyan
$DistDir = Join-Path $ProjectDir "dist"
$DistIndex = Join-Path $DistDir "index.html"

if (-not $SkipBuild -and (-not (Test-Path $DistIndex))) {
    Write-Host "      Building frontend assets (npm run build)..." -ForegroundColor Yellow
    & npm run build
    if ($LASTEXITCODE -ne 0) {
        Write-Error "CRITICAL: Frontend build failed with exit code $LASTEXITCODE."
        exit 1
    }
    Write-Host "      Frontend build complete." -ForegroundColor Green
} else {
    Write-Host "      Frontend assets verified." -ForegroundColor Green
}

# -----------------------------------------------------------------------------
# 3. Configure Windows Defender Firewall
# -----------------------------------------------------------------------------
Write-Host "[4/6] Configuring Windows Defender Firewall..." -ForegroundColor Cyan
$FirewallRuleName = "Kullina POS Hub Server (Port $Port)"
try {
    $existingRule = Get-NetFirewallRule -DisplayName $FirewallRuleName -ErrorAction SilentlyContinue
    if ($existingRule) {
        Write-Host "      Firewall rule already exists. Ensuring it is enabled..." -ForegroundColor Gray
        Set-NetFirewallRule -DisplayName $FirewallRuleName -Enabled True -Profile Domain,Private -ErrorAction SilentlyContinue
    } else {
        New-NetFirewallRule -DisplayName $FirewallRuleName `
            -Direction Inbound `
            -Protocol TCP `
            -LocalPort $Port `
            -Action Allow `
            -Profile Domain,Private `
            -Description "Allows inbound LAN traffic from waiter phones and kitchen displays to Kullina POS Hub Server" | Out-Null
        Write-Host "      Created inbound firewall rule on port $Port (Private/Domain networks)." -ForegroundColor Green
    }
} catch {
    Write-Warning "Could not configure Windows Firewall automatically: $_. Please ensure port $Port is allowed inbound."
}

# -----------------------------------------------------------------------------
# 4. Create Background Service (Windows Scheduled Task)
# -----------------------------------------------------------------------------
Write-Host "[5/6] Registering auto-start background service ($TaskName)..." -ForegroundColor Cyan

# Unregister existing task if present
$existingTask = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existingTask) {
    Write-Host "      Stopping and replacing existing task..." -ForegroundColor Gray
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
}

# Runner script for stdout/stderr redirection and environment setup
$RunnerScript = Join-Path $ScriptDir "run-hub.cmd"
$RunnerContent = @"
@echo off
set PORT=$Port
cd /d "$ProjectDir"
"$NodePath" hub_server\server.js >> "logs\hub-service.log" 2>> "logs\hub-service.err.log"
"@
[System.IO.File]::WriteAllText($RunnerScript, $RunnerContent, [System.Text.Encoding]::ASCII)

$Action = New-ScheduledTaskAction -Execute "$RunnerScript" -WorkingDirectory "$ProjectDir"
$Trigger = New-ScheduledTaskTrigger -AtStartup
$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 3 `
    -RestartInterval ([TimeSpan]::FromMinutes(1))

# Run with highest available privileges (SYSTEM or Local Administrators)
$Principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger $Trigger `
    -Settings $Settings `
    -Principal $Principal `
    -Description "Kullina Restaurant POS & KDS Local Hub background service" | Out-Null

Write-Host "      Starting $TaskName now..." -ForegroundColor Yellow
Start-ScheduledTask -TaskName $TaskName

# Wait 2 seconds for hub initialization
Start-Sleep -Seconds 2

# Check if responding
$healthUrl = "http://localhost:$Port/pairing-info"
$isHealthy = $false
try {
    $res = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 3 -ErrorAction SilentlyContinue
    if ($res -and $res.name) {
        $isHealthy = $true
        Write-Host "      Hub is running and responding (Restaurant: $($res.name))" -ForegroundColor Green
    }
} catch {
    Write-Host "      Hub is starting up in the background (logs available in logs\hub-service.log)." -ForegroundColor Yellow
}

# -----------------------------------------------------------------------------
# 5. Desktop Shortcuts & Access URLs
# -----------------------------------------------------------------------------
Write-Host "[6/6] Creating Desktop shortcuts & detecting LAN IP..." -ForegroundColor Cyan

$DesktopPath = [Environment]::GetFolderPath("Desktop")

# Shortcut 1: Kitchen Display
$KdsUrlFile = Join-Path $DesktopPath "Kullina Kitchen KDS.url"
$KdsUrlContent = "[InternetShortcut]`r`nURL=http://localhost:$Port/`r`nIconIndex=0`r`n"
[System.IO.File]::WriteAllText($KdsUrlFile, $KdsUrlContent)

# Shortcut 2: Reception Admin
$AdminUrlFile = Join-Path $DesktopPath "Kullina Reception Admin.url"
$AdminUrlContent = "[InternetShortcut]`r`nURL=http://localhost:$Port/admin`r`nIconIndex=0`r`n"
[System.IO.File]::WriteAllText($AdminUrlFile, $AdminUrlContent)

# Detect local LAN IPv4 addresses
$lanIps = Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -ne "127.0.0.1" -and -not $_.IPAddress.StartsWith("169.254.") -and $_.InterfaceAlias -notmatch "vEthernet|Loopback|Docker" } |
    Select-Object -ExpandProperty IPAddress

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "   INSTALLATION COMPLETE - KULLINA HUB IS READY!          " -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
Write-Host ""
Write-Host " Local Surfaces (on this laptop):" -ForegroundColor White
Write-Host "   • Kitchen KDS:       http://localhost:$Port" -ForegroundColor Cyan
Write-Host "   • Reception Admin:   http://localhost:$Port/admin" -ForegroundColor Cyan
Write-Host ""
Write-Host " Network Surfaces (for Waiter phones on restaurant Wi-Fi):" -ForegroundColor White
if ($lanIps) {
    foreach ($ip in $lanIps) {
        Write-Host "   • Waiter PWA:        http://${ip}:$Port/waiter" -ForegroundColor Yellow
        Write-Host "   • Station Screen:    http://${ip}:$Port/station/hot" -ForegroundColor Yellow
    }
} else {
    Write-Host "   • Connect this laptop to your Wi-Fi router to view LAN IP." -ForegroundColor Yellow
}
Write-Host ""
Write-Host " Management Commands:" -ForegroundColor White
Write-Host "   • Check Status:      powershell -File deploy\windows\status-hub.ps1" -ForegroundColor Gray
Write-Host "   • Stop/Uninstall:    powershell -File deploy\windows\uninstall-hub.ps1" -ForegroundColor Gray
Write-Host "   • Service Logs:      $LogsDir\hub-service.log" -ForegroundColor Gray
Write-Host "==========================================================" -ForegroundColor Green
