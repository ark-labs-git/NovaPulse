const { app, BrowserWindow, Notification, Tray, Menu, globalShortcut } = require('electron');
const path = require('path');
const { nativeImage } = require('electron');
const fs = require('fs');
const { APP_ID, repairWindowsShortcuts } = require('./services/windows-app-identity');

// Match the AppUserModelID embedded in the installed Start Menu shortcut.
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
const { registerAll } = require('./ipc/handlers');
const { checkForUpdatesWithNotify, isUpdateDownloaded, installDownloadedUpdate, UPDATE_CHECK_INTERVAL, setUpdateProgressHandler } = require('./services/updater');
const { getSettings, setSetting, toggleStartup, addLogEntry } = require('./services/settings');
const {
  getWatchdogStatus,
  startWatchdog,
  stopWatchdog,
  setDndUntil
} = require('./services/watchdog');
const { ICON_PATH } = require('./services/desktop-integration');
const { createUpdateRestartScheduler } = require('./services/update-restart');
const { quickOneClickOptimize } = require('./services/cleaner');
const { mt, initFromSettings, onLanguageChanged } = require('./i18n');
const { initQuickPanel, isQuickPanelVisible, togglePanel } = require('./quick-panel');
const { getSystemHealth } = require('./services/health-probe');
const { cleanBrowserOnExit } = require('./services/browser-cleaner');
const { getSystemLanguage, getFullHardwareInfo, getLiveMetrics } = require('./services/system-info');

let mainWindow = null;
let mainWindowReady = false;
let showWindowWhenReady = false;
let updateCheckInterval = null;
let tray = null;
let isQuitting = false;
let backgroundNotified = false;
let exitCleanupStarted = false;
let updaterQuitRequested = false;

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindowReady) {
    showWindowWhenReady = true;
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// First time the window is sent to the background, tell the user where it
// went: hiding on close is unusual and the tray icon is the way back.
function notifyBackgroundOnce() {
  if (backgroundNotified || !tray) return;
  backgroundNotified = true;
  try {
    if (Notification.isSupported()) {
      new Notification({
        title: 'NovaPulse PC',
        body: mt('tray_background_note'),
        icon: ICON_PATH,
        silent: true
      }).show();
    }
  } catch (e) {
    console.error('[tray] background notification failed:', e.message);
  }
}

// Watchdog state has to survive a restart, so the tray toggle writes the
// setting that `restoreWatchdog()` reads back on the next launch.
async function setWatchdogEnabled(enabled, intervalMinutes) {
  try {
    if (enabled) {
      startWatchdog(intervalMinutes);
      await setSetting('watchdogEnabled', true);
      if (intervalMinutes) await setSetting('watchdogIntervalMinutes', intervalMinutes);
    } else {
      stopWatchdog();
      await setSetting('watchdogEnabled', false);
    }
  } catch (e) {
    console.error('[watchdog] toggle failed:', e.message);
  }
  refreshTray();
}

function buildTrayMenu() {
  const status = getWatchdogStatus();
  const interval = status.intervalMinutes || 15;
  const running = status.running;

  return Menu.buildFromTemplate([
    { label: mt('tray_show'), click: showMainWindow },
    {
      label: mt('tray_quick_opt'),
      click: async () => {
        try {
          const res = await quickOneClickOptimize();
          if (Notification.isSupported()) {
            new Notification({
              title: 'NovaPulse PC',
              body: mt('tray_opt_done', { size: res.cleanedFormatted }),
              icon: ICON_PATH
            }).show();
          }
        } catch (e) {
          console.error('[tray] quick optimization failed:', e.message);
        }
      }
    },
    {
      label: mt('quick_title'),
      type: 'checkbox',
      checked: isQuickPanelVisible(),
      click: () => togglePanel()
    },
    { type: 'separator' },
    {
      label: mt('tray_watchdog'),
      type: 'checkbox',
      checked: running,
      click: (item) => setWatchdogEnabled(item.checked, interval)
    },
    {
      label: mt('tray_watch_every', { minutes: interval }),
      enabled: false
    },
    { type: 'separator' },
    { label: mt('tray_quit'), click: () => app.quit() }
  ]);
}

function refreshTray() {
  if (!tray) return;
  try {
    const status = getWatchdogStatus();
    tray.setToolTip(
      mt('tray_tooltip') + ' - ' + mt(status.running ? 'tray_watch_on' : 'tray_watch_off')
    );
    tray.setContextMenu(buildTrayMenu());
  } catch (e) {
    console.error('[tray] refresh failed:', e.message);
  }
}

function createTray() {
  try {
    if (!fs.existsSync(ICON_PATH)) return;
    const image = nativeImage.createFromPath(ICON_PATH);
    if (image.isEmpty()) throw new Error('Empty tray icon');
    tray = new Tray(image.resize({ width: 16, height: 16 }));
    tray.on('click', showMainWindow);
    tray.on('double-click', showMainWindow);
    refreshTray();
  } catch (e) {
    console.error('[tray] creation failed:', e.message);
  }
}

/**
 * Re-arms the background watchdog from the persisted settings. The Do Not
 * Disturb deadline is restored too, so closing the app during a quiet period
 * does not immediately bring notifications back.
 */
async function restoreWatchdog() {
  try {
    const settings = await getSettings();
    if (settings.watchdogDndUntil) setDndUntil(settings.watchdogDndUntil);
    if (!settings.watchdogEnabled) return;
    startWatchdog(settings.watchdogIntervalMinutes || 15);
    refreshTray();
  } catch (e) {
    console.error('[watchdog] restore failed:', e.message);
  }
}

// The tray labels are baked in at build time, so refresh them when the user
// switches language.
onLanguageChanged(() => {
  refreshTray();
});

function createWindow() {
  // `second-instance` can arrive while Electron is still starting. Wait for
  // `whenReady` instead of constructing a second, blank BrowserWindow early.
  if (!app.isReady()) return null;
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;

  const image = nativeImage.createFromPath(ICON_PATH);
  const windowIcon = image.isEmpty() ? ICON_PATH : image;
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 320,
    minHeight: 300,
    frame: false,
    thickFrame: true,
    resizable: true,
    maximizable: true,
    fullscreenable: false,
    icon: windowIcon,
    backgroundColor: '#050507',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });
  mainWindow.setIcon(windowIcon);
  if (process.platform === 'win32' && app.isPackaged) {
    mainWindow.setAppDetails({
      appId: APP_ID,
      appIconPath: process.execPath,
      appIconIndex: 0,
      relaunchCommand: '"' + process.execPath + '"',
      relaunchDisplayName: 'NovaPulse PC'
    });
  }

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindowReady = true;
    mainWindow.maximize();
    mainWindow.show();
    if (showWindowWhenReady) {
      showWindowWhenReady = false;
      mainWindow.focus();
    }
  });

  // Closing the main window no longer ends the app: it hides to the
  // notification area so the floating panel and background features keep
  // working. Quitting is explicit, from the tray menu.
  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow.hide();
  });

  mainWindow.on('hide', () => {
    notifyBackgroundOnce();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    mainWindowReady = false;
  });
}

