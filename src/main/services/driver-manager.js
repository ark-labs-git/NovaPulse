/**
 * Driver & device assistant.
 *
 * The inventory is read-only and built from Windows' own CIM classes. Nothing
 * is downloaded or installed: Windows Update and the manufacturer remain the
 * official sources. A restore point can be created through Windows' native
 * Checkpoint-Computer, but only from an elevated window.
 */
const { execFile, spawn } = require('child_process');
const { isElevated } = require('./utils');

const OLD_DRIVER_DAYS = 365 * 3;
const DRIVER_DATE_MIN_YEAR = 2000;
const RESTORE_DESCRIPTION = 'NovaPulse - avant mise a jour des pilotes';

const DRIVER_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$driverMap = @{}
foreach ($d in (Get-CimInstance -ClassName Win32_PnPSignedDriver -ErrorAction SilentlyContinue)) {
  if ($d.DeviceID) { $driverMap[[string]$d.DeviceID] = $d }
}
$out = @()
foreach ($e in (Get-CimInstance -ClassName Win32_PnPEntity -ErrorAction SilentlyContinue)) {
  if (-not $e.DeviceID) { continue }
  $d = $driverMap[[string]$e.DeviceID]
  $code = 0
  if ($null -ne $e.ConfigManagerErrorCode) { $code = [int]$e.ConfigManagerErrorCode }
  if ((-not $d) -and ($code -eq 0)) { continue }
  $name = [string]$e.Name
  if ((-not $name) -and $d) { $name = [string]$d.DeviceName }
  $class = [string]$e.PNPClass
  if ((-not $class) -and $d) { $class = [string]$d.DeviceClass }
  $publisher = ''
  if ($d) { $publisher = [string]$d.Manufacturer }
  if (-not $publisher) { $publisher = [string]$e.Manufacturer }
  $date = ''
  if ($d -and $d.DriverDate) {
    try { $date = ([datetime]$d.DriverDate).ToString('yyyy-MM-dd') } catch { $date = '' }
  }
  $signed = $null
  $hasDriver = $false
  if ($d -and ($d.DriverVersion -or $d.InfName)) {
    $hasDriver = $true
    if ($null -ne $d.IsSigned) { $signed = [bool]$d.IsSigned }
  }
  if ((-not $hasDriver) -and ($code -eq 0)) { continue }
  $out += [pscustomobject]@{
    deviceId = [string]$e.DeviceID
    name = $name
    deviceClass = $class
    manufacturer = $publisher
    version = $(if ($hasDriver) { [string]$d.DriverVersion } else { '' })
    date = $date
    signed = $signed
    hasDriver = $hasDriver
    infName = $(if ($hasDriver) { [string]$d.InfName } else { '' })
    errorCode = $code
    status = [string]$e.Status
  }
}
if ($out.Count -gt 0) { $out | ConvertTo-Json -Compress -Depth 4 }
`;

function unsupported() {
  return { success: false, error: 'unsupported_platform' };
}

function runPowerShell(script, timeout = 60000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 12 * 1024 * 1024 },
      (err, stdout, stderr) => {
        resolve({
          success: !err,
          stdout: String(stdout || '').trim(),
          stderr: String(stderr || '').trim(),
          error: err ? (String(stderr || '').trim() || err.message) : null
        });
      }
    );
  });
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function isoFromParts(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return '';
  // Windows uses 1601-01-01 for "date unknown" on old driver entries.
  if (year < DRIVER_DATE_MIN_YEAR || year > 3000) return '';
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return '';
  }
  return year + '-' + pad2(month) + '-' + pad2(day);
}

/**
 * Accepts the shapes Windows can return: yyyy-MM-dd (our PowerShell output),
 * ISO timestamps, /Date(ms)/ and culture-dependent strings.
 */
function normalizeDriverDate(value) {
  if (value == null || value === '') return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return isoFromParts(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }

  const text = String(value).trim();
  if (!text) return '';

  const jsonDate = text.match(/^\/Date\((-?\d+)(?:[+-]\d+)?\)\/$/);
  if (jsonDate) {
    const parsed = new Date(Number(jsonDate[1]));
    if (Number.isNaN(parsed.getTime())) return '';
    return isoFromParts(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, parsed.getUTCDate());
  }

  let parts = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!parts) parts = text.match(/^(\d{4})(\d{2})(\d{2})/);
  if (parts) {
    return isoFromParts(Number(parts[1]), Number(parts[2]), Number(parts[3]));
  }

  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return '';
  return isoFromParts(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, parsed.getUTCDate());
}

function driverAgeDays(dateIso, now = new Date()) {
  const parts = String(dateIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!parts) return null;
  const year = Number(parts[1]);
  if (year < DRIVER_DATE_MIN_YEAR) return null;
  const time = Date.UTC(year, Number(parts[2]) - 1, Number(parts[3]));
  if (!Number.isFinite(time) || Number.isNaN(now.getTime())) return null;
  return Math.max(0, Math.floor((now.getTime() - time) / 86400000));
}

function isDriverOld(dateIso, now = new Date()) {
  const days = driverAgeDays(dateIso, now);
  return days !== null && days > OLD_DRIVER_DAYS;
}

function normalizeSigned(value) {
  if (value === true) return true;
  if (value === false) return false;
  return null;
}

function normalizeErrorCode(value) {
  const code = Number(value);
  if (!Number.isFinite(code) || code <= 0) return 0;
  return Math.floor(code);
}

/**
 * Windows inbox drivers routinely carry the generic 2006-06-21 date. Windows
 * Update maintains them, so their age says nothing about the machine; flagging
 * them would drown the real third-party candidates.
 */
function isInboxDriverPublisher(manufacturer) {
  const name = String(manufacturer || '').trim();
  if (!name) return true;
  return /^(microsoft|\(standard|standard |generic |usb attached scsi|usb$)/i.test(name);
}

function buildDriverEntry(raw, now = new Date()) {
  const source = raw || {};
  const date = normalizeDriverDate(source.date || source.driverDate);
  const signed = normalizeSigned(source.signed);
  const errorCode = normalizeErrorCode(source.errorCode);
  const hasDriver = source.hasDriver !== false;
  const ageDays = hasDriver ? driverAgeDays(date, now) : null;
  const old = hasDriver && !isInboxDriverPublisher(source.manufacturer) && isDriverOld(date, now);
  const entry = {
    deviceId: String(source.deviceId || '').trim(),
    name: String(source.name || source.deviceName || '').trim(),
    deviceClass: String(source.deviceClass || '').trim(),
    manufacturer: String(source.manufacturer || '').trim(),
    version: String(source.version || '').trim(),
    date,
    ageDays,
    signed,
    hasDriver,
    infName: String(source.infName || '').trim(),
    errorCode,
    status: ''
  };
  entry.status = errorCode > 0
    ? 'problem'
    : (!hasDriver ? 'ok' : (signed === false ? 'unsigned' : (old ? 'old' : 'ok')));
  return entry;
}

function parseDriverPayload(stdout) {
  const text = String(stdout || '').trim();
  if (!text) return [];
  const parsed = JSON.parse(text);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function normalizeDriverList(payload, now = new Date()) {
  const list = Array.isArray(payload) ? payload : (payload ? [payload] : []);
  return list
    .map((item) => buildDriverEntry(item, now))
    .filter((item) => item.name || item.deviceId);
}

function emptySummary() {
  return { total: 0, ok: 0, old: 0, unsigned: 0, problems: 0, attention: 0 };
}

function summarizeDrivers(drivers) {
  const summary = emptySummary();
  for (const driver of Array.isArray(drivers) ? drivers : []) {
    summary.total += 1;
    if (driver.status === 'problem') summary.problems += 1;
    else if (driver.status === 'unsigned') summary.unsigned += 1;
    else if (driver.status === 'old') summary.old += 1;
    else summary.ok += 1;
  }
  summary.attention = summary.old + summary.unsigned + summary.problems;
  return summary;
}

const STATUS_ORDER = { problem: 0, unsigned: 1, old: 2, ok: 3 };

function sortDrivers(drivers) {
  return (Array.isArray(drivers) ? drivers.slice() : []).sort((a, b) => {
    const byStatus = (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
    if (byStatus !== 0) return byStatus;
    return String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
  });
}

async function scanDrivers() {
  if (process.platform !== 'win32') {
    return { success: false, error: 'unsupported_platform', drivers: [], summary: emptySummary(), elevated: false };
  }

  const [result, elevated] = await Promise.all([
    runPowerShell(DRIVER_SCRIPT, 90000),
    isElevated().catch(() => false)
  ]);

  if (!result.success) {
    return {
      success: false,
      error: result.error || 'powershell_failed',
      drivers: [],
      summary: emptySummary(),
      elevated: Boolean(elevated)
    };
  }

  try {
    const now = new Date();
    const drivers = sortDrivers(normalizeDriverList(parseDriverPayload(result.stdout), now));
    return {
      success: true,
      error: null,
      drivers,
      summary: summarizeDrivers(drivers),
      scannedAt: now.toISOString(),
      elevated: Boolean(elevated)
    };
  } catch (err) {
    return {
      success: false,
      error: err.message,
      drivers: [],
      summary: emptySummary(),
      elevated: Boolean(elevated)
    };
  }
}

async function createRestorePoint() {
  if (process.platform !== 'win32') return unsupported();

  const elevated = await isElevated().catch(() => false);
  if (!elevated) {
    return { success: false, needsAdmin: true, error: 'administrator_required' };
  }

  const script = `
