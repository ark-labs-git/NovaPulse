'use strict';

const { app } = require('electron');
const { mt } = require('../i18n');

const UPDATE_CHECK_INTERVAL = 6 * 60 * 60 * 1000;

let updaterInitialized = false;
let updateDownloaded = false;
let autoUpdater = null;
let notificationHandler = () => {};
let lastAvailableNotification = '';
let lastReadyNotification = '';
let checkInFlight = null;
let progressHandler = () => {};
let downloadState = { phase: 'idle' };

function setUpdateProgressHandler(handler) {
  if (typeof handler === 'function') progressHandler = handler;
}

function publishProgress(state) {
  downloadState = state;
  try { progressHandler(state); } catch { /* The window may have closed. */ }
}

function getCurrentVersion() {
  return app ? app.getVersion() : '1.0.0';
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
      body: ready
        ? mt('upd_body_ready', { version }) + ' ' + mt('upd_body_restart')
        : mt('upd_body_auto', { version }),
      data: { action: ready ? 'install' : 'downloading', latestVersion: version }
    });
  } catch (error) {
    console.warn('[updater] notification failed:', error.message);
  }
}

function initializeAutoUpdater(sendNotification) {
  if (typeof sendNotification === 'function') notificationHandler = sendNotification;
  if (updaterInitialized) return true;
  if (!app || !app.isPackaged) return false;

  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.autoRunAppAfterInstall = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.disableWebInstaller = true;
  // Public GitHub assets may redirect to a CDN; send no app headers there.
  autoUpdater.crossOriginHeaders = () => [];

  autoUpdater.on('update-available', (info) => {
    publishProgress({ phase: 'downloading', version: info.version, percent: 0 });
    notifyUpdate('available', info);
  });
  autoUpdater.on('download-progress', (progress) => {
    publishProgress({ phase: 'downloading', version: downloadState.version, percent: Math.round(progress.percent) });
  });
  autoUpdater.on('update-downloaded', (info) => {
    updateDownloaded = true;
    publishProgress({ phase: 'ready', version: info.version, percent: 100 });
    notifyUpdate('ready', info);
  });
  autoUpdater.on('update-cancelled', () => {
    updateDownloaded = false;
  });
  autoUpdater.on('error', (error) => {
    if (!updateDownloaded) publishProgress({ phase: 'failed' });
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

async function performUpdateCheck() {
  if (!initializeAutoUpdater()) return unavailableResult();

  try {
    const result = await autoUpdater.checkForUpdates();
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

function checkForUpdates() {
  if (['downloading', 'ready'].includes(downloadState.phase)) {
    return Promise.resolve({
      success: true, hasUpdate: true, currentVersion: getCurrentVersion(),
      latestVersion: downloadState.version
    });
  }
  if (!checkInFlight) {
    checkInFlight = performUpdateCheck().finally(() => { checkInFlight = null; });
  }
  return checkInFlight;
}

async function checkForUpdatesWithNotify(sendNotification) {
  initializeAutoUpdater(sendNotification);
  return checkForUpdates();
}

function isUpdateDownloaded() {
  return updateDownloaded;
}

function installDownloadedUpdate() {
  if (!app || !app.isPackaged || !updateDownloaded || !autoUpdater) return false;
  autoUpdater.quitAndInstall(true, true);
  return true;
}

module.exports = {
  checkForUpdates,
  checkForUpdatesWithNotify,
  compareVersions,
  isUpdateDownloaded,
  installDownloadedUpdate,
  UPDATE_CHECK_INTERVAL,
  setUpdateProgressHandler,
  getUpdateDownloadState: () => downloadState
};
