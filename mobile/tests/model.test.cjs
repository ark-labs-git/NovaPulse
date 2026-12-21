const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const filename = path.join(__dirname, '../src/model.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText;
const modelModule = new Module(filename, module);
modelModule.filename = filename;
modelModule._compile(compiled, filename);
const { defaults, batteryPercent, storageUsage, formatBytes, addReading, parseSaved, recommendations } = modelModule.exports;

test('defaults use the device language and monochrome theme', () => {
  assert.equal(defaults('fr-FR').preferences.language, 'fr');
  assert.equal(defaults('en-US').preferences.palette, 'mono');
});
test('measurements do not invent values for unavailable data', () => {
  assert.equal(batteryPercent(-1), null);
  assert.equal(batteryPercent(0.756), 76);
  assert.equal(storageUsage(25, 100), 75);
  assert.equal(storageUsage(101, 100), null);
  assert.equal(storageUsage(null, 100), null);
  assert.equal(formatBytes(null, 'fr'), '—');
  assert.equal(formatBytes(1024 ** 3, 'en'), '1 GB');
});
test('history is capped and malformed saved data is sanitized', () => {
  const reading = { at: 1, model: 'Phone', batteryState: 'charging', battery: 50 };
  assert.equal(addReading(Array(30).fill(reading), reading).length, 30);
  const parsed = parseSaved(JSON.stringify({ preferences: { theme: 'bad' },
    history: [null, { at: 1, model: {}, battery: 999, batteryState: 'bad' }] }), 'fr');
  assert.equal(parsed.preferences.theme, 'dark');
  assert.equal(parsed.history[0].model, null);
  assert.equal(parsed.history[0].battery, null);
  assert.equal(parsed.history[0].batteryState, 'unknown');
  assert.deepEqual(parseSaved('{', 'fr'), defaults('fr'));
});
test('recommendations use measured values only', () => {
  assert.deepEqual(recommendations(null), ['noData']);
  assert.deepEqual(recommendations({ free: 1024, total: 4096, battery: 15, batteryState: 'unplugged' }),
    ['storageAdvice', 'batteryAdvice']);
  assert.deepEqual(recommendations({ free: null, total: null, battery: null, batteryState: 'unknown' }), ['noData']);
});
