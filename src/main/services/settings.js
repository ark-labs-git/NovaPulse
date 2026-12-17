const fs = require('fs').promises;
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { mt } = require('../i18n');
const { normalize: normalizePalette } = require('../../shared/palettes');

const CONFIG_PATH = path.join(os.homedir(), '.novapulse-config.json');
const LOGS_PATH = path.join(os.homedir(), '.novapulse-logs.json');

function runExecutable(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) {
        const details = String(stderr || stdout || '').trim();
        if (details) err.message = details;
        reject(err);
        return;
      }
      resolve(stdout || '');
    });
  });
}

const DEFAULT_CONFIG = {
  theme: 'dark',
  // Monochrome keeps the original black-and-white look; the other palettes add
  // a premium accent colour on top of the dark/light mode.
  palette: 'monochrome',
  startup: true,
  language: 'auto',
  // Power plan that was active before Turbo was enabled. Persisted so turning
  // Turbo off after a restart restores the user's own plan, not only Balanced.
  turboPreviousPlan: null,
  // Background junk monitor: safe temporary-file clean-up, disabled until the
  // user opts in. The interval is persisted so a restart keeps the cadence.
  autoClean: false,
  autoCleanThresholdMB: 1024,
  autoCleanIntervalMinutes: 120,
  lastAutoCleanAt: 0,
  // Scheduled cleaning: a user-chosen local time, independent from the junk
  // monitor. `scheduledCleanDay` is a weekday (0 = Sunday) or a day of month.
  scheduledCleanEnabled: false,
  scheduledCleanFrequency: 'daily',
  scheduledCleanDay: 1,
  scheduledCleanTime: '03:00',
  lastScheduledCleanAt: 0,
  // Low-disk guard: notify once when free space falls under the threshold.
  lowDiskGuardEnabled: false,
  lowDiskThresholdGB: 10,
  lastLowDiskAlertAt: 0,
  // Browser privacy: only the selected categories are ever removed. Cookies
  // are opt-in because cleaning them signs the user out of websites.
  browserCleanupOnExit: false,
  browserCleanupCache: true,
  browserCleanupHistory: false,
  browserCleanupCookies: false,
  lastBrowserCleanupAt: 0,
  // Background alerts: on by default, quiet, and never more than hourly.
  watchdogEnabled: true,
  watchdogIntervalMinutes: 15,
  watchdogDndUntil: 0,
  // Top-left of the collapsed floating quick panel; null = default spot.
  quickPanelPos: null,
  // Hidden on first launch, but a stored `true` is always honoured so the
  // "show the panel at launch" setting survives updates.
  quickPanelAutoShow: false,
  gamingAutoModeEnabled: false,
  gamingModeActive: false,
  gamingTurboApplied: false,
  gamingGames: [],
  gamingSessions: []
};

const SCHEDULE_FREQUENCIES = ['daily', 'weekly', 'monthly'];

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function normalizeScheduleTime(value) {
  const text = String(value == null ? '' : value).trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : DEFAULT_CONFIG.scheduledCleanTime;
}

async function readConfig() {
  try {
    const data = await fs.readFile(CONFIG_PATH, 'utf8');
    const config = JSON.parse(data);
    // Only fall back to the default when no language was ever chosen; an
    // explicit selection (including French) must survive across launches.
    if (!config.language) config.language = DEFAULT_CONFIG.language;
    // Ignore a palette id written by an older/newer build instead of leaving the
    // app with unstyled accent tokens.
    config.palette = normalizePalette(config.palette);
    return { ...DEFAULT_CONFIG, ...config };
  } catch (_e) {
    // Missing file on first launch
  }
  return {
    ...DEFAULT_CONFIG,
    language: DEFAULT_CONFIG.language
  };
}

