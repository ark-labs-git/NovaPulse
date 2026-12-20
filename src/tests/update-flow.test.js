const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');
const { createUpdateRestartScheduler } = require('../main/services/update-restart');

function testRestartScheduler() {
  let callback = null;
  let quitting = false;
  let quits = 0;
  let timers = 0;
  const scheduler = createUpdateRestartScheduler({
    quit: () => { quits++; },
    isQuitting: () => quitting,
    setTimer: (fn, delay) => {
      assert.strictEqual(delay, 30000);
      callback = fn;
      return ++timers;
    },
    clearTimer: () => { callback = null; }
  });
  scheduler.schedule();
  scheduler.schedule();
  assert.strictEqual(timers, 1);
  callback();
  assert.strictEqual(quits, 1);
  scheduler.schedule();
  scheduler.cancel();
  assert.strictEqual(callback, null);
  scheduler.schedule();
  quitting = true;
  callback();
  scheduler.schedule();
  assert.strictEqual(quits, 1);
  assert.strictEqual(timers, 3);
}

async function run() {
  testRestartScheduler();
  const updater = new EventEmitter();
  let checks = 0;
  let installs = 0;
  updater.checkForUpdates = async () => {
    checks++;
    updater.emit('update-available', { version: '1.0.4' });
    return { isUpdateAvailable: true, updateInfo: { version: '1.0.4' }, downloadPromise: Promise.resolve() };
  };
  updater.quitAndInstall = () => { installs++; };
  const moduleStub = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, '../main/services/updater.js'), 'utf8');
  vm.runInNewContext(source, {
    module: moduleStub,
    require: (name) => {
      if (name === 'electron') return { app: { isPackaged: true, getVersion: () => '1.0.3' } };
      if (name === 'electron-updater') return { autoUpdater: updater };
      if (name === '../i18n') return { mt: (key) => key };
      throw new Error('Unexpected module: ' + name);
    },
    console
  });
  const api = moduleStub.exports;
  const states = [];
  api.setUpdateProgressHandler((state) => states.push(state));
  assert.strictEqual(api.installDownloadedUpdate(), false);
  const [first, second] = await Promise.all([api.checkForUpdates(), api.checkForUpdates()]);
  assert(first.hasUpdate && second.hasUpdate);
  assert.strictEqual(checks, 1);
  assert.strictEqual(updater.autoDownload, true);
  updater.emit('download-progress', { percent: 42.6 });
  assert.strictEqual(api.getUpdateDownloadState().percent, 43);
  updater.emit('update-downloaded', { version: '1.0.4' });
  assert.strictEqual(api.getUpdateDownloadState().phase, 'ready');
  assert.strictEqual(api.isUpdateDownloaded(), true);
  await api.checkForUpdates();
  assert.strictEqual(checks, 1);
  assert.strictEqual(api.installDownloadedUpdate(), true);
  assert.strictEqual(installs, 1);
  assert.deepStrictEqual(states.map(s => s.phase), ['downloading', 'downloading', 'ready']);
  console.log('Update flow tests passed.');
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
