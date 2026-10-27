#Requires -Version 5.1
<#
.SYNOPSIS
    Status and Diagnostics for Kullina Hub Service on Windows.
#>

[CmdletBinding()]
param (
    [string]$TaskName = "KullinaPOSHubService",
    [int]$Port = 4000
)

$ErrorActionPreference = "Continue"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   KULLINA HUB SERVICE STATUS & DIAGNOSTICS               " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Check Scheduled Task
Write-Host "1. Background Service Task ($TaskName):" -ForegroundColor White
$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($task) {
    $info = Get-ScheduledTaskInfo -TaskName $TaskName -ErrorAction SilentlyContinue
    $taskState = $task.State
    $stateColor = if ($taskState -eq "Running") { "Green" } else { "Yellow" }
    Write-Host "   • State:          $taskState" -ForegroundColor $stateColor
    Write-Host "   • Last Run Time:  $($info.LastRunTime)" -ForegroundColor Gray
    Write-Host "   • Last Result:    $($info.LastTaskResult)" -ForegroundColor Gray
} else {
    Write-Host "   • State:          NOT INSTALLED" -ForegroundColor Red
}

# 2. Check HTTP Health
Write-Host ""
Write-Host "2. HTTP Server Health (Port $Port):" -ForegroundColor White
$healthUrl = "http://localhost:$Port/pairing-info"
try {
    $pairing = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 3 -ErrorAction Stop
    Write-Host "   • HTTP Status:    HEALTHY (200 OK)" -ForegroundColor Green
    Write-Host "   • Restaurant:     $($pairing.name) ($($pairing.pairing_code))" -ForegroundColor Green
    Write-Host "   • Server URL:     $($pairing.server_url)" -ForegroundColor Gray
} catch {
    Write-Host "   • HTTP Status:    NOT RESPONDING ($($_.Exception.Message))" -ForegroundColor Red
}

# 3. Check Cloud Sync
try {
    $sync = Invoke-RestMethod -Uri "http://localhost:$Port/sync-status" -TimeoutSec 3 -ErrorAction Stop
    $syncColor = if ($sync.online) { "Green" } else { "Yellow" }
    Write-Host "   • Cloud Link:     $(if ($sync.online) { 'ONLINE' } else { 'LOCAL ONLY' })" -ForegroundColor $syncColor
    Write-Host "   • Queued Ops:     $($sync.queued)" -ForegroundColor Gray
} catch {
    # Non-critical if offline
}

# 4. LAN Access Points
Write-Host ""
Write-Host "3. Network Surfaces:" -ForegroundColor White
Write-Host "   • Kitchen KDS:    http://localhost:$Port" -ForegroundColor Cyan
Write-Host "   • Admin Console:  http://localhost:$Port/admin" -ForegroundColor Cyan

$lanIps = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -ne "127.0.0.1" -and -not $_.IPAddress.StartsWith("169.254.") -and $_.InterfaceAlias -notmatch "vEthernet|Loopback|Docker" } |
    Select-Object -ExpandProperty IPAddress

if ($lanIps) {
    foreach ($ip in $lanIps) {
        Write-Host "   • Waiter Phone:   http://${ip}:$Port/waiter" -ForegroundColor Yellow
    }
}

# 5. Recent Service Logs
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectDir = (Resolve-Path (Join-Path $ScriptDir "..\..")).Path
$LogFile = Join-Path $ProjectDir "logs\hub-service.log"
$ErrFile = Join-Path $ProjectDir "logs\hub-service.err.log"

Write-Host ""
Write-Host "4. Recent Log Entries ($LogFile):" -ForegroundColor White
if (Test-Path $LogFile) {
    Get-Content $LogFile -Tail 8 -ErrorAction SilentlyContinue | ForEach-Object {
        Write-Host "   $_" -ForegroundColor Gray
    }
} else {
    Write-Host "   (No log file found yet)" -ForegroundColor Gray
}

if (Test-Path $ErrFile) {
    $errLines = Get-Content $ErrFile -Tail 5 -ErrorAction SilentlyContinue
    if ($errLines) {
        Write-Host ""
        Write-Host "   Recent Errors ($ErrFile):" -ForegroundColor Red
        $errLines | ForEach-Object {
            Write-Host "   $_" -ForegroundColor Red
        }
    }
}

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Cyan
