#Requires -Version 5.1
<#
.SYNOPSIS
    Uninstalls the Kullina Hub Background Service from Windows.

.DESCRIPTION
    Stops and removes the Windows background service and firewall rule.
    IMPORTANT: All operational restaurant data in hub_server\data\ is
    strictly PRESERVED and NEVER deleted.
#>

[CmdletBinding()]
param (
    [string]$TaskName = "KullinaPOSHubService",
    [int]$Port = 4000
)

$ErrorActionPreference = "Stop"

# Self-Elevation to Administrator
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "Elevating to Administrator privileges..." -ForegroundColor Cyan
    $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -TaskName `"$TaskName`" -Port $Port"
    Start-Process powershell -Verb RunAs -ArgumentList $arguments
    exit
}

Clear-Host
Write-Host "==========================================================" -ForegroundColor Yellow
Write-Host "   KULLINA RESTAURANT POS & KDS - HUB UNINSTALLER         " -ForegroundColor Yellow
Write-Host "==========================================================" -ForegroundColor Yellow
Write-Host ""

# 1. Stop and Unregister Scheduled Task
Write-Host "[1/4] Stopping and removing background task ($TaskName)..." -ForegroundColor Cyan
try {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task) {
        Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
        Write-Host "      Removed Scheduled Task: $TaskName" -ForegroundColor Green
    } else {
        Write-Host "      Scheduled Task $TaskName was not found (already removed)." -ForegroundColor Gray
    }
} catch {
    Write-Warning "Failed to remove scheduled task: $_"
}

# 2. Terminate any running hub_server/server.js process
Write-Host "[2/4] Checking for running hub server process..." -ForegroundColor Cyan
try {
    $hubProcesses = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*hub_server*server.js*" }
    if ($hubProcesses) {
        foreach ($proc in $hubProcesses) {
            Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
            Write-Host "      Stopped running Hub server process (PID $($proc.ProcessId))." -ForegroundColor Green
        }
    } else {
        Write-Host "      No active hub server process found." -ForegroundColor Gray
    }
} catch {
    Write-Warning "Could not inspect running processes: $_"
}

# 3. Remove Windows Defender Firewall Rule
Write-Host "[3/4] Removing Windows Firewall rule..." -ForegroundColor Cyan
$FirewallRuleName = "Kullina POS Hub Server (Port $Port)"
try {
    $rule = Get-NetFirewallRule -DisplayName $FirewallRuleName -ErrorAction SilentlyContinue
    if ($rule) {
        Remove-NetFirewallRule -DisplayName $FirewallRuleName -ErrorAction SilentlyContinue
        Write-Host "      Removed firewall rule: $FirewallRuleName" -ForegroundColor Green
    } else {
        Write-Host "      Firewall rule $FirewallRuleName not found." -ForegroundColor Gray
    }
} catch {
    Write-Warning "Could not remove firewall rule: $_"
}

# 4. Remove Desktop Shortcuts
Write-Host "[4/4] Removing Desktop shortcuts..." -ForegroundColor Cyan
$DesktopPath = [Environment]::GetFolderPath("Desktop")
$KdsUrlFile = Join-Path $DesktopPath "Kullina Kitchen KDS.url"
$AdminUrlFile = Join-Path $DesktopPath "Kullina Reception Admin.url"

if (Test-Path $KdsUrlFile) {
    Remove-Item -Path $KdsUrlFile -Force -ErrorAction SilentlyContinue
    Write-Host "      Removed: Kullina Kitchen KDS shortcut" -ForegroundColor Gray
}
if (Test-Path $AdminUrlFile) {
    Remove-Item -Path $AdminUrlFile -Force -ErrorAction SilentlyContinue
    Write-Host "      Removed: Kullina Reception Admin shortcut" -ForegroundColor Gray
}

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "   UNINSTALLATION COMPLETE                                " -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green
Write-Host " NOTE: All operational restaurant data in hub_server\data\" -ForegroundColor White
Write-Host " has been PRESERVED. Re-installing will resume state." -ForegroundColor White
Write-Host "==========================================================" -ForegroundColor Green
