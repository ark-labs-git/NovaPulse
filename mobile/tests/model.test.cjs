const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const paletteFilename = path.join(__dirname, '../src/palettes.ts');
const paletteCompiled = ts.transpileModule(fs.readFileSync(paletteFilename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText;
const paletteModule = new Module(paletteFilename, module);
paletteModule.filename = paletteFilename;
paletteModule._compile(paletteCompiled, paletteFilename);

const filename = path.join(__dirname, '../src/model.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText;
const modelModule = new Module(filename, module);
modelModule.filename = filename;
modelModule.require = id => id === './palettes' ? paletteModule.exports : require(id);
modelModule._compile(compiled, filename);
const { defaults, batteryPercent, storageUsage, formatBytes, addReading, parseSaved, recommendations, medianRate } = modelModule.exports;

test('defaults use the device language and monochrome theme', () => {
  assert.equal(defaults('fr-FR').preferences.language, 'fr');
  assert.equal(defaults('en-US').preferences.palette, 'monochrome');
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

test('older saves gain defaults and malformed benchmark data is discarded', () => {
  const parsed = parseSaved(JSON.stringify({
    preferences: { showBattery: false },
    benchmarks: [{ at: 1, rates: [10, 30, 20] }, { at: 2, rates: [0, 1, 2] }],
    update: { checkedAt: 1, version: '0.2.0' }
  }), 'en');
  assert.equal(parsed.preferences.showBattery, false);
  assert.equal(parsed.preferences.showStorage, true);
  assert.equal(parsed.preferences.autoUpdates, true);
  assert.equal(parsed.benchmarks.length, 1);
  assert.equal(medianRate(parsed.benchmarks[0].rates), 20);
  assert.equal(parsed.update.version, '0.2.0');
  assert.equal(parseSaved('{"update":{"checkedAt":1,"version":"bad"}}', 'en').update, null);
});

function loadSource(name) {
  const source = path.join(__dirname, '../src/' + name + '.ts');
  const output = ts.transpileModule(fs.readFileSync(source, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  const loaded = new Module(source, module);
  loaded.filename = source;
  loaded.require = id => id === './model' ? modelModule.exports
    : id === './palettes' ? paletteModule.exports : require(id);
  loaded._compile(output, source);
  return loaded.exports;
}

test('mobile color tokens exactly match the PC palettes in both themes', () => {
  const pc = require(path.join(__dirname, '../../src/shared/palettes.js'));
  const mobile = paletteModule.exports;
  assert.deepEqual(mobile.paletteIds, pc.PALETTES.map(palette => palette.id));
  for (const id of mobile.paletteIds) for (const mode of ['dark', 'light']) {
    const expected = pc.tokens(id, mode);
    const actual = mobile.paletteTokens(id, mode);
    for (const key of Object.keys(expected)) assert.equal(actual[key], expected[key], `${id} ${mode} ${key}`);
  }
});

test('legacy mobile palettes migrate to the closest PC palettes', () => {
  const parsed = parseSaved(JSON.stringify({ preferences: { palette: 'blue' } }), 'en');
  assert.equal(parsed.preferences.palette, 'midnight');
  assert.equal(parseSaved(JSON.stringify({ preferences: { palette: 'green' } }), 'en').preferences.palette, 'emerald');
  assert.equal(parseSaved(JSON.stringify({ preferences: { palette: 'mono' } }), 'en').preferences.palette, 'monochrome');
});

test('updates select only published Android APK releases', () => {
  const { compareVersions, latestAndroidVersion, androidApkDownloadUrl } = loadSource('updates');
  assert.equal(compareVersions('0.10.0', '0.2.9'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(latestAndroidVersion([
    { tag_name: 'v1.0.6', assets: [{ name: 'setup.exe' }] },
    { tag_name: 'mobile-v0.3.0', draft: true, assets: [{ name: 'NovaPulse-Mobile-Android-0.3.0.apk' }] },
    { tag_name: 'mobile-v0.2.0', assets: [{ name: 'NovaPulse-Mobile-Android-0.2.0.apk' }] },
    { tag_name: 'mobile-v0.1.9', assets: [{ name: 'other.apk' }] }
  ]), '0.2.0');
  assert.equal(latestAndroidVersion(null), null);
  assert.equal(androidApkDownloadUrl('0.2.0'), 'https://github.com/ark-labs-git/NovaPulse/releases/download/mobile-v0.2.0/NovaPulse-Mobile-Android-0.2.0.apk');
  assert.throws(() => androidApkDownloadUrl('../latest'));
});

test('CSV escapes quotes and exports benchmark medians', () => {
  const { csvCell, makeCsv } = loadSource('csv');
  assert.equal(csvCell('A "B", C'), '"A ""B"", C"');
  assert.equal(csvCell(null), '""');
  const csv = makeCsv([], [{ at: 1, rates: [10, 30, 20] }]);
  assert.match(csv, /"benchmark"/);
  assert.match(csv, /"20"$/);
});
