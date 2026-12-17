// Driver & device assistant rules (pure, no PowerShell).
const path = require('path');
const assert = require('assert');

const drivers = require(path.join(__dirname, '../main/services/driver-manager.js'));

let pass = 0;
const fail = [];
function check(name, fn) {
  try { fn(); pass++; console.log('  OK  ' + name); }
  catch (e) { fail.push(name + ' -> ' + e.message); console.log('  FAIL ' + name + ': ' + e.message); }
}

const NOW = new Date('2026-12-12T00:00:00Z');

function driver(extra = {}) {
  return drivers.buildDriverEntry({
    name: 'Test device',
    manufacturer: 'Contoso',
    version: '1.2.3.4',
    date: '2025-01-15',
    signed: true,
    hasDriver: true,
    ...extra
  }, NOW);
}

// ------------------------------------------------------------------
// DATES
// ------------------------------------------------------------------
check('ISO driver date is normalized', () => {
  assert.strictEqual(drivers.normalizeDriverDate('2024-03-01'), '2024-03-01');
  assert.strictEqual(drivers.normalizeDriverDate('2024-3-1'), '2024-03-01');
  assert.strictEqual(drivers.normalizeDriverDate('20240301'), '2024-03-01');
});

check('PowerShell /Date(ms)/ dates are understood', () => {
  assert.strictEqual(drivers.normalizeDriverDate('/Date(1709251200000)/'), '2024-03-01');
});

check('invalid or impossible dates are rejected', () => {
  assert.strictEqual(drivers.normalizeDriverDate(''), '');
  assert.strictEqual(drivers.normalizeDriverDate(null), '');
  assert.strictEqual(drivers.normalizeDriverDate('not a date'), '');
  assert.strictEqual(drivers.normalizeDriverDate('2024-02-31'), '');
});

check('the Windows 1601 placeholder is not shown as a real date', () => {
  assert.strictEqual(drivers.normalizeDriverDate('1601-01-01'), '');
  assert.strictEqual(drivers.driverAgeDays('1601-01-01', NOW), null);
});

check('driver age is computed in whole days', () => {
  assert.strictEqual(drivers.driverAgeDays('2026-12-01', NOW), 11);
  assert.strictEqual(drivers.driverAgeDays('2026-12-12', NOW), 0);
});

check('three-year threshold is strict and leap-safe', () => {
  assert.strictEqual(drivers.OLD_DRIVER_DAYS, 1095);
  // 2024 is a leap year: 2023-12-12 is three calendar years old, 12-13 is not.
  assert.strictEqual(drivers.isDriverOld('2023-12-13', NOW), false);
  assert.strictEqual(drivers.isDriverOld('2023-12-12', NOW), true);
  assert.strictEqual(drivers.isDriverOld('2023-12-11', NOW), true);
});

// ------------------------------------------------------------------
// STATUS PRIORITY
// ------------------------------------------------------------------
check('a problem device outranks every other status', () => {
  const entry = driver({ errorCode: 28, signed: false, date: '2010-01-01' });
  assert.strictEqual(entry.status, 'problem');
  assert.strictEqual(entry.errorCode, 28);
});

check('an unsigned third-party driver is flagged before age', () => {
  const entry = driver({ signed: false, date: '2010-01-01' });
  assert.strictEqual(entry.status, 'unsigned');
  assert.strictEqual(entry.signed, false);
});

check('an older third-party driver is flagged as review, not problem', () => {
  const entry = driver({ date: '2020-01-01' });
  assert.strictEqual(entry.status, 'old');
  assert.strictEqual(entry.ageDays > drivers.OLD_DRIVER_DAYS, true);
});

check('a recent signed third-party driver is OK', () => {
  assert.strictEqual(driver().status, 'ok');
});

check('an unknown signature is not reported as unsigned', () => {
  const entry = driver({ signed: null });
  assert.strictEqual(entry.signed, null);
  assert.strictEqual(entry.status, 'ok');
});

check('Microsoft inbox drivers are not flagged by their generic 2006 date', () => {
  assert.strictEqual(driver({ manufacturer: 'Microsoft', date: '2006-06-21' }).status, 'ok');
  assert.strictEqual(driver({ manufacturer: '(Standard system devices)', date: '2006-06-21' }).status, 'ok');
  assert.strictEqual(drivers.isInboxDriverPublisher('Standard SATA AHCI Controller'), true);
  assert.strictEqual(drivers.isInboxDriverPublisher('NVIDIA'), false);
});

check('a problem device without driver details stays visible', () => {
  const entry = drivers.buildDriverEntry({
    deviceId: 'PCI\\VEN_1234',
    name: '',
    errorCode: 28,
    hasDriver: false
  }, NOW);
  assert.strictEqual(entry.status, 'problem');
  assert.strictEqual(entry.hasDriver, false);
  assert.strictEqual(entry.version, '');
});

// ------------------------------------------------------------------
// PARSING, SUMMARY AND SORT
// ------------------------------------------------------------------
check('single-object PowerShell output becomes a list', () => {
  assert.strictEqual(drivers.parseDriverPayload('{"name":"A"}').length, 1);
  assert.strictEqual(drivers.parseDriverPayload('[{"name":"A"},{"name":"B"}]').length, 2);
  assert.deepStrictEqual(drivers.parseDriverPayload('   '), []);
});

check('invalid PowerShell JSON is rejected', () => {
  assert.throws(() => drivers.parseDriverPayload('not json'));
});

check('nameless and id-less rows are dropped', () => {
  const list = drivers.normalizeDriverList([
    { name: '', deviceId: '' },
    { name: 'Kept', deviceId: 'PCI\\1' }
  ], NOW);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].name, 'Kept');
});

check('summary counts every status and the attention total', () => {
  const list = [
    driver({ errorCode: 10 }),
    driver({ signed: false }),
    driver({ date: '2010-01-01' }),
    driver(),
    driver({ name: 'Second OK' })
  ];
  const summary = drivers.summarizeDrivers(list);
  assert.deepStrictEqual(summary, {
    total: 5, ok: 2, old: 1, unsigned: 1, problems: 1, attention: 3
  });
});

check('empty summaries are zeroed', () => {
  assert.deepStrictEqual(drivers.summarizeDrivers([]), {
    total: 0, ok: 0, old: 0, unsigned: 0, problems: 0, attention: 0
  });
  assert.deepStrictEqual(drivers.summarizeDrivers(null), {
    total: 0, ok: 0, old: 0, unsigned: 0, problems: 0, attention: 0
  });
});

check('sort puts problems, unsigned, old then OK first', () => {
  const list = [
    driver({ name: 'OK', date: '2025-01-01' }),
    driver({ name: 'Old', date: '2010-01-01' }),
    driver({ name: 'Unsigned', signed: false }),
    driver({ name: 'Problem', errorCode: 22 })
  ];
  assert.deepStrictEqual(drivers.sortDrivers(list).map((item) => item.status), [
    'problem', 'unsigned', 'old', 'ok'
  ]);
  assert.strictEqual(list[0].name, 'OK', 'sort must not mutate the input');
});

console.log('\n' + pass + ' passed, ' + fail.length + ' failed');
if (fail.length) {
  console.log(fail.join('\n'));
  process.exit(1);
}
