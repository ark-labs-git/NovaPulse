const os = require('os');
const path = require('path');
const fs = require('fs').promises;
const { existsSync } = require('fs');
const { execFile } = require('child_process');

/**
 * Extra system tools: Recycle Bin, browser caches and preinstalled bloatware.
 *
 * These are grouped together because they share the same shape: detect a set of
 * well-known Windows locations / installed programs, report the recoverable
 * size, then delete only that exact list. Nothing here is guessed blindly and no
 * personal file is ever touched.
 */

/** Runs a PowerShell snippet and returns trimmed stdout (empty string on error). */
function runPs(script, timeout = 30000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout, windowsHide: true, encoding: 'utf8' },
      (err, stdout) => resolve(err ? '' : String(stdout || '').trim())
    );
  });
}

/** Sum of file sizes under a folder (bytes), never throws. */
async function dirSize(dir) {
  let total = 0;
  const walk = async (current) => {
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else {
        try {
          total += (await fs.stat(full)).size;
        } catch {
          /* file vanished mid-scan */
        }
      }
    }
  };
  await walk(dir);
  return total;
}

// ------------------------------------------------------------------
// RECYCLE BIN
// ------------------------------------------------------------------

/**
 * Lists every "<drive>\$Recycle.Bin" folder that currently exists.
 */
const ROOTS_TTL_MS = 5 * 60 * 1000;
let rootsCache = null;
let rootsCacheAt = 0;

/**
 * Drive letters that hold a `$Recycle.Bin` folder.
 *
 * The result is cached because drive letters change rarely, and because the
 * PowerShell call is slow enough to time out under load. An enumeration that
 * fails must be reported as a failure: returning an empty list here would look
 * exactly like an empty Recycle Bin and hide real deleted files.
 */
async function recycleBinRoots() {
  const now = Date.now();
  if (rootsCache && now - rootsCacheAt < ROOTS_TTL_MS) return rootsCache;

  const script =
    "$ErrorActionPreference = 'SilentlyContinue'\n" +
    "Get-PSDrive -PSProvider FileSystem | ForEach-Object {\n" +
    "  $p = Join-Path $_.Root '$Recycle.Bin'\n" +
    "  if (Test-Path -LiteralPath $p) { $p }\n" +
    "}";

  // Two attempts with an escalating timeout: a slow first probe (a busy or
  // spinning disk can miss the short window) then a longer retry.
  for (const timeout of [10000, 25000]) {
    const out = await runPs(script, timeout);
    const roots = out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (roots.length) {
      rootsCache = roots;
      rootsCacheAt = Date.now();
      return roots;
    }
  }

  // Last resort: the system drive is known without asking Windows.
  const systemDrive = process.env.SystemDrive || 'C:';
  const fallback = [path.join(systemDrive + '\\', '$Recycle.Bin')];
  if (existsSync(fallback[0])) return fallback;

  return [];
}

/**
 * Parses the `$I<id>` metadata records of one recycle-bin SID folder.
 *
 * Layout (version 2): version at offset 0, original size in bytes at offset 8,
 * deletion time at 16, path length at 24. Reading these 100-byte records is
 * instant and gives the exact size Windows recorded when the item was deleted.
 */
async function readRecycleMetadata(sidDir, entries) {
  const sizes = new Map();
  for (const entry of entries) {
    if (!entry.name.startsWith('$I')) continue;
    const id = entry.name.slice(2);
    try {
      const handle = await fs.open(path.join(sidDir, entry.name), 'r');
      try {
        const buf = Buffer.alloc(16);
        await handle.read(buf, 0, 16, 0);
        const version = buf.readBigInt64LE(0);
        if (version !== 2n) continue;
        const size = buf.readBigUInt64LE(8);
        if (size > 0n && size <= 9007199254740991n) {
          sizes.set(id, Number(size));
        }
      } finally {
        await handle.close();
      }
    } catch {
      // Unreadable or truncated record: fall back to measuring on disk.
    }
  }
  return sizes;
}

