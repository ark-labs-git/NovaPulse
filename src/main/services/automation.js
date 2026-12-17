/**
 * Background automation.
 *
 * Three independent tasks share one minute tick:
 *   1. the scheduled clean at a user-chosen local time;
 *   2. the junk monitor that cleans temporary files above a threshold;
 *   3. the low-disk guard that raises at most one alert per cooldown.
 *
 * Every task reads the current settings on each pass, so toggling a switch in
 * the UI takes effect without restarting the application. This module never
 * touches Electron directly: the handler passes an `onEvent` callback that owns
 * notifications and renderer messages.
 */
const { getSettings, setSetting, addLogEntry } = require('./settings');
const { scanTempBytesOnly, runAutoClean } = require('./cleaner');
const { getDiskFreeSpace } = require('./disk-maintenance');
const { formatBytes } = require('./utils');
const { mt } = require('../i18n');

const TICK_MS = 60 * 1000;
const AUTO_CLEAN_GRACE_MS = 90 * 1000;
const LOW_DISK_GRACE_MS = 60 * 1000;
const LOW_DISK_CHECK_MS = 15 * 60 * 1000;
const LOW_DISK_COOLDOWN_MS = 12 * 60 * 60 * 1000;

let timer = null;
let initialTimer = null;
let startedAt = 0;
let busy = false;
let lastAutoCheckAt = 0;
let lastLowDiskCheckAt = 0;
let onEvent = () => {};

function parseTime(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''));
  if (!match) return { hours: 3, minutes: 0 };
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

function scheduleToday(settings, now) {
  const { hours, minutes } = parseTime(settings.scheduledCleanTime);
  const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0, 0);
  const frequency = settings.scheduledCleanFrequency;

  if (frequency === 'weekly') {
    const day = Number(settings.scheduledCleanDay);
    if (!Number.isInteger(day) || day < 0 || day > 6) return null;
    if (candidate.getDay() !== day) return null;
  } else if (frequency === 'monthly') {
    const day = Number(settings.scheduledCleanDay);
    if (!Number.isInteger(day) || day < 1 || day > 28) return null;
    if (candidate.getDate() !== day) return null;
  }
  return candidate;
}

/**
 * True when the schedule matches today and its time has passed since the last
 * recorded run. The timestamp is written before cleaning starts, so a slow
 * clean can never be triggered twice by the next tick.
 */
function isScheduledCleanDue(settings, now = new Date()) {
  if (!settings || !settings.scheduledCleanEnabled) return false;
  const today = scheduleToday(settings, now);
  if (!today) return false;
  if (now.getTime() < today.getTime()) return false;
  const last = Number(settings.lastScheduledCleanAt) || 0;
  return last < today.getTime();
}

function shouldPauseForGameMode(settings) {
  return Boolean(settings && settings.gamingModeActive);
}

/** Next strictly-future scheduled run, or 0 when the schedule is disabled. */
function computeNextScheduledRun(settings, now = new Date()) {
  if (!settings || !settings.scheduledCleanEnabled) return 0;
  const frequency = settings.scheduledCleanFrequency;
  const { hours, minutes } = parseTime(settings.scheduledCleanTime);

  if (frequency === 'daily') {
    const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0, 0);
    if (candidate.getTime() <= now.getTime()) candidate.setDate(candidate.getDate() + 1);
    return candidate.getTime();
  }

  if (frequency === 'weekly') {
    const day = Number(settings.scheduledCleanDay);
    if (!Number.isInteger(day) || day < 0 || day > 6) return 0;
    for (let offset = 0; offset <= 7; offset++) {
      const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, hours, minutes, 0, 0);
      if (candidate.getDay() === day && candidate.getTime() > now.getTime()) return candidate.getTime();
    }
    return 0;
  }

  if (frequency === 'monthly') {
    const day = Number(settings.scheduledCleanDay);
    if (!Number.isInteger(day) || day < 1 || day > 28) return 0;
    for (let offset = 0; offset <= 2; offset++) {
      const candidate = new Date(now.getFullYear(), now.getMonth() + offset, day, hours, minutes, 0, 0);
      if (candidate.getTime() > now.getTime()) return candidate.getTime();
    }
    return 0;
  }

  return 0;
}

function emit(event) {
  try {
    onEvent(event);
  } catch (err) {
    console.error('[automation] event handler failed:', err.message);
  }
}

