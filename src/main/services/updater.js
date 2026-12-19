'use strict';

const { mt } = require('../i18n');

const UPDATE_CHECK_INTERVAL = 6 * 60 * 60 * 1000;

let updaterInitialized = false;
let updateDownloaded = false;
let notificationHandler = () => {};
let lastAvailableNotification = '';
let lastReadyNotification = '';
let electronApp = null;
let autoUpdater = null;

function getElectronApp() {
  if (electronApp) return electronApp;
  try {
    const electron = require('electron');
    electronApp = electron && electron.app ? electron.app : null;
  } catch {
    electronApp = null;
  }
  return electronApp;
}

function getAutoUpdater() {
  if (autoUpdater) return autoUpdater;
  const updaterModule = require('electron-updater');
  autoUpdater = updaterModule.autoUpdater;
  return autoUpdater;
}

function getCurrentVersion() {
  const app = getElectronApp();
  return app && typeof app.getVersion === 'function' ? app.getVersion() : '1.0.0';
}

function compareVersions(a, b) {
  const partsA = String(a).replace(/^v/i, '').split(/[.-]/).map(x => parseInt(x, 10) || 0);
  const partsB = String(b).replace(/^v/i, '').split(/[.-]/).map(x => parseInt(x, 10) || 0);
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const va = partsA[i] || 0;
    const vb = partsB[i] || 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  return 0;
}

function notifyUpdate(kind, info) {
  const version = info && info.version ? info.version : getCurrentVersion();
  if (kind === 'available' && lastAvailableNotification === version) return;
  if (kind === 'ready' && lastReadyNotification === version) return;

  if (kind === 'available') lastAvailableNotification = version;
  if (kind === 'ready') lastReadyNotification = version;

  const ready = kind === 'ready';
  try {
    notificationHandler({
      title: mt(ready ? 'upd_title_ready' : 'upd_title_notify'),
      body: mt(ready ? 'upd_body_ready' : 'upd_body_auto', { version }),
      data: { action: ready ? 'install' : 'downloading', latestVersion: version }
    });
  } catch (error) {
    console.warn('[updater] notification failed:', error.message);
  }
}

function initializeAutoUpdater(sendNotification) {
  if (typeof sendNotification === 'function') notificationHandler = sendNotification;
  if (updaterInitialized) return true;
  const app = getElectronApp();
  if (!app || !app.isPackaged) return false;
  const updater = getAutoUpdater();

  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = false;
  updater.autoRunAppAfterInstall = true;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.disableWebInstaller = true;
  // Public GitHub assets may redirect to a CDN; send no app headers there.
  updater.crossOriginHeaders = () => [];

  updater.on('update-available', (info) => notifyUpdate('available', info));
  updater.on('update-downloaded', (info) => {
    updateDownloaded = true;
    notifyUpdate('ready', info);
  });
  updater.on('update-cancelled', () => {
    updateDownloaded = false;
  });
  updater.on('error', (error) => {
    console.warn('[updater] update check/download failed:', error.message);
  });

  updaterInitialized = true;
  return true;
}

function unavailableResult() {
  const currentVersion = getCurrentVersion();
  return {
    success: true,
    hasUpdate: false,
    unavailable: true,
    currentVersion,
    latestVersion: currentVersion,
    releaseNotes: '',
    downloadUrl: null,
    publishedAt: ''
  };
}

function formatReleaseNotes(releaseNotes) {
  if (typeof releaseNotes === 'string') return releaseNotes;
  if (Array.isArray(releaseNotes)) {
    return releaseNotes.map(item => item && item.note ? item.note : '').filter(Boolean).join('\n\n');
  }
  return '';
}

async function checkForUpdates() {
  if (!initializeAutoUpdater()) return unavailableResult();

  try {
    const result = await getAutoUpdater().checkForUpdates();
    if (!result || !result.updateInfo) return unavailableResult();

    const latestVersion = result.updateInfo.version || getCurrentVersion();
    const hasUpdate = typeof result.isUpdateAvailable === 'boolean'
      ? result.isUpdateAvailable
      : compareVersions(latestVersion, getCurrentVersion()) > 0;

    return {
      success: true,
      hasUpdate,
      currentVersion: getCurrentVersion(),
      latestVersion,
      releaseNotes: formatReleaseNotes(result.updateInfo.releaseNotes),
      downloadUrl: null,
      publishedAt: result.updateInfo.releaseDate || ''
    };
  } catch (error) {
    if (error && error.statusCode === 404) return unavailableResult();
    return { success: false, error: error && error.message ? error.message : mt('upd_error') };
  }
}

async function checkForUpdatesWithNotify(sendNotification) {
  initializeAutoUpdater(sendNotification);
  return checkForUpdates();
}

function isUpdateDownloaded() {
  return updateDownloaded;
}

function installDownloadedUpdate() {
  const app = getElectronApp();
  if (!app || !app.isPackaged || !updateDownloaded) return false;
  getAutoUpdater().quitAndInstall(true, true);
  return true;
}

module.exports = {
  checkForUpdates,
  checkForUpdatesWithNotify,
  compareVersions,
  isUpdateDownloaded,
  installDownloadedUpdate,
  UPDATE_CHECK_INTERVAL
};
