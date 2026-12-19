const { execFile } = require('child_process');
const si = require('systeminformation');
const { mt } = require('../i18n');
const { ICON_PATH } = require('./desktop-integration');

/**
 * Background watchdog.
 *
 * Periodically samples the machine and raises a Windows notification when
 * something genuinely needs attention: a drive or memory filling up, a low
 * battery, high CPU temperature or a pending reboot.
 *
 * Two rules keep it from becoming the annoying utility everyone hates:
 *
 *  1. Do Not Disturb suppresses every notification until a timestamp, and is
 *     checked on each tick, so it works even if it is set while running.
 *  2. An alert fires once per condition per cooldown, so a drive that stays at
 *     95% does not produce a notification every few minutes forever.
 */

const DEFAULT_INTERVAL_MINUTES = 15;
const ALERT_COOLDOWN_MINUTES = 60;

// Thresholds
const DISK_WARN_PCT = 90;
const DISK_CRIT_PCT = 96;
const TEMP_WARN_C = 82;
const TEMP_CRIT_C = 92;
const TEMP_CRIT_PCT = 75;
const RAM_WARN_PCT = 90;
const RAM_CRIT_PCT = 96;
const BATTERY_WARN_PCT = 20;
const BATTERY_CRIT_PCT = 10;

let timer = null;
let firstTimer = null;
let intervalMs = DEFAULT_INTERVAL_MINUTES * 60 * 1000;
let dndUntil = 0;
let gameModeActive = false;

/** condition key -> last time it was notified, to enforce the cooldown. */
const lastAlertAt = new Map();

function runPs(script, timeout = 25000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout, windowsHide: true, encoding: 'utf8' },
      (err, stdout) => resolve(err ? '' : String(stdout || '').trim())
    );
  });
}

function isDndActive() {
  return gameModeActive || Date.now() < dndUntil;
}

function setGameModeActive(active) {
  gameModeActive = Boolean(active);
  return gameModeActive;
}

function setDndMinutes(minutes) {
  const mins = Number(minutes);
  if (!Number.isFinite(mins) || mins <= 0) {
    dndUntil = 0;
    return { dndUntil: 0, dndActive: false };
  }
  dndUntil = Date.now() + mins * 60 * 1000;
  return { dndUntil, dndActive: true };
}

function setDndUntil(timestamp) {
  const value = Number(timestamp);
  dndUntil = Number.isFinite(value) && value > 0 ? value : 0;
  return { dndUntil, dndActive: isDndActive() };
}

/** Fires a Windows notification unless DND is on and the cooldown has passed. */
function alert(key, title, body) {
  if (isDndActive()) return false;
  const now = Date.now();
  const last = lastAlertAt.get(key) || 0;
  if (now - last < ALERT_COOLDOWN_MINUTES * 60 * 1000) return false;
  lastAlertAt.set(key, now);

  try {
    const { Notification } = require('electron');
    if (Notification && Notification.isSupported()) {
      new Notification({ title, body, icon: ICON_PATH, silent: false }).show();
    }
  } catch {
    // Notifications are unavailable outside the Electron runtime.
  }
  return true;
}

/**
 * One sampling pass. Each check is independent so a failure never hides the
 * others, and each is cheap enough to run on a timer.
 */
async function runCheck() {
  const results = { disk: [], temp: null, pendingReboot: false, ramUsedPct: null, battery: null };

  // Memory and battery data are read through systeminformation so laptops and
  // desktops share the same checks; unsupported sensors simply stay disabled.
  const [memory, battery] = await Promise.all([
    si.mem().catch(() => null),
    si.battery().catch(() => null)
  ]);
  if (memory && Number(memory.total) > 0 && memory.used != null) {
    results.ramUsedPct = Math.round((Number(memory.used) / Number(memory.total)) * 100);
  }
  if (battery && battery.hasBattery && battery.percent != null && Number.isFinite(Number(battery.percent))) {
    results.battery = {
      percent: Math.round(Number(battery.percent)),
      isCharging: Boolean(battery.isCharging)
    };
  }

  // Free space on fixed drives.
  const diskPs =
    "$ErrorActionPreference = 'SilentlyContinue'\n" +
    "Get-CimInstance Win32_LogicalDisk -Filter \"DriveType=3\" | ForEach-Object {\n" +
    "  $free = [int64]$_.FreeSpace\n" +
    "  $total = [int64]$_.Size\n" +
    "  if ($total -gt 0) {\n" +
    "    [pscustomobject]@{ drive = $_.DeviceID; freePct = [math]::Round(($free / $total) * 100, 1) }\n" +
    "  }\n" +
    "} | ConvertTo-Json -Compress";

  const diskRaw = await runPs(diskPs);
  try {
    const parsed = JSON.parse(diskRaw || '[]');
    // Win32_LogicalDisk reports free space, while the thresholds are expressed
    // as percent used, so keep only the drives that are actually filling up.
    results.disk = (Array.isArray(parsed) ? parsed : parsed ? [parsed] : [])
      .map((d) => ({ drive: String(d.drive || ''), freePct: Number(d.freePct) || 0 }))
      .filter((d) => 100 - d.freePct >= DISK_WARN_PCT);
  } catch {
    results.disk = [];
  }

  // CPU temperature via the same WMI class the app already reads.
  const tempPs =
    "$ErrorActionPreference = 'SilentlyContinue'\n" +
    "$t = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature\n" +
    "if ($t) {\n" +
    "  $k = [math]::Round((($t[0].CurrentTemperature / 10) - 273.15), 1)\n" +
    "  $load = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average\n" +
    "  [pscustomobject]@{ temp = $k; load = [math]::Round($load, 0) } | ConvertTo-Json -Compress\n" +
    "}";

  const tempRaw = await runPs(tempPs);
  try {
    const parsed = JSON.parse(tempRaw || '{}');
    results.temp = {
      temp: Number(parsed.temp) || 0,
      load: Number(parsed.load) || 0
    };
  } catch {
    results.temp = null;
  }

  // Pending reboot.
  const rebootPs =
    "$ErrorActionPreference = 'SilentlyContinue'\n" +
    "if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending') { '1' }\n" +
    "elseif (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired') { '1' }";
  results.pendingReboot = (await runPs(rebootPs, 12000)) === '1';

  return results;
}