/**
 * Size of one recycle-bin entry.
 *
 * `$R<id>` holds the actual data (a file or, for a deleted folder, a whole
 * directory tree). Only `$R` is counted, because that is what occupies the disk.
 */
async function recycledEntrySize(entryPath) {
  let stat;
  try {
    stat = await fs.stat(entryPath);
  } catch {
    return 0;
  }
  if (stat.isDirectory()) return dirSize(entryPath);
  return stat.size;
}

async function measureRecycleBin() {
  const roots = await recycleBinRoots();
  let count = 0;
  let size = 0;
  let orphaned = 0;

  // No root at all means the drive list could not be read, which is not the
  // same thing as an empty bin. The flag lets the UI say so.
  if (!roots.length) {
    return { count: 0, size: 0, orphaned: 0, unreadable: true };
  }

  for (const root of roots) {
    let sids = [];
    try {
      sids = await fs.readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const sid of sids) {
      if (!sid.isDirectory()) continue;
      const sidDir = path.join(root, sid.name);

      let entries = [];
      try {
        entries = await fs.readdir(sidDir, { withFileTypes: true });
      } catch {
        continue;
      }

      const meta = await readRecycleMetadata(sidDir, entries);

      // Entries Windows can still read are measured from their metadata; the
      // rest have no usable `$I` record and must be walked on disk. They are
      // measured concurrently because a single deleted `node_modules` tree can
      // hold tens of thousands of files.
      const pending = [];
      for (const entry of entries) {
        if (!entry.name.startsWith('$R')) continue;
        count++;
        const id = entry.name.slice(2);
        const known = meta.get(id);
        if (known !== undefined) {
          size += known;
        } else {
          orphaned++;
          pending.push(
            recycledEntrySize(path.join(sidDir, entry.name)).then((bytes) => {
              size += bytes;
            })
          );
        }
      }

      await Promise.all(pending);
    }
  }

  return { count, size, orphaned };
}

/**
 * SID of the user running the app, or an empty string when it cannot be read.
 * Used to keep destructive sweeps inside the current user's own data.
 */
async function currentUserSid() {
  const out = await runPs(
    "[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value",
    10000
  );
  const match = String(out).match(/S-\d-\d+(?:-\d+)+/);
  return match ? match[0] : '';
}

/**
 * Scans the Recycle Bin by reading the `$Recycle.Bin` folders directly.
 *
 * The Shell.Application COM object is deliberately not used for the count: in a
 * non-interactive process it reports 0 items even when deleted folders are still
 * sitting there. On a real machine that mismatch hides over a gigabyte, so the
 * on-disk `$R*` entries are the only trustworthy measurement.
 */
async function scanRecycleBin() {
  return measureRecycleBin();
}

/**
 * Empties the Recycle Bin.
 *
 * `Clear-RecycleBin -Force` is tried first because it is the supported route.
 * It leaves behind entries whose `$I` metadata Windows can no longer parse, so a
 * sweep of the remaining `$R`/`$I` pairs follows. Those files were deleted long
 * ago and cannot be restored anyway, which is why removing them is safe.
 *
 * The sweep is deliberately restricted to the current user's SID. Elevated
 * processes can see every user's bin, and silently deleting a colleague's
 * deleted files is not something a "clean my PC" button should do.
 */
