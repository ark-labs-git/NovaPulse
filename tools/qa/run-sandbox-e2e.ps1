param(
  [string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path,
  [string]$Sandbox = (Join-Path ([IO.Path]::GetTempPath()) 'novapulse-qa-sandbox'),
  [string]$RealConfig = (Join-Path $env:USERPROFILE '.novapulse-config.json')
)

$ErrorActionPreference = 'Stop'
$qaHome = Join-Path $Sandbox 'home'
$report = Join-Path $Sandbox 'qa-report.json'

foreach ($dir in @($Sandbox, $qaHome, (Join-Path $Sandbox 'shots'), (Join-Path $Sandbox 'userdata'), (Join-Path $Sandbox 'localappdata'), (Join-Path $Sandbox 'appdata'), (Join-Path $Sandbox 'temp'))) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
}

# Each run starts from a clean sandbox TEMP: the stale/fresh fixtures created by
# the harness must be the only known files the cleaner can see there.
Get-ChildItem -LiteralPath (Join-Path $Sandbox 'temp') -Force -ErrorAction SilentlyContinue |
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

$config = @{
  theme = 'dark'
  palette = 'monochrome'
  startup = $false
  language = 'fr'
  autoClean = $false
  scheduledCleanEnabled = $false
  lowDiskGuardEnabled = $false
  browserCleanupOnExit = $false
  watchdogEnabled = $false
  quickPanelAutoShow = $false
} | ConvertTo-Json
[IO.File]::WriteAllText((Join-Path $qaHome '.novapulse-config.json'), $config, (New-Object Text.UTF8Encoding($false)))

$regBefore = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'NovaPulsePC' -ErrorAction SilentlyContinue).NovaPulsePC
$realBefore = if (Test-Path $RealConfig) { (Get-Item $RealConfig).LastWriteTimeUtc.ToString('o') } else { 'missing' }

Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$env:USERPROFILE = $qaHome
$env:LOCALAPPDATA = Join-Path $Sandbox 'localappdata'
$env:APPDATA = Join-Path $Sandbox 'appdata'
$env:TEMP = Join-Path $Sandbox 'temp'
$env:TMP = Join-Path $Sandbox 'temp'
$env:NOVAPULSE_PROJECT_ROOT = $ProjectRoot
$env:NOVAPULSE_QA_SANDBOX = $Sandbox

if (Test-Path $report) { Remove-Item $report -Force }
$exe = (Resolve-Path (Join-Path $ProjectRoot 'node_modules\electron\dist\electron.exe')).Path
$harness = (Resolve-Path (Join-Path $PSScriptRoot 'sandbox-e2e.js')).Path
$electronArgs = @($harness, "--user-data-dir=$(Join-Path $Sandbox 'userdata')")
$proc = Start-Process -FilePath $exe -ArgumentList $electronArgs -WorkingDirectory $ProjectRoot -PassThru
Write-Output "launched_pid=$($proc.Id)"

$deadline = (Get-Date).AddSeconds(300)
while (!(Test-Path $report) -and (Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 1500
}
Start-Sleep -Seconds 2

$regAfter = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'NovaPulsePC' -ErrorAction SilentlyContinue).NovaPulsePC
$realAfter = if (Test-Path $RealConfig) { (Get-Item $RealConfig).LastWriteTimeUtc.ToString('o') } else { 'missing' }

Get-CimInstance Win32_Process | Where-Object {
  $_.ProcessId -ne $PID -and $_.CommandLine -like '*sandbox-e2e*'
} | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}

Write-Output "registry_before=$regBefore"
Write-Output "registry_after=$regAfter"
Write-Output "real_config_before=$realBefore"
Write-Output "real_config_after=$realAfter"

if (Test-Path $report) {
  $data = Get-Content $report -Raw | ConvertFrom-Json
  Write-Output "summary=$($data.summary.passed)/$($data.summary.total) failed=$($data.summary.failed)"
  $data.checks | Where-Object { -not $_.ok } | Select-Object name, detail | Format-List | Out-String -Width 220
  Write-Output "screenshots=$($data.screenshots | ConvertTo-Json -Compress)"
  Write-Output "consoleErrors=$($data.consoleErrors | ConvertTo-Json -Compress)"
  Write-Output "loadFailures=$($data.loadFailures | ConvertTo-Json -Compress)"
  if ($data.fatal) { Write-Output "fatal=$($data.fatal)" }
  if ($data.summary.failed -gt 0) { exit 1 }
} else {
  Write-Output 'REPORT_MISSING'
  exit 1
}
