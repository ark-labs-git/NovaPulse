'use strict';

const fs = require('fs').promises;
const path = require('path');
const { spawn } = require('child_process');
const si = require('systeminformation');
const { getSettings, setSetting } = require('./settings');
const { getTurboState, toggleTurboBoost } = require('./cleaner');
const { getDiskFreeSpace } = require('./disk-maintenance');
const watchdog = require('./watchdog');

const POLL_INTERVAL_MS = 5000;
const SESSION_LIMIT = 30;
const LOW_SPACE_BYTES = 20 * 1024 * 1024 * 1024;

let pollTimer = null;
let pollInFlight = false;
let pollCompletion = Promise.resolve();
let autoModeEnabled = false;
let activeGame = null;
let activeSession = null;
let lastMetrics = null;
let turboAppliedByService = false;

function normalizedPath(value) {
  const resolved = path.resolve(String(value || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function matchRunningGame(games, processes) {
  const library = Array.isArray(games) ? games : [];
  const list = Array.isArray(processes) ? processes : [];
  const names = new Map();
  for (const game of library) {
    const executable = path.basename(String(game.path || '')).toLowerCase();
    names.set(executable, (names.get(executable) || 0) + 1);
  }
  for (const game of library) {
    const expectedPath = normalizedPath(game.path);
    const executable = path.basename(String(game.path || '')).toLowerCase();
    const process = list.find((item) => {
      const command = normalizedPath(item.command || item.path || '');
      if (command.includes(expectedPath)) return true;
      return names.get(executable) === 1 && String(item.name || '').toLowerCase() === executable;
    });
    if (process) return game;
  }
  return null;
}

function summarizeSession(session, endedAt = Date.now()) {
  const samples = Number(session && session.samples) || 0;
  const durationMs = Math.max(0, endedAt - Number(session && session.startedAt || endedAt));
  const average = (sum, divisor = samples) => divisor ? Math.round((Number(sum) / divisor) * 10) / 10 : null;
  return {
    gamePath: String(session && session.gamePath || ''),
    gameName: String(session && session.gameName || ''),
    startedAt: Number(session && session.startedAt) || endedAt,
    endedAt,
    durationMs,
    sampleCount: samples,
    averageCpuPct: average(session && session.sumCpu),
    peakCpuPct: samples ? Math.round(Number(session.peakCpu) || 0) : null,
    averageRamPct: average(session && session.sumRam),
    peakRamPct: samples ? Math.round(Number(session.peakRam) || 0) : null,
    averageCpuTempC: average(session && session.sumTemp, Number(session && session.tempSamples) || 0),
    peakCpuTempC: Number(session && session.tempSamples) > 0 ? Number(session.peakTemp) : null
  };
}

async function addGame(executablePath) {
  const absolute = path.resolve(String(executablePath || '').trim());
  if (path.extname(absolute).toLowerCase() !== '.exe') {
    return { success: false, error: 'gaming_invalid_executable' };
  }
  let stat;
  try {
    stat = await fs.stat(absolute);
  } catch {
    return { success: false, error: 'gaming_file_unavailable' };
  }
  if (!stat.isFile()) return { success: false, error: 'gaming_file_unavailable' };

  const settings = await getSettings();
  const games = Array.isArray(settings.gamingGames) ? settings.gamingGames.slice() : [];
  const key = normalizedPath(absolute);
  if (games.some((game) => normalizedPath(game.path) === key)) {
    return { success: true, games, duplicate: true };
  }
  if (games.length >= 100) return { success: false, error: 'gaming_library_limit' };
  const game = { path: absolute, name: path.basename(absolute, path.extname(absolute)) };
  games.push(game);
  await setSetting('gamingGames', games);
  return { success: true, games };
}

async function removeGame(executablePath) {
  const settings = await getSettings();
  const key = normalizedPath(executablePath);
  const games = (Array.isArray(settings.gamingGames) ? settings.gamingGames : [])
    .filter((game) => normalizedPath(game.path) !== key);
  await setSetting('gamingGames', games);
  if (activeGame && normalizedPath(activeGame.path) === key) await finishSession();
  return { success: true, games };
}

async function launchGame(executablePath) {
  const settings = await getSettings();
  const key = normalizedPath(executablePath);
  const game = (Array.isArray(settings.gamingGames) ? settings.gamingGames : [])
    .find((item) => normalizedPath(item.path) === key);
  if (!game) return { success: false, error: 'gaming_game_not_found' };
  try {
    const child = spawn(game.path, [], { detached: true, stdio: 'ignore', windowsHide: false });
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    child.unref();
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function getGameStorage(executablePath) {
  const root = path.parse(path.resolve(String(executablePath || ''))).root;
  if (!root) return { success: false, error: 'gaming_drive_unknown' };
  try {
    if (process.platform === 'win32' && !/^[A-Za-z]:[\\/]*$/.test(root)) {
      return { success: false, error: 'gaming_drive_unknown' };
    }
    const drive = process.platform === 'win32' ? root.slice(0, 2).toUpperCase() : root;
    const disk = await getDiskFreeSpace(drive);
    if (!disk.success) return { success: false, error: disk.error || 'gaming_drive_unknown' };
    return {
      success: true,
      drive: disk.drive,
      freeBytes: disk.freeBytes,
      lowSpace: Number(disk.freeBytes) < LOW_SPACE_BYTES
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

async function sampleSession() {
  if (!activeSession) return;
  try {
    const [load, memory, temperature] = await Promise.all([
      si.currentLoad(),
      si.mem(),
      si.cpuTemperature().catch(() => ({ main: null }))
    ]);
    const cpu = Math.min(100, Math.max(0, Number(load.currentLoad) || 0));
    const ram = memory.total > 0 ? Math.min(100, Math.max(0, memory.active / memory.total * 100)) : 0;
    const temp = temperature && Number.isFinite(Number(temperature.main)) && Number(temperature.main) > 0
      ? Number(temperature.main)
      : null;
    activeSession.samples++;
    activeSession.sumCpu += cpu;
    activeSession.sumRam += ram;
    activeSession.peakCpu = Math.max(activeSession.peakCpu, cpu);
    activeSession.peakRam = Math.max(activeSession.peakRam, ram);
    if (temp !== null) {
      activeSession.tempSamples++;
      activeSession.sumTemp += temp;
      activeSession.peakTemp = Math.max(activeSession.peakTemp, temp);
    }
    lastMetrics = {
      cpuPct: Math.round(cpu),
      ramPct: Math.round(ram),
      cpuTempC: temp === null ? null : Math.round(temp),
      capturedAt: Date.now()
    };
  } catch {
    /* A failed hardware sample should not end the game session. */
  }
}

async function enterGame(game) {
  activeGame = game;
  const startedAt = Date.now();
  activeSession = {
    gamePath: game.path,
    gameName: game.name,
    startedAt,
    samples: 0,
    sumCpu: 0,
    sumRam: 0,
    sumTemp: 0,
    tempSamples: 0,
    peakCpu: 0,
    peakRam: 0,
    peakTemp: null
  };
  await setSetting('gamingModeActive', true);
  watchdog.setGameModeActive(true);

  const settings = await getSettings();
  if (!settings.gamingTurboApplied) {
    const turbo = await getTurboState();
    if (turbo.success && !turbo.active) {
      const switched = await toggleTurboBoost();
      if (switched.success && switched.isTurboActive) {
        turboAppliedByService = true;
        await setSetting('gamingTurboApplied', true);
      }
    }
  }
  await sampleSession();
}

async function restoreTurboIfOwned() {
  const settings = await getSettings();
  if (!settings.gamingTurboApplied && !turboAppliedByService) return true;
  const turbo = await getTurboState();
  if (!turbo.success) return false;
  // Restore only if the power plan is still the one NovaPulse selected.
  if (turbo.active) {
    const restored = await toggleTurboBoost();
    if (!restored.success || restored.isTurboActive) return false;
  }
  turboAppliedByService = false;
  await setSetting('gamingTurboApplied', false);
  return true;
}

async function finishSession() {
  if (activeSession) {
    const record = summarizeSession(activeSession);
    const settings = await getSettings();
    const sessions = Array.isArray(settings.gamingSessions) ? settings.gamingSessions : [];
    await setSetting('gamingSessions', [record, ...sessions].slice(0, SESSION_LIMIT));
  }
  activeGame = null;
  activeSession = null;
  lastMetrics = null;
  await setSetting('gamingModeActive', false);
  watchdog.setGameModeActive(false);
  await restoreTurboIfOwned();
}

async function pollGames() {
  if (pollInFlight || !autoModeEnabled || process.platform !== 'win32') return;
  pollInFlight = true;
  let resolvePoll;
  pollCompletion = new Promise(resolve => { resolvePoll = resolve; });
  try {
    const settings = await getSettings();
    const games = Array.isArray(settings.gamingGames) ? settings.gamingGames : [];
    if (!autoModeEnabled) return;
    if (!games.length) {
      if (activeGame) await finishSession();
      return;
    }
    const result = await si.processes();
    // Disabling the mode while process enumeration is in flight must not let
    // this stale poll re-enter Game Mode after the user turned it off.
    if (!autoModeEnabled) return;
    const running = matchRunningGame(games, result.list || []);
    if (running) {
      if (!activeGame || normalizedPath(activeGame.path) !== normalizedPath(running.path)) {
        if (activeGame) await finishSession();
        await enterGame(running);
      } else {
        await sampleSession();
      }
    } else if (activeGame) {
      await finishSession();
    }
  } catch (error) {
    console.error('[gaming] process monitor failed:', error.message);
  } finally {
    pollInFlight = false;
    resolvePoll();
  }
}

function ensurePoller() {
  if (pollTimer) return;
  pollTimer = setInterval(() => { pollGames().catch(() => {}); }, POLL_INTERVAL_MS);
  if (typeof pollTimer.unref === 'function') pollTimer.unref();
  pollGames().catch(() => {});
}

async function setAutoMode(enabled) {
  autoModeEnabled = Boolean(enabled) && process.platform === 'win32';
  await setSetting('gamingAutoModeEnabled', autoModeEnabled);
  if (autoModeEnabled) {
    ensurePoller();
  } else {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
    if (pollInFlight) await pollCompletion;
    if (activeGame) await finishSession();
    else {
      watchdog.setGameModeActive(false);
      await setSetting('gamingModeActive', false);
      await restoreTurboIfOwned();
    }
  }
  return getGamingStatus();
}

async function startGamingMonitor() {
  const settings = await getSettings();
  autoModeEnabled = Boolean(settings.gamingAutoModeEnabled) && process.platform === 'win32';
  // Reconcile an interrupted session after a NovaPulse restart.
  if (settings.gamingModeActive || settings.gamingTurboApplied) {
    watchdog.setGameModeActive(false);
    await setSetting('gamingModeActive', false);
    await restoreTurboIfOwned();
  }
  if (autoModeEnabled) ensurePoller();
}

async function getGamingStatus() {
  const settings = await getSettings();
  const library = Array.isArray(settings.gamingGames) ? settings.gamingGames : [];
  const sessions = Array.isArray(settings.gamingSessions) ? settings.gamingSessions : [];
  return {
    success: true,
    supported: process.platform === 'win32',
    autoModeEnabled,
    turboRestorePending: Boolean(settings.gamingTurboApplied || turboAppliedByService),
    active: Boolean(activeGame),
    activeGame: activeGame ? { name: activeGame.name, path: activeGame.path } : null,
    session: activeSession ? summarizeSession(activeSession) : null,
    metrics: lastMetrics,
    games: library,
    sessions
  };
}

module.exports = {
  addGame,
  removeGame,
  launchGame,
  getGameStorage,
  setAutoMode,
  getGamingStatus,
  startGamingMonitor,
  matchRunningGame,
  summarizeSession,
  LOW_SPACE_BYTES
};
