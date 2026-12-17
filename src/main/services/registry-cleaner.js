const { execFile } = require('child_process');
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const os = require('os');
const { mt, getLang } = require('../i18n');
const { isElevated } = require('./utils');

/**
 * Runs a PowerShell script passed as its own argv element through execFile, so
 * cmd.exe never re-parses it. Building `-Command "<script>"` as a single string
 * breaks on newlines, `$` variables and nested quotes.
 */
function runPowerShell(cmd, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd],
      { timeout: timeoutMs, windowsHide: true, encoding: 'utf8' },
      (err, stdout, stderr) => {
        resolve({
          success: !err,
          error: err ? err.message : null,
          stdout: (stdout || '').trim(),
          stderr: (stderr || '').trim()
        });
      }
    );
  });
}

function cleanExecutablePath(rawPath) {
  if (!rawPath) return '';
  let p = rawPath.trim();
  if (p.startsWith('"')) {
    const endIdx = p.indexOf('"', 1);
    if (endIdx !== -1) {
      p = p.substring(1, endIdx);
    }
  } else {
    const spaceIdx = p.indexOf(' ');
    if (spaceIdx !== -1 && (p.toLowerCase().endsWith('.exe') || p.includes('.exe '))) {
      const exeIdx = p.toLowerCase().indexOf('.exe');
      if (exeIdx !== -1) {
        p = p.substring(0, exeIdx + 4);
      }
    }
  }
  return p.trim();
}

async function scanStartupEntries() {
  const issues = [];
  const script = `
    $roots = @(
      'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
    )
    $results = @()
    foreach ($r in $roots) {
      if (Test-Path $r) {
        $props = Get-ItemProperty -Path $r -ErrorAction SilentlyContinue
        if ($props) {
          $props.PSObject.Properties | Where-Object { $_.Name -notmatch '^PS' } | ForEach-Object {
            $results += [PSCustomObject]@{
              Root = $r
              Name = $_.Name
              Value = [string]$_.Value
            }
          }
        }
      }
    }
    $results | ConvertTo-Json -Compress
  `;

  try {
    const res = await runPowerShell(script, 10000);
    if (res.success && res.stdout) {
      const data = JSON.parse(res.stdout);
      const list = Array.isArray(data) ? data : [data];
      for (const item of list) {
        if (!item.Name || !item.Value) continue;
        const exePath = cleanExecutablePath(item.Value);
        if (exePath && path.isAbsolute(exePath) && !fsSync.existsSync(exePath)) {
          issues.push({
            id: 'startup_' + Buffer.from(item.Root + item.Name).toString('base64').substring(0, 16),
            category: mt('reg_issue_startup_obsolete'),
            key: item.Root.replace('HKCU:', 'HKEY_CURRENT_USER').replace('HKLM:', 'HKEY_LOCAL_MACHINE'),
            valueName: item.Name,
            valueData: item.Value,
            reason: mt('reg_issue_startup_missing'),
            description: mt('reg_issue_startup_missing_desc', { name: item.Name, path: exePath })
          });
        }
      }
    }
  } catch (e) {
    console.error('[registry-cleaner] scanStartupEntries error:', e.message);
  }
  return issues;
}

async function scanAppPaths() {
  const issues = [];
  const script = `
    $roots = @(
      'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths',
      'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths'
    )
    $results = @()
    foreach ($r in $roots) {
      if (Test-Path $r) {
        Get-ChildItem -Path $r -ErrorAction SilentlyContinue | ForEach-Object {
          $defaultVal = (Get-ItemProperty -Path $_.PSPath -Name '(default)' -ErrorAction SilentlyContinue).'(default)'
          if ($defaultVal) {
            $results += [PSCustomObject]@{
              Key = $_.PSPath
              Name = $_.PSChildName
              Value = [string]$defaultVal
            }
          }
        }
      }
    }
    $results | ConvertTo-Json -Compress
  `;

  try {
    const res = await runPowerShell(script, 12000);
    if (res.success && res.stdout) {
      const data = JSON.parse(res.stdout);
      const list = Array.isArray(data) ? data : [data];
      for (const item of list) {
        if (!item.Name || !item.Value) continue;
        const exePath = cleanExecutablePath(item.Value);
        if (exePath && path.isAbsolute(exePath) && !fsSync.existsSync(exePath)) {
          issues.push({
            id: 'apppath_' + Buffer.from(item.Key).toString('base64').substring(0, 16),
            category: mt('reg_issue_apppath_orphan'),
            key: item.Key.replace('Microsoft.PowerShell.Core\\Registry::', ''),
            valueName: '(Default)',
            valueData: item.Value,
            reason: mt('reg_issue_apppath_reason'),
            description: mt('reg_issue_apppath_desc', { name: item.Name, path: exePath })
          });
        }
      }
    }
  } catch (e) {
    console.error('[registry-cleaner] scanAppPaths error:', e.message);
  }
  return issues;
}

