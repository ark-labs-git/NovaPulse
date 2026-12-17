const assert = require('assert');
const { buildAdvice } = require('../main/services/advisor');

const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log('  \u2713 ' + name);
    passed++;
  } catch (e) {
    console.error('  \u2717 ' + name + ': ' + e.message);
    failed++;
  }
}

function hw(overrides = {}) {
  return {
    specs: {},
    scores: { global: 90 },
    storage: { physicalDisks: [], partitions: [] },
    ram: { modules: [] },
    motherboard: { memSlots: 0 },
    ...overrides
  };
}

const codes = (list) => list.map((a) => a.code);
const find = (list, code) => list.find((a) => a.code === code);

test('returns adv_no_data without hardware', () => {
  const out = buildAdvice({});
  assert.deepStrictEqual(codes(out), ['adv_no_data']);
});

test('returns adv_all_good on a clean machine', () => {
  const out = buildAdvice({
    hardware: hw({ scores: null }),
    health: { available: true },
    totalRamGB: 16
  });
  assert.deepStrictEqual(codes(out), ['adv_all_good']);
});

test('security signals are warned first, with categories', () => {
  const out = buildAdvice({
    hardware: hw(),
    totalRamGB: 16,
    health: {
      available: true,
      restorePoints: 0,
      defenderPresent: true,
      defenderRealtime: false,
      firewallEnabled: false,
      secureBootSupported: true,
      secureBootEnabled: false,
      windowsActivated: false
    }
  });
  assert.strictEqual(out[0].level, 'warn');
  assert.deepStrictEqual(
    codes(out).sort(),
    ['adv_defender_realtime_off', 'adv_firewall_off', 'adv_no_restore_points',
      'adv_secureboot_off', 'adv_windows_unactivated', 'adv_score_high'].sort()
  );
  assert.ok(out.filter((a) => a.category === 'security').every((a) => a.level === 'warn'));
});

test('admin-only system actions are flagged for the UI lock', () => {
  const out = buildAdvice({
    hardware: hw(),
    totalRamGB: 16,
    health: { available: true, restorePoints: 0, firewallEnabled: false, adTrackingEnabled: true }
  });
  assert.strictEqual(find(out, 'adv_no_restore_points').action.admin, true);
  assert.strictEqual(find(out, 'adv_firewall_off').action.admin, true);
  assert.strictEqual(find(out, 'adv_ad_tracking').action.admin, undefined);
  assert.strictEqual(find(out, 'adv_ad_tracking').category, 'privacy');
});

test('action kinds are emitted as expected', () => {
  const out = buildAdvice({
    hardware: hw({
      storage: {
        physicalDisks: [{ name: 'WD Blue', type: 'HDD' }],
        partitions: [{ mount: 'C:', usePercent: 95 }],
        trimKnown: true
      }
    }),
    totalRamGB: 4,
    live: { ramUsage: 92, cpuLoad: 95 },
    health: {
      available: true,
      powerPlan: 'high',
      eventErrors7d: 120,
      deviceProblems: 2,
      storageSenseEnabled: false,
      windowsOldBytes: 3 * GB,
      downloadsBytes: 6 * GB
    }
  });
  assert.strictEqual(find(out, 'adv_disk_critical').action.tab, 'tab-clean');
  assert.strictEqual(find(out, 'adv_power_high_perf').action.run, 'set-power-balanced');
  assert.strictEqual(find(out, 'adv_event_errors').action.tool, 'event-viewer');
  assert.strictEqual(find(out, 'adv_device_problems').action.tool, 'device-manager');
  assert.strictEqual(find(out, 'adv_windows_old').action.tool, 'disk-cleanup');
  assert.strictEqual(find(out, 'adv_downloads').action.folder, 'downloads');
  assert.strictEqual(find(out, 'adv_cpu_load').action.tool, 'task-manager');
  assert.strictEqual(find(out, 'adv_ram_usage').action.tool, 'task-manager');
  assert.strictEqual(find(out, 'adv_hdd_defrag').action.tool, 'defrag');
});

test('storage thresholds are respected', () => {
  const below = buildAdvice({
    hardware: hw(),
    totalRamGB: 16,
    health: { available: true, tempUserBytes: 100 * MB, recycleBinBytes: 100 * MB }
  });
  assert.ok(!find(below, 'adv_temp_files'));
  assert.ok(!find(below, 'adv_recycle_bin'));

  const above = buildAdvice({
    hardware: hw(),
    totalRamGB: 16,
    health: { available: true, tempUserBytes: 900 * MB, recycleBinBytes: 900 * MB }
  });
  assert.strictEqual(find(above, 'adv_temp_files').params.size, '900 MB');
  assert.strictEqual(find(above, 'adv_recycle_bin').action.run, 'clean');
});

test('TRIM advice only fires on SSD with TRIM off', () => {
  const ssd = { storage: { physicalDisks: [{ name: 'Samsung', type: 'SSD' }], partitions: [] } };
  const off = buildAdvice({
    hardware: hw(ssd),
    totalRamGB: 16,
    health: { available: true, trimKnown: true, trimEnabled: false }
  });
  assert.ok(find(off, 'adv_trim_off'));

  const on = buildAdvice({
    hardware: hw(ssd),
    totalRamGB: 16,
    health: { available: true, trimKnown: true, trimEnabled: true }
  });
  assert.ok(!find(on, 'adv_trim_off'));
});

test('advice is capped at 24 entries', () => {
  const disks = Array.from({ length: 30 }, (_, i) => ({ name: 'D' + i, type: 'HDD' }));
  const out = buildAdvice({
    hardware: hw({ storage: { physicalDisks: disks, partitions: [] } }),
    totalRamGB: 16,
    health: { available: true }
  });
  assert.strictEqual(out.length, 24);
});

test('warnings sort before info and good', () => {
  const out = buildAdvice({
    hardware: hw(),
    totalRamGB: 16,
    health: { available: true, pendingReboot: true, restorePoints: 0 }
  });
  const levels = out.map((a) => a.level);
  assert.ok(levels.indexOf('warn') < levels.indexOf('info'));
  assert.ok(levels.lastIndexOf('info') < levels.indexOf('good'));
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed) process.exit(1);
