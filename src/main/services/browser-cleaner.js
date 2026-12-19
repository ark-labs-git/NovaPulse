/**
 * Browser privacy cleaner.
 *
 * Removes only three kinds of data, each from an explicit, discovered profile:
 *   - cache folders (safe to rebuild, never a profile root);
 *   - history databases (Chromium only, never `places.sqlite`);
 *   - cookie databases (opt-in, because it signs the user out of websites).
 *
 * Passwords, bookmarks, autofill and settings are never touched. A running
 * browser is skipped: deleting an open SQLite database can corrupt it, and
 * Windows would lock most of the cache anyway.
 */
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { formatBytes } = require('./utils');

const PROCESS_CACHE_MS = 3000;

let processCache = { at: 0, known: false, names: new Set() };

function localAppData() {
  return process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
}

function appData() {
  return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
}

function runExecutable(file, args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true, encoding: 'utf8' }, (err, stdout) => {
      resolve({ success: !err, stdout: String(stdout || ''), error: err ? err.message : null });
    });
  });
}

function isInside(root, target) {
  const windowsPath = /^[A-Za-z]:[\\/]/.test(root) || /^\\\\/.test(root);
  const pathImpl = windowsPath ? path.win32 : path;
  const resolvedRoot = windowsPath ? pathImpl.resolve(root) : pathImpl.resolve(root);
  const resolvedTarget = windowsPath ? pathImpl.resolve(target) : pathImpl.resolve(target);
  const rel = pathImpl.relative(resolvedRoot, resolvedTarget);
  return rel !== ''
    && !rel.startsWith('..' + pathImpl.sep)
    && rel !== '..'
    && !pathImpl.isAbsolute(rel);
}

/**
 * Every browser profile root that exists on this machine. Chromium-based
 * browsers keep one folder per profile under `User Data`; Opera keeps the
 * profile directly in its stable folder.
 */
function browserDefinitions() {
  const local = localAppData();
  const roaming = appData();
  return [
    {
      id: 'chrome',
      name: 'Google Chrome',
      process: 'chrome.exe',
      root: path.join(local, 'Google', 'Chrome', 'User Data'),
      layout: 'user-data'
    },
    {
      id: 'edge',
      name: 'Microsoft Edge',
      process: 'msedge.exe',
      root: path.join(local, 'Microsoft', 'Edge', 'User Data'),
      layout: 'user-data'
    },
    {
      id: 'brave',
      name: 'Brave',
      process: 'brave.exe',
      root: path.join(local, 'BraveSoftware', 'Brave-Browser', 'User Data'),
      layout: 'user-data'
    },
    {
      id: 'vivaldi',
      name: 'Vivaldi',
      process: 'vivaldi.exe',
      root: path.join(local, 'Vivaldi', 'User Data'),
      layout: 'user-data'
    },
    {
      id: 'opera',
      name: 'Opera',
      process: 'opera.exe',
      root: path.join(roaming, 'Opera Software', 'Opera Stable'),
      layout: 'single-profile'
    },
    {
      id: 'opera-gx',
      name: 'Opera GX',
      process: 'opera.exe',
      root: path.join(roaming, 'Opera Software', 'Opera GX Stable'),
      layout: 'single-profile'
    },
    {
      id: 'firefox',
      name: 'Mozilla Firefox',
      process: 'firefox.exe',
      root: path.join(local, 'Mozilla', 'Firefox', 'Profiles'),
      alternateRoots: [path.join(roaming, 'Mozilla', 'Firefox', 'Profiles')],
      layout: 'firefox'
    }
  ];
}

function chromiumCachePaths(profileDir) {
  return [
    path.join(profileDir, 'Cache'),
    path.join(profileDir, 'Code Cache'),
    path.join(profileDir, 'GPUCache'),
    path.join(profileDir, 'Service Worker', 'CacheStorage'),
    path.join(profileDir, 'DawnGraphiteCache'),
    path.join(profileDir, 'DawnWebGPUCache')
  ];
}

function firefoxCachePaths(profileDir) {
  return [
    path.join(profileDir, 'cache2'),
    path.join(profileDir, 'OfflineCache'),
    path.join(profileDir, 'startupCache'),
    path.join(profileDir, 'thumbnails')
  ];
}

async function discoverProfiles(browser) {
  const roots = [browser.root, ...(browser.alternateRoots || [])];
  const profiles = [];
  const seen = new Set();

  for (const root of roots) {
    if (!fsSync.existsSync(root)) continue;

    if (browser.layout === 'single-profile') {
      if (!seen.has(root)) {
        seen.add(root);
        profiles.push({ dir: root, root });
      }
      continue;
    }

    if (browser.layout === 'firefox') {
      let entries = [];
      try {
        entries = await fs.readdir(root, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const dir = path.join(root, entry.name);
        if (seen.has(dir)) continue;
        seen.add(dir);
        profiles.push({ dir, root });
      }
      continue;
    }

    // Chromium "User Data": Default, Profile 1, Profile 2, Guest Profile...
    let entries = [];
    try {
      entries = await fs.readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name !== 'Default' && entry.name !== 'Guest Profile' && !/^Profile \d+$/.test(entry.name)) {
        continue;
      }
      const dir = path.join(root, entry.name);
      if (seen.has(dir)) continue;
      seen.add(dir);
      profiles.push({ dir, root });
    }
  }
  return profiles;
}