/** Turns one sample into notifications. Exported so the UI can force a check. */
async function checkAndNotify() {
  if (isDndActive()) return { dndActive: true, alerts: 0 };

  const s = await runCheck();
  let alerts = 0;

  for (const d of s.disk) {
    const usedPct = Math.round((100 - d.freePct) * 10) / 10;
    if (usedPct >= DISK_CRIT_PCT) {
      if (alert(
        `disk-crit-${d.drive}`,
        mt('watch_alert_disk_crit_title'),
        mt('watch_alert_disk_crit_body', { drive: d.drive, freePct: d.freePct })
      )) alerts++;
    } else if (usedPct >= DISK_WARN_PCT) {
      if (alert(
        `disk-warn-${d.drive}`,
        mt('watch_alert_disk_warn_title'),
        mt('watch_alert_disk_warn_body', { drive: d.drive, freePct: d.freePct })
      )) alerts++;
    }
  }

  if (s.temp && s.temp.temp >= TEMP_WARN_C) {
    const critical = s.temp.temp >= TEMP_CRIT_C && s.temp.load >= TEMP_CRIT_PCT;
    if (critical) {
      if (alert(
        'temp-crit',
        mt('watch_alert_temp_crit_title'),
        mt('watch_alert_temp_crit_body', { temp: s.temp.temp, load: s.temp.load })
      )) alerts++;
    } else if (alert(
      'temp-warn',
      mt('watch_alert_temp_warn_title'),
      mt('watch_alert_temp_warn_body', { temp: s.temp.temp })
    )) alerts++;
  }

  if (s.pendingReboot) {
    if (alert('reboot', mt('watch_alert_reboot_title'), mt('watch_alert_reboot_body'))) alerts++;
  }

  if (s.ramUsedPct !== null && s.ramUsedPct >= RAM_WARN_PCT) {
    const critical = s.ramUsedPct >= RAM_CRIT_PCT;
    const suffix = critical ? 'crit' : 'warn';
    if (alert(
      `ram-${suffix}`,
      mt(`watch_alert_ram_${suffix}_title`),
      mt(`watch_alert_ram_${suffix}_body`, { usedPct: s.ramUsedPct })
    )) alerts++;
  }

  if (s.battery && !s.battery.isCharging && s.battery.percent <= BATTERY_WARN_PCT) {
    const critical = s.battery.percent <= BATTERY_CRIT_PCT;
    const suffix = critical ? 'crit' : 'warn';
    if (alert(
      `battery-${suffix}`,
      mt(`watch_alert_battery_${suffix}_title`),
      mt(`watch_alert_battery_${suffix}_body`, { pct: s.battery.percent })
    )) alerts++;
  }

  return { dndActive: false, alerts };
}

function getWatchdogStatus() {
  return {
    running: !!timer,
    intervalMinutes: Math.round(intervalMs / 60000),
    dndUntil,
    dndActive: isDndActive(),
    gameModeActive,
    dndRemainingMinutes: isDndActive() ? Math.ceil((dndUntil - Date.now()) / 60000) : 0
  };
}

function startWatchdog(intervalMinutes) {
  const mins = Number(intervalMinutes);
  intervalMs = (Number.isFinite(mins) && mins >= 1 ? mins : DEFAULT_INTERVAL_MINUTES) * 60 * 1000;

  if (timer) clearInterval(timer);
  if (firstTimer) clearTimeout(firstTimer);
  // One early sample so a warning is not delayed by a full interval, then the
  // regular cadence.
  firstTimer = setTimeout(() => {
    firstTimer = null;
    checkAndNotify().catch((e) => console.error('[watchdog] check failed:', e.message));
  }, 10000);
  timer = setInterval(() => {
    checkAndNotify().catch((e) => console.error('[watchdog] check failed:', e.message));
  }, intervalMs);

  return getWatchdogStatus();
}

function stopWatchdog() {
  if (timer) clearInterval(timer);
  if (firstTimer) clearTimeout(firstTimer);
  timer = null;
  firstTimer = null;
  return getWatchdogStatus();
}

module.exports = {
  getWatchdogStatus,
  startWatchdog,
  stopWatchdog,
  setDndUntil,
  setDndMinutes,
  setGameModeActive,
  checkAndNotify,
  runCheck,
  isDndActive,
  DISK_WARN_PCT,
  DISK_CRIT_PCT,
  TEMP_WARN_C,
  RAM_WARN_PCT,
  RAM_CRIT_PCT,
  BATTERY_WARN_PCT,
  BATTERY_CRIT_PCT,
  DEFAULT_INTERVAL_MINUTES
};
