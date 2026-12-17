/**
 * Disk maintenance.
 *
 * Analysis is read-only and works without administrator rights. Optimisation
 * delegates to Windows' own `defrag.exe /O`, which runs TRIM on an SSD and
 * defragmentation on a hard drive: NovaPulse never reimplements either.
 */
const fs = require('fs').promises;
const { execFile } = require('child_process');
const { isElevated } = require('./utils');

function runExecutable(file, args, timeout = 30000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({
        success: !err,
        stdout: String(stdout || '').trim(),
        stderr: String(stderr || '').trim(),
        error: err ? (String(stderr || '').trim() || err.message) : null
      });
    });
  });
}

const VOLUMES_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$out = @()
foreach ($v in (Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3")) {
  $media = 'unknown'
  $bus = 'unknown'
  try {
    $letter = $v.DeviceID.Substring(0, 1)
    $part = Get-Partition -DriveLetter $letter -ErrorAction Stop | Select-Object -First 1
    if ($part) {
      $disk = Get-Disk -Number $part.DiskNumber -ErrorAction Stop
      if ($disk) {
        $media = [string]$disk.MediaType
        $bus = [string]$disk.BusType
      }
    }
  } catch {}
  $out += [pscustomobject]@{
    letter = $v.DeviceID
    label = $v.VolumeName
    fileSystem = $v.FileSystem
    size = [int64]$v.Size
    free = [int64]$v.FreeSpace
    mediaType = $media
    busType = $bus
  }
}
$out | ConvertTo-Json -Compress -Depth 3
`;

function normalizeMedia(mediaType, busType) {
  const media = String(mediaType || '').toLowerCase();
  const bus = String(busType || '').toLowerCase();
  if (media.includes('ssd') || media.includes('solid')) return 'ssd';
  if (media.includes('hdd') || media.includes('hard')) return 'hdd';
  // NVMe drives are always SSDs even when Windows reports an unspecified media.
  if (bus.includes('nvme')) return 'ssd';
  return 'unknown';
}

function normalizeVolume(raw) {
  const letter = String(raw && raw.letter || '').toUpperCase();
  if (!/^[A-Z]:$/.test(letter)) return null;
  const size = Number(raw.size) || 0;
  const free = Math.max(0, Math.min(size, Number(raw.free) || 0));
  if (size <= 0) return null;
  const media = normalizeMedia(raw.mediaType, raw.busType);
  return {
    letter,
    label: String(raw.label || ''),
    fileSystem: String(raw.fileSystem || ''),
    size,
    free,
    used: Math.max(0, size - free),
    freePct: Math.round((free / size) * 1000) / 10,
    usedPct: Math.round(((size - free) / size) * 1000) / 10,
    media,
    mediaType: String(raw.mediaType || ''),
    busType: String(raw.busType || '')
  };
}

async function volumesFromPowerShell() {
  const res = await runExecutable(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', VOLUMES_SCRIPT],
    45000
  );
  if (!res.success) return { success: false, error: res.error, volumes: [] };
  const raw = res.stdout;
  if (!raw) return { success: true, volumes: [] };
  try {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return { success: true, volumes: list.map(normalizeVolume).filter(Boolean) };
  } catch (err) {
    return { success: false, error: err.message, volumes: [] };
  }
}

async function volumesFromDf() {
  const res = await runExecutable('df', ['-kP'], 15000);
  if (!res.success) return { success: false, error: res.error, volumes: [] };
  const volumes = [];
  const lines = res.stdout.split(/\r?\n/).slice(1);
  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 6) continue;
    const [device, , sizeKb, , freeKb, mount] = parts;
    if (!mount.startsWith('/') || device.startsWith('tmpfs') || device.startsWith('devtmpfs')) continue;
    const size = Number(sizeKb) * 1024;
    const free = Number(freeKb) * 1024;
    if (!Number.isFinite(size) || size <= 0) continue;
    volumes.push({
      letter: mount,
      label: '',
      fileSystem: device,
      size,
      free,
      used: Math.max(0, size - free),
      freePct: Math.round((free / size) * 1000) / 10,
      usedPct: Math.round(((size - free) / size) * 1000) / 10,
      media: 'unknown',
      mediaType: '',
      busType: ''
    });
  }
  return { success: true, volumes };
}

async function getDiskVolumes() {
  if (process.platform === 'win32') return volumesFromPowerShell();
  return volumesFromDf();
}

async function queryTrimStatus() {
  if (process.platform !== 'win32') {
    return { known: false, enabled: null, raw: '' };
  }
  const res = await runExecutable('fsutil.exe', ['behavior', 'query', 'DisableDeleteNotify'], 12000);
  const raw = res.stdout;
  if (!res.success || !/DisableDeleteNotify/i.test(raw)) {
    return { known: false, enabled: null, raw, error: res.error };
  }
  const values = [...raw.matchAll(/DisableDeleteNotify\s*=\s*([01])/gi)].map((m) => m[1]);
  const enabled = values.length ? values.every((v) => v === '0') : null;
  return { known: enabled !== null, enabled, raw };
}

async function getDiskFreeSpace(driveLetter = 'C:') {
  const drive = /^[A-Za-z]:$/.test(driveLetter) ? driveLetter.toUpperCase() : 'C:';
  const root = process.platform === 'win32' ? drive + '\\' : '/';
  try {
    const stats = await fs.statfs(root);
    const blockSize = Number(stats.bsize) || 0;
    return {
      success: true,
      drive,
      totalBytes: blockSize * Number(stats.blocks || 0),
      freeBytes: blockSize * Number(stats.bavail || 0)
    };
  } catch (err) {
    const volumes = await getDiskVolumes();
    const volume = (volumes.volumes || []).find((v) => v.letter.toUpperCase() === drive);
    if (volume) {
      return { success: true, drive, totalBytes: volume.size, freeBytes: volume.free };
    }
    return { success: false, drive, error: err.message, totalBytes: 0, freeBytes: 0 };
  }
}

async function analyzeDisks() {
  const [volumes, trim, elevated] = await Promise.all([
    getDiskVolumes(),
    queryTrimStatus(),
    isElevated().catch(() => false)
  ]);
  return {
    success: Boolean(volumes.success),
    error: volumes.error || null,
    volumes: volumes.volumes || [],
    trim,
    elevated: Boolean(elevated)
  };
}

async function optimizeVolume(letter) {
  if (process.platform !== 'win32') {
    return { success: false, error: 'unsupported_platform' };
  }
  const drive = String(letter || '').toUpperCase();
  if (!/^[A-Z]:$/.test(drive)) {
    return { success: false, error: 'invalid_drive' };
  }

  const elevated = await isElevated().catch(() => false);
  if (!elevated) {
    return { success: false, needsAdmin: true, error: 'administrator_required' };
  }

  // /O lets Windows choose TRIM for an SSD and defrag for a hard drive.
  const res = await runExecutable('defrag.exe', [drive, '/O', '/V'], 30 * 60 * 1000);
  return {
    success: res.success,
    drive,
    output: res.stdout.slice(-4000),
    error: res.error
  };
}

module.exports = {
  getDiskVolumes,
  analyzeDisks,
  queryTrimStatus,
  getDiskFreeSpace,
  optimizeVolume,
  normalizeMedia
};