function profilePaths(browser, profileDir) {
  if (browser.layout === 'firefox') {
    return {
      cacheDirs: firefoxCachePaths(profileDir),
      historyFiles: [],
      cookieFiles: [
        path.join(profileDir, 'cookies.sqlite'),
        path.join(profileDir, 'cookies.sqlite-wal'),
        path.join(profileDir, 'cookies.sqlite-shm')
      ]
    };
  }

  const network = path.join(profileDir, 'Network');
  const historyRoot = path.join(profileDir, 'History');
  return {
    cacheDirs: chromiumCachePaths(profileDir),
    historyFiles: [
      historyRoot,
      historyRoot + '-journal',
      historyRoot + '-wal',
      historyRoot + '-shm',
      path.join(profileDir, 'Visited Links')
    ],
    cookieFiles: [
      path.join(network, 'Cookies'),
      path.join(network, 'Cookies-journal'),
      path.join(network, 'Cookies-wal'),
      path.join(network, 'Cookies-shm'),
      path.join(profileDir, 'Cookies'),
      path.join(profileDir, 'Cookies-journal')
    ]
  };
}

async function runningProcessNames() {
  if (processCache.known && Date.now() - processCache.at < PROCESS_CACHE_MS) {
    return processCache;
  }

  const names = new Set();
  let known = false;

  if (process.platform === 'win32') {
    const out = await runExecutable('tasklist.exe', ['/FO', 'CSV', '/NH']);
    if (out.success) {
      known = true;
      for (const line of out.stdout.split(/\r?\n/)) {
        const match = line.match(/^"([^"]+)"/);
        if (match) names.add(match[1].toLowerCase());
      }
    }
  } else {
    const out = await runExecutable('ps', ['-A', '-o', 'comm=']);
    if (out.success) {
      known = true;
      for (const line of out.stdout.split(/\r?\n/)) {
        const name = line.trim();
        if (name) names.add(path.basename(name).toLowerCase());
      }
    }
  }

  processCache = { at: Date.now(), known, names };
  return processCache;
}

async function measurePath(target) {
  let stat;
  try {
    stat = await fs.lstat(target);
  } catch {
    return { bytes: 0, files: 0, exists: false };
  }
  if (stat.isSymbolicLink()) return { bytes: 0, files: 0, exists: true };
  if (stat.isFile()) return { bytes: stat.size, files: 1, exists: true };
  if (!stat.isDirectory()) return { bytes: 0, files: 0, exists: true };

  let bytes = 0;
  let files = 0;
  let entries = [];
  try {
    entries = await fs.readdir(target, { withFileTypes: true });
  } catch {
    return { bytes: 0, files: 0, exists: true };
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const child = path.join(target, entry.name);
    const measured = await measurePath(child);
    bytes += measured.bytes;
    files += measured.files;
  }
  return { bytes, files, exists: true };
}

async function measureMany(targets) {
  let bytes = 0;
  let files = 0;
  for (const target of targets) {
    const measured = await measurePath(target);
    bytes += measured.bytes;
    files += measured.files;
  }
  return { bytes, files };
}

/** A cache folder must never look like a real browser profile. */
async function isSafeCacheFolder(dir) {
  const protectedFiles = [
    'prefs.js', 'logins.json', 'key4.db', 'cookies.sqlite', 'places.sqlite',
    'Bookmarks', 'History', 'Cookies'
  ];
  let entries;
  try {
    entries = await fs.readdir(dir);
  } catch {
    return false;
  }
  return !entries.some((entry) => protectedFiles.includes(entry));
}

/** Builds the descriptor returned to the renderer, with measured sizes. */
async function inspectBrowser(browser, running) {
  const profiles = await discoverProfiles(browser);
  if (profiles.length === 0) return null;

  const category = {
    cache: { bytes: 0, files: 0 },
    history: { bytes: 0, files: 0 },
    cookies: { bytes: 0, files: 0 }
  };
  let profileCount = 0;

  for (const profile of profiles) {
    const paths = profilePaths(browser, profile.dir);
    profileCount++;
    const [cache, history, cookies] = await Promise.all([
      measureMany(paths.cacheDirs.filter((p) => fsSync.existsSync(p))),
      measureMany(paths.historyFiles.filter((p) => fsSync.existsSync(p))),
      measureMany(paths.cookieFiles.filter((p) => fsSync.existsSync(p)))
    ]);
    category.cache.bytes += cache.bytes;
    category.cache.files += cache.files;
    category.history.bytes += history.bytes;
    category.history.files += history.files;
    category.cookies.bytes += cookies.bytes;
    category.cookies.files += cookies.files;
  }

  return {
    id: browser.id,
    name: browser.name,
    process: browser.process,
    running,
    profiles: profileCount,
    historySupported: browser.layout !== 'firefox',
    categories: category,
    totalBytes: category.cache.bytes + category.history.bytes + category.cookies.bytes
  };
}

