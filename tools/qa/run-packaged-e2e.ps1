param(
  [string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path,
  [string]$Sandbox = (Join-Path ([IO.Path]::GetTempPath()) 'novapulse-qa-packaged'),
  [string]$HostProfile = $env:USERPROFILE
)

$ErrorActionPreference = 'Stop'
$root = $ProjectRoot
$sandbox = $Sandbox
$qaHome = Join-Path $sandbox 'home'
$shots = Join-Path $sandbox 'shots'
$reportPath = Join-Path $sandbox 'packaged-report.json'
$exe = Join-Path $root 'dist\win-unpacked\NovaPulse PC.exe'
$realConfig = Join-Path $HostProfile '.novapulse-config.json'
$port = 9334

foreach ($dir in @($sandbox, $qaHome, $shots, (Join-Path $sandbox 'localappdata'), (Join-Path $sandbox 'appdata'), (Join-Path $sandbox 'temp'))) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
}

# Clean-tab fixtures: the packaged scan must offer the stale file and keep the
# fresh one. No clean action is triggered here (the native dialog would block).
$qaTemp = Join-Path $sandbox 'temp'
Get-ChildItem -LiteralPath $qaTemp -Force -ErrorAction SilentlyContinue |
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
$staleFixture = Join-Path $qaTemp 'np-stale-fixture.bin'
$freshFixture = Join-Path $qaTemp 'np-fresh-fixture.bin'
[IO.File]::WriteAllBytes($staleFixture, (New-Object byte[] 4096))
[IO.File]::WriteAllBytes($freshFixture, (New-Object byte[] 2048))
(Get-Item $staleFixture).LastWriteTime = (Get-Date).AddHours(-48)

# Remove only QA leftovers that point at this build and carry our debugging switch.
Get-CimInstance Win32_Process | Where-Object {
  $_.Name -eq 'NovaPulse PC.exe' -and
  $_.CommandLine -match '--remote-debugging-port' -and
  $_.ExecutablePath -like (Join-Path $ProjectRoot 'dist\win-unpacked\*')
} | ForEach-Object {
  cmd /c "taskkill /PID $($_.ProcessId) /T /F > nul 2>&1"
}
Start-Sleep -Seconds 1
Remove-Item (Join-Path $sandbox 'packaged-ud') -Recurse -Force -ErrorAction SilentlyContinue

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
$realBefore = if (Test-Path $realConfig) { (Get-Item $realConfig).LastWriteTimeUtc.ToString('o') } else { 'missing' }

Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$env:USERPROFILE = $qaHome
$env:LOCALAPPDATA = Join-Path $sandbox 'localappdata'
$env:APPDATA = Join-Path $sandbox 'appdata'
$env:TEMP = Join-Path $sandbox 'temp'
$env:TMP = Join-Path $sandbox 'temp'

$checks = New-Object System.Collections.ArrayList
$exceptions = New-Object System.Collections.ArrayList

function Add-Check($name, $ok, $detail) {
  $null = $checks.Add([pscustomobject]@{
    name = $name
    ok = [bool]$ok
    detail = if ($ok) { '' } else { [string]$detail }
  })
  Write-Output (('  {0}  {1}{2}' -f $(if ($ok) { 'OK  ' } else { 'FAIL' }), $name, $(if ($ok) { '' } else { ' :: ' + [string]$detail })))
}

$proc = Start-Process -FilePath $exe -ArgumentList @("--remote-debugging-port=$port", "--user-data-dir=$(Join-Path $sandbox 'packaged-ud')") -WorkingDirectory (Split-Path $exe) -PassThru
Write-Output "launched_pid=$($proc.Id)"

$target = $null
$owner = $null
$deadline = (Get-Date).AddSeconds(45)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 700
  try {
    $owner = (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction Stop | Select-Object -First 1).OwningProcess
  } catch {
    $owner = $null
  }
  if ($owner -eq $proc.Id) {
    try {
      $list = Invoke-RestMethod -Uri "http://127.0.0.1:$port/json/list" -TimeoutSec 2
      $target = $list | Where-Object { $_.url -like '*renderer/index.html*' } | Select-Object -First 1
    } catch {
      $target = $null
    }
  }
  if ($target) { break }
}