async function scanSharedDlls() {
  const issues = [];
  const script = `
    $key = 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\SharedDLLs'
    $results = @()
    if (Test-Path $key) {
      $props = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue
      if ($props) {
        $props.PSObject.Properties | Where-Object { $_.Name -notmatch '^PS' } | ForEach-Object {
          $results += [PSCustomObject]@{
            Name = $_.Name
            Count = [string]$_.Value
          }
        }
      }
    }
    $results | ConvertTo-Json -Compress
  `;

  try {
    const res = await runPowerShell(script, 10000);
    if (res.success && res.stdout) {
      const data = JSON.parse(res.stdout);
      const list = Array.isArray(data) ? data : [data];
      for (const item of list) {
        if (!item.Name) continue;
        if (path.isAbsolute(item.Name) && !fsSync.existsSync(item.Name)) {
          issues.push({
            id: 'shareddll_' + Buffer.from(item.Name).toString('base64').substring(0, 16),
            category: mt('reg_issue_dll_missing'),
            key: 'HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\SharedDLLs',
            valueName: item.Name,
            valueData: item.Count || '1',
            reason: mt('reg_issue_dll_missing_desc'),
            description: mt('reg_issue_dll_missing_detail', { name: item.Name })
          });
        }
      }
    }
  } catch (e) {
    console.error('[registry-cleaner] scanSharedDlls error:', e.message);
  }
  return issues;
}

async function scanMuiCache() {
  const issues = [];
  const script = `
    $key = 'HKCU:\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache'
    $results = @()
    if (Test-Path $key) {
      $props = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue
      if ($props) {
        $props.PSObject.Properties | Where-Object { $_.Name -like '*.ApplicationCompany*' -or $_.Name -like '*.FriendlyAppName*' } | Select-Object -First 60 | ForEach-Object {
          $results += [PSCustomObject]@{
            Name = $_.Name
            Value = [string]$_.Value
          }
        }
      }
    }
    $results | ConvertTo-Json -Compress
  `;

  try {
    const res = await runPowerShell(script, 10000);
    if (res.success && res.stdout) {
      const data = JSON.parse(res.stdout);
      const list = Array.isArray(data) ? data : [data];
      for (const item of list) {
        if (!item.Name) continue;
        const cleanName = item.Name.replace(/\.(ApplicationCompany|FriendlyAppName)$/i, '');
        if (path.isAbsolute(cleanName) && !fsSync.existsSync(cleanName)) {
          issues.push({
            id: 'muicache_' + Buffer.from(item.Name).toString('base64').substring(0, 16),
            category: mt('reg_issue_mui_cache'),
            key: 'HKEY_CURRENT_USER\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache',
            valueName: item.Name,
            valueData: item.Value,
            reason: mt('reg_issue_mui_cache_desc'),
            description: mt('reg_issue_mui_cache_detail', { name: cleanName })
          });
        }
      }
    }
  } catch (e) {
    console.error('[registry-cleaner] scanMuiCache error:', e.message);
  }
  return issues;
}

let lastScanIssues = [];