function startPeriodicUpdateCheck() {
  if (updateCheckInterval) clearInterval(updateCheckInterval);
  const restart = createUpdateRestartScheduler({
    quit: () => app.quit(),
    isQuitting: () => isQuitting
  });
  setUpdateProgressHandler((state) => {
    if (state.phase === 'ready') restart.schedule();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('updater:progress', state);
  });

  const sendUpdateNotification = (notification) => {
    const windowVisible = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible();
    if (windowVisible) {
      mainWindow.webContents.send('updater:notification', notification);
    }

    const installAction = notification.data && notification.data.action === 'install';
    if (Notification.isSupported() && (!windowVisible || installAction)) {
      const notif = new Notification({
        title: notification.title,
        body: notification.body,
        icon: ICON_PATH,
        silent: false
      });
      notif.show();
    }
  };

  // Check as soon as the app is ready, then keep checking while it is online.
  checkForUpdatesWithNotify(sendUpdateNotification);
  updateCheckInterval = setInterval(() => {
    checkForUpdatesWithNotify(sendUpdateNotification);
  }, UPDATE_CHECK_INTERVAL);
}

// "Restart as administrator" launches a second process while this non-elevated
// one is still shutting down. Taking the single-instance lock here would make
// that relaunch lose the race and quit before it opens, so it skips the lock and
// simply relies on the original instance closing itself.
const isRelaunch = process.argv.includes('--relaunched');
const gotTheLock = isRelaunch || app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  // A second launch (e.g. from the desktop shortcut while NovaPulse is parked
  // in the notification area) must bring the hidden window back, not just
  // focus it while it is still invisible.
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) showMainWindow();
    else createWindow();
  });

  app.whenReady().then(async () => {
    if (process.platform === 'win32' && app.isPackaged) {
      try {
        repairWindowsShortcuts({
          shell: require('electron').shell,
          executable: process.execPath,
          roamingAppData: app.getPath('appData'),
          localAppData: process.env.LOCALAPPDATA,
          programData: process.env.ProgramData
        });
      } catch (error) {
        console.warn('[shortcuts] Could not repair legacy link:', error.message);
      }
    }
    await initFromSettings(getSettings, getSystemLanguage);

    createWindow();
    registerAll(mainWindow);
    startPeriodicUpdateCheck();
    createTray();

    // Prepare the floating quick panel at launch; it stays hidden unless
    // the user enabled auto-show, and can leave the main window bounds.
    initQuickPanel({
      getMainWindow: () => mainWindow,
      onStateChange: () => refreshTray()
    });

    // Global shortcut so the panel can be summoned while another app has focus.
    const quickPanelShortcut = process.platform === 'darwin' ? 'Command+Alt+P' : 'Control+Alt+P';
    if (!globalShortcut.register(quickPanelShortcut, togglePanel)) {
      console.warn('[quick-panel] global shortcut is already taken by another application');
    }

    // Prepare cached diagnostics in the background so the app has useful data
    // shortly after login. This is deliberately light: synthetic CPU/GPU/RAM
    // stress would make startup slower and would not improve later performance.
    setTimeout(() => {
      const warmLiveMetrics = async () => {
        await getLiveMetrics().catch(() => null);
        await new Promise(resolve => setTimeout(resolve, 1200));
        return getLiveMetrics();
      };
      Promise.allSettled([
        getFullHardwareInfo(false),
        getSystemHealth(),
        warmLiveMetrics()
      ]);
    }, 800);

    // Re-arm the background watchdog if the user left it enabled
    restoreWatchdog();

    // Re-applies the Windows startup entry when the option is enabled
    try {
      const settings = await getSettings();
      if (settings.startup) {
        await toggleStartup(true);
      }
    } catch (e) {
      console.error('[startup] could not register autostart entry:', e.message);
    }

    app.on('activate', () => {
      if (mainWindow) showMainWindow();
      else createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  // NovaPulse lives in the notification area: the floating panel and the
  // watchdog keep running when every window is hidden. Without a tray icon
  // there would be no way back, so only then does the app quit.
  if (process.platform !== 'darwin' && !tray) {
    app.quit();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('before-quit', (event) => {
  // Let electron-updater finish the quit after our asynchronous cleanup.
  if (updaterQuitRequested) {
    updaterQuitRequested = false;
    return;
  }

  isQuitting = true;

  // A second quit request while the exit task is running must not cut it short.
  if (exitCleanupStarted) {
    event.preventDefault();
    return;
  }

  // The optional browser clean-up needs asynchronous file access, so the quit
  // is held once, bounded by a timeout, then the process exits explicitly.
  event.preventDefault();
  exitCleanupStarted = true;

  const cleanup = (async () => {
    try {
      const settings = await getSettings();
      if (settings.browserCleanupOnExit) {
        const result = await Promise.race([
          cleanBrowserOnExit(settings),
          new Promise((resolve) => setTimeout(() => resolve({ success: false, timedOut: true }), 30000))
        ]);
        if (result && result.success && !result.skipped) {
          await setSetting('lastBrowserCleanupAt', Date.now());
          await addLogEntry('info', mt('log_browser_exit_clean', { size: result.cleanedFormatted }));
        }
      }
    } catch (err) {
      console.error('[exit] browser clean-up failed:', err.message);
    }
  })();

  cleanup.finally(() => {
    if (updateCheckInterval) clearInterval(updateCheckInterval);
    updateCheckInterval = null;
    if (tray) {
      tray.destroy();
      tray = null;
    }

    if (isUpdateDownloaded()) {
      try {
        updaterQuitRequested = true;
        if (installDownloadedUpdate()) return;
        updaterQuitRequested = false;
      } catch (error) {
        updaterQuitRequested = false;
        console.error('[updater] install-on-quit failed:', error.message);
      }
    }
    app.exit(0);
  });
});
