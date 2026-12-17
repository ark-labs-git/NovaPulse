/**
 * Cheap one-shot Windows health probe.
 *
 * Everything the advisor needs to give concrete "remove this / enable that"
 * advice is gathered in a single PowerShell round-trip, and every field is
 * individually guarded so one unavailable check never discards the others.
 * Results are cached briefly because the home screen asks for advice often.
 */
const { execFile } = require('child_process');
const { isElevated } = require('./utils');

const CACHE_TTL = 5 * 60 * 1000;
let cache = null;
let cacheTime = 0;
let inflightProbe = null;

const HIGH_PERF_GUID = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const BALANCED_GUID = '381b4222-f694-41f0-9685-ff5bb260df2e';
const POWER_SAVER_GUID = 'a1841308-3541-4fab-bc81-f71556f20b4a';

const SYS_DRIVE = process.env.SystemDrive || process.env.systemdrive || 'C:';
const SYS_ROOT = SYS_DRIVE + '\\';

const PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$sysDrive = $env:SystemDrive
$o = [ordered]@{}

function Get-DirBytes([string]$p) {
  if (-not $p) { return -1 }
  if (-not (Test-Path -LiteralPath $p)) { return 0 }
  try {
    $s = (Get-ChildItem -LiteralPath $p -Recurse -Force -File -ErrorAction SilentlyContinue |
          Measure-Object -Property Length -Sum).Sum
    if ($s) { return [int64]$s }
    return 0
  } catch { return -1 }
}

# Direct .NET registry access: Get-ItemProperty goes through the PowerShell
# provider, which was measured at several seconds per call on some machines.
function Get-RegValue([string]$hive, [string]$path, [string]$name) {
  try {
    $root = if ($hive -eq 'LM') { [Microsoft.Win32.Registry]::LocalMachine } else { [Microsoft.Win32.Registry]::CurrentUser }
    $k = $root.OpenSubKey($path)
    if (-not $k) { return $null }
    $v = $k.GetValue($name, $null)
    $k.Close()
    return $v
  } catch { return $null }
}

function Get-RegValueCount([string]$hive, [string]$path) {
  try {
    $root = if ($hive -eq 'LM') { [Microsoft.Win32.Registry]::LocalMachine } else { [Microsoft.Win32.Registry]::CurrentUser }
    $k = $root.OpenSubKey($path)
    if (-not $k) { return 0 }
    $n = @($k.GetValueNames()).Count
    $k.Close()
    return $n
  } catch { return 0 }
}

# --- Windows Update / delivery caches -------------------------------
$o.winUpdateCacheBytes = Get-DirBytes "$sysDrive\\Windows\\SoftwareDistribution\\Download"
$o.deliveryOptBytes     = Get-DirBytes "$sysDrive\\Windows\\SoftwareDistribution\\DeliveryOptimization"
$o.logsBytes            = Get-DirBytes "$sysDrive\\Windows\\Logs"
$o.cbsBytes             = Get-DirBytes "$sysDrive\\Windows\\Logs\\CBS"
$o.dumpBytes            = Get-DirBytes "$sysDrive\\Windows\\Minidump"
$o.tempBytes            = Get-DirBytes "$sysDrive\\Windows\\Temp"

# --- hiberfil.sys --------------------------------------------------
try {
  $hib = Get-Item -LiteralPath "$sysDrive\\hiberfil.sys" -Force -ErrorAction SilentlyContinue
  $o.hibernationBytes = if ($hib) { [int64]$hib.Length } else { 0 }
  $o.hibernationEnabled = [bool]$hib
} catch { $o.hibernationBytes = 0; $o.hibernationEnabled = $false }

# --- Recycle Bin size ----------------------------------------------
try {
  $rb = (New-Object -ComObject Shell.Application).NameSpace(0xA)
  $sum = 0
  foreach ($i in $rb.Items()) { $sum += [int64]$i.Size }
  $o.recycleBinBytes = $sum
} catch { $o.recycleBinBytes = -1 }

# --- Active power plan ---------------------------------------------
try {
  $line = (powercfg /getactivescheme | Out-String).Trim()
  if ($line -match [regex]::Escape('${HIGH_PERF_GUID}')) { $o.powerPlan = 'high' }
  elseif ($line -match [regex]::Escape('${POWER_SAVER_GUID}')) { $o.powerPlan = 'saver' }
  elseif ($line -match [regex]::Escape('${BALANCED_GUID}')) { $o.powerPlan = 'balanced' }
  else { $o.powerPlan = 'other' }
} catch { $o.powerPlan = 'unknown' }