async function scanRegistryErrors() {
  const startTime = Date.now();
  try {
    const [startups, appPaths, sharedDlls, muiCaches] = await Promise.all([
      scanStartupEntries(),
      scanAppPaths(),
      scanSharedDlls(),
      scanMuiCache()
    ]);

    const all = [...startups, ...appPaths, ...sharedDlls, ...muiCaches];
    lastScanIssues = all;

    return {
      success: true,
      durationMs: Date.now() - startTime,
      totalCount: all.length,
      categories: {
        startup: startups.length,
        appPaths: appPaths.length,
        sharedDlls: sharedDlls.length,
        muiCache: muiCaches.length
      },
      issues: all
    };
  } catch (err) {
    console.error('[registry-cleaner] scanRegistryErrors fatal:', err);
    return {
      success: false,
      error: err.message,
      issues: []
    };
  }
}

async function createRegistryBackup(issuesToBackup) {
  const date = new Date();
  const dateStr = date.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const desktop = path.join(os.homedir(), 'Desktop');
  let backupDir = desktop;

  try {
    await fs.access(desktop);
  } catch {
    backupDir = os.tmpdir();
  }

  const backupPath = path.join(backupDir, `NovaPulse_Registry_Backup_${dateStr}.reg`);

  let regFileContent = 'Windows Registry Editor Version 5.00\r\n\r\n';
  regFileContent += mt('reg_backup_header', { date: date.toLocaleString(getLang()) });

  const grouped = {};
  for (const item of issuesToBackup) {
    if (!grouped[item.key]) grouped[item.key] = [];
    grouped[item.key].push(item);
  }

  for (const [keyPath, items] of Object.entries(grouped)) {
    regFileContent += `[${keyPath}]\r\n`;
    for (const item of items) {
      const safeValName = item.valueName === '(Default)' ? '@' : `"${item.valueName.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
      const safeValData = `"${(item.valueData || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
      regFileContent += `${safeValName}=${safeValData}\r\n`;
    }
    regFileContent += '\r\n';
  }

  await fs.writeFile(backupPath, regFileContent, 'utf8');
  return backupPath;
}

async function cleanRegistryErrors(issueIds = []) {
  if (!lastScanIssues || lastScanIssues.length === 0) {
    return { success: false, error: mt('reg_no_scan') };
  }

  // Repairing HKLM keys needs an Administrator token. Without it every
  // Remove-ItemProperty below silently fails on `-ErrorAction SilentlyContinue`,
  // and the old code still reported a successful clean - a lie. Refuse up front
  // so the UI can offer "restart as administrator" instead.
  if (!(await isElevated())) {
    return { success: false, needsAdmin: true, error: mt('adv_action_admin') };
  }

  const toClean = issueIds.length === 0
    ? lastScanIssues
    : lastScanIssues.filter(i => issueIds.includes(i.id));

  if (toClean.length === 0) {
    return { success: false, error: mt('reg_no_selection') };
  }

  let backupPath = null;
  try {
    backupPath = await createRegistryBackup(toClean);
  } catch (err) {
    console.warn('[registry-cleaner] Backup creation failed, aborting cleaning for safety:', err);
    return { success: false, error: mt('reg_backup_failed') + err.message };
  }

  let cleanedCount = 0;
  for (const item of toClean) {
    try {
      const psKey = item.key
        .replace(/^HKEY_CURRENT_USER/i, 'HKCU:')
        .replace(/^HKEY_LOCAL_MACHINE/i, 'HKLM:')
        .replace(/'/g, "''");

      let deleteCmd = '';
      if (item.valueName === '(Default)') {
        deleteCmd = `Set-ItemProperty -Path '${psKey}' -Name '(default)' -Value '' -ErrorAction SilentlyContinue`;
      } else {
        deleteCmd = `Remove-ItemProperty -Path '${psKey}' -Name '${item.valueName.replace(/'/g, "''")}' -ErrorAction SilentlyContinue`;
      }

      const res = await runPowerShell(deleteCmd, 5000);
      if (res.success) cleanedCount++;
    } catch (e) {
      console.error(`[registry-cleaner] Failed to remove ${item.key}\\${item.valueName}:`, e.message);
    }
  }

  lastScanIssues = lastScanIssues.filter(i => !toClean.some(c => c.id === i.id));

  return {
    success: true,
    cleanedCount,
    backupPath,
    message: mt('reg_repaired_count', { count: cleanedCount })
  };
}

module.exports = {
  scanRegistryErrors,
  cleanRegistryErrors,
  createRegistryBackup
};