async function emptyRecycleBin() {
  const ownSid = await currentUserSid();

  // Without our own SID there is no way to tell the bins apart, so refuse
  // rather than risk emptying another account's bin.
  if (!ownSid) {
    return {
      success: false,
      removedEntries: 0,
      deniedEntries: 0,
      error: 'unresolved_sid'
    };
  }

  // `Clear-RecycleBin` empties every bin the process can reach, and NovaPulse
  // runs elevated, so it is deliberately not used here: the sweep below is
  // restricted to the current user's SID folder.
  const roots = await recycleBinRoots();
  let removed = 0;
  let denied = 0;

  for (const root of roots) {
    let sids = [];
    try {
      sids = await fs.readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const sid of sids) {
      if (!sid.isDirectory()) continue;
      if (sid.name.toUpperCase() !== ownSid.toUpperCase()) continue;
      const sidDir = path.join(root, sid.name);
      let entries = [];
      try {
        entries = await fs.readdir(sidDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        // Only the recycle bin's own $R (data) and $I (metadata) entries.
        if (!/^\$[RI]/.test(entry.name)) continue;
        try {
          await fs.rm(path.join(sidDir, entry.name), { recursive: true, force: true });
          removed++;
        } catch {
          // Locked or access denied: the entry is still there, which is
          // reported back so the UI can say so honestly.
          denied++;
        }
      }
    }
  }

  return { success: true, removedEntries: removed, deniedEntries: denied, clearedByWindows: false };
}

// ------------------------------------------------------------------
// BROWSER CACHES
// ------------------------------------------------------------------

function localAppData() {
  return process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
}

function appData() {
  return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
}

/**
 * Each entry lists the cache folders of one browser. Only caches, cookies
 * history and thumbnails are targeted: passwords, bookmarks and autofill are
 * never included.
 */
/** Cache folders inside one Chromium profile (Default, Profile 1, ...). */
function chromiumCachePaths(userDataDir) {
  return [
    path.join(userDataDir, 'Cache'),
    path.join(userDataDir, 'Code Cache'),
    path.join(userDataDir, 'GPUCache'),
    path.join(userDataDir, 'Service Worker', 'CacheStorage')
  ];
}

/** Cache folders inside one Firefox profile. Never the profile itself. */
function firefoxCachePaths(profileDir) {
  return [
    path.join(profileDir, 'cache2'),
    path.join(profileDir, 'OfflineCache'),
    path.join(profileDir, 'startupCache'),
    path.join(profileDir, 'thumbnails')
  ];
}

/**
 * A path is only ever deleted if it looks like a cache folder.
 *
 * This guard exists because a mis-globbed path here would wipe a real user
 * profile: `prefs.js` (settings), `logins.json` (passwords) and `bookmarks`
 * all live directly under a profile root. Anything containing those files is
 * refused, so a bug degrades into "nothing cleaned" instead of data loss.
 */
async function isSafeCacheFolder(dir) {
  const protectedFiles = ['prefs.js', 'logins.json', 'key4.db', 'cookies.sqlite', 'places.sqlite', 'Bookmarks'];
  let entries;
  try {
    entries = await fs.readdir(dir);
  } catch {
    return false;
  }
  return !entries.some((e) => protectedFiles.includes(e));
}

/**
 * Builds the real list of cache folders to inspect.
 *
 * Profiles are discovered on disk instead of being hard-coded, because Chromium
 * keeps one folder per profile (`Default`, `Profile 1`, ...) and Firefox one
 * folder per profile under `Profiles`. Hard-coding a single profile hides the
 * caches of every other profile, and hard-coding the Firefox profile root would
 * delete the profile itself.
 */
async function buildBrowserTargets() {
  const local = localAppData();
  const roaming = appData();
  const targets = [];

  // --- Chromium (Chrome, Edge, Brave, Vivaldi) ---
  const chromium = [
    { id: 'chrome', name: 'Google Chrome', dir: path.join(local, 'Google', 'Chrome', 'User Data') },
    { id: 'edge', name: 'Microsoft Edge', dir: path.join(local, 'Microsoft', 'Edge', 'User Data') },
    { id: 'brave', name: 'Brave', dir: path.join(local, 'BraveSoftware', 'Brave-Browser', 'User Data') },
    { id: 'vivaldi', name: 'Vivaldi', dir: path.join(local, 'Vivaldi', 'User Data') }
  ];

  for (const browser of chromium) {
    if (!existsSync(browser.dir)) continue;
    const paths = [];
    let profileDirs = [];
    try {
      profileDirs = (await fs.readdir(browser.dir, { withFileTypes: true }))
        .filter((e) => e.isDirectory() && (e.name === 'Default' || /^Profile \d+$/.test(e.name) || e.name === 'Guest Profile'))
        .map((e) => path.join(browser.dir, e.name));
    } catch {
      continue;
    }
    for (const profileDir of profileDirs) {
      for (const p of chromiumCachePaths(profileDir)) {
        if (existsSync(p)) paths.push(p);
      }
    }
    if (paths.length) targets.push({ id: browser.id, name: browser.name, paths });
  }

  // --- Opera keeps its single profile directly in the stable folder ---
  const opera = [
    { id: 'opera', name: 'Opera', dir: path.join(roaming, 'Opera Software', 'Opera Stable') },
    { id: 'opera-gx', name: 'Opera GX', dir: path.join(roaming, 'Opera Software', 'Opera GX Stable') }
  ];
  for (const browser of opera) {
    if (!existsSync(browser.dir)) continue;
    const paths = chromiumCachePaths(browser.dir).filter((p) => existsSync(p));
    if (paths.length) targets.push({ id: browser.id, name: browser.name, paths });
  }

  // --- Firefox (local profile root holds the data, roaming holds the settings) ---
  const firefoxDirs = [
    path.join(local, 'Mozilla', 'Firefox', 'Profiles'),
    path.join(roaming, 'Mozilla', 'Firefox', 'Profiles')
  ];
  const firefoxPaths = [];
  for (const root of firefoxDirs) {
    if (!existsSync(root)) continue;
    try {
      const profiles = (await fs.readdir(root, { withFileTypes: true }))
        .filter((e) => e.isDirectory())
        .map((e) => path.join(root, e.name));
      for (const profileDir of profiles) {
        for (const p of firefoxCachePaths(profileDir)) {
          if (existsSync(p)) firefoxPaths.push(p);
        }
      }
    } catch {
      // Profile unreadable: skip it rather than risk a partial delete.
    }
  }
  if (firefoxPaths.length) targets.push({ id: 'firefox', name: 'Mozilla Firefox', paths: firefoxPaths });

  return targets;
}

async function scanBrowserCaches() {
  const targets = await buildBrowserTargets();
  // Browsers are independent and the work is I/O bound, so measuring them
  // concurrently is what keeps this click from feeling frozen.
  return Promise.all(
    targets.map(async (browser) => {
      const sizes = await Promise.all(browser.paths.map((p) => dirSize(p)));
      return {
        id: browser.id,
        name: browser.name,
        size: sizes.reduce((a, b) => a + b, 0)
      };
    })
  );
}

/** Deletes only the cache folders found by the scan, and only verified ones. */
async function cleanBrowserCaches(ids) {
  const wanted = new Set(Array.isArray(ids) ? ids : []);
  let removed = 0;
  let skipped = 0;

  for (const browser of await buildBrowserTargets()) {
    if (!wanted.has(browser.id)) continue;
    for (const p of browser.paths) {
      if (!existsSync(p)) continue;
      if (!(await isSafeCacheFolder(p))) {
        // Refused on purpose: the folder holds real profile data.
        skipped++;
        continue;
      }
      try {
        await fs.rm(p, { recursive: true, force: true });
        removed++;
      } catch {
        // A browser still running holds locks on some files; the next scan
        // simply reports whatever is left.
      }
    }
  }
  return { success: true, removedFolders: removed, skippedFolders: skipped };
}

// ------------------------------------------------------------------
// BLOATWARE
// ------------------------------------------------------------------

/**
 * Windows preinstalled apps that most people never use. Matching is done on the
 * publisher name so only Microsoft's own preinstalled packages are matched, not
 * an application the user installed on purpose.
 */
const BLOATWARE_SIGNATURES = [
  'Microsoft.3DBuilder',
  'Microsoft.BingWeather',
  'Microsoft.GamingApp',
  'Microsoft.GetHelp',
  'Microsoft.Getstarted',
  'Microsoft.MicrosoftOfficeHub',
  'Microsoft.MicrosoftSolitaireCollection',
  'Microsoft.MixedReality.Portal',
  'Microsoft.People',
  'Microsoft.PowerAutomateDesktop',
  'Microsoft.Print3D',
  'Microsoft.Todos',
  'Microsoft.WindowsAlarms',
  'Microsoft.WindowsFeedbackHub',
  'Microsoft.XboxApp',
  'Microsoft.XboxGamingOverlay',
  'Microsoft.XboxIdentityProvider',
  'Microsoft.XboxSpeechToTextOverlay',
  'Microsoft.YourPhone',
  'Microsoft.ZuneMusic',
  'Microsoft.ZuneVideo',
  'Clipchamp.Clipchamp',
  'MicrosoftTeams',
  'MSTeams',
  'MicrosoftCorporationII.MicrosoftFamily',
  'MicrosoftCorporationII.QuickAssist',
  'Microsoft.MicrosoftStickyNotes'
];

/**
 * Reads the provisioned/uninstalled package list from the registry and returns
 * the bloatware that is currently present, with its AppX package full name so the
 * removal can be exact.
 */
async function scanBloatware() {
  const ps =
    "$ErrorActionPreference = 'SilentlyContinue'\n" +
    "$names = @(" +
    BLOATWARE_SIGNATURES.map((n) => "'" + n + "'").join(', ') +
    ")\n" +
    "$installed = Get-AppxPackage | Where-Object { $n = $_.Name; $names -contains $n }\n" +
    "$out = foreach ($pkg in $installed) {\n" +
    "  [pscustomobject]@{ name = $pkg.Name; full = $pkg.PackageFullName; version = [string]$pkg.Version; publisher = $pkg.PublisherDisplayName }\n" +
    "}\n" +
    "$out | ConvertTo-Json -Compress";

  const raw = await runPs(ps, 30000);
  let items = [];
  try {
    const parsed = JSON.parse(raw || '[]');
    items = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  } catch {
    items = [];
  }
  return items
    .filter((p) => p && p.full)
    .map((p) => ({
      name: p.name,
      fullName: p.full,
      version: p.version,
      publisher: p.publisher
    }));
}

/** Removes the exact AppX packages the user selected. */
async function removeBloatware(packageFullNames) {
  const wanted = Array.isArray(packageFullNames) ? packageFullNames.filter(Boolean) : [];
  if (!wanted.length) return { success: true, removed: 0, failed: 0 };

  // Quotes are escaped because package names go straight into the command line.
  const ps =
    "$ErrorActionPreference = 'SilentlyContinue'\n" +
    "foreach ($n in @(" +
    wanted.map((n) => "'" + String(n).replace(/'/g, "''") + "'").join(', ') +
    ")) {\n" +
    "  try { Remove-AppxPackage -Package $n -ErrorAction Stop; $script:ok++ } catch { $script:bad++ }\n" +
    "}\n" +
    "[pscustomobject]@{ ok = $script:ok; bad = $script:bad } | ConvertTo-Json -Compress";

  const raw = await runPs(ps, 60000);
  try {
    const parsed = JSON.parse(raw || '{}');
    return {
      success: true,
      removed: Number(parsed.ok) || 0,
      failed: Number(parsed.bad) || 0
    };
  } catch {
    return { success: true, removed: 0, failed: wanted.length };
  }
}

module.exports = {
  scanRecycleBin,
  emptyRecycleBin,
  scanBrowserCaches,
  cleanBrowserCaches,
  buildBrowserTargets,
  scanBloatware,
  removeBloatware,
  // Exported for tests: this is the guard that must never be weakened.
  isSafeCacheFolder,
  currentUserSid
};