# --- TRIM (SSD) ------------------------------------------------------
try {
  $t = (fsutil behavior query DisableDeleteNotify | Out-String)
  $o.trimEnabled = [bool]($t -match 'DisableDeleteNotify = 0')
  $o.trimKnown = $true
} catch { $o.trimKnown = $false; $o.trimEnabled = $null }

# --- Microsoft Defender ---------------------------------------------
try {
  $mp = Get-MpComputerStatus -ErrorAction SilentlyContinue
  if ($mp) {
    $o.defenderPresent = $true
    $o.defenderRealtime = [bool]$mp.RealTimeProtectionEnabled
    $o.defenderAntispyware = [bool]$mp.AntispywareEnabled
    $o.defenderAntivirus = [bool]$mp.AntivirusEnabled
    if ($mp.AntivirusSignatureLastUpdated) {
      $o.defenderSigAgeDays = [int]((Get-Date) - $mp.AntivirusSignatureLastUpdated).TotalDays
    }
  } else { $o.defenderPresent = $false }
} catch { $o.defenderPresent = $null }

# --- UAC ------------------------------------------------------------
try {
  $lua = Get-RegValue 'LM' 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' 'EnableLUA'
  $o.uacEnabled = ($null -ne $lua -and [int]$lua -eq 1)
} catch { $o.uacEnabled = $null }

# --- Page file -------------------------------------------------------
try {
  $mm = Get-CimInstance Win32_ComputerSystem -ErrorAction SilentlyContinue
  $o.pageFileAuto = [bool]$mm.AutomaticManagedPagefile
  $osInfo = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
  $o.commitLimitGB = if ($osInfo) { [math]::Round($osInfo.TotalVirtualMemorySize / 1MB, 1) } else { $null }
  $o.commitUsedGB = if ($osInfo) { [math]::Round(($osInfo.TotalVirtualMemorySize - $osInfo.FreeVirtualMemory) / 1MB, 1) } else { $null }
} catch { $o.pageFileAuto = $null }

# --- Shadow copies / restore points ---------------------------------
try {
  $ss = (vssadmin list shadowstorage /for=$sysDrive | Out-String)
  $m = [regex]::Match($ss, '([0-9]+(?:[.,][0-9]+)?)\\s*(MB|GB)')
  if ($m.Success) {
    $v = [double]($m.Groups[1].Value -replace ',', '.')
    if ($m.Groups[2].Value -eq 'GB') { $v = $v * 1024 }
    $o.shadowStorageMB = [int64]$v
  }
  $rp = (Get-ComputerRestorePoint -ErrorAction SilentlyContinue | Measure-Object).Count
  $o.restorePoints = $rp
} catch { $o.restorePoints = $null }

# --- Pending reboot --------------------------------------------------
try {
  $pending = $false
  foreach ($p in @(
    'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired',
    'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending')) {
    $k = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey($p)
    if ($k) { $pending = $true; $k.Close() }
  }
  $o.pendingReboot = $pending
} catch { $o.pendingReboot = $null }

# --- Startup item count ----------------------------------------------
try {
  $n1 = Get-RegValueCount 'CU' 'Software\\Microsoft\\Windows\\CurrentVersion\\Run'
  $n2 = Get-RegValueCount 'LM' 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run'
  $n3 = Get-RegValueCount 'LM' 'SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'
  $o.startupCount = $n1 + $n2 + $n3
} catch { $o.startupCount = $null }

# --- Uptime ----------------------------------------------------------
try {
  $osb = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue
  if ($osb -and $osb.LastBootUpTime) {
    $o.uptimeDays = [int][math]::Floor(((Get-Date) - $osb.LastBootUpTime).TotalDays)
  }
} catch { $o.uptimeDays = $null }

# --- Windows Firewall ------------------------------------------------
try {
  $fw = @(Get-NetFirewallProfile -ErrorAction Stop)
  if ($fw.Count -gt 0) {
    $off = @($fw | Where-Object { -not $_.Enabled }).Count
    $o.firewallProfilesOff = $off
    $o.firewallEnabled = ($off -eq 0)
  }
} catch { $o.firewallEnabled = $null }

# --- Secure Boot (UEFI only) -----------------------------------------
try {
  $sb = Confirm-SecureBootUEFI -ErrorAction Stop
  $o.secureBootSupported = $true
  $o.secureBootEnabled = [bool]$sb
} catch { $o.secureBootSupported = $false; $o.secureBootEnabled = $null }