$ErrorActionPreference = 'Stop'
try {
  Checkpoint-Computer -Description '${RESTORE_DESCRIPTION}' -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop
  Write-Output 'NOVAPULSE_RESTORE_OK'
} catch {
  Write-Output ('NOVAPULSE_RESTORE_ERROR:' + $_.Exception.Message)
  exit 1
}
`;
  const result = await runPowerShell(script, 3 * 60 * 1000);
  if (result.success && result.stdout.includes('NOVAPULSE_RESTORE_OK')) {
    return { success: true };
  }

  const match = result.stdout.match(/NOVAPULSE_RESTORE_ERROR:([^\r\n]*)/);
  const message = (match ? match[1] : (result.error || '')).trim().slice(0, 400);
  const disabled = /(system protection|protection du syst|protection is disabled|désactiv|desactiv|0x80070422|0x8004230c|0x8004230f)/i.test(message);
  return {
    success: false,
    error: message || 'restore_point_failed',
    systemProtectionDisabled: disabled
  };
}

async function openWindowsUpdate() {
  if (process.platform !== 'win32') return unsupported();
  try {
    // Lazy so the pure helpers can be tested under Electron-as-Node.
    const { shell } = require('electron');
    if (!shell || typeof shell.openExternal !== 'function') {
      return { success: false, error: 'shell_unavailable' };
    }
    await shell.openExternal('ms-settings:windowsupdate');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

async function openDeviceManager() {
  if (process.platform !== 'win32') return unsupported();
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      const child = spawn('mmc.exe', ['devmgmt.msc'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      });
      child.once('error', (err) => done({ success: false, error: err.message }));
      child.once('spawn', () => {
        child.unref();
        done({ success: true });
      });
    } catch (err) {
      done({ success: false, error: err.message });
    }
  });
}

module.exports = {
  OLD_DRIVER_DAYS,
  normalizeDriverDate,
  driverAgeDays,
  isDriverOld,
  isInboxDriverPublisher,
  buildDriverEntry,
  parseDriverPayload,
  normalizeDriverList,
  summarizeDrivers,
  sortDrivers,
  scanDrivers,
  createRestorePoint,
  openWindowsUpdate,
  openDeviceManager
};
