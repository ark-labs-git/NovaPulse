const { execFile, spawn } = require('child_process');
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { formatBytes, isElevated } = require('./utils');
const { mt } = require('../i18n');

/**
 * Runs a PowerShell script.
 *
 * The script is passed as its own argv element through execFile, which bypasses
 * cmd.exe entirely. Building a `-Command "<script>"` string instead breaks as soon
 * as the script contains newlines, `$` variables or nested quotes, because cmd.exe
 * re-parses and mangles the argument.
 */
function runPowerShell(cmd, timeoutMs = 20000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 10 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        const out = (stdout || '').trim();
        const errOut = (stderr || '').trim();
        if (err) {
          resolve({ success: false, error: err.message, detail: errOut, stdout: out, stderr: errOut });
        } else {
          resolve({ success: true, stdout: out, stderr: errOut });
        }
      }
    );
  });
}

/**
 * Parses PowerShell ConvertTo-Json output. Returns null when the script failed or
 * produced nothing usable, so callers can surface a real error instead of silently
 * reporting "0 items".
 */
function parsePsJson(res, label) {
  if (!res.success) {
    const detail = res.detail || res.stderr || '';
    console.error(`[tools-manager] ${label} failed: ${res.error}${detail ? ' | ' + detail : ''}`);
    return { ok: false, error: detail || res.error };
  }
  if (!res.stdout) return { ok: true, list: [] };
  try {
    const data = JSON.parse(res.stdout);
    if (data === null || data === undefined) return { ok: true, list: [] };
    return { ok: true, list: Array.isArray(data) ? data : [data] };
  } catch (err) {
    console.error(`[tools-manager] ${label} returned unparsable JSON:`, res.stdout.slice(0, 400));
    return { ok: false, error: err.message };
  }
}

// ==========================================
// 1. GESTIONNAIRE DE DÉMARRAGE (STARTUP)
// ==========================================

async function listStartupPrograms() {
  const script = `
    $results = @()
    $roots = @(
      @{ Key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; Scope = 'Utilisateur' },
      @{ Key = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'; Scope = 'Machine' },
      @{ Key = 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'; Scope = 'Machine (32-bit)' }
    )
    foreach ($r in $roots) {
      if (Test-Path $r.Key) {
        $props = Get-ItemProperty -Path $r.Key -ErrorAction SilentlyContinue
        if ($props) {
          $props.PSObject.Properties | Where-Object { $_.Name -notmatch '^PS' } | ForEach-Object {
            $results += [PSCustomObject]@{
              Id = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($r.Key + '|' + $_.Name))
              Name = $_.Name
              Command = [string]$_.Value
              Location = $r.Key
              Scope = $r.Scope
              Type = 'registry'
              Enabled = $true
            }
          }
        }
      }
    }

    # Dossiers de démarrage
    $userStartup = [Environment]::GetFolderPath('Startup')
    $commonStartup = [Environment]::GetFolderPath('CommonStartup')
    $folders = @(
      @{ Path = $userStartup; Scope = 'Utilisateur' },
      @{ Path = $commonStartup; Scope = 'Machine' }
    )
    foreach ($f in $folders) {
      if (Test-Path $f.Path) {
        Get-ChildItem -Path $f.Path -File -ErrorAction SilentlyContinue | ForEach-Object {
          $results += [PSCustomObject]@{
            Id = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($_.FullName))
            Name = $_.BaseName
            Command = $_.FullName
            Location = $f.Path
            Scope = $f.Scope
            Type = 'folder'
            Enabled = $true
          }
        }
      }
    }

    $results | ConvertTo-Json -Compress -Depth 4
  `;

  try {
    const res = await runPowerShell(script, 15000);
    const parsed = parsePsJson(res, 'listStartupPrograms');
    if (!parsed.ok) {
      return { success: false, error: parsed.error, items: [] };
    }
    return { success: true, count: parsed.list.length, items: parsed.list };
  } catch (err) {
    console.error('[tools-manager] listStartupPrograms error:', err.message);
    return { success: false, error: err.message, items: [] };
  }
}