Add-Check 'packaged process owns the debugging port' ($owner -eq $proc.Id) ("owner=$owner pid=$($proc.Id)")

if (-not $target) {
  Add-Check 'packaged renderer target is available' $false 'CDP target not found'
} else {
  Add-Check 'packaged renderer target is available' $true ''

  $ws = [System.Net.WebSockets.ClientWebSocket]::new()
  $connectCts = [Threading.CancellationTokenSource]::new(10000)
  $ws.ConnectAsync([Uri]$target.webSocketDebuggerUrl, $connectCts.Token).Wait()

  function Receive-CdpMessage {
    $buffer = New-Object byte[] 65536
    $stream = New-Object IO.MemoryStream
    do {
      $segment = [ArraySegment[byte]]::new($buffer)
      $cts = [Threading.CancellationTokenSource]::new(150000)
      $result = $ws.ReceiveAsync($segment, $cts.Token).Result
      $stream.Write($buffer, 0, $result.Count)
    } while (-not $result.EndOfMessage)
    return [Text.Encoding]::UTF8.GetString($stream.ToArray())
  }

  $script:cdpId = 0
  function Invoke-Cdp($method, $params) {
    $script:cdpId++
    $currentId = $script:cdpId
    $payload = @{ id = $currentId; method = $method; params = $params } | ConvertTo-Json -Depth 10 -Compress
    $bytes = [Text.Encoding]::UTF8.GetBytes($payload)
    $segment = [ArraySegment[byte]]::new($bytes)
    $ws.SendAsync($segment, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, [Threading.CancellationToken]::None).Wait()
    while ($true) {
      $message = Receive-CdpMessage
      $parsed = $message | ConvertFrom-Json
      if ($parsed.id -eq $currentId) {
        if ($parsed.error) { throw ($parsed.error | ConvertTo-Json -Compress) }
        return $parsed.result
      }
      if ($parsed.method -eq 'Runtime.exceptionThrown') {
        $null = $exceptions.Add([string]$parsed.params.exceptionDetails.text)
      } elseif ($parsed.method -eq 'Log.entryAdded' -and $parsed.params.entry.level -eq 'error') {
        $null = $exceptions.Add([string]$parsed.params.entry.text)
      }
    }
  }

  function Invoke-Eval($expression) {
    $result = Invoke-Cdp 'Runtime.evaluate' @{ expression = $expression; returnByValue = $true; awaitPromise = $true }
    if ($result.exceptionDetails) {
      $detail = $result.exceptionDetails.exception.description
      if (-not $detail) { $detail = $result.exceptionDetails.text }
      throw [string]$detail
    }
    if ($result.result.subtype -eq 'error') {
      throw [string]$result.result.description
    }
    return $result.result.value
  }

  function Wait-Eval($expression, $timeoutSeconds) {
    $until = (Get-Date).AddSeconds($timeoutSeconds)
    while ((Get-Date) -lt $until) {
      try {
        $value = Invoke-Eval $expression
        if ($value) { return $value }
      } catch {
        # Keep polling until the deadline.
      }
      Start-Sleep -Milliseconds 500
    }
    return $null
  }

  function Capture($name) {
    $shot = Invoke-Cdp 'Page.captureScreenshot' @{ format = 'png' }
    $bytes = [Convert]::FromBase64String($shot.data)
    [IO.File]::WriteAllBytes((Join-Path $shots $name), $bytes)
    return $bytes.Length
  }

  $null = Invoke-Cdp 'Runtime.enable' @{}
  $null = Invoke-Cdp 'Log.enable' @{}
  $null = Invoke-Cdp 'Page.enable' @{}

  $ready = Wait-Eval "document.readyState === 'complete'" 30
  Add-Check 'packaged page reaches readyState complete' $ready ''

  $info = Invoke-Eval @'
(() => ({
  title: document.title,
  viewport: { width: innerWidth, height: innerHeight },
  localeLabel: document.querySelector('[data-i18n="tools_updater"]').textContent.trim(),
  subtabLabels: [...document.querySelectorAll('#tab-tools .clean-subtab-btn')].map((b) => b.textContent.trim()),
  subtabRows: new Set([...document.querySelectorAll('#tab-tools .clean-subtab-btn')].map((b) => Math.round(b.getBoundingClientRect().top))).size,
  driverApi: typeof window.api.scanDrivers === 'function',
  restoreApi: typeof window.api.createDriverRestorePoint === 'function',
  wuApi: typeof window.api.openWindowsUpdate === 'function',
  dmApi: typeof window.api.openDeviceManager === 'function'
}))()
'@
  Add-Check 'packaged French locale is active' ($info.localeLabel -eq 'Mises à jour') $info.localeLabel
  Add-Check 'packaged preload exposes all driver APIs' ($info.driverApi -and $info.restoreApi -and $info.wuApi -and $info.dmApi) ($info | ConvertTo-Json -Compress)
  Add-Check 'ten Tools subtabs fit on one row' ($info.subtabLabels.Count -eq 10 -and $info.subtabRows -eq 1) ($info.subtabLabels -join ' | ')

  $turbo = Invoke-Eval @'
(async () => {
  const state = await window.api.getTurboState();
  const btn = document.getElementById('btn-toggle-turbo');
  const text = document.getElementById('turbo-btn-text');
  return {
    api: typeof window.api.getTurboState === 'function',
    success: !!(state && state.success),
    active: !!(state && state.active),
    planGuid: state && state.planGuid,
    planName: state && state.planName,
    activeClass: btn ? btn.classList.contains('active') : null,
    text: text ? text.textContent.trim() : '',
    onLabel: window.NovaI18n.t('home_turbo_on'),
    offLabel: window.NovaI18n.t('home_turbo_off')
  };
})()
'@
  $expectedTurbo = if ($turbo.active) { $turbo.onLabel } else { $turbo.offLabel }
  Add-Check 'packaged Turbo state API is exposed' ($turbo.api -and $turbo.success -and $turbo.planGuid) ($turbo | ConvertTo-Json -Compress)
  Add-Check 'packaged Turbo button mirrors the active power plan' ($turbo.activeClass -eq $turbo.active -and $turbo.text -eq $expectedTurbo) ($turbo | ConvertTo-Json -Compress)

  $null = Invoke-Eval 'document.querySelector(''[data-tab="tab-clean"]'').click(); true'
  $cleanReady = Wait-Eval "document.querySelectorAll('#clean-categories-container .clean-row').length > 0" 120
  Add-Check 'packaged junk scan completes' ([bool]$cleanReady) ''
  if ($cleanReady) {
    $clean = Invoke-Eval @'
(() => {
  const rows = [...document.querySelectorAll('#clean-categories-container .clean-row')];
  const temp = rows.find((row) => {
    const input = row.querySelector('.clean-check');
    return input && input.getAttribute('data-id') === 'temp_files';
  });
  return {
    rowCount: rows.length,
    foundSize: document.getElementById('clean-found-size').textContent.trim(),
    tempDesc: temp ? temp.querySelector('.clean-row-desc').textContent.trim() : '',
    tempChecked: temp ? temp.querySelector('.clean-check').checked : false
  };
})()
'@
    Add-Check 'packaged temp category carries the 24-hour rule' ($clean.rowCount -ge 1 -and $clean.tempDesc -match '24 heures' -and $clean.tempChecked) ($clean | ConvertTo-Json -Compress)
    Add-Check 'packaged stale fixture is still on disk before any clean' (Test-Path $staleFixture) 'stale fixture missing'
  }

  $null = Invoke-Eval 'document.querySelector(''[data-tab="tab-settings"]'').click(); true'
  $null = Invoke-Eval "document.getElementById('btn-check-update').click(); true"
  $updaterNote = Wait-Eval "document.getElementById('update-notes').textContent.includes('Aucun flux de mise à jour')" 35
  Add-Check 'packaged missing update feed is reported as not configured' ([bool]$updaterNote) (Invoke-Eval "document.getElementById('update-notes').textContent.trim()")

  $null = Invoke-Eval 'document.querySelector(''[data-tab="tab-tools"]'').click(); true'
  Start-Sleep -Milliseconds 250
  $null = Invoke-Eval 'document.querySelector(''[data-subtab="tool-updater"]'').click(); true'
  Start-Sleep -Milliseconds 450

  $initial = Invoke-Eval @'
(() => ({
  updaterActive: document.getElementById('tool-updater').classList.contains('active'),
  appsVisible: !document.getElementById('updater-panel-apps').hidden,
  driversHidden: document.getElementById('updater-panel-drivers').hidden
}))()
'@
  Add-Check 'packaged Updates tab opens Applications first' ($initial.updaterActive -and $initial.appsVisible -and $initial.driversHidden) ($initial | ConvertTo-Json -Compress)

  $null = Invoke-Eval "document.getElementById('btn-updater-mode-drivers').click(); true"
  $scanReady = Wait-Eval "(() => { const s = document.getElementById('driver-summary'); return s && !s.hidden; })()" 120
  Add-Check 'packaged driver scan completes via IPC' ([bool]$scanReady) ''

  if ($scanReady) {
    $driver = Invoke-Eval @'
(() => {
  const cards = [...document.querySelectorAll('#driver-summary .driver-summary-card')];
  const rows = [...document.querySelectorAll('#driver-results-box tbody tr')];
  const badges = [...document.querySelectorAll('#driver-results-box .status-badge')];
  return {
    driversVisible: !document.getElementById('updater-panel-drivers').hidden,
    appsHidden: document.getElementById('updater-panel-apps').hidden,
    labels: cards.map((c) => c.querySelector('span').textContent.trim()),
    values: cards.map((c) => Number(c.querySelector('b').textContent.trim())),
    rowCount: rows.length,
    statuses: [...new Set(badges.map((b) => b.textContent.trim()))],
    adminVisible: !document.getElementById('driver-admin-note').hidden,
    countText: document.getElementById('driver-count').textContent.trim(),
    headers: [...document.querySelectorAll('#driver-results-box thead th')].map((th) => th.textContent.trim()),
    appsButton: document.getElementById('btn-updater-mode-apps').textContent.trim(),
    modeActive: document.getElementById('btn-updater-mode-drivers').classList.contains('active')
  };
})()
'@
    Add-Check 'packaged driver mode hides applications' ($driver.driversVisible -and $driver.appsHidden -and $driver.modeActive) ($driver | ConvertTo-Json -Compress)
    Add-Check 'packaged summary uses the four French counters' ($driver.labels.Count -eq 4 -and $driver.labels[0] -eq 'Périphériques analysés' -and $driver.labels[3] -eq 'Problèmes') ($driver.labels -join ' | ')
    Add-Check 'packaged summary counts match the rendered rows' ($driver.values[0] -gt 0 -and $driver.rowCount -eq $driver.values[0]) ($driver.values -join ',' + ' rows=' + $driver.rowCount)
    Add-Check 'packaged driver table headers are localized' (($driver.headers -join '|') -eq 'Périphérique|Classe|Version|Date|Éditeur|État') ($driver.headers -join ' | ')
    Add-Check 'packaged device counter is displayed' ($driver.countText -match 'sur' -and $driver.countText.Contains([string]$driver.values[0])) $driver.countText

    if ($driver.adminVisible) {
      Add-Check 'packaged restore point explains the admin requirement' ($driver.adminVisible) 'admin note hidden'
      $null = Invoke-Eval "document.getElementById('btn-driver-restore').click(); true"
      Start-Sleep -Milliseconds 500
      $toast = Invoke-Eval "document.getElementById('toast-bar').textContent.trim()"
      Add-Check 'packaged restore point is blocked without elevation' ($toast -match 'administrateur') $toast
    }

    $filter = Invoke-Eval @'
(() => {
  const input = document.getElementById('driver-filter');
  const allRows = [...document.querySelectorAll('#driver-results-box tbody tr')];
  const cells = allRows[0] ? [...allRows[0].querySelectorAll('td')] : [];
  const needle = (cells[0]?.textContent || '').trim().slice(0, 12).toLowerCase();
  input.value = needle;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const rows = [...document.querySelectorAll('#driver-results-box tbody tr')];
  return {
    needle,
    count: rows.length,
    allMatch: rows.every((row) => row.innerText.toLowerCase().includes(needle)),
    countText: document.getElementById('driver-count').textContent.trim()
  };
})()
'@
    Add-Check 'packaged filter matches a displayed device label' ($filter.needle -and $filter.count -ge 1 -and $filter.count -le $driver.values[0] -and $filter.allMatch) ($filter | ConvertTo-Json -Compress)
    Add-Check 'packaged filter updates the counter' ($filter.countText -match 'sur') $filter.countText

    $restored = Invoke-Eval @'
(() => {
  const input = document.getElementById('driver-filter');
  input.value = '';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return document.querySelectorAll('#driver-results-box tbody tr').length;
})()
'@
    Add-Check 'packaged clearing the filter restores every row' ($restored -eq $driver.values[0]) ($restored.ToString() + ' vs ' + $driver.values[0])

    Start-Sleep -Seconds 6

    $darkBytes = Capture '01-packaged-drivers-fr-dark.png'
    Add-Check 'packaged dark screenshot was captured' ($darkBytes -gt 10000) $darkBytes

    $null = Invoke-Eval "document.getElementById('btn-theme-toggle').click(); true"
    Start-Sleep -Milliseconds 500
    $light = Invoke-Eval "document.body.classList.contains('theme-light')"
    Add-Check 'packaged light theme toggle works' ($light -eq $true) $light
    $lightBytes = Capture '02-packaged-drivers-fr-light.png'
    Add-Check 'packaged light screenshot was captured' ($lightBytes -gt 10000) $lightBytes
    $null = Invoke-Eval "document.getElementById('btn-theme-toggle').click(); true"
    Start-Sleep -Milliseconds 350

    $null = Invoke-Eval "document.getElementById('btn-updater-mode-apps').click(); true"
    Start-Sleep -Milliseconds 300
    $apps = Invoke-Eval @'
(() => ({
  appsVisible: !document.getElementById('updater-panel-apps').hidden,
  driversHidden: document.getElementById('updater-panel-drivers').hidden,
  scanButton: document.getElementById('btn-scan-updates').textContent.trim(),
  results: document.getElementById('updater-results-box').textContent.trim()
}))()
'@
    Add-Check 'packaged Applications mode stays intact' ($apps.appsVisible -and $apps.driversHidden -and $apps.scanButton -eq "Vérifier l'état des applications") ($apps | ConvertTo-Json -Compress)
    $appsBytes = Capture '03-packaged-apps-fr-dark.png'
    Add-Check 'packaged applications screenshot was captured' ($appsBytes -gt 10000) $appsBytes
  }

  $ws.Dispose()
}

