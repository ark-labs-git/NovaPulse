const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { formatBytes, isElevated } = require('./utils');
const { mt } = require('../i18n');
const { buildBrowserTargets } = require('./extra-tools');
const { getSettings, setSetting } = require('./settings');

const MAX_DEPTH = 3;
const MIN_BYTES_LOG = 200 * 1024 * 1024;
const SCAN_CACHE_TTL = 2 * 60 * 1000;

// Program installers and active applications keep recent files in TEMP. A
// 24-hour grace period makes the one-click Boost safe: it removes stale junk
// without pulling a file from under an application that is still using it.
const TEMP_MIN_AGE_MS = 24 * 60 * 60 * 1000;

const TURBO_HIGH_PERF_GUID = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const TURBO_BALANCED_GUID = '381b4222-f694-41f0-9685-ff5bb260df2e';
const POWER_SCHEME_GUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function getTempPaths() {
  const sysDrive = process.env.SystemDrive || 'C:';
  return [
    os.tmpdir(),
    path.join(sysDrive, 'Windows', 'Temp')
  ];
}

/**
 * Browser cache folders are discovered per profile. Never target a `Profiles`
 * or `User Data` root: Firefox profiles hold `logins.json`, `key4.db` and
 * `places.sqlite`, and Chromium profiles hold `Bookmarks`, `History` and
 * `Cookies`. A mistyped root here would destroy personal data, so the list is
 * built from real cache leaf folders only.
 */
async function getSafeBrowserCachePaths() {
  try {
    const targets = await buildBrowserTargets();
    return targets.flatMap((target) => target.paths);
  } catch {
    return [];
  }
}

async function getTargets() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const sysDrive = process.env.SystemDrive || 'C:';
  const browserPaths = await getSafeBrowserCachePaths();

  return [
    {
      id: 'temp_files',
      name: mt('cat_temp_title'),
      description: mt('cat_temp_desc') + ' ' + mt('cat_temp_age_note'),
      paths: getTempPaths(),
      minAgeMs: TEMP_MIN_AGE_MS,
      defaultChecked: true
    },
    {
      id: 'browser_caches',
      name: mt('cat_browser_title'),
      description: mt('cat_browser_desc'),
      paths: browserPaths,
      defaultChecked: true
    },
    {
      id: 'apps_caches',
      name: mt('cat_apps_title'),
      description: mt('cat_apps_desc'),
      paths: [
        path.join(appData, 'discord', 'Cache'),
        path.join(appData, 'discord', 'Code Cache'),
        path.join(localAppData, 'Spotify', 'Storage'),
        path.join(localAppData, 'Steam', 'htmlcache'),
        path.join(appData, 'Code', 'Cache'),
        path.join(appData, 'Code', 'Code Cache'),
        path.join(appData, 'Microsoft', 'Teams', 'Cache')
      ],
      defaultChecked: true
    },
    {
      id: 'windows_update',
      name: mt('cat_winupdate_title'),
      description: mt('cat_winupdate_desc'),
      paths: [
        path.join(sysDrive, 'Windows', 'SoftwareDistribution', 'Download')
      ],
      defaultChecked: true
    },
    {
      id: 'crash_logs',
      name: mt('cat_crash_title'),
      description: mt('cat_crash_desc'),
      paths: [
        path.join(localAppData, 'CrashDumps'),
        path.join(localAppData, 'Microsoft', 'Windows', 'WER'),
        path.join(sysDrive, 'Windows', 'Logs')
      ],
      defaultChecked: true
    }
  ];
}

/**
 * Age guard shared by the scan and the clean so both agree on what is
 * reclaimable. A missing/zero minimum age keeps the historical behaviour.
 */
function isOldEnough(mtimeMs, now, minAgeMs) {
  if (!minAgeMs) return true;
  const mtime = Number(mtimeMs);
  if (!Number.isFinite(mtime)) return false;
  return Number(now) - mtime >= minAgeMs;
}

