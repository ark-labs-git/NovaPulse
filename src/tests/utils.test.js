const assert = require('assert');
const { formatBytes, escapeHtml } = require('../main/services/utils');
const { compareVersions } = require('../main/services/updater');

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

console.log('\nTest: utils.js');

test('formatBytes(0) = "0 B"', () => {
  assert.strictEqual(formatBytes(0), '0 B');
});

test('formatBytes(1024) = "1 KB"', () => {
  assert.strictEqual(formatBytes(1024), '1 KB');
});

test('formatBytes(1048576) = "1 MB"', () => {
  assert.strictEqual(formatBytes(1048576), '1 MB');
});

test('formatBytes(1073741824) = "1 GB"', () => {
  assert.strictEqual(formatBytes(1073741824), '1 GB');
});

test('escapeHtml escapes special chars', () => {
  assert.strictEqual(escapeHtml('<script>'), '&lt;script&gt;');
});

test('escapeHtml handles null', () => {
  assert.strictEqual(escapeHtml(null), '');
});

test('escapeHtml escapes single quotes', () => {
  assert.strictEqual(escapeHtml("it's"), "it&#39;s");
});

test('escapeHtml escapes double quotes', () => {
  assert.strictEqual(escapeHtml('say "hi"'), 'say &quot;hi&quot;');
});

console.log('\nTest: updater.js');

test('compareVersions("1.0.0", "1.0.0") = 0', () => {
  assert.strictEqual(compareVersions('1.0.0', '1.0.0'), 0);
});

test('compareVersions("1.0.0", "0.9.0") = 1', () => {
  assert.strictEqual(compareVersions('1.0.0', '0.9.0'), 1);
});

test('compareVersions("1.0.0", "2.0.0") = -1', () => {
  assert.strictEqual(compareVersions('1.0.0', '2.0.0'), -1);
});

test('compareVersions("v1.0.0", "1.0.0") = 0', () => {
  assert.strictEqual(compareVersions('v1.0.0', '1.0.0'), 0);
});

test('compareVersions("1.2", "1.2.1") = -1', () => {
  assert.strictEqual(compareVersions('1.2', '1.2.1'), -1);
});

console.log('\n' + passed + ' passés, ' + failed + ' échoués\n');
process.exit(failed > 0 ? 1 : 0);