Start-Sleep -Seconds 1
$regAfter = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'NovaPulsePC' -ErrorAction SilentlyContinue).NovaPulsePC
$realAfter = if (Test-Path $realConfig) { (Get-Item $realConfig).LastWriteTimeUtc.ToString('o') } else { 'missing' }

if ($proc -and -not $proc.HasExited) {
  cmd /c "taskkill /PID $($proc.Id) /T /F > nul 2>&1"
}
Start-Sleep -Seconds 2

Add-Check 'startup registry entry is unchanged' ($regBefore -eq $regAfter) ("before=$regBefore after=$regAfter")
Add-Check 'real user configuration is unchanged' ($realBefore -eq $realAfter) ("before=$realBefore after=$realAfter")
Add-Check 'no renderer exceptions were observed' ($exceptions.Count -eq 0) ($exceptions -join ' | ')

$passed = @($checks | Where-Object { $_.ok }).Count
$failed = @($checks | Where-Object { -not $_.ok }).Count

$report = [pscustomobject]@{
  startedAt = (Get-Date).ToUniversalTime().ToString('o')
  exe = $exe
  installer = (Get-Item (Join-Path $root 'dist\NovaPulse PC Setup 1.0.0.exe') | Select-Object Name, Length, LastWriteTime)
  window = if ($info) { $info.viewport } else { $null }
  registry = [pscustomobject]@{ before = $regBefore; after = $regAfter }
  realConfig = [pscustomobject]@{ before = $realBefore; after = $realAfter }
  checks = $checks
  exceptions = $exceptions
  summary = [pscustomobject]@{ total = $checks.Count; passed = $passed; failed = $failed }
} | ConvertTo-Json -Depth 8

[IO.File]::WriteAllText($reportPath, $report, (New-Object Text.UTF8Encoding($false)))
Write-Output "summary=$passed/$($checks.Count) failed=$failed"
Write-Output "report=$reportPath"
if ($failed -gt 0) { exit 1 }