# --- Windows activation ----------------------------------------------
try {
  $lic = Get-CimInstance SoftwareLicensingProduct -Filter "PartialProductKey IS NOT NULL AND Name LIKE 'Windows%'" -ErrorAction Stop | Select-Object -First 1
  if ($lic) { $o.windowsActivated = ($lic.LicenseStatus -eq 1) }
} catch { $o.windowsActivated = $null }

# --- Storage Sense ---------------------------------------------------
try {
  $sp = Get-RegValue 'CU' 'Software\\Microsoft\\Windows\\CurrentVersion\\StorageSense\\Parameters\\StoragePolicy' '01'
  $o.storageSenseEnabled = if ($null -eq $sp) { $null } else { ([int]$sp -eq 1) }
} catch { $o.storageSenseEnabled = $null }

# --- Advertising ID --------------------------------------------------
try {
  $ai = Get-RegValue 'CU' 'Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo' 'Enabled'
  $o.adTrackingEnabled = if ($null -eq $ai) { $null } else { ([int]$ai -eq 1) }
} catch { $o.adTrackingEnabled = $null }

# --- Visual effects --------------------------------------------------
try {
  $vf = Get-RegValue 'CU' 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects' 'VisualFXSetting'
  $o.visualFxSetting = if ($null -eq $vf) { $null } else { [int]$vf }
} catch { $o.visualFxSetting = $null }

# --- SysMain (Superfetch) --------------------------------------------
try {
  $svc = Get-Service -Name SysMain -ErrorAction Stop
  $o.sysMainState = if ($svc.Status -eq 'Running') { 'running' } else { 'stopped' }
  $o.sysMainStartType = ([string]$svc.StartType).ToLower()
} catch { $o.sysMainState = $null }

# --- User temp, Windows.old, WER, Downloads --------------------------
$o.tempUserBytes    = Get-DirBytes "$env:LOCALAPPDATA\\Temp"
$o.windowsOldBytes  = Get-DirBytes "$sysDrive\\Windows.old"
$o.werUserBytes     = Get-DirBytes "$env:LOCALAPPDATA\\Microsoft\\Windows\\WER"
$o.werMachineBytes  = Get-DirBytes "$env:ProgramData\\Microsoft\\Windows\\WER"
$o.downloadsBytes   = Get-DirBytes "$env:USERPROFILE\\Downloads"

# --- Battery health --------------------------------------------------
try {
  $bd = Get-CimInstance -Namespace root\\WMI -ClassName BatteryStaticData -ErrorAction SilentlyContinue | Select-Object -First 1
  $bf = Get-CimInstance -Namespace root\\WMI -ClassName BatteryFullChargedCapacity -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($bd -and $bf -and $bd.DesignedCapacity -gt 0) {
    $pct = [math]::Round(($bf.FullChargedCapacity / $bd.DesignedCapacity) * 100)
    $o.batteryPresent = $true
    $o.batteryHealthPct = [int][math]::Min(200, [math]::Max(0, $pct))
  } else { $o.batteryPresent = $false }
} catch { $o.batteryPresent = $null }

# --- System errors in the last 7 days --------------------------------
try {
  $since = (Get-Date).AddDays(-7)
  $ev = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; Level = 1, 2; StartTime = $since } -MaxEvents 500 -ErrorAction SilentlyContinue)
  $o.eventErrors7d = $ev.Count
} catch { $o.eventErrors7d = $null }

# --- Devices reporting a problem -------------------------------------
try {
  $bad = @(Get-CimInstance Win32_PnPEntity -Filter "ConfigManagerErrorCode <> 0" -ErrorAction SilentlyContinue)
  $o.deviceProblems = $bad.Count
} catch { $o.deviceProblems = $null }