async function getFolderStatsAsync(dirPath, currentDepth = 0, minAgeMs = 0, now = Date.now()) {
  if (currentDepth > MAX_DEPTH) return { totalBytes: 0, fileCount: 0 };
  if (!fsSync.existsSync(dirPath)) return { totalBytes: 0, fileCount: 0 };

  let totalBytes = 0;
  let fileCount = 0;

  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      try {
        if (entry.isDirectory()) {
          const sub = await getFolderStatsAsync(fullPath, currentDepth + 1, minAgeMs, now);
          totalBytes += sub.totalBytes;
          fileCount += sub.fileCount;
        } else if (entry.isFile()) {
          const stat = await fs.stat(fullPath);
          if (!isOldEnough(stat.mtimeMs, now, minAgeMs)) continue;
          totalBytes += stat.size;
          fileCount++;
        }
      } catch {
        // Ignorer les erreurs d'accès fichiers individuels
      }
    }
  } catch {
    // Répertoire protégé ou inaccessible
  }

  return { totalBytes, fileCount };
}

async function cleanDirectoryAsync(dirPath, currentDepth = 0, minAgeMs = 0, now = Date.now()) {
  if (currentDepth > MAX_DEPTH) return { deletedBytes: 0, deletedFiles: 0, skippedBytes: 0, skippedFiles: 0 };
  if (!fsSync.existsSync(dirPath)) return { deletedBytes: 0, deletedFiles: 0, skippedBytes: 0, skippedFiles: 0 };

  let deletedBytes = 0;
  let deletedFiles = 0;
  let skippedBytes = 0;
  let skippedFiles = 0;

  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        const sub = await cleanDirectoryAsync(fullPath, currentDepth + 1, minAgeMs, now);
        deletedBytes += sub.deletedBytes;
        deletedFiles += sub.deletedFiles;
        skippedBytes += sub.skippedBytes;
        skippedFiles += sub.skippedFiles;
        await fs.rmdir(fullPath).catch(() => {});
      } else if (entry.isFile()) {
        let size = 0;
        try {
          const stat = await fs.stat(fullPath);
          if (!isOldEnough(stat.mtimeMs, now, minAgeMs)) continue;
          size = stat.size;
        } catch {
          // With an age guard, an unreadable timestamp cannot prove the file
          // is old enough, so it is kept rather than deleted blindly.
          if (minAgeMs) continue;
          // Taille illisible : on tente quand même la suppression
        }
        try {
          await fs.unlink(fullPath);
          deletedBytes += size;
          deletedFiles++;
        } catch {
          // Fichier verrouillé, en cours d'utilisation ou protégé (droits admin)
          skippedBytes += size;
          skippedFiles++;
        }
      }
    }
  } catch {
    // Dossier inaccessible (protégé ou nécessitant les droits administrateur)
  }

  return { deletedBytes, deletedFiles, skippedBytes, skippedFiles };
}

let lastScanCache = null;
let lastScanTime = 0;

let largeFilesCache = null;
let largeFilesTime = 0;
const LARGE_CACHE_TTL = 5 * 60 * 1000;

async function scanJunkFiles() {
  const now = Date.now();
  if (lastScanCache && (now - lastScanTime < SCAN_CACHE_TTL)) {
    return lastScanCache;
  }

  const targets = await getTargets();
  const categories = [];
  let totalBytes = 0;
  let totalFiles = 0;

  for (const target of targets) {
    let catBytes = 0;
    let catFiles = 0;

    for (const p of target.paths) {
      const stats = await getFolderStatsAsync(p, 0, target.minAgeMs || 0, now);
      catBytes += stats.totalBytes;
      catFiles += stats.fileCount;
    }

    categories.push({
      id: target.id,
      name: target.name,
      description: target.description,
      bytes: catBytes,
      formattedSize: formatBytes(catBytes),
      fileCount: catFiles,
      defaultChecked: catBytes > 0
    });

    totalBytes += catBytes;
    totalFiles += catFiles;
  }

  const result = {
    success: true,
    totalBytes,
    formattedTotal: formatBytes(totalBytes),
    totalFiles,
    categories
  };

  lastScanCache = result;
  lastScanTime = Date.now();

  return result;
}

