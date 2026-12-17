// Cleaner safety rules: temporary-file age, browser cache targets, Turbo plan
// restoration and process-close confirmation helpers (pure, no disk deletion).
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');

const cleaner = require(path.join(__dirname, '../main/services/cleaner.js'));

let pass = 0;
const fail = [];
async function check(name, fn) {
  try {
    await fn();
    pass++;
    console.log('  OK  ' + name);
  } catch (e) {
    fail.push(name + ' -> ' + e.message);
    console.log('  FAIL ' + name + ': ' + e.message);
  }
}

(async () => {
  // ------------------------------------------------------------------
  // TEMPORARY FILES
  // ------------------------------------------------------------------
  await check('temporary cleanup only targets files older than 24 hours', async () => {
    const targets = await cleaner.getTargets();
    const temp = targets.find((target) => target.id === 'temp_files');
    assert.ok(temp, 'temp_files target missing');
    assert.strictEqual(temp.minAgeMs, cleaner.TEMP_MIN_AGE_MS);
    assert.strictEqual(cleaner.TEMP_MIN_AGE_MS, 24 * 60 * 60 * 1000);
  });

  await check('the age guard protects recent files and allows stale ones', () => {
    const now = Date.UTC(2026, 11, 14, 12, 0, 0);
    const hour = 60 * 60 * 1000;
    assert.strictEqual(cleaner.isOldEnough(now - 25 * hour, now, 24 * hour), true);
    assert.strictEqual(cleaner.isOldEnough(now - 23 * hour, now, 24 * hour), false);
    assert.strictEqual(cleaner.isOldEnough(now + hour, now, 24 * hour), false, 'future mtime');
    assert.strictEqual(cleaner.isOldEnough(now - hour, now, 0), true, 'no minimum age');
  });

  await check('scanning and cleaning a folder applies the same age filter', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'novapulse-cleaner-test-'));
    const oldFile = path.join(dir, 'old.bin');
    const newFile = path.join(dir, 'new.bin');
    const now = Date.now();
    const hour = 60 * 60 * 1000;
    try {
      fs.writeFileSync(oldFile, Buffer.alloc(4096, 1));
      fs.writeFileSync(newFile, Buffer.alloc(8192, 2));
      const oldDate = new Date(now - 48 * hour);
      fs.utimesSync(oldFile, oldDate, oldDate);

      const stats = await cleaner.getFolderStatsAsync(dir, 0, 24 * hour, now);
      assert.deepStrictEqual(stats, { totalBytes: 4096, fileCount: 1 });

      const res = await cleaner.cleanDirectoryAsync(dir, 0, 24 * hour, now);
      assert.strictEqual(res.deletedFiles, 1);
      assert.strictEqual(res.deletedBytes, 4096);
      assert.strictEqual(fs.existsSync(oldFile), false, 'stale file should be removed');
      assert.strictEqual(fs.existsSync(newFile), true, 'recent file must be kept');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await check('an empty category selection cleans nothing', async () => {
    const result = await cleaner.cleanSelectedTargets([]);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.totalCleanedFiles, 0);
    assert.strictEqual(result.totalCleanedBytes, 0);
    assert.deepStrictEqual(result.perCategory, []);
  });

  await check('invalid category selections are rejected', async () => {
    assert.deepStrictEqual(await cleaner.cleanSelectedTargets(null), {
      success: false,
      error: 'invalid_categories'
    });
    assert.deepStrictEqual(await cleaner.cleanSelectedTargets(['all']), {
      success: false,
      error: 'invalid_categories'
    });
  });

  // ------------------------------------------------------------------
  // BROWSER CACHES
  // ------------------------------------------------------------------
  await check('browser cache targets never include a Firefox profile root', async () => {
    const targets = await cleaner.getTargets();
    const browser = targets.find((target) => target.id === 'browser_caches');
    assert.ok(browser, 'browser_caches target missing');
    for (const cachePath of browser.paths) {
      assert.ok(
        !/Mozilla[\\/]Firefox[\\/]Profiles[\\/][^\\/]+$/i.test(cachePath),
        'unsafe profile root: ' + cachePath
      );
      assert.ok(
        !/Mozilla[\\/]Firefox[\\/]Profiles$/i.test(cachePath),
        'unsafe Profiles root: ' + cachePath
      );
    }
  });

  await check('browser cache targets never include a Chromium profile root', async () => {
    const targets = await cleaner.getTargets();
    const browser = targets.find((target) => target.id === 'browser_caches');
    for (const cachePath of browser.paths) {
      assert.ok(!/[\\/]User Data$/i.test(cachePath), 'unsafe User Data root: ' + cachePath);
      assert.ok(
        !/[\\/]User Data[\\/](Default|Guest Profile|Profile \d+)$/i.test(cachePath),
        'unsafe Chromium profile: ' + cachePath
      );
    }
  });

  // ------------------------------------------------------------------
  // POWER PLANS / TURBO
  // ------------------------------------------------------------------
  const schemeList = [
    'Existing Power Schemes (* Active)',
    '-----------------------------------',
    'Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced) *',
    'Power Scheme GUID: 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  (High performance)',
    'Power Scheme GUID: aaaa1111-bbbb-2222-cccc-333344445555  (Power saver)'
  ].join('\r\n');

  await check('power scheme parsing reads GUID, name and active marker', () => {
    const schemes = cleaner.parsePowerSchemes(schemeList);
    assert.strictEqual(schemes.length, 3);
    assert.strictEqual(schemes[0].guid, cleaner.TURBO_BALANCED_GUID);
    assert.strictEqual(schemes[0].name, 'Balanced');
    assert.strictEqual(schemes[0].active, true);
    assert.strictEqual(schemes[1].active, false);
    assert.strictEqual(schemes[1].guid, cleaner.TURBO_HIGH_PERF_GUID);
  });

  await check('active scheme parsing works on powercfg /getactivescheme output', () => {
    const active = cleaner.parseActiveScheme(
      'Power Scheme GUID: 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  (High performance)'
    );
    assert.strictEqual(active.guid, cleaner.TURBO_HIGH_PERF_GUID);
    assert.strictEqual(active.name, 'High performance');
  });

  await check('restoring Turbo prefers the original plan, then Balanced', () => {
    const schemes = cleaner.parsePowerSchemes(schemeList);
    assert.strictEqual(
      cleaner.chooseRestorePlan(schemes, 'aaaa1111-bbbb-2222-cccc-333344445555'),
      'aaaa1111-bbbb-2222-cccc-333344445555'
    );
    assert.strictEqual(
      cleaner.chooseRestorePlan(schemes, 'ffffffff-ffff-ffff-ffff-ffffffffffff'),
      cleaner.TURBO_BALANCED_GUID
    );
    assert.strictEqual(
      cleaner.chooseRestorePlan(schemes, cleaner.TURBO_HIGH_PERF_GUID),
      cleaner.TURBO_BALANCED_GUID
    );
    assert.strictEqual(cleaner.chooseRestorePlan([], null), null);
  });

  // ------------------------------------------------------------------
  await check('manual High Performance is left untouched without a saved original plan', () => {
    assert.strictEqual(cleaner.getSavedRestorePlan(cleaner.TURBO_HIGH_PERF_GUID, null), null);
    assert.strictEqual(
      cleaner.getSavedRestorePlan(cleaner.TURBO_HIGH_PERF_GUID, cleaner.TURBO_HIGH_PERF_GUID),
      null
    );
    assert.strictEqual(
      cleaner.getSavedRestorePlan('381b4222-f694-41f0-9685-ff5bb260df2e', 'aaaa1111-bbbb-2222-cccc-333344445555'),
      null
    );
  });

  await check('Turbo accepts a valid saved original plan for restoration', () => {
    assert.strictEqual(
      cleaner.getSavedRestorePlan(cleaner.TURBO_HIGH_PERF_GUID, 'aaaa1111-bbbb-2222-cccc-333344445555'),
      'aaaa1111-bbbb-2222-cccc-333344445555'
    );
  });

  console.log('\n' + pass + ' passed, ' + fail.length + ' failed');
  if (fail.length) {
    console.log(fail.join('\n'));
    process.exit(1);
  }
})();
