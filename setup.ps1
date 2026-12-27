# Run once: powershell -ExecutionPolicy Bypass -File setup.ps1
# -NewCode makes a new pairing code (old phones stop working). -Remove undoes the setup.
param([switch]$NewCode, [switch]$Remove)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'BedRemote.lnk'

function Fail($message) { Write-Host $message -ForegroundColor Red; exit 1 }
function Get-PortOwner {
  Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)" }
}
# Only stops a server that answers as BedRemote, never some other project's server.js.
function Stop-BedRemote {
  $page = try { (Invoke-WebRequest 'http://127.0.0.1:8787/pair' -UseBasicParsing -TimeoutSec 5).Content } catch { '' }
  if ($page -notmatch 'BedRemote') { return }
  Get-PortOwner | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'server\.js' } | ForEach-Object {
    Stop-Process -Id $_.ProcessId
    Wait-Process -Id $_.ProcessId -Timeout 5 -ErrorAction SilentlyContinue
  }
}
if (-not $Remove) {
  $get = 'Install version 20 or newer from https://nodejs.org, then run setup.cmd again.'
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "Node.js is not installed. $get" }
  $version = "$(node --version)"
  if ([int]($version.TrimStart('v').Split('.')[0]) -lt 20) { Fail "Node.js $version is too old. $get" }
}
Stop-BedRemote
if (-not $Remove) {
  $other = Get-PortOwner | Select-Object -First 1
  if ($other) { Fail "BedRemote needs port 8787, but $($other.Name) (process $($other.ProcessId)) is using it. Close that program, then run setup.cmd again." }
}
$list = Join-Path $PSScriptRoot 'devices.json'
if ($NewCode -and (Test-Path $list)) {
  # Unpair every phone, but keep the safety settings chosen on the pairing page.
  $saved = Get-Content $list -Raw | ConvertFrom-Json
  $saved | Add-Member -Force -NotePropertyName devices -NotePropertyValue @()
  $saved | Add-Member -Force -NotePropertyName shared -NotePropertyValue $false
  [IO.File]::WriteAllText($list, (ConvertTo-Json $saved))
}
if ($Remove -and (Test-Path $list)) { Remove-Item $list }
if ($Remove) {
  if (Test-Path $link) { Remove-Item $link }
  [Environment]::SetEnvironmentVariable('BEDREMOTE_TOKEN', $null, 'User')
  'BedRemote no longer starts with Windows, and paired phones no longer work.'
  return
}
# Install the two packages, or install them again if an update changed which ones are needed.
Push-Location $PSScriptRoot
$installed = Test-Path node_modules
if ($installed) { npm.cmd ls --omit=dev --silent | Out-Null; $installed = $LASTEXITCODE -eq 0 }
if (-not $installed) {
  npm.cmd ci --silent
  if ($LASTEXITCODE) { Fail 'Could not install the two packages BedRemote needs. Check the internet connection, then run setup.cmd again.' }
}
Pop-Location
if ($NewCode -or -not [Environment]::GetEnvironmentVariable('BEDREMOTE_TOKEN', 'User')) {
  $bytes = New-Object byte[] 24
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($bytes)
  [Environment]::SetEnvironmentVariable('BEDREMOTE_TOKEN', (-join ($bytes | ForEach-Object { $_.ToString('x2') })), 'User')
}
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$s.TargetPath = "$env:WINDIR\System32\wscript.exe"
$s.Arguments = "`"$PSScriptRoot\start.vbs`""
$s.WorkingDirectory = $PSScriptRoot
$s.Save()
& "$env:WINDIR\System32\wscript.exe" "$PSScriptRoot\start.vbs"
for ($i = 0; $i -lt 40 -and -not (Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 250 }
if ($i -eq 40) { Fail 'The server did not start. Open a new terminal in this folder and run "node server.js" to see why.' }
Start-Process 'http://localhost:8787/pair'
'BedRemote is running and will start with Windows. Scan the code in the page that just opened.'