async function runScheduledClean(settings, now) {
  if (shouldPauseForGameMode(settings)) return false;
  if (!isScheduledCleanDue(settings, now)) return false;
  // Claim the run immediately; the clean itself can take several seconds.
  await setSetting('lastScheduledCleanAt', now.getTime());
  try {
    const result = await runAutoClean();
    await addLogEntry('info', mt('log_scheduled_clean', { size: result.formattedTotal }));
    emit({
      type: 'scheduled-clean',
      sizeBytes: result.totalCleanedBytes,
      formatted: result.formattedTotal,
      title: mt('auto_sched_done_title'),
      body: mt('auto_sched_done_body', { size: result.formattedTotal })
    });
  } catch (err) {
    console.error('[automation] scheduled clean failed:', err.message);
  }
  return true;
}

async function runJunkMonitor(settings, now) {
  if (shouldPauseForGameMode(settings)) return false;
  if (!settings.autoClean) return false;
  if (now.getTime() < startedAt + AUTO_CLEAN_GRACE_MS) return false;

  const intervalMs = Math.max(15, Number(settings.autoCleanIntervalMinutes) || 120) * 60 * 1000;
  if (lastAutoCheckAt && now.getTime() - lastAutoCheckAt < intervalMs) return false;
  lastAutoCheckAt = now.getTime();

  try {
    const junk = await scanTempBytesOnly();
    const thresholdBytes = Math.max(100, Number(settings.autoCleanThresholdMB) || 1024) * 1024 * 1024;
    if (!junk || junk.totalBytes < thresholdBytes) return false;

    const result = await runAutoClean(['temp_files']);
    await setSetting('lastAutoCleanAt', Date.now());
    await addLogEntry('info', mt('log_auto_clean', { size: result.formattedTotal }));
    emit({
      type: 'junk-clean',
      sizeBytes: result.totalCleanedBytes,
      formatted: result.formattedTotal,
      title: mt('auto_clean_done_title'),
      body: mt('auto_clean_done_body', { size: result.formattedTotal })
    });
    return true;
  } catch (err) {
    console.error('[automation] junk monitor failed:', err.message);
    return false;
  }
}

/** Manual "run now" for the scheduled clean, with the same event/log path. */
async function runScheduledCleanNow() {
  const settings = await getSettings();
  if (!settings.scheduledCleanEnabled) {
    return { success: false, error: 'scheduled_clean_disabled' };
  }
  if (busy) return { success: false, error: 'automation_busy' };

  busy = true;
  const now = new Date();
  try {
    await setSetting('lastScheduledCleanAt', now.getTime());
    const result = await runAutoClean();
    await addLogEntry('info', mt('log_scheduled_clean', { size: result.formattedTotal }));
    emit({
      type: 'scheduled-clean',
      manual: true,
      sizeBytes: result.totalCleanedBytes,
      formatted: result.formattedTotal,
      title: mt('auto_sched_done_title'),
      body: mt('auto_sched_done_body', { size: result.formattedTotal })
    });
    return { success: true, formatted: result.formattedTotal, sizeBytes: result.totalCleanedBytes };
  } catch (err) {
    console.error('[automation] manual scheduled clean failed:', err.message);
    return { success: false, error: err.message };
  } finally {
    busy = false;
  }
}

/** Manual "run now" for the junk monitor; ignores the interval cooldown. */
async function runJunkMonitorNow() {
  const settings = await getSettings();
  if (!settings.autoClean) {
    return { success: false, error: 'junk_monitor_disabled' };
  }
  if (busy) return { success: false, error: 'automation_busy' };

  busy = true;
  try {
    const result = await runAutoClean(['temp_files']);
    await setSetting('lastAutoCleanAt', Date.now());
    await addLogEntry('info', mt('log_auto_clean', { size: result.formattedTotal }));
    emit({
      type: 'junk-clean',
      manual: true,
      sizeBytes: result.totalCleanedBytes,
      formatted: result.formattedTotal,
      title: mt('auto_clean_done_title'),
      body: mt('auto_clean_done_body', { size: result.formattedTotal })
    });
    return { success: true, formatted: result.formattedTotal, sizeBytes: result.totalCleanedBytes };
  } catch (err) {
    console.error('[automation] manual junk clean failed:', err.message);
    return { success: false, error: err.message };
  } finally {
    busy = false;
  }
}

