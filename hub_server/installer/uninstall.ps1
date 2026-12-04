<#
  Removes Kullina Hub from this laptop (§4.9): the startup and update tasks, the firewall rule and the program folder (and the version
  kept beside it). The restaurant's data, settings and logs stay in the home folder unless -RemoveData is given, which deletes them for good.
  Double-click "Uninstall Kullina Hub.cmd" in the program folder, or as administrator:

    powershell -ExecutionPolicy Bypass -File uninstall.ps1 [-RemoveData]

  -DryRun prints what it would do and changes nothing.
#>
[CmdletBinding()]
param(
  [string]$InstallDir = '',
  [string]$HomeDir = (Join-Path $env:ProgramData 'Kullina\Hub'),
  [switch]$RemoveData,
  [switch]$DryRun,
  [switch]$Pause
)
$ErrorActionPreference = 'Stop'
# Here, not as the parameter's default: run with -File, a [CmdletBinding()] script has no $PSScriptRoot while its defaults are worked out.
if (-not $InstallDir) { $InstallDir = if (Test-Path (Join-Path $PSScriptRoot 'node\node.exe')) { $PSScriptRoot } else { Join-Path $env:ProgramFiles 'Kullina Hub' } }
$TaskName = 'Kullina Hub'

function Step([string]$text) { if ($DryRun) { Write-Output "Would: $text" } else { Write-Output "- $text" } }
function Done([int]$code) { if ($Pause) { Read-Host 'Press Enter to close' | Out-Null }; exit $code }

if ($DryRun) {
  Write-Output 'Dry run: nothing will be changed.'
} elseif (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Output "Run this as administrator: double-click 'Uninstall Kullina Hub.cmd'."
  Done 1
}
Set-Location $env:SystemRoot   # not inside the folder being removed

Step "Stop the hub and remove the startup task ""$TaskName"""
if (-not $DryRun) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($InstallDir, [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
}

Step 'Remove the update task "Kullina Hub Updater"'
if (-not $DryRun) { Unregister-ScheduledTask -TaskName 'Kullina Hub Updater' -Confirm:$false -ErrorAction SilentlyContinue }

Step 'Remove the firewall rule "Kullina Hub (TCP ...)"'
if (-not $DryRun) { Get-NetFirewallRule -DisplayName 'Kullina Hub (TCP *' -ErrorAction SilentlyContinue | Remove-NetFirewallRule }

Step "Remove the program in $InstallDir"
if (-not $DryRun) {
  foreach ($dir in $InstallDir, "$InstallDir.previous", "$InstallDir.new", "$InstallDir.update") { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }
}

if ($RemoveData) {
  Step "Delete the restaurant's data, settings and logs in $HomeDir, for good"
  if (-not $DryRun) {
    Remove-Item -LiteralPath $HomeDir -Recurse -Force -ErrorAction SilentlyContinue
    $parent = Split-Path $HomeDir -Parent   # C:\ProgramData\Kullina, gone too once nothing else is in it
    if ((Test-Path -LiteralPath $parent) -and -not (Get-ChildItem -LiteralPath $parent -Force)) { Remove-Item -LiteralPath $parent -Force -ErrorAction SilentlyContinue }
  }
} else {
  Write-Output "The restaurant's data, settings and logs are kept in $HomeDir; installing again picks them up."
}
Done 0
