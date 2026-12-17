// Phase 1 automation, browser privacy and disk maintenance rules (pure).
const path = require('path');
const assert = require('assert');

const automation = require(path.join(__dirname, '../main/services/automation.js'));
const browserCleaner = require(path.join(__dirname, '../main/services/browser-cleaner.js'));
const diskMaintenance = require(path.join(__dirname, '../main/services/disk-maintenance.js'));
const { DEFAULT_CONFIG } = require(path.join(__dirname, '../main/services/settings.js'));

let pass = 0;
const fail = [];
function check(name, fn) {
  try { fn(); pass++; console.log('  OK  ' + name); }
  catch (e) { fail.push(name + ' -> ' + e.message); console.log('  FAIL ' + name + ': ' + e.message); }
}

function at(year, month, day, hours, minutes, seconds = 0) {
  return new Date(year, month - 1, day, hours, minutes, seconds, 0);
}

function daily(time, extra = {}) {
  return {
    scheduledCleanEnabled: true,
    scheduledCleanFrequency: 'daily',
    scheduledCleanDay: 1,
    scheduledCleanTime: time,
    lastScheduledCleanAt: 0,
    ...extra
  };
}

// ------------------------------------------------------------------
// SCHEDULING
// ------------------------------------------------------------------
check('daily schedule picks today when the time is still ahead', () => {
  const now = at(2026, 1, 15, 2, 0);
  assert.strictEqual(
    automation.computeNextScheduledRun(daily('03:00'), now),
    at(2026, 1, 15, 3, 0).getTime()
  );
});

check('daily schedule rolls to tomorrow once the time has passed', () => {
  const now = at(2026, 1, 15, 4, 0);
  assert.strictEqual(
    automation.computeNextScheduledRun(daily('03:00'), now),
    at(2026, 1, 16, 3, 0).getTime()
  );
});

check('daily schedule is strictly in the future at the exact minute', () => {
  const now = at(2026, 1, 15, 3, 0, 0);
  assert.strictEqual(
    automation.computeNextScheduledRun(daily('03:00'), now),
    at(2026, 1, 16, 3, 0).getTime()
  );
});

check('weekly schedule finds the next matching weekday', () => {
  // 2026-01-11 is a Sunday; the next Monday is 2026-01-12.
  const now = at(2026, 1, 11, 10, 0);
  const settings = daily('03:00', { scheduledCleanFrequency: 'weekly', scheduledCleanDay: 1 });
  assert.strictEqual(
    automation.computeNextScheduledRun(settings, now),
    at(2026, 1, 12, 3, 0).getTime()
  );
});

check('weekly schedule pushes a full week when today already passed', () => {
  // 2026-01-12 is a Monday, 04:00 is after the 03:00 run.
  const now = at(2026, 1, 12, 4, 0);
  const settings = daily('03:00', { scheduledCleanFrequency: 'weekly', scheduledCleanDay: 1 });
  assert.strictEqual(
    automation.computeNextScheduledRun(settings, now),
    at(2026, 1, 19, 3, 0).getTime()
  );
});

check('monthly schedule crosses month boundaries', () => {
  const now = at(2026, 1, 30, 12, 0);
  const settings = daily('03:00', { scheduledCleanFrequency: 'monthly', scheduledCleanDay: 28 });
  assert.strictEqual(
    automation.computeNextScheduledRun(settings, now),
    at(2026, 2, 28, 3, 0).getTime()
  );
});

check('invalid day or disabled schedule has no next run', () => {
  const now = at(2026, 1, 15, 2, 0);
  assert.strictEqual(automation.computeNextScheduledRun(
    daily('03:00', { scheduledCleanFrequency: 'monthly', scheduledCleanDay: 31 }), now
  ), 0);
  assert.strictEqual(automation.computeNextScheduledRun(
    daily('03:00', { scheduledCleanEnabled: false }), now
  ), 0);
});

check('daily clean is due only after the chosen time and a fresh day', () => {
  const settings = daily('03:00');
  const now = at(2026, 1, 15, 10, 0);
  assert.strictEqual(automation.isScheduledCleanDue(settings, now), true, 'first run of the day');
  assert.strictEqual(automation.isScheduledCleanDue(
    { ...settings, lastScheduledCleanAt: at(2026, 1, 15, 9, 0).getTime() }, now
  ), false, 'already ran today');
  assert.strictEqual(automation.isScheduledCleanDue(
    { ...settings, lastScheduledCleanAt: at(2026, 1, 14, 10, 0).getTime() }, now
  ), true, 'last run was yesterday');
  assert.strictEqual(automation.isScheduledCleanDue(settings, at(2026, 1, 15, 2, 0)), false, 'time not reached');
});

