// Network diagnostics are read-only: the parser must tolerate PowerShell's
// single-object/array shapes and never invent adapters from empty output.
const assert = require('assert');
const { parseAdapters } = require('../main/services/network-diagnostics.js');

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
check('single adapter object becomes one row', () => {
  const rows = parseAdapters(JSON.stringify({
    name: 'Wi-Fi', type: 'Wireless', speedMbps: 866.5, gateway: '192.168.1.1', dns: ['1.1.1.1', '8.8.8.8']
  }));
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].name, 'Wi-Fi');
  assert.strictEqual(rows[0].gateway, '192.168.1.1');
  assert.deepStrictEqual(rows[0].dns, ['1.1.1.1', '8.8.8.8']);
});

check('adapter arrays keep every row and drop nameless ones', () => {
  const rows = parseAdapters(JSON.stringify([
    { name: 'Ethernet', gateway: '10.0.0.1', dns: [] },
    { name: '', gateway: '10.0.0.1' },
    { name: 'Virtual', gateway: '', dns: null }
  ]));
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[0].name, 'Ethernet');
  assert.strictEqual(rows[1].name, 'Virtual');
  assert.deepStrictEqual(rows[1].dns, []);
});

check('empty or invalid output produces no adapter', () => {
  assert.deepStrictEqual(parseAdapters(''), []);
  assert.deepStrictEqual(parseAdapters(null), []);
  assert.throws(() => parseAdapters('not json'), SyntaxError);
});

await check('diagnostics never reset Winsock or adapters', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../main/services/network-diagnostics.js'), 'utf8');
  assert.ok(src.includes("runSystemCommand('ipconfig.exe', ['/flushdns']"));
  assert.ok(src.includes("runSystemCommand('netsh.exe', ['interface', 'ip', 'delete', 'arpcache']"));
  assert.ok(!src.includes('runShellCommand'));
  assert.ok(!/netsh\s+winsock\s+reset/i.test(src));
  assert.ok(!/Disable-NetAdapter|Enable-NetAdapter/i.test(src));
});

await check('non-Windows diagnostics report unsupported without throwing', async () => {
  const { getNetworkDiagnostics, flushDnsCacheOnly } = require('../main/services/network-diagnostics.js');
  if (process.platform === 'win32') return;
  const diag = await getNetworkDiagnostics();
  assert.strictEqual(diag.success, false);
  assert.strictEqual(diag.error, 'unsupported_platform');
  const flush = await flushDnsCacheOnly();
  assert.strictEqual(flush.success, false);
});

console.log(`\n${pass} passed, ${fail.length} failed`);
if (fail.length) {
  fail.forEach((f) => console.error(f));
  process.exit(1);
}
})();