async function cleanSelectedTargets(selectedCategoryIds = []) {
  if (!Array.isArray(selectedCategoryIds)) {
    return { success: false, error: 'invalid_categories' };
  }
  const allowedIds = new Set(['temp_files', 'browser_caches', 'apps_caches', 'windows_update', 'crash_logs']);
  if (selectedCategoryIds.some((id) => typeof id !== 'string' || !allowedIds.has(id))) {
    return { success: false, error: 'invalid_categories' };
  }
  const selectedIds = [...new Set(selectedCategoryIds)];
  if (selectedIds.length === 0) {
    return {
      success: true,
      totalCleanedBytes: 0,
      formattedTotal: formatBytes(0),
      totalCleanedFiles: 0,
      totalSkippedBytes: 0,
      totalSkippedFiles: 0,
      formattedSkipped: formatBytes(0),
      elevated: false,
      perCategory: []
    };
  }

  const targets = await getTargets();
  const now = Date.now();
  let totalCleanedBytes = 0;
  let totalCleanedFiles = 0;
  let totalSkippedBytes = 0;
  let totalSkippedFiles = 0;
  const perCategory = [];

  for (const target of targets) {
    if (selectedIds.includes(target.id)) {
      let catDeleted = 0;
      let catDeletedFiles = 0;
      let catSkipped = 0;
      let catSkippedFiles = 0;
      for (const p of target.paths) {
        const res = await cleanDirectoryAsync(p, 0, target.minAgeMs || 0, now);
        catDeleted += res.deletedBytes;
        catDeletedFiles += res.deletedFiles;
        catSkipped += res.skippedBytes;
        catSkippedFiles += res.skippedFiles;
      }
      totalCleanedBytes += catDeleted;
      totalCleanedFiles += catDeletedFiles;
      totalSkippedBytes += catSkipped;
      totalSkippedFiles += catSkippedFiles;
      perCategory.push({
        id: target.id,
        name: target.name,
        cleanedBytes: catDeleted,
        cleanedFormatted: formatBytes(catDeleted),
        skippedBytes: catSkipped,
        skippedFormatted: formatBytes(catSkipped),
        skippedFiles: catSkippedFiles
      });
    }
  }

  lastScanCache = null;
  lastScanTime = 0;

  return {
    success: true,
    totalCleanedBytes,
    formattedTotal: formatBytes(totalCleanedBytes),
    totalCleanedFiles,
    totalSkippedBytes,
    totalSkippedFiles,
    formattedSkipped: formatBytes(totalSkippedBytes),
    elevated: await isElevated(),
    perCategory
  };
}

// Mesure rapide limitée aux dossiers temporaires : utilisée par le
// nettoyage automatique en arrière-plan pour éviter un scan complet coûteux.
async function scanTempBytesOnly() {
  const now = Date.now();
  let totalBytes = 0;

  for (const p of getTempPaths()) {
    const stats = await getFolderStatsAsync(p, 0, TEMP_MIN_AGE_MS, now);
    totalBytes += stats.totalBytes;
  }

  return { success: true, totalBytes, formattedTotal: formatBytes(totalBytes) };
}

// Nettoyage automatique silencieux : fichiers inutiles uniquement,
// sans vider la corbeille ni toucher aux processus en cours.
async function runAutoClean() {
  const ids = ['temp_files', 'browser_caches', 'apps_caches', 'windows_update', 'crash_logs'];
  return await cleanSelectedTargets(ids);
}

// One-click Boost must never empty the Recycle Bin: files there are still
// recoverable and deleting them belongs to the explicit Recycle Bin tool.
async function quickOneClickOptimize() {
  // Keep the quick action narrow: do not clear application caches or reset networking.
  const cleanRes = await cleanSelectedTargets(['temp_files']);
  return {
    success: cleanRes.success,
    cleanedFormatted: cleanRes.formattedTotal,
    filesCount: cleanRes.totalCleanedFiles
  };
}

