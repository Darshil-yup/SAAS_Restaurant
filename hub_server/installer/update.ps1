<#
  Updates Kullina Hub from its update address (§4.9). The installer's "Kullina Hub Updater" task runs this as SYSTEM, daily and at boot:

    powershell -ExecutionPolicy Bypass -File update.ps1 -HomeDir C:\ProgramData\Kullina\Hub

  The hub's updater (app\hub_server\updater.js) fetches latest.json from UPDATE_URL in the home's .env, checks it is signed with
  Kullina's key and newer than this version, downloads the package and checks it is exactly the one signed, and unpacks it beside the
  program. Then this runs that package's install.ps1, which keeps the data and settings and the version before. Nothing happens
  without an UPDATE_URL. Each run is noted in home\logs\update.log.
#>
[CmdletBinding()]
param(
  [string]$InstallDir = '',
  [string]$HomeDir = (Join-Path $env:ProgramData 'Kullina\Hub')
)
$ErrorActionPreference = 'Stop'
# Here, not as the parameter's default: run with -File, a [CmdletBinding()] script has no $PSScriptRoot while its defaults are worked out.
if (-not $InstallDir) { $InstallDir = $PSScriptRoot }
$log = Join-Path $HomeDir 'logs\update.log'
function Note([string]$text) { Add-Content -LiteralPath $log -Value "$((Get-Date).ToUniversalTime().ToString('o')) $text" -Encoding UTF8 }
# Not inside the program folder, which the install renames.
Set-Location $env:SystemRoot

# stdout only: the updater writes its own reasons to update.log (and stderr redirected here would stop this script in PowerShell 5.1).
$out = @(& (Join-Path $InstallDir 'node\node.exe') (Join-Path $InstallDir 'app\hub_server\updater.js') --home $HomeDir --install-dir $InstallDir)
$code = $LASTEXITCODE
if ($code -ne 10) {
  if ($code -ne 0) { Note "updater.js exited $code" }
  exit $code
}

$staged = ($out | Where-Object { $_ -like 'STAGED *' } | Select-Object -First 1) -replace '^STAGED ', ''
Note "installing $staged"
$p = Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -Wait -PassThru -WindowStyle Hidden -WorkingDirectory $env:SystemRoot -ArgumentList @(
  '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', """$(Join-Path $staged 'install.ps1')""", '-InstallDir', """$InstallDir""", '-HomeDir', """$HomeDir""")
Note "install.ps1 exited $($p.ExitCode)"
Remove-Item -LiteralPath "$InstallDir.update" -Recurse -Force -ErrorAction SilentlyContinue
exit $p.ExitCode