async function runLowDiskGuard(settings, now) {
  if (shouldPauseForGameMode(settings)) return false;
  if (!settings.lowDiskGuardEnabled) return false;
  if (now.getTime() < startedAt + LOW_DISK_GRACE_MS) return false;
  if (lastLowDiskCheckAt && now.getTime() - lastLowDiskCheckAt < LOW_DISK_CHECK_MS) return false;
  lastLowDiskCheckAt = now.getTime();

  try {
    const drive = process.env.SystemDrive || 'C:';
    const disk = await getDiskFreeSpace(drive);
    if (!disk.success) return false;

    const thresholdBytes = Math.max(1, Number(settings.lowDiskThresholdGB) || 10) * 1024 * 1024 * 1024;
    if (disk.freeBytes >= thresholdBytes) {
      // Re-arm the alert once the situation is resolved.
      if (Number(settings.lastLowDiskAlertAt) > 0) await setSetting('lastLowDiskAlertAt', 0);
      return false;
    }

    const lastAlert = Number(settings.lastLowDiskAlertAt) || 0;
    if (Date.now() - lastAlert < LOW_DISK_COOLDOWN_MS) return false;

    await setSetting('lastLowDiskAlertAt', Date.now());
    await addLogEntry('warn', mt('log_low_disk', {
      free: formatBytes(disk.freeBytes),
      drive
    }));
    emit({
      type: 'low-disk',
      drive,
      freeBytes: disk.freeBytes,
      thresholdBytes,
      formattedFree: formatBytes(disk.freeBytes),
      formattedThreshold: formatBytes(thresholdBytes),
      title: mt('lowdisk_alert_title'),
      body: mt('lowdisk_alert_body', {
        free: formatBytes(disk.freeBytes),
        drive,
        threshold: formatBytes(thresholdBytes)
      })
    });
    return true;
  } catch (err) {
    console.error('[automation] low-disk guard failed:', err.message);
    return false;
  }
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const settings = await getSettings();
    const now = new Date();
    await runScheduledClean(settings, now);
    await runJunkMonitor(settings, now);
    await runLowDiskGuard(settings, now);
  } catch (err) {
    console.error('[automation] tick failed:', err.message);
  } finally {
    busy = false;
  }
}

function startAutomation(options = {}) {
  onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
  stopAutomation();
  startedAt = Date.now();
  lastAutoCheckAt = 0;
  lastLowDiskCheckAt = 0;
  // A short delay lets the window and the health probe settle before the first
  // pass, instead of competing with startup for CPU and disk.
  timer = setInterval(tick, TICK_MS);
  initialTimer = setTimeout(tick, 10 * 1000);
}

function stopAutomation() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (initialTimer) {
    clearTimeout(initialTimer);
    initialTimer = null;
  }
}

async function getAutomationStatus() {
  const settings = await getSettings();
  const now = new Date();
  const drive = process.env.SystemDrive || 'C:';
  const disk = await getDiskFreeSpace(drive).catch(() => null);
  const nextScheduledAt = computeNextScheduledRun(settings, now);
  const autoIntervalMs = Math.max(15, Number(settings.autoCleanIntervalMinutes) || 120) * 60 * 1000;
  const lastAuto = Number(settings.lastAutoCleanAt) || 0;
  const autoBase = Math.max(startedAt + AUTO_CLEAN_GRACE_MS, lastAuto ? lastAuto + autoIntervalMs : 0);

  return {
    success: true,
    autoClean: {
      enabled: Boolean(settings.autoClean),
      thresholdMB: Number(settings.autoCleanThresholdMB) || 1024,
      intervalMinutes: Math.round(autoIntervalMs / 60000),
      lastAt: lastAuto,
      nextAt: settings.autoClean && autoBase ? Math.max(autoBase, now.getTime()) : 0
    },
    scheduled: {
      enabled: Boolean(settings.scheduledCleanEnabled),
      frequency: settings.scheduledCleanFrequency,
      day: Number(settings.scheduledCleanDay),
      time: settings.scheduledCleanTime,
      lastAt: Number(settings.lastScheduledCleanAt) || 0,
      nextAt: nextScheduledAt
    },
    lowDisk: {
      enabled: Boolean(settings.lowDiskGuardEnabled),
      thresholdGB: Number(settings.lowDiskThresholdGB) || 10,
      lastAlertAt: Number(settings.lastLowDiskAlertAt) || 0
    },
    browserCleanupOnExit: Boolean(settings.browserCleanupOnExit),
    disk: disk && disk.success
      ? { drive, freeBytes: disk.freeBytes, totalBytes: disk.totalBytes }
      : { drive, freeBytes: 0, totalBytes: 0 }
  };
}

module.exports = {
  startAutomation,
  stopAutomation,
  getAutomationStatus,
  isScheduledCleanDue,
  shouldPauseForGameMode,
  computeNextScheduledRun,
  runScheduledClean,
  runJunkMonitor,
  runLowDiskGuard,
  runScheduledCleanNow,
  runJunkMonitorNow
};