async function findLargeFiles(minBytes = MIN_BYTES_LOG) {
  const searchDirs = [
    path.join(os.homedir(), 'Downloads'),
    path.join(os.homedir(), 'Videos'),
    path.join(os.homedir(), 'Documents'),
    path.join(os.homedir(), 'Desktop')
  ];

  const results = [];

  const now = Date.now();
  if (largeFilesCache && (now - largeFilesTime < LARGE_CACHE_TTL)) {
    return largeFilesCache;
  }

  async function scanFolder(dir, depth = 0) {
    if (depth > 3) return;
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const item of entries) {
        const full = path.join(dir, item.name);
        try {
          if (item.isDirectory()) {
            await scanFolder(full, depth + 1);
          } else if (item.isFile()) {
            const stat = await fs.stat(full);
            if (stat.size >= minBytes) {
              results.push({
                name: item.name,
                path: full,
                sizeBytes: stat.size,
                sizeFormatted: formatBytes(stat.size)
              });
            }
          }
        } catch {
          // Erreur d'accès
        }
      }
    } catch {
      // Dossier inaccessible
    }
  }

  for (const d of searchDirs) {
    if (fsSync.existsSync(d)) {
      await scanFolder(d);
    }
  }

  results.sort((a, b) => b.sizeBytes - a.sizeBytes);

  const result = {
    success: true,
    files: results.slice(0, 25)
  };

  largeFilesCache = result;
  largeFilesTime = Date.now();

  return result;
}

const isWindows = process.platform === 'win32';

function parsePowerSchemes(output) {
  return String(output || '').split(/\r?\n/).map((line) => {
    const guidMatch = line.match(POWER_SCHEME_GUID_RE);
    if (!guidMatch) return null;
    const guid = guidMatch[0].toLowerCase();
    const afterGuid = line.slice(guidMatch.index + guidMatch[0].length);
    const nameMatch = afterGuid.match(/\(([^)]+)\)/);
    return {
      guid,
      name: nameMatch ? nameMatch[1].trim() : guid,
      active: /\*\s*$/.test(line)
    };
  }).filter(Boolean);
}

function parseActiveScheme(output) {
  return parsePowerSchemes(output)[0] || null;
}

function isSchemeAvailable(schemes, guid) {
  const wanted = String(guid || '').toLowerCase();
  return Boolean(wanted) && schemes.some((scheme) => scheme.guid === wanted);
}

function chooseRestorePlan(schemes, preferredGuid) {
  const preferred = String(preferredGuid || '').toLowerCase();
  if (preferred && preferred !== TURBO_HIGH_PERF_GUID && isSchemeAvailable(schemes, preferred)) {
    return preferred;
  }
  return isSchemeAvailable(schemes, TURBO_BALANCED_GUID) ? TURBO_BALANCED_GUID : null;
}

function getSavedRestorePlan(activeGuid, previousGuid) {
  const active = String(activeGuid || '').toLowerCase();
  const previous = String(previousGuid || '').toLowerCase();
  const isGuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(previous);
  if (active !== TURBO_HIGH_PERF_GUID || !isGuid || previous === TURBO_HIGH_PERF_GUID) return null;
  return previous;
}

function runPowercfg(args) {
  return new Promise((resolve) => {
    execFile('powercfg.exe', args, { windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
      resolve({
        err,
        stdout: String(stdout || ''),
        stderr: String(stderr || '')
      });
    });
  });
}