async function scanBrowserPrivacy() {
  const running = await runningProcessNames();
  const browsers = [];

  for (const browser of browserDefinitions()) {
    if (!fsSync.existsSync(browser.root)) continue;
    const runningHere = running.names.has(browser.process);
    const inspected = await inspectBrowser(browser, runningHere);
    if (inspected) browsers.push(inspected);
  }

  const totals = browsers.reduce((acc, browser) => {
    acc.cacheBytes += browser.categories.cache.bytes;
    acc.historyBytes += browser.categories.history.bytes;
    acc.cookieBytes += browser.categories.cookies.bytes;
    acc.totalBytes += browser.totalBytes;
    return acc;
  }, { cacheBytes: 0, historyBytes: 0, cookieBytes: 0, totalBytes: 0 });

  return { success: true, browsers, totals, processCheckKnown: running.known };
}

function normalizeCategories(input) {
  const source = input && typeof input === 'object' ? input : {};
  return {
    cache: source.cache === true,
    history: source.history === true,
    cookies: source.cookies === true
  };
}

async function removePath(target) {
  try {
    await fs.rm(target, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Deletes the selected categories. `browserIds` may be empty/null to target
 * every discovered browser, which is what the on-exit task uses.
 */
async function cleanBrowserPrivacy(browserIds, categoriesInput) {
  const categories = normalizeCategories(categoriesInput);
  if (!categories.cache && !categories.history && !categories.cookies) {
    return { success: false, error: 'no_categories', cleanedBytes: 0 };
  }

  const wanted = Array.isArray(browserIds) && browserIds.length
    ? new Set(browserIds)
    : null;
  const running = await runningProcessNames();
  const results = [];
  const skippedRunning = [];
  const errors = [];
  let cleanedBytes = 0;
  let removedFiles = 0;
  let removedFolders = 0;

  for (const browser of browserDefinitions()) {
    if (wanted && !wanted.has(browser.id)) continue;
    if (!fsSync.existsSync(browser.root)) continue;

    if (running.names.has(browser.process)) {
      skippedRunning.push(browser.name);
      continue;
    }

    const profiles = await discoverProfiles(browser);
    let browserBytes = 0;
    let browserFiles = 0;
    let browserFolders = 0;

    for (const profile of profiles) {
      const paths = profilePaths(browser, profile.dir);

      if (categories.cache) {
        for (const dir of paths.cacheDirs) {
          if (!isInside(profile.root, dir) || !fsSync.existsSync(dir)) continue;
          if (!(await isSafeCacheFolder(dir))) {
            errors.push({ browser: browser.id, path: dir, reason: 'unsafe_folder' });
            continue;
          }
          const measured = await measurePath(dir);
          if (await removePath(dir)) {
            browserBytes += measured.bytes;
            browserFiles += measured.files;
            browserFolders++;
          }
        }
      }

      const fileGroups = [];
      if (categories.history) fileGroups.push(...paths.historyFiles);
      if (categories.cookies) fileGroups.push(...paths.cookieFiles);

      for (const file of fileGroups) {
        if (!isInside(profile.root, file) || !fsSync.existsSync(file)) continue;
        const measured = await measurePath(file);
        if (await removePath(file)) {
          browserBytes += measured.bytes;
          browserFiles += measured.files;
        }
      }
    }

    cleanedBytes += browserBytes;
    removedFiles += browserFiles;
    removedFolders += browserFolders;
    results.push({
      id: browser.id,
      name: browser.name,
      bytes: browserBytes,
      files: browserFiles,
      folders: browserFolders
    });
  }

  return {
    success: true,
    cleanedBytes,
    cleanedFormatted: formatBytes(cleanedBytes),
    removedFiles,
    removedFolders,
    browsers: results,
    skippedRunning,
    errors
  };
}

/** Entry point used by the clean-up-on-exit task. */
async function cleanBrowserOnExit(settings) {
  const categories = {
    cache: Boolean(settings && settings.browserCleanupCache),
    history: Boolean(settings && settings.browserCleanupHistory),
    cookies: Boolean(settings && settings.browserCleanupCookies)
  };
  if (!categories.cache && !categories.history && !categories.cookies) {
    return { success: true, skipped: true, cleanedBytes: 0 };
  }
  const result = await cleanBrowserPrivacy(null, categories);
  return { ...result, categories };
}

module.exports = {
  scanBrowserPrivacy,
  cleanBrowserPrivacy,
  cleanBrowserOnExit,
  // Exported for tests and for the on-exit log line.
  isInside,
  normalizeCategories
};