async function removeStartupProgram(item) {
  try {
    if (!item) {
      return { success: false, error: mt('tm_bad_params') };
    }
    // Items come from PowerShell (PascalCase) or from the renderer (camelCase)
    const name = item.Name || item.name;
    const location = item.Location || item.location;
    const command = item.Command || item.command;
    const type = item.Type || item.type;

    if (!name || !location) {
      return { success: false, error: mt('tm_bad_params') };
    }

    if (type === 'registry') {
      const psKey = location
        .replace(/^HKEY_CURRENT_USER/i, 'HKCU:')
        .replace(/^HKEY_LOCAL_MACHINE/i, 'HKLM:');
      const cmd = `Remove-ItemProperty -Path '${psKey.replace(/'/g, "''")}' -Name '${name.replace(/'/g, "''")}' -ErrorAction SilentlyContinue`;
      await runPowerShell(cmd, 5000);
      return { success: true, message: mt('tm_startup_removed', { name }) };
    }

    if (type === 'folder' && command) {
      if (fsSync.existsSync(command)) {
        await fs.unlink(command);
        return { success: true, message: mt('tm_shortcut_removed', { name }) };
      }
      return { success: false, error: mt('tm_startup_file_missing') };
    }

    return { success: false, error: mt('tm_startup_type_unknown') };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// ==========================================
// 2. DÉSINSTALLATEUR D'APPLICATIONS
// ==========================================

async function listInstalledApps() {
  const script = `
    $keys = @(
      'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
      'HKLM:\\Software\\Wow6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
      'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
    )
    $apps = Get-ItemProperty -Path $keys -ErrorAction SilentlyContinue |
      Where-Object { $_.DisplayName -and $_.SystemComponent -ne 1 -and $_.ParentKeyName -eq $null } |
      Select-Object DisplayName, DisplayVersion, Publisher, InstallDate, EstimatedSize, UninstallString, QuietUninstallString, InstallLocation, PSPath |
      Sort-Object DisplayName

    $list = @()
    foreach ($a in $apps) {
      $list += [PSCustomObject]@{
        Id = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($a.PSPath))
        Name = [string]$a.DisplayName
        Version = [string]$a.DisplayVersion
        Publisher = [string]$a.Publisher
        InstallDate = [string]$a.InstallDate
        SizeBytes = if ($a.EstimatedSize) { [int64]$a.EstimatedSize * 1024 } else { 0 }
        UninstallString = [string]$a.UninstallString
        QuietUninstallString = [string]$a.QuietUninstallString
        InstallLocation = [string]$a.InstallLocation
      }
    }
    $list | ConvertTo-Json -Compress -Depth 4
  `;

  try {
    // Three registry hives plus a per-app object build. On a busy machine this
    // legitimately takes 20-30 s, and a timeout here would leave the search box
    // permanently empty, so the budget is generous.
    const res = await runPowerShell(script, 45000);
    const parsed = parsePsJson(res, 'listInstalledApps');
    if (!parsed.ok) {
      return { success: false, error: parsed.error, apps: [] };
    }
    const formatted = parsed.list.map((a) => ({
      ...a,
      formattedSize: a.SizeBytes > 0 ? formatBytes(a.SizeBytes) : ''
    }));
    return { success: true, count: formatted.length, apps: formatted };
  } catch (err) {
    console.error('[tools-manager] listInstalledApps error:', err.message);
    return { success: false, error: err.message, apps: [] };
  }
}

/**
 * Launches an installed application without a shell.
 *
 * The registry entry gives an install folder, not an executable, so the
 * candidates are collected from that folder and from the Start Menu shortcut
 * that carries the application's name. Nothing is spawned until the target has
 * been checked on disk, because a wrong path here would run an unrelated file.
 */
async function launchApp(app) {
  if (!app || !app.name) {
    return { success: false, error: 'missing_name' };
  }

  const name = String(app.name).trim();
  const installDir = String(app.installLocation || '').trim().replace(/^"|"$/g, '');

  const candidates = [];

  // 1. Executables sitting directly in the install folder.
  if (installDir) {
    for (const exe of ['Launcher.exe', 'launcher.exe', 'bin.exe', 'App.exe', 'app.exe', name + '.exe']) {
      candidates.push(path.join(installDir, exe));
    }
  }

  // 2. Start Menu shortcuts, resolved to their real target.
  const startMenus = [
    process.env.ProgramData && path.join(process.env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    process.env.APPDATA && path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
  ].filter(Boolean);

  const needle = name.toLowerCase();
  const shortcuts = [];
  for (const menu of startMenus) {
    let entries = [];
    try {
      entries = await fs.readdir(menu, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.name.toLowerCase().endsWith('.lnk')) continue;
      if (!entry.name.toLowerCase().includes(needle)) continue;
      shortcuts.push(path.join(menu, entry.name));
    }
  }

  if (shortcuts.length) {
    // Emit the shortcut paths as a proper PowerShell array of single-quoted
    // strings (backslashes stay literal, embedded quotes are doubled), then
    // resolve each .lnk to its target through the WScript.Shell COM object.
    const psPaths = shortcuts
      .map((p) => "'" + String(p).replace(/'/g, "''") + "'")
      .join(',');
    const script =
      "$ErrorActionPreference = 'SilentlyContinue'\n" +
      "$s = New-Object -ComObject WScript.Shell\n" +
      "$paths = @(" + psPaths + ")\n" +
      "$out = @()\nforeach ($p in $paths) {\n" +
      "  $t = $s.CreateShortcut($p).TargetPath\n" +
      "  if ($t -and (Test-Path -LiteralPath $t)) { $out += $t }\n" +
      "}\n$out | Select-Object -First 1";
    try {
      const res = await runPowerShell(script, 15000);
      const target = res.success
        ? String(res.stdout || '').trim().split(/\r?\n/).filter(Boolean)[0]
        : '';
      if (target) candidates.unshift(target);
    } catch {
      // The COM shortcut lookup is best effort; the install folder remains.
    }
  }

  for (const candidate of candidates) {
    try {
      const stat = await fs.stat(candidate);
      if (!stat.isFile()) continue;
    } catch {
      continue;
    }
    try {
      const child = spawn(candidate, [], { detached: true, stdio: 'ignore' });
      // spawn() reports EACCES/EBUSY/antivirus blocks as an async 'error' event,
      // which a surrounding try/catch cannot see. Wait for 'spawn' so a failed
      // launch never becomes an uncaught exception in the main process.
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      child.unref();
      return { success: true, launched: candidate };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  return { success: false, error: 'not_found' };
}

function parseWindowsCommandLine(commandLine) {
  const text = String(commandLine || '');
  const args = [];
  let i = 0;
  while (i < text.length) {
    while (i < text.length && /\s/.test(text[i])) i++;
    if (i >= text.length) break;

    let value = '';
    let quoted = false;
    while (i < text.length) {
      if (!quoted && /\s/.test(text[i])) break;
      let backslashes = 0;
      while (text[i] === '\\') {
        backslashes++;
        i++;
      }
      if (text[i] === '"') {
        value += '\\'.repeat(Math.floor(backslashes / 2));
        if (backslashes % 2) {
          value += '"';
        } else if (quoted && text[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = !quoted;
        }
        i++;
        continue;
      }
      value += '\\'.repeat(backslashes);
      if (i >= text.length || (!quoted && /\s/.test(text[i]))) break;
      value += text[i++];
    }
    args.push(value);
    while (i < text.length && /\s/.test(text[i])) i++;
  }
  return args;
}

async function uninstallApp(uninstallString, quiet = false) {
  if (!uninstallString) {
    return { success: false, error: mt('tm_uninstall_cmd_missing') };
  }
  const expanded = String(uninstallString).trim().replace(/%([^%]+)%/g, (match, key) => {
    const envName = Object.keys(process.env).find(name => name.toLowerCase() === key.toLowerCase());
    return envName ? process.env[envName] : match;
  });
  const args = parseWindowsCommandLine(expanded);
  const executable = args.shift();
  if (!executable) return { success: false, error: mt('tm_uninstall_cmd_missing') };

  const executableName = path.basename(executable).toLowerCase();
  if (executableName === 'msiexec' || executableName === 'msiexec.exe') {
    if (quiet && !args.some(arg => /^\/(?:q[nbrf]|qb!?)/i.test(arg))) args.push('/qb!');
  }

  return new Promise((resolve) => {
    let child;
    try {
      // Registry uninstall commands are parsed as argv and launched without a
      // shell, so metacharacters in a path or argument cannot become commands.
      child = spawn(executable, args, { windowsHide: false, stdio: 'ignore' });
    } catch (error) {
      resolve({ success: false, error: error.message });
      return;
    }
    child.once('error', error => resolve({ success: false, error: error.message }));
    child.once('spawn', () => {
      child.unref();
      resolve({ success: true, message: mt('tm_uninstall_started') });
    });
  });
}

async function findAppLeftovers(appName) {
  if (!appName || appName.trim().length < 3) {
    return { success: true, leftovers: [] };
  }

  const cleanQuery = appName.trim().toLowerCase();
  const searchRoots = [
    path.join(os.homedir(), 'AppData', 'Local'),
    path.join(os.homedir(), 'AppData', 'Roaming'),
    process.env.ProgramData || 'C:\\ProgramData'
  ];

  const found = [];
  for (const root of searchRoots) {
    try {
      const entries = await fs.readdir(root, { withFileTypes: true });
      for (const e of entries) {
        if (e.isDirectory() && e.name.toLowerCase().includes(cleanQuery)) {
          const fullPath = path.join(root, e.name);
          const size = await getDirSize(fullPath);
          found.push({
            name: e.name,
            path: fullPath,
            root: path.basename(root),
            size,
            formattedSize: formatBytes(size)
          });
        }
      }
    } catch {
      // Ignorer les erreurs d'accès
    }
  }

  return { success: true, leftovers: found };
}

/**
 * Clears cache folders for an application.
 * Searches in %LOCALAPPDATA%/<app> and %APPDATA%/<app> and removes directories
 * that look like cache/temp folders.
 */
async function clearAppCache(appName) {
  if (!appName || appName.trim().length < 3) {
    return { success: true, cleaned: [], totalFreed: 0 };
  }

  const cleanQuery = appName.trim().toLowerCase();
  const searchRoots = [
    path.join(os.homedir(), 'AppData', 'Local'),
    path.join(os.homedir(), 'AppData', 'Roaming')
  ];

  const cacheFolderNames = [
    'cache', 'caches', 'temp', 'tmp', 'logs', 'log',
    'crash', 'crashes', 'minidumps', 'dumps',
    'shadercache', 'gpu_cache', 'code cache', 'gpuCache',
    'blob_storage', 'file_system', 'indexeddb', 'local storage',
    'session storage', 'service worker', 'worker'
  ];

  const cleaned = [];
  let totalFreed = 0;

  for (const root of searchRoots) {
    try {
      const entries = await fs.readdir(root, { withFileTypes: true });
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        const dirName = e.name.toLowerCase();
        if (!dirName.includes(cleanQuery)) continue;

        const fullPath = path.join(root, e.name);
        try {
          const subEntries = await fs.readdir(fullPath, { withFileTypes: true });
          for (const sub of subEntries) {
            if (!sub.isDirectory()) continue;
            const subName = sub.name.toLowerCase();
            const isCache = cacheFolderNames.some(c => subName === c || subName.includes(c) || subName.endsWith('_' + c) || subName.startsWith(c + '_'));
            if (isCache) {
              const cachePath = path.join(fullPath, sub.name);
              try {
                const stat = await fs.stat(cachePath);
                if (stat.isDirectory()) {
                  const size = await getDirSize(cachePath);
                  await fs.rm(cachePath, { recursive: true, force: true });
                  cleaned.push({
                    path: cachePath,
                    name: sub.name,
                    size,
                    formattedSize: formatBytes(size)
                  });
                  totalFreed += size;
                }
              } catch (err) {
                // Ignore errors (locked files, permissions, etc.)
              }
            }
          }
        } catch {
          // Ignore errors reading subdirectories
        }
      }
    } catch {
      // Ignore errors reading root
    }
  }

  return { success: true, cleaned, totalFreed, formattedTotal: formatBytes(totalFreed) };
}

/**
 * Calculates total size of a directory recursively.
 */
async function getDirSize(dirPath) {
  let total = 0;
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += await getDirSize(full);
      } else if (entry.isFile()) {
        try {
          const stat = await fs.stat(full);
          total += stat.size;
        } catch {
          // Ignore inaccessible files
        }
      }
    }
  } catch {
    // Ignore directory read errors
  }
  return total;
}

// ==========================================
// 3. RECHERCHE DE DOUBLONS (DUPLICATE FINDER)
// ==========================================

const DUPLICATE_DEFAULT_FOLDERS = ['downloads', 'documents', 'pictures', 'videos', 'desktop'];
const DUPLICATE_IGNORED_DIRS = new Set([
  '$recycle.bin',
  'system volume information',
  'node_modules'
]);
let lastDuplicateScan = null;

function duplicatePathKey(filePath) {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function getDefaultDuplicateFolders() {
  const folders = [];
  try {
    const electronApp = require('electron').app;
    if (electronApp && electronApp.isReady()) {
      for (const name of DUPLICATE_DEFAULT_FOLDERS) {
        try {
          folders.push(electronApp.getPath(name));
        } catch { /* use the home-folder fallback below */ }
      }
    }
  } catch { /* tools-manager is also exercised by plain Node tests */ }

  const fallbacks = ['Downloads', 'Documents', 'Pictures', 'Videos', 'Desktop']
    .map(name => path.join(os.homedir(), name));
  const seen = new Set();
  return folders.concat(fallbacks).filter(folder => {
    const key = duplicatePathKey(folder);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function hashDuplicateFile(filePath) {
  return new Promise((resolve) => {
    let hash;
    let stream;
    try {
      hash = crypto.createHash('sha256');
      stream = fsSync.createReadStream(filePath);
      stream.on('data', chunk => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
      stream.on('error', () => resolve(null));
    } catch {
      if (stream) stream.destroy();
      resolve(null);
    }
  });
}

async function mapWithConcurrency(items, limit, callback) {
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = index++;
      await callback(items[current]);
    }
  });
  await Promise.all(workers);
}

async function scanDuplicateFiles(customDirs = null) {
  lastDuplicateScan = null;
  const requested = Array.isArray(customDirs) && customDirs.length
    ? customDirs.filter(dir => typeof dir === 'string' && dir.trim())
    : getDefaultDuplicateFolders();
  const dirs = [];
  const uniqueRoots = new Set();
  for (const requestedDir of requested) {
    const absolute = path.resolve(requestedDir);
    const key = duplicatePathKey(absolute);
    if (!uniqueRoots.has(key)) {
      uniqueRoots.add(key);
      dirs.push(absolute);
    }
  }

  const fileMap = new Map();
  const directoryQueue = dirs.slice();
  const visitedDirectories = new Set();
  let scannedFolders = 0;
  let scannedFiles = 0;
  let scanErrors = 0;

  async function walkWorker() {
    while (directoryQueue.length) {
      const currentDir = directoryQueue.pop();
      const currentKey = duplicatePathKey(currentDir);
      if (visitedDirectories.has(currentKey)) continue;
      visitedDirectories.add(currentKey);
      try {
        const entries = await fs.readdir(currentDir, { withFileTypes: true });
        scannedFolders++;
        const files = [];
        for (const entry of entries) {
          const full = path.join(currentDir, entry.name);
          if (entry.isDirectory()) {
            const name = entry.name.toLowerCase();
            if (!DUPLICATE_IGNORED_DIRS.has(name) && !entry.name.startsWith('.')) {
              directoryQueue.push(full);
            }
          } else if (entry.isFile()) {
            files.push({ full, name: entry.name });
          }
        }
        await mapWithConcurrency(files, 16, async (file) => {
          try {
              const stat = await fs.stat(file.full);
              const key = duplicatePathKey(file.full);
              if (!fileMap.has(key)) {
                scannedFiles++;
                fileMap.set(key, {
                  path: file.full,
                  name: file.name,
                  size: stat.size,
                  mtimeMs: stat.mtimeMs,
                  ino: stat.ino,
                  dev: stat.dev
                });
              }
          } catch {
            scanErrors++;
          }
        });
      } catch {
        scanErrors++;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, dirs.length)) }, walkWorker));
  if (!scannedFolders) {
    return {
      success: false,
      error: 'dupes_scan_unavailable',
      scannedFolders,
      scannedFiles,
      scanErrors
    };
  }

  const bySize = new Map();
  for (const file of fileMap.values()) {
    if (!bySize.has(file.size)) bySize.set(file.size, []);
    bySize.get(file.size).push(file);
  }
  const candidates = Array.from(bySize.values()).filter(files => files.length > 1).flat();
  await mapWithConcurrency(candidates, 4, async (file) => {
    file.hash = await hashDuplicateFile(file.path);
  });

  const byHash = new Map();
  for (const file of candidates) {
    if (!file.hash) continue;
    if (!byHash.has(file.hash)) byHash.set(file.hash, []);
    byHash.get(file.hash).push(file);
  }

  const duplicateGroups = [];
  let totalWastedBytes = 0;
  for (const [hash, files] of byHash) {
    if (files.length < 2) continue;
    const size = files[0].size;
    const wasted = (files.length - 1) * size;
    totalWastedBytes += wasted;
    duplicateGroups.push({
      hash,
      sizeBytes: size,
      formattedSize: formatBytes(size),
      wastedFormatted: formatBytes(wasted),
      count: files.length,
      files: files.map(file => ({
        name: file.name,
        path: file.path,
        modified: new Date(file.mtimeMs).toLocaleString()
      }))
    });
  }
  duplicateGroups.sort((a, b) => ((b.count - 1) * b.sizeBytes) - ((a.count - 1) * a.sizeBytes));

  lastDuplicateScan = {
    paths: new Map(),
    groups: duplicateGroups.map(group => ({
      hash: group.hash,
      size: group.sizeBytes,
      members: group.files.map(file => duplicatePathKey(file.path))
    }))
  };
  const duplicatePaths = new Set(lastDuplicateScan.groups.flatMap(group => group.members));
  for (const file of candidates) {
    const key = duplicatePathKey(file.path);
    if (file.hash && duplicatePaths.has(key)) lastDuplicateScan.paths.set(key, file);
  }

  return {
    success: true,
    totalGroups: duplicateGroups.length,
    totalWastedBytes,
    totalWastedFormatted: formatBytes(totalWastedBytes),
    scannedFolders,
    scannedFiles,
    scanErrors,
    groups: duplicateGroups.slice(0, 50)
  };
}

async function isDuplicateFileUnchanged(file, expected) {
  try {
    const before = await fs.lstat(file.path);
    if (!before.isFile() || before.size !== expected.size ||
        before.mtimeMs !== expected.mtimeMs || before.ino !== expected.ino ||
        before.dev !== expected.dev) return false;
    const hash = await hashDuplicateFile(file.path);
    if (hash !== expected.hash) return false;
    const after = await fs.lstat(file.path);
    return after.isFile() && after.size === expected.size &&
      after.mtimeMs === expected.mtimeMs && after.ino === expected.ino &&
      after.dev === expected.dev;
  } catch {
    return false;
  }
}

async function deleteDuplicateFiles(filePaths = []) {
  if (!lastDuplicateScan || !Array.isArray(filePaths) || filePaths.length === 0) {
    return { success: false, error: 'dupes_rescan_required' };
  }

  const selected = new Set();
  for (const filePath of filePaths) {
    if (typeof filePath !== 'string' || !filePath.trim()) {
      return { success: false, error: 'dupes_rescan_required' };
    }
    selected.add(duplicatePathKey(filePath));
  }
  if ([...selected].some(key => !lastDuplicateScan.paths.has(key))) {
    return { success: false, error: 'dupes_rescan_required' };
  }

  let deletedCount = 0;
  let freedBytes = 0;
  for (const group of lastDuplicateScan.groups) {
    const selectedMembers = group.members.filter(key => selected.has(key));
    if (!selectedMembers.length) continue;

    const verifiedMembers = [];
    for (const key of group.members) {
      const record = lastDuplicateScan.paths.get(key);
      if (record && await isDuplicateFileUnchanged(record, record)) {
        verifiedMembers.push({ key, record });
      }
    }
    const hasUnselectedCopy = verifiedMembers.some(file => !selected.has(file.key));
    if (!hasUnselectedCopy) continue;

    for (const file of verifiedMembers) {
      if (!selected.has(file.key)) continue;
      try {
        await fs.unlink(file.record.path);
        deletedCount++;
        freedBytes += file.record.size;
      } catch (error) {
        console.error('[tools-manager] duplicate could not be deleted:', error.message);
      }
    }
  }

  const skippedCount = selected.size - deletedCount;
  return {
    success: true,
    deletedCount,
    skippedCount,
    freedFormatted: formatBytes(freedBytes),
    message: mt('tm_dupes_deleted', { count: deletedCount })
  };
}

// ==========================================
// 4. EFFACEUR DE DISQUE (DRIVE WIPER - PREMIUM)
// ==========================================

let isWiping = false;

async function wipeFreeSpace(driveLetter = 'C:') {
  if (isWiping) {
    return { success: false, error: mt('tm_wipe_busy') };
  }

  // The wipe creates a folder at the root of the drive and drives cipher.exe over
  // it, which requires an Administrator token. Check first so the user gets a
  // clear "restart as administrator" message instead of a raw cipher exit code.
  if (!(await isElevated())) {
    return { success: false, needsAdmin: true, error: mt('adv_action_admin') };
  }

  // The renderer may send an empty string when no drive is selected; refuse
  // anything that is not a single A-Z letter rather than wiping a bogus path.
  const letter = String(driveLetter || '').trim().charAt(0).toUpperCase();
  if (!/^[A-Z]$/.test(letter)) {
    return { success: false, error: mt('err_invalid_path') };
  }

  isWiping = true;
  const driveClean = letter + ':';
  const targetDir = path.join(driveClean, '\\', '__novapulse_wipe_temp__');

  try {
    if (!fsSync.existsSync(targetDir)) {
      await fs.mkdir(targetDir, { recursive: true });
    }

    // cipher.exe on Windows: the official Microsoft tool for wiping free space
    return new Promise((resolve) => {
      const child = spawn('cipher.exe', ['/w:' + targetDir], { windowsHide: true });

      child.on('close', async (code) => {
        isWiping = false;
        try {
          await fs.rmdir(targetDir);
        } catch (_e) {
          // Directory already removed
        }

        if (code === 0) {
          resolve({
            success: true,
            message: mt('tm_wipe_done', { drive: driveClean })
          });
        } else {
          resolve({
            success: false,
            error: mt('tm_wipe_exit_code', { code })
          });
        }
      });

      child.on('error', (err) => {
        isWiping = false;
        resolve({ success: false, error: err.message });
      });
    });
  } catch (err) {
    isWiping = false;
    return { success: false, error: err.message };
  }
}

// ==========================================
// 5. MISES À JOUR LOGICIELS (SOFTWARE UPDATER)
// ==========================================

const WINGET_PACKAGE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,255}$/;
const WINGET_SOURCE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const WINGET_SCAN_MAX_AGE_MS = 30 * 60 * 1000;
let lastScannedWingetUpdates = new Map();
let lastWingetScanAt = 0;

function runWinget(args, timeout = 60000) {
  return new Promise((resolve) => {
    execFile(
      'winget.exe',
      args,
      { windowsHide: true, timeout, maxBuffer: 10 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        resolve({
          success: !err,
          stdout: stdout || '',
          error: err && err.code === 'ENOENT'
            ? 'winget_unavailable'
            : (stderr || (err && err.message) || '').trim().slice(0, 300)
        });
      }
    );
  });
}

function parseWingetUpgradeTable(output) {
  const lines = String(output || '').split(/\r?\n/);
  if (/^no applicable upgrade found\.?$/i.test(lines.map(line => line.trim()).filter(Boolean).join(' '))) {
    return [];
  }
  let headers = null;
  let headerLineIndex = -1;
  for (let i = 0; i < lines.length; i++) {
    const columns = lines[i].trim().split(/\s{2,}|\t+/).map(value => value.trim().toLowerCase());
    if (columns.includes('id') && columns.includes('version') && columns.includes('available')) {
      headers = columns;
      headerLineIndex = i;
      break;
    }
  }
  if (!headers) return null;

  const indexes = {
    id: headers.indexOf('id'),
    version: headers.indexOf('version'),
    available: headers.indexOf('available'),
    source: headers.indexOf('source')
  };
  const updates = new Map();
  for (const line of lines.slice(headerLineIndex + 1)) {
    const columns = line.trim().split(/\s{2,}|\t+/).map(value => value.trim());
    if (columns.length <= Math.max(indexes.id, indexes.version, indexes.available)) continue;
    const packageId = columns[indexes.id];
    if (!WINGET_PACKAGE_ID_RE.test(packageId)) continue;
    const source = indexes.source >= 0 ? columns[indexes.source] : 'winget';
    const currentVersion = columns[indexes.version] || 'Unknown';
    const recommendedVersion = columns[indexes.available] || 'Unknown';
    if (!WINGET_SOURCE_RE.test(source) || !recommendedVersion || recommendedVersion === currentVersion) continue;
    updates.set(packageId.toLowerCase(), {
      name: columns[0] || packageId,
      packageId,
      source,
      currentVersion,
      recommendedVersion,
      publisher: '',
      isUpToDate: false
    });
  }
  return [...updates.values()];
}

async function scanSoftwareUpdates() {
  lastScannedWingetUpdates = new Map();
  lastWingetScanAt = 0;
  // Force a stable English table header so parsing does not depend on the
  // language configured in Windows. The installer remains WinGet's official one.
  const result = await runWinget([
    'upgrade',
    '--accept-source-agreements',
    '--disable-interactivity',
    '--output-locale',
    'en-US'
  ]);
  if (!result.success) {
    return {
      success: false,
      wingetUnavailable: result.error === 'winget_unavailable',
      error: result.error
    };
  }

  let updates;
  try {
    updates = parseWingetUpgradeTable(result.stdout);
  } catch (error) {
    return { success: false, error: error.message, updates: [] };
  }
  if (!updates) {
    return { success: false, error: 'unsupported_winget_output', updates: [] };
  }
  lastScannedWingetUpdates = new Map(updates.map(update => [update.packageId.toLowerCase(), update]));
  lastWingetScanAt = Date.now();

  return {
    success: true,
    count: updates.length,
    updates
  };
}

async function updateSoftwarePackage(packageId) {
  const safeId = typeof packageId === 'string' ? packageId.trim() : '';
  if (!WINGET_PACKAGE_ID_RE.test(safeId)) return { success: false, error: 'invalid_package' };
  const update = lastScannedWingetUpdates.get(safeId.toLowerCase());
  if (!update || Date.now() - lastWingetScanAt > WINGET_SCAN_MAX_AGE_MS) {
    return { success: false, error: 'rescan_required' };
  }

  const result = await runWinget([
    'upgrade',
    '--id', update.packageId,
    '--exact',
    '--source', update.source,
    '--accept-source-agreements',
    '--accept-package-agreements',
    '--disable-interactivity'
  ], 10 * 60 * 1000);

  if (!result.success) {
    return {
      success: false,
      wingetUnavailable: result.error === 'winget_unavailable',
      error: result.error
    };
  }
  lastScannedWingetUpdates.delete(update.packageId.toLowerCase());
  return { success: true, packageId: update.packageId };
}

module.exports = {
  listStartupPrograms,
  removeStartupProgram,
  listInstalledApps,
  launchApp,
  uninstallApp,
  findAppLeftovers,
  clearAppCache,
  scanDuplicateFiles,
  deleteDuplicateFiles,
  wipeFreeSpace,
  scanSoftwareUpdates,
  updateSoftwarePackage,
  parseWingetUpgradeTable,
  parseWindowsCommandLine
};