async function writeConfig(config) {
  try {
    await fs.writeFile(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
  } catch (e) {
    console.error('[settings] writeConfig error:', e);
  }
}

async function readLogs() {
  try {
    const data = await fs.readFile(LOGS_PATH, 'utf8');
    return JSON.parse(data);
  } catch (_e) {
    // No logs yet
  }
  return [];
}

async function writeLogs(logs) {
  try {
    await fs.writeFile(LOGS_PATH, JSON.stringify(logs.slice(-200), null, 2), 'utf8');
  } catch (e) {
    console.error('[settings] writeLogs error:', e);
  }
}

async function addLogEntry(level, message) {
  const logs = await readLogs();
  logs.push({
    timestamp: new Date().toISOString(),
    level,
    message
  });
  await writeLogs(logs);
}

async function getSettings() {
  return await readConfig();
}

async function setSetting(key, value) {
  const config = await readConfig();

  if (key === 'watchdogEnabled' || key === 'quickPanelAutoShow' ||
      key === 'gamingAutoModeEnabled' || key === 'gamingModeActive' || key === 'gamingTurboApplied' ||
      key === 'autoClean' || key === 'scheduledCleanEnabled' ||
      key === 'lowDiskGuardEnabled' || key === 'browserCleanupOnExit' ||
      key === 'browserCleanupCache' || key === 'browserCleanupHistory' ||
      key === 'browserCleanupCookies') {
    value = Boolean(value);
  }
  if (key === 'watchdogIntervalMinutes') {
    // Clamped rather than trusted: an absurd interval would either spam the
    // user or silently disable the feature.
    value = clampNumber(value, 5, 240, DEFAULT_CONFIG.watchdogIntervalMinutes);
  }
  if (key === 'autoCleanThresholdMB') {
    value = clampNumber(value, 100, 102400, DEFAULT_CONFIG.autoCleanThresholdMB);
  }
  if (key === 'autoCleanIntervalMinutes') {
    value = clampNumber(value, 15, 1440, DEFAULT_CONFIG.autoCleanIntervalMinutes);
  }
  if (key === 'lowDiskThresholdGB') {
    value = clampNumber(value, 1, 100, DEFAULT_CONFIG.lowDiskThresholdGB);
  }
  if (key === 'scheduledCleanFrequency') {
    value = SCHEDULE_FREQUENCIES.includes(value) ? value : DEFAULT_CONFIG.scheduledCleanFrequency;
  }
  if (key === 'scheduledCleanDay') {
    // Weekly accepts Sunday..Saturday, monthly accepts 1..28 so the task exists
    // in every month (no silent skip in February).
    const frequency = config.scheduledCleanFrequency === 'weekly' ? 'weekly' : 'monthly';
    value = frequency === 'weekly'
      ? clampNumber(value, 0, 6, DEFAULT_CONFIG.scheduledCleanDay)
      : clampNumber(value, 1, 28, DEFAULT_CONFIG.scheduledCleanDay);
  }
  if (key === 'scheduledCleanTime') value = normalizeScheduleTime(value);
  if (key === 'watchdogDndUntil' || key === 'lastAutoCleanAt' ||
      key === 'lastScheduledCleanAt' || key === 'lastLowDiskAlertAt' ||
      key === 'lastBrowserCleanupAt') {
    const n = Number(value);
    value = Number.isFinite(n) && n > 0 ? n : 0;
  }
  if (key === 'quickPanelPos') {
    if (value && typeof value === 'object' &&
        Number.isFinite(Number(value.x)) && Number.isFinite(Number(value.y))) {
      value = { x: Math.round(Number(value.x)), y: Math.round(Number(value.y)) };
    } else {
      value = null;
    }
  }
  if (key === 'palette') value = normalizePalette(value);
  if (key === 'turboPreviousPlan') {
    const guid = typeof value === 'string' ? value.trim().toLowerCase() : '';
    value = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(guid)
      ? guid
      : null;
  }
  if (key === 'gamingGames') {
    value = Array.isArray(value)
      ? value.filter(game => game && typeof game.path === 'string' && path.isAbsolute(game.path) &&
        path.extname(game.path).toLowerCase() === '.exe' && typeof game.name === 'string')
        .slice(0, 100)
        .map(game => ({ path: path.resolve(game.path), name: game.name.slice(0, 120) }))
      : [];
  }
  if (key === 'gamingSessions') {
    value = Array.isArray(value) ? value.filter(session => session && typeof session === 'object').slice(0, 30) : [];
  }

  const ALLOWED_KEYS = [
    'theme',
    'palette',
    'startup',
    'language',
    'turboPreviousPlan',
    'autoClean',
    'autoCleanThresholdMB',
    'autoCleanIntervalMinutes',
    'lastAutoCleanAt',
    'scheduledCleanEnabled',
    'scheduledCleanFrequency',
    'scheduledCleanDay',
    'scheduledCleanTime',
    'lastScheduledCleanAt',
    'lowDiskGuardEnabled',
    'lowDiskThresholdGB',
    'lastLowDiskAlertAt',
    'browserCleanupOnExit',
    'browserCleanupCache',
    'browserCleanupHistory',
    'browserCleanupCookies',
    'lastBrowserCleanupAt',
    'watchdogEnabled',
    'watchdogIntervalMinutes',
    'watchdogDndUntil',
    'quickPanelPos',
    'quickPanelAutoShow',
    'gamingAutoModeEnabled',
    'gamingModeActive',
    'gamingTurboApplied',
    'gamingGames',
    'gamingSessions'
  ];
  if (typeof key !== 'string' || !ALLOWED_KEYS.includes(key)) {
    return { success: false, error: mt('set_invalid_key') };
  }
  if (key === 'startup') {
    const result = await toggleStartup(Boolean(value));
    return result.success
      ? { ...result, config: { ...config, startup: result.startup } }
      : result;
  }

  // Enabling the schedule must not fire an immediate clean just because the
  // chosen time already passed today. Recording "now" as the baseline makes the
  // next run the next matching occurrence.
  if (key === 'scheduledCleanEnabled' && value && !config.lastScheduledCleanAt) {
    config.lastScheduledCleanAt = Date.now();
  }

  config[key] = value;
  await writeConfig(config);
  return { success: true, config };
}

async function toggleStartup(enable = null) {
  const config = await readConfig();
  const shouldEnable = enable !== null ? Boolean(enable) : !config.startup;

  try {
    if (process.platform === 'win32') {
      const { app } = require('electron');
      const startupPath = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
      // In development, Electron must receive the application directory too.
      const launchArgs = app.isPackaged ? [] : [app.getAppPath()];
      const launchCommand = [process.execPath, ...launchArgs]
        .map((arg) => '"' + String(arg) + '"')
        .join(' ');

      if (shouldEnable) {
        await runExecutable('reg.exe', [
          'add', startupPath, '/v', 'NovaPulsePC', '/t', 'REG_SZ', '/d', launchCommand, '/f'
        ]);
        await addLogEntry('info', mt('set_startup_enabled'));
      } else {
        try {
          await runExecutable('reg.exe', ['delete', startupPath, '/v', 'NovaPulsePC', '/f']);
        } catch (err) {
          // reg.exe returns 1 when the value is already absent; that is fine.
          if (err.code !== 1) throw err;
        }
        await addLogEntry('info', mt('set_startup_disabled'));
      }
    } else if (process.platform === 'darwin') {
      const app = require('electron').app;
      app.setLoginItemSettings({
        openAtLogin: shouldEnable,
        path: process.execPath
      });
      await addLogEntry('info', mt('set_startup_macos') + ': ' + (shouldEnable ? 'ON' : 'OFF'));
    } else {
      const autostartDir = path.join(os.homedir(), '.config', 'autostart');
      const entryPath = path.join(autostartDir, 'novapulse-pc.desktop');
      if (shouldEnable) {
        const { app } = require('electron');
        const executable = process.env.APPIMAGE || process.execPath;
        const launchArgs = app.isPackaged ? [] : [app.getAppPath()];
        const quoteExecArg = (value) => '"' + String(value)
          .replace(/\\/g, '\\\\')
          .replace(/"/g, '\\"')
          .replace(/\$/g, '\\$')
          .replace(/`/g, '\\`') + '"';
        const execCommand = [executable, ...launchArgs].map(quoteExecArg).join(' ');
        const desktopEntry = [
          '[Desktop Entry]',
          'Type=Application',
          'Name=NovaPulse PC',
          'Exec=' + execCommand,
          'TryExec=' + quoteExecArg(executable),
          'Icon=novapulse-pc',
          'Terminal=false',
          'X-GNOME-Autostart-enabled=true',
          ''
        ].join('\n');
        await fs.mkdir(autostartDir, { recursive: true });
        await fs.writeFile(entryPath, desktopEntry, 'utf8');
      } else {
        await fs.unlink(entryPath).catch(() => {});
      }
      await addLogEntry('info', mt('set_startup_linux') + ': ' + (shouldEnable ? 'ON' : 'OFF'));
    }

    config.startup = shouldEnable;
    await writeConfig(config);
    return { success: true, startup: shouldEnable };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

async function getLogs() {
  return await readLogs();
}

module.exports = {
  getSettings,
  setSetting,
  toggleStartup,
  getLogs,
  addLogEntry,
  DEFAULT_CONFIG
};
