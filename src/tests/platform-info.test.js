const assert = require('assert');
const { normalizeOsInfo } = require('../main/services/system-info');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log('  OK  ' + name);
    passed++;
  } catch (error) {
    console.error('  FAIL ' + name + ': ' + error.message);
    failed++;
  }
}

test('Linux distro and release are kept from systeminformation', () => {
  const result = normalizeOsInfo({
    distro: 'Ubuntu', release: '24.04', arch: 'x64',
    kernel: '6.8.0', hostname: 'nova-linux'
  }, 'linux');
  assert.deepStrictEqual(result, {
    distro: 'Ubuntu', build: '24.04', arch: '64-bit',
    kernel: '6.8.0', hostname: 'nova-linux'
  });
});

test('macOS fallback never reports Windows', () => {
  const result = normalizeOsInfo({}, 'darwin');
  assert.strictEqual(result.distro, 'macOS');
  assert.notStrictEqual(result.distro, 'Windows');
  assert.ok(result.build);
  assert.ok(result.hostname);
});

test('Windows build labels remain compatible with the existing UI', () => {
  const result = normalizeOsInfo({ distro: 'Windows 11 Pro', arch: 'x64' }, 'win32');
  assert.strictEqual(result.distro, 'Windows 11 Pro');
  assert.strictEqual(result.arch, '64-bit');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
