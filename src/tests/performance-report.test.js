const assert = require('assert');
const { validPoint, createSession, toCsv } = require('../shared/performance-report');

const first = { time: 0, cpu: 20, ram: 40 };
const second = { time: 60000, cpu: 60, ram: 70 };
assert.strictEqual(validPoint(first), true);
assert.strictEqual(validPoint({ time: 1, cpu: 101, ram: 0 }), false);
assert.strictEqual(validPoint({ time: NaN, cpu: 0, ram: 0 }), false);
const session = createSession();
assert.strictEqual(session.summary(), null);
session.add(first);
session.add(second);
session.add({ time: 1, cpu: -1, ram: 0 });
assert.deepStrictEqual(session.summary(), { count: 2, cpu: 40, ram: 55, cpuPeak: 60, ramPeak: 70 });
session.reset();
assert.strictEqual(session.summary(), null);
assert.strictEqual(toCsv([first, second, null]),
  'timestamp_utc,cpu_percent,ram_percent\r\n1970-01-01T00:00:00.000Z,20,40\r\n1970-01-01T00:01:00.000Z,60,70\r\n');
console.log('Performance report tests passed.');
