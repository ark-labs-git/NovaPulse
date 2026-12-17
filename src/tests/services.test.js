const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { scoreBoot } = require('../main/services/boot-report');
const { isSafeCacheFolder, currentUserSid } = require('../main/services/extra-tools');
const { isDndActive, setDndMinutes, setDndUntil, getWatchdogStatus } = require('../main/services/watchdog');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log('  \u2713 ' + name);
    passed++;
  } catch (e) {
    console.error('  \u2717 ' + name + ': ' + e.message);
    failed++;
  }
}

// Temporary folders are created under the OS temp dir and removed afterwards.
const tempDirs = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'novapulse-test-'));
  tempDirs.push(dir);
  return dir;
}

function cleanup() {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch { /* best effort */ }
  }
}

(async () => {
  console.log('\nTest: boot-report.js (scoring)');

  await test('a 5 s boot outscores a 30 s boot', () => {
    const fast = scoreBoot(5000, 0, true);
    const slow = scoreBoot(30000, 0, true);
    assert.ok(fast > slow, 'expected ' + fast + ' > ' + slow);
  });

  await test('score stays inside 0..100', () => {
    assert.ok(scoreBoot(0, 0, true) <= 100);
    assert.ok(scoreBoot(999999, 100, true) >= 0);
  });

  await test('more startup programs lower the score', () => {
    const few = scoreBoot(12000, 1, true);
    const many = scoreBoot(12000, 20, true);
    assert.ok(many < few, 'expected ' + many + ' < ' + few);
  });

  await test('an unmeasured boot is capped below 100', () => {
    // Without a measurement the report must never claim a perfect boot.
    const score = scoreBoot(0, 0, false);
    assert.ok(score < 100, 'expected < 100, got ' + score);
  });

  console.log('\nTest: extra-tools.js (deletion guard)');

  await test('a real cache folder is accepted', async () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'data_0.bin'), 'x');
    assert.strictEqual(await isSafeCacheFolder(dir), true);
  });

  await test('a folder holding prefs.js is refused', async () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'prefs.js'), 'userpref("x", 1);');
    assert.strictEqual(await isSafeCacheFolder(dir), false);
  });

  await test('a folder holding logins.json is refused', async () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'logins.json'), '{}');
    assert.strictEqual(await isSafeCacheFolder(dir), false);
  });

  await test('a folder holding key4.db is refused', async () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'key4.db'), 'master key material');
    assert.strictEqual(await isSafeCacheFolder(dir), false);
  });

  await test('a missing folder is refused', async () => {
    const dir = path.join(makeTempDir(), 'does-not-exist');
    assert.strictEqual(await isSafeCacheFolder(dir), false);
  });

  await test('currentUserSid resolves a real SID or nothing', async () => {
    const sid = await currentUserSid();
    // Empty is acceptable on a locked-down machine; a wrong shape is not.
    if (sid) assert.ok(/^S-\d-\d+(-\d+)+$/.test(sid), 'unexpected SID: ' + sid);
  });

  console.log('\nTest: watchdog.js (Do Not Disturb)');

  await test('Do Not Disturb is off by default', () => {
    setDndUntil(0);
    assert.strictEqual(isDndActive(), false);
  });

  await test('a quiet period of 30 min becomes active', () => {
    const res = setDndMinutes(30);
    assert.strictEqual(res.dndActive, true);
    assert.ok(res.dndUntil > Date.now());
  });

  await test('the status reports the remaining minutes', () => {
    const status = getWatchdogStatus();
    assert.strictEqual(status.dndActive, true);
    assert.ok(status.dndRemainingMinutes >= 29 && status.dndRemainingMinutes <= 30,
      'unexpected remaining: ' + status.dndRemainingMinutes);
  });

  await test('0 minutes turns Do Not Disturb off', () => {
    setDndMinutes(0);
    assert.strictEqual(getWatchdogStatus().dndActive, false);
  });

  await test('a past timestamp does not activate it', () => {
    setDndUntil(Date.now() - 60000);
    assert.strictEqual(isDndActive(), false);
  });

  await test('garbage input does not activate it', () => {
    setDndMinutes('abc');
    assert.strictEqual(isDndActive(), false);
    setDndUntil(NaN);
    assert.strictEqual(isDndActive(), false);
  });

  cleanup();
  console.log('\n' + passed + ' passés, ' + failed + ' échoués\n');
  process.exit(failed > 0 ? 1 : 0);
})();