$o | ConvertTo-Json -Compress -Depth 3
`;

function runProbe() {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT],
      { timeout: 90000, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout) => {
        const raw = (stdout || '').trim();
        if (!raw) {
          resolve({ available: false, error: err ? err.message : 'empty output' });
          return;
        }
        try {
          const parsed = JSON.parse(raw);
          resolve({ available: true, ...parsed });
        } catch (e) {
          resolve({ available: false, error: e.message });
        }
      }
    );
  });
}

/**
 * Runs at most one PowerShell probe at a time. Concurrent advice requests share
 * the same promise instead of each spawning their own multi-second round-trip.
 */
function probeOnce() {
  if (!inflightProbe) {
    inflightProbe = runProbe().finally(() => { inflightProbe = null; });
  }
  return inflightProbe;
}

/**
 * Returns cached health signals. A stale cache is served immediately and
 * refreshed in the background, so opening a screen never waits on PowerShell
 * after the first probe; `forceRefresh` awaits a genuinely fresh result (the
 * explicit refresh button).
 */
async function getSystemHealth(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cache) {
    if (now - cacheTime >= CACHE_TTL) {
      probeOnce()
        .then((result) => { cache = result; cacheTime = Date.now(); })
        .catch(() => {});
    }
    return cache;
  }
  const result = await probeOnce();
  cache = result;
  cacheTime = Date.now();
  return cache;
}

/**
 * Applies the known effect of a successful fix to the cached probe, so the
 * recommendation list updates at once instead of showing the fixed issue again
 * from stale data.
 */
function patchCache(action) {
  if (!cache || !cache.available) return;
  switch (action) {
    case 'enable-restore-points': cache.restorePoints = Math.max(1, cache.restorePoints || 0); break;
    case 'enable-trim': cache.trimEnabled = true; cache.trimKnown = true; break;
    case 'enable-pagefile-auto': cache.pageFileAuto = true; break;
    case 'set-power-balanced': cache.powerPlan = 'balanced'; break;
    case 'disable-hibernation': cache.hibernationBytes = 0; cache.hibernationEnabled = false; break;
    case 'enable-sysmain': cache.sysMainState = 'running'; cache.sysMainStartType = 'automatic'; break;
    case 'enable-firewall': cache.firewallEnabled = true; cache.firewallProfilesOff = 0; break;
    case 'update-defender-signatures': cache.defenderSigAgeDays = 0; break;
    case 'disable-ad-tracking': cache.adTrackingEnabled = false; break;
    case 'enable-storage-sense': cache.storageSenseEnabled = true; break;
    case 'set-visual-performance': cache.visualFxSetting = 2; break;
    default: break;
  }
}

// ==========================================
// ACTIONS CORRECTIVES
// ==========================================

function execLine(bin, args, timeoutMs = 25000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs, windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
      resolve({
        success: !err,
        error: err ? (String(stderr || '').trim() || err.message) : null,
        stdout: (stdout || '').trim()
      });
    });
  });
}

// Actions that really change the machine require an elevated token. HKCU-only
// preferences do not, so a standard account can still apply them.
const ADMIN_ACTIONS = new Set([
  'enable-restore-points',
  'enable-trim',
  'enable-pagefile-auto',
  'set-power-balanced',
  'disable-hibernation',
  'enable-sysmain',
  'enable-firewall',
  'update-defender-signatures'
]);

const USER_ACTIONS = new Set([
  'disable-ad-tracking',
  'enable-storage-sense',
  'set-visual-performance'
]);

function isHealthAction(action) {
  return ADMIN_ACTIONS.has(action) || USER_ACTIONS.has(action);
}

/** True when applying `action` needs administrator rights. */
function isAdminAction(action) {
  return ADMIN_ACTIONS.has(action);
}

/**
 * Applies one concrete fix suggested by the advisor. These change system
 * settings, so each one reports success or a clear reason for failing instead of
 * throwing, and the caller is expected to re-probe afterwards.
 */
async function runHealthAction(action) {
  if (!action || typeof action !== 'string' || !isHealthAction(action)) {
    return { success: false, error: 'unsupported action: ' + action };
  }

  // Elevation is only required for actions that touch HKLM, services or system
  // files; HKCU preferences are applied with the current user token.
  if (ADMIN_ACTIONS.has(action) && !(await isElevated())) {
    return { success: false, needsAdmin: true, error: 'administrator privileges required' };
  }

  switch (action) {
    // System Restore is disabled by a Group Policy key as well as by the service
    // state, so both are cleared.
    case 'enable-restore-points': {
      const ps =
        'Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System" ' +
        '-Name "DisableSR" -Value 0 -ErrorAction SilentlyContinue; ' +
        'Set-ItemProperty -Path "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\SystemRestore" ' +
        '-Name "DisableSR" -Value 0 -ErrorAction SilentlyContinue; ' +
        'Enable-ComputerRestore -Drive "' + SYS_ROOT + '" -ErrorAction SilentlyContinue; ' +
        'Set-Service VSS -StartupType Automatic -ErrorAction SilentlyContinue; ' +
        'Start-Service VSS -ErrorAction SilentlyContinue; ' +
        'Checkpoint-Computer -Description "NovaPulse" -RestorePointType "MODIFY_SETTINGS" -ErrorAction SilentlyContinue; ' +
        'Write-Output "done"';
      const res = await runPowerShellOne(ps);
      if (res.success) {
        patchCache(action);
        return { success: true, message: 'restore-points' };
      }
      return { success: false, error: res.error };
    }

    case 'enable-trim': {
      const res = await execLine('fsutil.exe', ['behavior', 'set', 'DisableDeleteNotify', '0']);
      if (res.success) {
        patchCache(action);
        return { success: true, message: 'trim' };
      }
      return { success: false, error: res.error };
    }

    case 'enable-pagefile-auto': {
      const ps =
        '$cs = Get-CimInstance Win32_ComputerSystem -ErrorAction Stop; ' +
        'if (-not $cs.AutomaticManagedPagefile) { ' +
        '  Set-CimInstance -InputObject $cs -Property @{ AutomaticManagedPagefile = $true } | Out-Null; ' +
        '}; Write-Output "done"';
      const res = await runPowerShellOne(ps);
      if (res.success) {
        patchCache(action);
        return { success: true, message: 'pagefile-auto' };
      }
      return { success: false, error: res.error };
    }

    case 'set-power-balanced': {
      const res = await execLine('powercfg.exe', ['/setactive', BALANCED_GUID]);
      if (res.success) {
        patchCache(action);
        return { success: true, message: 'power-balanced' };
      }
      return { success: false, error: res.error };
    }

    case 'disable-hibernation': {
      const res = await execLine('powercfg.exe', ['/hibernate', 'off']);
      if (res.success) {
        patchCache(action);
        return { success: true, message: 'hibernation-off' };
      }
      return { success: false, error: res.error };
    }

    // --- Per-user privacy / comfort preferences (no elevation) ---------
    case 'disable-ad-tracking': {
      const res = await execLine('reg.exe', [
        'add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo',
        '/v', 'Enabled', '/t', 'REG_DWORD', '/d', '0', '/f'
      ]);
      if (res.success) {
        patchCache(action);
        return { success: true, message: 'ad-tracking-off' };
      }
      return { success: false, error: res.error };
    }

    case 'enable-storage-sense': {
      const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\StorageSense\\Parameters\\StoragePolicy';
      const on = await execLine('reg.exe', ['add', key, '/v', '01', '/t', 'REG_DWORD', '/d', '1', '/f']);
      const temp = await execLine('reg.exe', ['add', key, '/v', '04', '/t', 'REG_DWORD', '/d', '1', '/f']);
      if (on.success && temp.success) {
        patchCache(action);
        return { success: true, message: 'storage-sense-on' };
      }
      return { success: false, error: on.error || temp.error };
    }

    case 'set-visual-performance': {
      const res = await execLine('reg.exe', [
        'add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\VisualEffects',
        '/v', 'VisualFXSetting', '/t', 'REG_DWORD', '/d', '2', '/f'
      ]);
      if (res.success) {
        patchCache(action);
        return { success: true, message: 'visual-performance' };
      }
      return { success: false, error: res.error };
    }

    // --- Machine-wide settings (elevation checked above) ---------------
    case 'enable-sysmain': {
      const ps =
        'Set-Service -Name SysMain -StartupType Automatic -ErrorAction Stop; ' +
        'Start-Service SysMain -ErrorAction Stop; Write-Output "done"';
      const res = await runPowerShellOne(ps);
      if (res.success) {
        patchCache(action);
        return { success: true, message: 'sysmain-on' };
      }
      return { success: false, error: res.error };
    }

    case 'enable-firewall': {
      const res = await execLine('netsh.exe', ['advfirewall', 'set', 'allprofiles', 'state', 'on']);
      if (res.success) {
        patchCache(action);
        return { success: true, message: 'firewall-on' };
      }
      return { success: false, error: res.error };
    }

    case 'update-defender-signatures': {
      const res = await runPowerShellOne('Update-MpSignature -ErrorAction Stop; Write-Output "done"');
      if (res.success) {
        patchCache(action);
        return { success: true, message: 'defender-signatures' };
      }
      return { success: false, error: res.error };
    }

    default:
      return { success: false, error: 'unsupported action: ' + action };
  }
}

function runPowerShellOne(script) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: 60000, windowsHide: true, encoding: 'utf8' },
      (err, stdout, stderr) => {
        resolve({
          success: !err,
          error: err ? (String(stderr || '').trim() || err.message) : null,
          stdout: (stdout || '').trim()
        });
      }
    );
  });
}

module.exports = {
  getSystemHealth,
  runHealthAction,
  isHealthAction,
  isAdminAction,
  HIGH_PERF_GUID,
  BALANCED_GUID,
  POWER_SAVER_GUID
};