const { mt } = require('../i18n');

const UNIT_KEYS = ['unit_bytes', 'unit_kb', 'unit_mb', 'unit_gb', 'unit_tb', 'unit_pb'];
const UNIT_FALLBACK = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];

/** Localised size unit, falling back to the standard symbol when a locale lacks it. */
function sizeUnit(i) {
  const key = UNIT_KEYS[i];
  const localized = mt(key);
  return localized && localized !== key ? localized : UNIT_FALLBACK[i];
}

function formatBytes(bytes, decimals = 1) {
  const value = Number(bytes) || 0;
  if (value <= 0) return '0 ' + sizeUnit(0);
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const i = Math.min(Math.floor(Math.log(value) / Math.log(k)), UNIT_KEYS.length - 1);
  return parseFloat((value / Math.pow(k, i)).toFixed(dm)) + ' ' + sizeUnit(i);
}

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const { execFile } = require('child_process');

/**
 * Returns the current Windows account and its true administrative capability.
 *
 * Two very different situations are easy to confuse and must stay separate:
 *
 *  - `adminMember` the account belongs to the built-in Administrators group, so
 *    it can still obtain full rights (on a typical home PC).
 *  - `elevated` this process already holds a full Administrator token.
 *
 * Group membership is resolved through the well-known SID S-1-5-32-544 and never
 * through the group *name*, because that name is localized ("Administrateurs",
 * "Administratoren", ...) and `net localgroup Administrators` simply fails on a
 * French or German machine. `$id.Groups` yields localized NTAccount objects, so
 * each entry is translated to its SecurityIdentifier first.
 *
 * A standard school/managed account is not in that SID at all, which is exactly
 * how we can tell the user "no amount of relaunching will help here".
 */
function getAccountInfo() {
  if (process.platform !== 'win32') {
    const root = typeof process.getuid === 'function' && process.getuid() === 0;
    return Promise.resolve({
      user: process.env.USER || process.env.USERNAME || 'user',
      platform: process.platform,
      elevated: root,
      adminMember: root,
      uacEnabled: false,
      canElevate: root,
      needsPrompt: false,
      accountType: root ? 'admin' : 'standard'
    });
  }

  if (accountCache) return Promise.resolve(accountCache);
  // A failed probe is cached briefly: without this, every later caller (a clean,
  // a scan, the health probe) spawns its own PowerShell and the 30 s timeout
  // piles up. It still retries soon, so a one-off hiccup self-heals.
  if (accountFailAt && Date.now() - accountFailAt < ACCOUNT_FAIL_TTL_MS) {
    return Promise.resolve(failureInfo());
  }

  const script = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "$id = [Security.Principal.WindowsIdentity]::GetCurrent()",
    "$p = New-Object Security.Principal.WindowsPrincipal($id)",
    "$elevated = $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
    // Membership is read from `whoami /groups` and matched on the well-known SID.
    // Three reasons this is the right way:
    //   - the group *name* is localized ("Administrateurs", "Administratoren"),
    //     so `net localgroup Administrators` fails outside English Windows;
    //   - [WindowsIdentity].Groups silently omits deny-only groups, which is
    //     exactly where a non-elevated admin token keeps S-1-5-32-544;
    //   - whoami is called by absolute path because a packaged Electron app runs
    //     with a trimmed PATH that does not contain System32.
    // The SID itself is never localized, so this works on any language.
    // `cmd /c` with a quoted absolute path: PowerShell can mis-resolve the call
    // operator for an external .exe path inside a packaged Electron process.
    "$wg = Join-Path $env:SystemRoot 'System32\\whoami.exe'",
    "$tokenGroups = cmd /c \"\"\"$wg\"\" /groups\" 2>&1 | Out-String",
    "$adminMember = $tokenGroups.Contains('S-1-5-32-544')",
    "$uacEnabled = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System').EnableLUA -eq 1",
    "[pscustomobject]@{",
    "  user = $id.Name",
    "  elevated = $elevated",
    "  adminMember = $adminMember",
    "  uacEnabled = $uacEnabled",
    "} | ConvertTo-Json -Compress"
    // Newline separated: the @{ ... } hash literal cannot survive '; ' joins.
  ].join('\n');

  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: 30000, windowsHide: true, encoding: 'utf8' },
      (err, stdout) => {
        let parsed = null;
        try {
          parsed = JSON.parse(String(stdout || '').trim());
        } catch {
          parsed = null;
        }

        if (!parsed) {
          // PowerShell unavailable or blocked: never claim the account is admin.
          accountFailAt = Date.now();
          resolve(failureInfo());
          return;
        }

        const elevated = !!parsed.elevated;
        const adminMember = !!parsed.adminMember;
        const uacEnabled = !!parsed.uacEnabled;

        const info = {
          user: String(parsed.user || '').trim(),
          platform: process.platform,
          elevated,
          adminMember,
          uacEnabled,
          // A standard account can never gain admin rights on its own.
          canElevate: adminMember,
          // Relaunching will trigger a UAC consent prompt.
          needsPrompt: adminMember && !elevated && uacEnabled,
          accountType: adminMember ? 'admin' : 'standard',
          probeFailed: false
        };

        accountCache = info;
        accountFailAt = 0;
        resolve(info);
      }
    );
  });
}

let accountCache = null;
let accountFailAt = 0;
const ACCOUNT_FAIL_TTL_MS = 30 * 1000;

/** Conservative answer used when the Windows probe cannot be read. */
function failureInfo() {
  return {
    user: process.env.USERNAME || 'user',
    platform: process.platform,
    elevated: false,
    adminMember: false,
    uacEnabled: false,
    canElevate: false,
    needsPrompt: false,
    accountType: 'unknown',
    probeFailed: true
  };
}

/**
 * True when the current process runs with an elevated (Administrator) token.
 * Needed to know whether locked system files, the registry and startup entries
 * can actually be modified.
 */
function isElevated() {
  return getAccountInfo().then((info) => info.elevated);
}

module.exports = {
  formatBytes,
  escapeHtml,
  isElevated,
  getAccountInfo
};