check('weekly due check respects the weekday', () => {
  const settings = daily('03:00', { scheduledCleanFrequency: 'weekly', scheduledCleanDay: 1 });
  // Sunday 2026-01-11: not the selected day.
  assert.strictEqual(automation.isScheduledCleanDue(settings, at(2026, 1, 11, 10, 0)), false);
  // Monday 2026-01-12 10:00: due.
  assert.strictEqual(automation.isScheduledCleanDue(settings, at(2026, 1, 12, 10, 0)), true);
});

check('Game Mode pauses automatic cleaning and background checks', () => {
  assert.strictEqual(automation.shouldPauseForGameMode({ gamingModeActive: true }), true);
  assert.strictEqual(automation.shouldPauseForGameMode({ gamingModeActive: false }), false);
  assert.strictEqual(automation.shouldPauseForGameMode({}), false);
});

// ------------------------------------------------------------------
// SETTINGS DEFAULTS
// ------------------------------------------------------------------
check('phase 1 defaults stay safe and disabled', () => {
  assert.strictEqual(DEFAULT_CONFIG.autoClean, false);
  assert.strictEqual(DEFAULT_CONFIG.autoCleanIntervalMinutes, 120);
  assert.strictEqual(DEFAULT_CONFIG.scheduledCleanEnabled, false);
  assert.strictEqual(DEFAULT_CONFIG.scheduledCleanFrequency, 'daily');
  assert.strictEqual(DEFAULT_CONFIG.scheduledCleanTime, '03:00');
  assert.strictEqual(DEFAULT_CONFIG.lowDiskGuardEnabled, false);
  assert.strictEqual(DEFAULT_CONFIG.lowDiskThresholdGB, 10);
  assert.strictEqual(DEFAULT_CONFIG.browserCleanupOnExit, false);
  assert.strictEqual(DEFAULT_CONFIG.browserCleanupCache, true);
  assert.strictEqual(DEFAULT_CONFIG.browserCleanupHistory, false);
  assert.strictEqual(DEFAULT_CONFIG.browserCleanupCookies, false);
});

// ------------------------------------------------------------------
// BROWSER CLEANER GUARDS
// ------------------------------------------------------------------
check('isInside accepts real children only', () => {
  assert.strictEqual(browserCleaner.isInside('C:\\A', 'C:\\A\\Cache'), true);
  assert.strictEqual(browserCleaner.isInside('C:\\A', 'C:\\A'), false);
  assert.strictEqual(browserCleaner.isInside('C:\\A', 'C:\\B\\Cache'), false);
  assert.strictEqual(browserCleaner.isInside('C:\\A', 'C:\\AB\\Cache'), false);
});

check('categories are strictly opt-in booleans', () => {
  assert.deepStrictEqual(browserCleaner.normalizeCategories({ cache: true }), {
    cache: true, history: false, cookies: false
  });
  assert.deepStrictEqual(browserCleaner.normalizeCategories({ cache: 1, history: 'yes', cookies: true }), {
    cache: false, history: false, cookies: true
  });
  assert.deepStrictEqual(browserCleaner.normalizeCategories(null), {
    cache: false, history: false, cookies: false
  });
});

// ------------------------------------------------------------------
// DISK MEDIA DETECTION
// ------------------------------------------------------------------
check('disk media detection handles SSD, HDD and NVMe', () => {
  assert.strictEqual(diskMaintenance.normalizeMedia('SSD', 'SATA'), 'ssd');
  assert.strictEqual(diskMaintenance.normalizeMedia('Solid State Drive', ''), 'ssd');
  assert.strictEqual(diskMaintenance.normalizeMedia('HDD', 'SATA'), 'hdd');
  assert.strictEqual(diskMaintenance.normalizeMedia('Hard Disk Drive', ''), 'hdd');
  assert.strictEqual(diskMaintenance.normalizeMedia('Unspecified', 'NVMe'), 'ssd');
  assert.strictEqual(diskMaintenance.normalizeMedia('', ''), 'unknown');
});

console.log('\n' + pass + ' passed, ' + fail.length + ' failed');
if (fail.length) {
  console.log(fail.join('\n'));
  process.exit(1);
}
