# Run once: powershell -ExecutionPolicy Bypass -File setup.ps1
# -NewCode makes a new pairing code (old phones stop working). -Remove undoes the setup.
param([switch]$NewCode, [switch]$Remove)
$ErrorActionPreference = 'Stop'
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'BedRemote.lnk'

function Stop-BedRemote {
  Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)"
    if ($p.Name -eq 'node.exe' -and $p.CommandLine -match 'server\.js') { Stop-Process -Id $p.ProcessId }
  }
}
Stop-BedRemote
if ($NewCode -or $Remove) { $list = Join-Path $PSScriptRoot 'devices.json'; if (Test-Path $list) { Remove-Item $list } }
if ($Remove) {
  if (Test-Path $link) { Remove-Item $link }
  [Environment]::SetEnvironmentVariable('BEDREMOTE_TOKEN', $null, 'User')
  'BedRemote no longer starts with Windows, and paired phones no longer work.'
  return
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js 20 or newer first: https://nodejs.org' }
if (-not (Test-Path "$PSScriptRoot\node_modules")) { Push-Location $PSScriptRoot; npm ci --silent; Pop-Location }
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
if ($i -eq 40) { throw 'The server did not start. Run "node server.js" here to see why.' }
Start-Process 'http://localhost:8787/pair'
'BedRemote is running and will start with Windows. Scan the code in the page that just opened.'