async function getTurboState() {
  if (!isWindows) return { success: true, active: false, planGuid: null, planName: '' };
  try {
    const res = await runPowercfg(['/getactivescheme']);
    if (res.err) return { success: false, error: res.stderr || res.err.message };
    const active = parseActiveScheme(res.stdout);
    if (!active) return { success: false, error: mt('turbo_plan_missing') };
    return {
      success: true,
      active: active.guid === TURBO_HIGH_PERF_GUID,
      planGuid: active.guid,
      planName: active.name
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// In-memory fallback if the settings file cannot be written: Turbo must never
// become impossible to undo during the current session.
let sessionPreviousPlanGuid = null;

async function toggleTurboBoost() {
  if (!isWindows) return { success: false, error: mt('turbo_error') };

  try {
    const list = await runPowercfg(['/list']);
    if (list.err) {
      return { success: false, error: list.stderr || list.err.message || mt('turbo_error') };
    }
    const schemes = parsePowerSchemes(list.stdout);

    const activeRes = await runPowercfg(['/getactivescheme']);
    if (activeRes.err) {
      return { success: false, error: activeRes.stderr || activeRes.err.message || mt('turbo_error') };
    }
    const active = parseActiveScheme(activeRes.stdout);
    if (!active) return { success: false, error: mt('turbo_plan_missing') };

    if (active.guid !== TURBO_HIGH_PERF_GUID) {
      if (!isSchemeAvailable(schemes, TURBO_HIGH_PERF_GUID)) {
        return { success: false, error: mt('turbo_plan_missing') };
      }

      // Remember the plan the user actually had (Power saver, OEM plan, ...)
      // before switching, so turning Turbo off does not silently impose Balanced.
      sessionPreviousPlanGuid = active.guid;
      try {
        await setSetting('turboPreviousPlan', active.guid);
      } catch {
        // In-memory fallback still covers this session.
      }

      const set = await runPowercfg(['/setactive', TURBO_HIGH_PERF_GUID]);
      if (set.err) {
        sessionPreviousPlanGuid = null;
        await setSetting('turboPreviousPlan', null).catch(() => {});
        return { success: false, error: set.stderr || set.err.message || mt('turbo_error') };
      }

      return {
        success: true,
        isTurboActive: true,
        statusText: mt('turbo_high_perf_active')
      };
    }

    let previousGuid = sessionPreviousPlanGuid;
    if (!previousGuid) {
      try {
        const settings = await getSettings();
        previousGuid = settings && settings.turboPreviousPlan;
      } catch {
        previousGuid = null;
      }
    }

    // High Performance may have been selected manually. Without a saved
    // previous plan, guessing Balanced could overwrite the user's preference.
    const savedRestorePlan = getSavedRestorePlan(active.guid, previousGuid);
    if (!savedRestorePlan) {
      return { success: false, error: mt('turbo_no_saved_plan') };
    }

    const restoreGuid = chooseRestorePlan(schemes, savedRestorePlan);
    if (!restoreGuid) {
      return { success: false, error: mt('turbo_balanced_missing') };
    }

    const set = await runPowercfg(['/setactive', restoreGuid]);
    if (set.err) {
      return { success: false, error: set.stderr || set.err.message || mt('turbo_error') };
    }

    sessionPreviousPlanGuid = null;
    try {
      await setSetting('turboPreviousPlan', null);
    } catch {
      // The power plan itself was restored; a stale preference is harmless.
    }

    const restored = schemes.find((scheme) => scheme.guid === restoreGuid);
    const restoredName = restored ? restored.name : restoreGuid;
    const restoredOriginal = Boolean(previousGuid && restoreGuid === String(previousGuid).toLowerCase());

    return {
      success: true,
      isTurboActive: false,
      restoredPlan: restoreGuid,
      statusText: restoredOriginal
        ? mt('turbo_plan_restored', { plan: restoredName })
        : mt('turbo_balanced_restored')
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

module.exports = {
  scanJunkFiles,
  scanTempBytesOnly,
  runAutoClean,
  cleanSelectedTargets,
  quickOneClickOptimize,
  findLargeFiles,
  toggleTurboBoost,
  getTurboState,
  // Exported for tests and for callers that need the exact target list.
  getTargets,
  isOldEnough,
  getFolderStatsAsync,
  cleanDirectoryAsync,
  parsePowerSchemes,
  parseActiveScheme,
  isSchemeAvailable,
  chooseRestorePlan,
  getSavedRestorePlan,
  TEMP_MIN_AGE_MS,
  TURBO_HIGH_PERF_GUID,
  TURBO_BALANCED_GUID
};
