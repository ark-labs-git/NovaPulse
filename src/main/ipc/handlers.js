const { ipcMain, shell, dialog, app, BrowserWindow, Notification } = require('electron');
const { execFile, spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs').promises;

const {
  getFullHardwareInfo,
  getLiveMetrics,
  exportSystemReport,
  getProcesses,
  getTemperatures,
  getSystemLanguage,
  getSystemFingerprint
} = require('../services/system-info');

const {
  scanJunkFiles,
  cleanSelectedTargets,
  quickOneClickOptimize,
  findLargeFiles,
  toggleTurboBoost,
  getTurboState
} = require('../services/cleaner');

const {
  scanRegistryErrors,
  cleanRegistryErrors
} = require('../services/registry-cleaner');

const {
  listStartupPrograms,
  removeStartupProgram,
  listInstalledApps,
  launchApp,
  uninstallApp,
  findAppLeftovers,
  clearAppCache,
  scanDuplicateFiles,
  deleteDuplicateFiles,
  wipeFreeSpace,
  scanSoftwareUpdates,
  updateSoftwarePackage
} = require('../services/tools-manager');

const {
  scanDrivers,
  createRestorePoint: createDriverRestorePoint,
  openWindowsUpdate,
  openDeviceManager
} = require('../services/driver-manager');

const { executeLiveBenchmark } = require('../services/benchmark');
const { getSystemHealth, runHealthAction } = require('../services/health-probe');
const { saveScoreCardImage } = require('../services/card-generator');
const { buildAdvice } = require('../services/advisor');
const { buildBootReport } = require('../services/boot-report');
const { listReports, addReport, clearReports } = require('../services/reports');
const {
  getWatchdogStatus,
  startWatchdog,
  stopWatchdog,
  setDndMinutes
} = require('../services/watchdog');
const {
  scanRecycleBin,
  emptyRecycleBin,
  scanBrowserCaches,
  cleanBrowserCaches,
  scanBloatware,
  removeBloatware
} = require('../services/extra-tools');
const { getSettings, setSetting, getLogs, toggleStartup } = require('../services/settings');
const {
  startAutomation,
  getAutomationStatus,
  runScheduledCleanNow,
  runJunkMonitorNow
} = require('../services/automation');
const { scanBrowserPrivacy, cleanBrowserPrivacy } = require('../services/browser-cleaner');
const { analyzeDisks, optimizeVolume } = require('../services/disk-maintenance');
const { getNetworkDiagnostics, flushDnsCacheOnly } = require('../services/network-diagnostics');
const { runFullHealthCheck } = require('../services/health-check');
const gaming = require('../services/gaming');
const { testGamingNetwork } = require('../services/network-gaming');
const { mt, setLang, resolveLang, langLabel, getLang, BASE_LANG } = require('../i18n');
const { checkForUpdates, getUpdateDownloadState } = require('../services/updater');
const { getAccountInfo } = require('../services/utils');
const { ICON_PATH } = require('../services/desktop-integration');

let mainWindow = null;

function getMainWindow() {
  return mainWindow;
}

/**
 * Background tasks own the timing; this function owns the delivery. A visible
 * NovaPulse window gets an in-app toast, a hidden one gets a native Windows
 * notification so a scheduled clean is never silent.
 */
function handleAutomationEvent(event) {
  if (!event || typeof event !== 'object') return;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('automation:event', event);
  }
  const visible = mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible();
  if (!visible && event.title && Notification.isSupported()) {
    try {
      new Notification({
        title: event.title,
        body: event.body || '',
        icon: ICON_PATH,
        silent: true
      }).show();
    } catch (err) {
      console.error('[automation] notification failed:', err.message);
    }
  }
}

function registerAll(mainWin) {
  ipcMain.handle('report:save-performance-csv', async (event, points) => {
    try {
      const { validPoint, toCsv } = require('../../shared/performance-report');
      if (!Array.isArray(points) || points.length > 10080 || !points.some(validPoint)) {
        return { status: 'empty' };
      }
      const win = BrowserWindow.fromWebContents(event.sender);
      const result = await dialog.showSaveDialog(win, {
        defaultPath: path.join(app.getPath('documents'), 'NovaPulse-Performance.csv'),
        filters: [{ name: 'CSV', extensions: ['csv'] }]
      });
      if (result.canceled || !result.filePath) return { status: 'cancelled' };
      await fs.writeFile(result.filePath, toCsv(points), 'utf8');
      return { status: 'saved' };
    } catch {
      return { status: 'failed' };
    }
  });
  ipcMain.handle('app:get-version', () => app.getVersion());
  ipcMain.handle('updater:state', () => getUpdateDownloadState());
  ipcMain.handle('report:save-pdf', async (event) => {
    try {
      const win = BrowserWindow.fromWebContents(event.sender);
      const result = await dialog.showSaveDialog(win, {
        defaultPath: path.join(app.getPath('documents'), 'NovaPulse-Report.pdf'),
        filters: [{ name: 'PDF', extensions: ['pdf'] }]
      });
      if (result.canceled || !result.filePath) return { status: 'cancelled' };
      const pdf = await event.sender.printToPDF({ printBackground: true, pageSize: 'A4' });
      await fs.writeFile(result.filePath, pdf);
      return { status: 'saved' };
    } catch {
      return { status: 'failed' };
    }
  });
  ipcMain.handle('feedback:open-draft', async (_event, draft) => {
    const { buildFeedbackDraft } = require('../services/feedback-draft');
    const result = buildFeedbackDraft(draft, app.getVersion());
    if (result.status !== 'ready') return result.status;
    try {
      await shell.openExternal(result.url);
      return 'opened';
    } catch {
      return 'failed';
    }
  });
  const communityLinks = new Map([
    ['kofi', 'https://ko-fi.com/arklabs'],
    ['discord', 'https://discord.gg/gHykvjz9nB']
  ]);
  ipcMain.handle('community:open', async (_event, key) => {
    const url = communityLinks.get(key);
    if (!url) return false;
    try {
      await shell.openExternal(url);
      return true;
    } catch {
      return false;
    }
  });
  mainWindow = mainWin;
  startAutomation({ onEvent: handleAutomationEvent });
  gaming.startGamingMonitor().catch((err) => console.error('[gaming] startup failed:', err.message));

  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return;
    mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize();
  });
  // Closing the window keeps NovaPulse alive in the notification area: the
  // floating quick panel must survive and the watchdog keeps running. Quitting
  // explicitly is done from the tray menu.
  ipcMain.handle('window:close', () => {
    if (!mainWindow) return;
    mainWindow.hide();
  });

  // SYSTEM & HARDWARE
  ipcMain.handle('system:get-hardware', async (event, forceRefresh) => {
    return await getFullHardwareInfo(forceRefresh);
  });

  ipcMain.handle('system:get-live', async () => {
    return await getLiveMetrics();
  });

  ipcMain.handle('system:get-fingerprint', () => {
    return { success: true, fingerprint: getSystemFingerprint() };
  });

  ipcMain.handle('system:get-temperatures', async () => {
    return await getTemperatures();
  });

  ipcMain.handle('system:export-report', async () => {
    const res = await exportSystemReport();
    if (res.success && res.filePath) {
      shell.showItemInFolder(res.filePath);
    }
    return res;
  });

  ipcMain.handle('system:save-card-image', async (event, base64) => {
    return await saveScoreCardImage(base64);
  });

  ipcMain.handle('system:open-path', async (event, targetPath) => {
    if (!targetPath || typeof targetPath !== 'string') {
      return { success: false, error: mt('err_invalid_path') };
    }

    const hasTraversal = targetPath.includes('..');
    let resolvedPath;
    try {
      resolvedPath = path.resolve(targetPath);
    } catch {
      return { success: false, error: mt('err_invalid_path') };
    }

    const lower = resolvedPath.toLowerCase();
    // Derive the protected roots from the environment so the blocklist still
    // works when Windows is installed on a drive other than C:.
    // Only the Windows directory itself is off-limits. Program Files and
    // ProgramData stay reachable because "open install folder" points there.
    const envRoots = [process.env.SystemRoot, process.env.windir];
    const forbidden = [
      path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'Windows').toLowerCase(),
      path.join(os.homedir(), 'AppData', 'Roaming', 'Microsoft', 'Windows').toLowerCase(),
      ...envRoots.filter(Boolean).map((p) => p.toLowerCase())
    ];

    for (const f of forbidden) {
      if (lower === f || lower.startsWith(f + '\\')) {
        return { success: false, error: mt('err_system_path_denied') };
      }
    }

    if (hasTraversal) {
      return { success: false, error: mt('err_parent_traversal') };
    }

    try {
      await fs.access(resolvedPath);
    } catch {
      return { success: false, error: mt('err_unreachable') };
    }

    shell.showItemInFolder(resolvedPath);
    return { success: true };
  });

  // CLEANER
  ipcMain.handle('cleaner:scan', async () => {
    return await scanJunkFiles();
  });

  /**
   * Generic destructive-action confirmation.
   *
   * The renderer already speaks the user's language, so the wording is passed
   * in rather than looked up here; only the button labels come from the main
   * process translations.
   */
  ipcMain.handle('ui:confirm', async (_event, payload) => {
    if (!mainWindow) return false;
    const { title = '', message = '', detail = '', danger = true } = payload || {};

    const choice = await dialog.showMessageBox(mainWindow, {
      type: danger ? 'warning' : 'question',
      title: String(title).slice(0, 120),
      message: String(message).slice(0, 300),
      detail: String(detail).slice(0, 600),
      buttons: [mt('confirm_cancel'), mt('confirm_yes')],
      defaultId: 1,
      cancelId: 0,
      noLink: true
    });

    return choice.response === 1;
  });

  ipcMain.handle('cleaner:clean', async (event, categories) => {
    if (!mainWindow) return { success: false, error: mt('err_no_window') };

    const confirm = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: mt('cleanc_title'),
      message: mt('cleanc_msg'),
      detail: mt('cleanc_detail'),
      buttons: [mt('confirm_cancel'), mt('cleanc_go')],
      defaultId: 0,
      cancelId: 0
    });

    if (confirm.response !== 1) {
      return { success: false, cancelled: true };
    }
    return await cleanSelectedTargets(categories);
  });

  ipcMain.handle('cleaner:quick-optimize', async () => {
    return await quickOneClickOptimize();
  });

  ipcMain.handle('cleaner:find-large', async () => {
    return await findLargeFiles();
  });

  ipcMain.handle('cleaner:toggle-turbo', async () => {
    return await toggleTurboBoost();
  });

  ipcMain.handle('cleaner:turbo-state', async () => {
    return await getTurboState();
  });

  // BENCHMARK
  ipcMain.handle('benchmark:run', async () => {
    return await executeLiveBenchmark();
  });

  // REGISTRY CLEANER (CCleaner Feature)
  ipcMain.handle('registry:scan', async () => {
    return await scanRegistryErrors();
  });

  ipcMain.handle('registry:clean', async (event, issueIds) => {
    if (!mainWindow) return { success: false, error: mt('err_no_window') };
    const confirm = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: mt('regc_title'),
      message: mt('regc_msg'),
      detail: mt('regc_detail'),
      buttons: [mt('confirm_cancel'), mt('regc_go')],
      defaultId: 1,
      cancelId: 0
    });
    if (confirm.response !== 1) {
      return { success: false, cancelled: true };
    }
    return await cleanRegistryErrors(issueIds);
  });

  // STARTUP MANAGER (CCleaner Feature)
  ipcMain.handle('tools:startup-list', async () => {
    return await listStartupPrograms();
  });

  ipcMain.handle('tools:startup-remove', async (event, item) => {
    return await removeStartupProgram(item);
  });

  // APP UNINSTALLER (CCleaner Feature)
  ipcMain.handle('tools:apps-list', async () => {
    return await listInstalledApps();
  });

  ipcMain.handle('tools:apps-uninstall', async (event, uninstallString, quiet) => {
    return await uninstallApp(uninstallString, quiet);
  });

  ipcMain.handle('tools:launch-app', async (_event, appName) => {
    try {
      return await launchApp(appName);
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  ipcMain.handle('tools:apps-leftovers', async (event, appName) => {
    return await findAppLeftovers(appName);
  });

  ipcMain.handle('tools:apps-clear-cache', async (event, appName) => {
    return await clearAppCache(appName);
  });

  // DUPLICATE FINDER (CCleaner Feature)
  ipcMain.handle('tools:duplicates-pick-folders', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return { success: false, error: mt('err_no_window') };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: mt('dupes_pick_title'),
      properties: ['openDirectory', 'multiSelections']
    });
    return result.canceled ? { success: true, canceled: true, folders: [] }
      : { success: true, canceled: false, folders: result.filePaths };
  });

  ipcMain.handle('tools:duplicates-scan', async (event, customDirs) => {
    try {
      return await scanDuplicateFiles(customDirs);
    } catch (error) {
      console.error('[ipc] duplicate scan failed:', error.message);
      return { success: false, error: 'dupes_scan_unavailable' };
    }
  });

  ipcMain.handle('tools:duplicates-delete', async (event, filePaths) => {
    if (!mainWindow) return { success: false, error: mt('err_no_window') };
    if (!Array.isArray(filePaths) || filePaths.length === 0 ||
        filePaths.some(filePath => typeof filePath !== 'string' || !filePath.trim())) {
      return { success: false, error: 'dupes_rescan_required' };
    }
    const uniquePaths = [...new Set(filePaths)];
    const confirm = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: mt('dupc_title'),
      message: mt('dupc_msg', { count: uniquePaths.length }),
      detail: mt('dupc_detail'),
      buttons: [mt('confirm_cancel'), mt('dupc_go')],
      defaultId: 0,
      cancelId: 0
    });
    if (confirm.response !== 1) {
      return { success: false, cancelled: true };
    }
    return await deleteDuplicateFiles(uniquePaths);
  });

  // DRIVE WIPER (CCleaner Premium Feature)
  ipcMain.handle('tools:drive-wiper-start', async (event, driveLetter) => {
    if (!mainWindow) return { success: false, error: mt('err_no_window') };
    const confirm = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: mt('wipc_title'),
      message: mt('wipc_msg', { drive: driveLetter }),
      detail: mt('wipc_detail'),
      buttons: [mt('confirm_cancel'), mt('wipc_go')],
      defaultId: 0,
      cancelId: 0
    });
    if (confirm.response !== 1) {
      return { success: false, cancelled: true };
    }
    return await wipeFreeSpace(driveLetter);
  });

  // SOFTWARE UPDATER (CCleaner Premium Feature)
  ipcMain.handle('tools:software-updater-scan', async () => {
    return await scanSoftwareUpdates();
  });

  ipcMain.handle('tools:software-updater-run', async (_event, packageId) => {
    return await updateSoftwarePackage(packageId);
  });

  // Gaming: user-selected executable library, automatic quiet profile and
  // local performance/network measurements.
  ipcMain.handle('gaming:pick-game', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return { success: false, error: 'no_window' };
    const result = await dialog.showOpenDialog(mainWindow, {
      title: mt('gaming_add_title'),
      properties: ['openFile'],
      filters: [{ name: 'Games', extensions: ['exe'] }]
    });
    return result.canceled ? { success: true, canceled: true } : gaming.addGame(result.filePaths[0]);
  });
  ipcMain.handle('gaming:remove-game', async (_event, executablePath) => gaming.removeGame(executablePath));
  ipcMain.handle('gaming:launch-game', async (_event, executablePath) => gaming.launchGame(executablePath));
  ipcMain.handle('gaming:storage', async (_event, executablePath) => gaming.getGameStorage(executablePath));
  ipcMain.handle('gaming:auto-mode', async (_event, enabled) => gaming.setAutoMode(enabled));
  ipcMain.handle('gaming:status', async () => gaming.getGamingStatus());
  ipcMain.handle('gaming:network-test', async (_event, host, count) => testGamingNetwork(host, count));

  // DRIVER & DEVICE ASSISTANT (read-only inventory + official Windows tools)
  ipcMain.handle('drivers:scan', async () => {
    return await scanDrivers();
  });

  ipcMain.handle('drivers:create-restore-point', async () => {
    return await createDriverRestorePoint();
  });

  ipcMain.handle('drivers:open-windows-update', async () => {
    return await openWindowsUpdate();
  });

  ipcMain.handle('drivers:open-device-manager', async () => {
    return await openDeviceManager();
  });

  // SETTINGS & LOGS
  ipcMain.handle('settings:get', async () => {
    return await getSettings();
  });

  ipcMain.handle('settings:set', async (event, key, value) => {
    const result = await setSetting(key, value);
    if (result && result.success && (key === 'theme' || key === 'palette')) {
      // The floating panel is a separate window and has to follow the theme and
      // the colour palette. Read the persisted value: setSetting normalizes it.
      const nextValue = result.config ? result.config[key] : value;
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send(key === 'theme' ? 'app:theme' : 'app:palette', nextValue);
        }
      }
    }
    return result;
  });

  ipcMain.handle('settings:toggle-startup', async () => {
    return await toggleStartup();
  });

  ipcMain.handle('settings:get-logs', async () => {
    return await getLogs();
  });

  // AUTOMATION STATUS (scheduled clean, junk monitor, low-disk guard)
  ipcMain.handle('automation:status', async () => {
    try {
      return await getAutomationStatus();
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('automation:run-scheduled-now', async () => {
    try {
      return await runScheduledCleanNow();
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('automation:run-junk-now', async () => {
    try {
      return await runJunkMonitorNow();
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // BROWSER PRIVACY (cache, history, cookies)
  ipcMain.handle('browser:scan-privacy', async () => {
    try {
      return await scanBrowserPrivacy();
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('browser:clean-privacy', async (_event, browserIds, categories) => {
    try {
      const ids = Array.isArray(browserIds)
        ? browserIds.filter((id) => typeof id === 'string').slice(0, 20)
        : null;
      return await cleanBrowserPrivacy(ids, categories);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // DISK MAINTENANCE (analyse + native Windows optimisation/TRIM)
  ipcMain.handle('disk:analyze', async () => {
    try {
      return await analyzeDisks();
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('network:diagnostics', async () => {
    try {
      return await getNetworkDiagnostics();
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('network:flush-dns', async () => {
    try {
      return await flushDnsCacheOnly();
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('disk:optimize', async (_event, letter) => {
    if (!mainWindow) return { success: false, error: mt('err_no_window') };
    const drive = String(letter || '').toUpperCase();
    if (!/^[A-Z]:$/.test(drive)) {
      return { success: false, error: mt('err_invalid_path') };
    }
    const confirm = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: mt('disk_maint_confirm_title', { drive }),
      message: mt('disk_maint_confirm_body', { drive }),
      detail: mt('disk_maint_confirm_detail'),
      buttons: [mt('confirm_cancel'), mt('disk_maint_confirm_go')],
      defaultId: 0,
      cancelId: 0
    });
    if (confirm.response !== 1) {
      return { success: false, cancelled: true };
    }
    return await optimizeVolume(drive);
  });

  // FULL HEALTH CHECK (junk + browsers + disks + system)
  ipcMain.handle('health:full-check', async () => {
    try {
      return await runFullHealthCheck();
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('system:get-processes', async () => {
    return await getProcesses();
  });

  // CONSEILS DATA-DRIVEN : matériel (cache) + métriques live + températures,
  // fusionnés avec d'éventuelles données de nettoyage fournies par le renderer.
  ipcMain.handle('advice:get', async (event, extra, forceRefresh) => {
    try {
      const safe = (extra && typeof extra === 'object') ? extra : {};
      const [hardware, temps, health] = await Promise.all([
        getFullHardwareInfo(false),
        getTemperatures().catch(() => ({ cpu: null })),
        getSystemHealth(forceRefresh === true).catch(() => null)
      ]);
      if (!hardware || !hardware.success) {
        return { success: false, error: hardware && hardware.error ? hardware.error : mt('err_hw_unavailable') };
      }
      // Sample live load after WMI/health probes: taking it at the start can
      // make the home screen show CPU/RAM figures that are tens of seconds old.
      const live = await getLiveMetrics();
      const advice = buildAdvice({
        hardware,
        live: live && live.success ? live : {},
        cpuTemp: temps && temps.available ? temps.cpu : null,
        health,
        junkTotalBytes: typeof safe.junkTotalBytes === 'number' ? safe.junkTotalBytes : undefined,
        junkFormatted: safe.junkFormatted,
        skippedBytes: typeof safe.skippedBytes === 'number' ? safe.skippedBytes : 0,
        skippedFormatted: safe.skippedFormatted,
        elevated: Boolean(safe.elevated),
        startupCount: typeof safe.startupCount === 'number' ? safe.startupCount : undefined
      });
      return { success: true, advice };
    } catch (e) {
      return { success: false, error: e.message };
    }
  });

  ipcMain.handle('updater:check', async () => {
    return await checkForUpdates();
  });

  ipcMain.handle('system:get-system-language', async () => {
    const lang = await getSystemLanguage();
    return { success: true, language: lang };
  });

  // Language switch: ask for confirmation, then persist the choice, retarget every
  // native surface (tray menu, notifications, message boxes) and re-apply the
  // renderer dictionaries. The switch happens live - no restart needed.
  ipcMain.handle('settings:set-language', async (event, rawLang) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { success: false, error: mt('err_no_window') };
    }

    const isAuto = !rawLang || rawLang === 'auto';
    let code = resolveLang(rawLang);
    if (!code) {
      // 'auto' -> follow the OS locale
      try {
        code = resolveLang(await getSystemLanguage());
      } catch {
        code = null;
      }
    }
    code = code || BASE_LANG;

    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: mt('langc_title'),
      message: mt('langc_msg', { lang: langLabel(code) }),
      detail: mt('langc_detail'),
      buttons: [mt('confirm_cancel'), mt('langc_go')],
      defaultId: 1,
      cancelId: 0
    });

    if (choice.response !== 1) {
      return { success: false, cancelled: true, language: getLang() };
    }

    await setSetting('language', rawLang);
    const applied = setLang(code);
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('app:language', applied);
    }
    return { success: true, language: applied, auto: isAuto };
  });

  ipcMain.handle('advice:apply-action', async (_event, action) => {
    try {
      return await runHealthAction(action);
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // Full account picture for the privileges card and the admin gating.
  ipcMain.handle('system:account-info', async () => {
    try {
      return { success: true, ...(await getAccountInfo()) };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  /**
   * Relaunches the app in an elevated token. Used when the account belongs to the
   * Administrators group but the current process is not elevated yet (the usual
   * "at home, admin rights available" case). Start-Process -Verb RunAs triggers
   * the UAC consent prompt, so the user stays in control.
   */
  ipcMain.handle('system:relaunch-elevated', async () => {
    try {
      const info = await getAccountInfo();
      if (info.elevated) {
        return { success: false, alreadyElevated: true };
      }
      if (!info.adminMember) {
        return { success: false, cannotElevate: true };
      }

      const execPath = process.execPath;
      // `--relaunched` lets the elevated process skip the single-instance lock:
      // it starts while this window is still shutting down, and without the flag
      // it would lose the lock race, quit immediately and close the whole app.
      const args = process.argv.slice(1).filter((a) => a !== '--relaunched');
      args.push('--relaunched');
      const quoted = args
        .map((a) => (/[\s"]/.test(a) ? '"' + a.replace(/"/g, '\\"') + '"' : a))
        .join(' ');

      const ps =
        'Start-Process -FilePath ' +
        "'" +
        execPath.replace(/'/g, "''") +
        "'" +
        (quoted ? ' -ArgumentList ' + "'" + quoted.replace(/'/g, "''") + "'" : '') +
        ' -Verb RunAs';

      const result = await new Promise((resolve) => {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps],
          { timeout: 15000, windowsHide: true, encoding: 'utf8' },
          (err) => resolve({ ok: !err })
        );
      });

      if (!result.ok) {
        // A cancelled UAC prompt also lands here, which is not an error worth
        // surfacing as a failure message.
        return { success: false, cancelled: true };
      }

      // The elevated instance owns the window now.
      setTimeout(() => {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) win.destroy();
        app.quit();
      }, 700);

      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // Recommendations can point at the exact Windows page or tool that fixes the
  // problem. Only whitelisted destinations are accepted, so the renderer can
  // never ask the main process to open an arbitrary URI or executable.
  const SETTINGS_URIS = {
    'windows-security': 'windowsdefender://',
    activation: 'ms-settings:activation',
    'windows-update': 'ms-settings:windowsupdate',
    'storage-sense': 'ms-settings:storagesense',
    display: 'ms-settings:display',
    privacy: 'ms-settings:privacy',
    'privacy-ad': 'ms-settings:privacy-general',
    apps: 'ms-settings:appsfeatures',
    power: 'ms-settings:powersleep',
    about: 'ms-settings:about'
  };

  const SYSTEM_FOLDERS = {
    downloads: () => path.join(os.homedir(), 'Downloads'),
    temp: () => os.tmpdir(),
    'windows-old': () => path.join(process.env.SystemDrive || 'C:', 'Windows.old')
  };

  const SYSTEM_TOOLS = {
    defrag: { bin: 'dfrgui.exe', args: [] },
    'event-viewer': { bin: 'eventvwr.exe', args: [] },
    'device-manager': { bin: 'mmc.exe', args: ['devmgmt.msc'] },
    'disk-cleanup': { bin: 'cleanmgr.exe', args: [] },
    'task-manager': { bin: 'taskmgr.exe', args: [] },
    'system-info': { bin: 'msinfo32.exe', args: [] },
    'resource-monitor': { bin: 'resmon.exe', args: [] },
    'memory-diagnostic': { bin: 'mdsched.exe', args: [] },
    'system-restore': { bin: 'rstrui.exe', args: [] },
    'uac-settings': { bin: 'UserAccountControlSettings.exe', args: [] }
  };

  ipcMain.handle('system:open-settings', async (_event, key) => {
    const uri = SETTINGS_URIS[key];
    if (!uri) return { success: false, error: mt('err_invalid_path') };
    try {
      await shell.openExternal(uri);
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('system:open-folder', async (_event, key) => {
    const resolveFolder = SYSTEM_FOLDERS[key];
    if (!resolveFolder) return { success: false, error: mt('err_invalid_path') };
    const folder = resolveFolder();
    try {
      await fs.access(folder);
      const failure = await shell.openPath(folder);
      return failure ? { success: false, error: failure } : { success: true };
    } catch {
      return { success: false, error: mt('err_unreachable') };
    }
  });

  ipcMain.handle('system:open-tool', async (_event, key) => {
    const tool = SYSTEM_TOOLS[key];
    if (!tool) return { success: false, error: mt('err_invalid_path') };
    try {
      const child = spawn(tool.bin, tool.args, { detached: true, stdio: 'ignore' });
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      child.unref();
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // Used by the "cannot be granted" hint: open the Windows account type dialog.
  ipcMain.handle('system:open-account-settings', async () => {
    try {
      // SystemRoot is honoured so a Windows installed on another drive still works.
      const netplwiz = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'netplwiz.exe');
      const failure = await shell.openPath(netplwiz);
      return failure ? { success: false, error: failure } : { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // ---------------------------------------------------------------
  // EXTRA TOOLS: recycle bin, browser caches, bloatware
  // ---------------------------------------------------------------
  ipcMain.handle('tools:scan-recycle-bin', async () => {
    try {
      const res = await scanRecycleBin();
      return { success: true, ...res };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('tools:empty-recycle-bin', async () => {
    try {
      const result = await emptyRecycleBin();
      // Propagate a real failure (e.g. unresolved_sid) instead of masking it as
      // a success, and pass the removed/denied counts the renderer reports.
      if (!result || result.success === false) {
        return { success: false, error: (result && result.error) || 'empty_failed' };
      }
      const after = await scanRecycleBin();
      return {
        success: true,
        removedEntries: result.removedEntries,
        deniedEntries: result.deniedEntries,
        ...after
      };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('tools:scan-browser-caches', async () => {
    try {
      return { success: true, browsers: await scanBrowserCaches() };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('tools:clean-browser-caches', async (_event, ids) => {
    try {
      const res = await cleanBrowserCaches(ids);
      return { success: true, ...res, browsers: await scanBrowserCaches() };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('tools:scan-bloatware', async () => {
    try {
      return { success: true, apps: await scanBloatware() };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('tools:remove-bloatware', async (_event, packages) => {
    try {
      const res = await removeBloatware(packages);
      return { success: true, ...res, apps: await scanBloatware() };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // ---------------------------------------------------------------
  // QUICK LAUNCHER
  // ---------------------------------------------------------------
  ipcMain.handle('tools:search-apps', async (_event, query) => {
    try {
      const q = String(query || '').trim();
      const res = await listInstalledApps();
      // A failed read must not look like "this PC has no applications".
      if (res && res.success === false) {
        return { success: false, error: res.error || mt('err_read_failed') };
      }
      // Shape varies with the service version, so both wrappers are accepted.
      const all = Array.isArray(res)
        ? res
        : res && Array.isArray(res.apps)
          ? res.apps
          : res && Array.isArray(res.items)
            ? res.items
            : [];

      // An empty query means "give me everything": the launcher loads the list
      // once and filters it locally, so typing never waits on PowerShell.
      if (!q) return { success: true, apps: all.slice(0, 300) };

      const needle = q.toLowerCase();
      const matches = all
        .filter((a) => a && a.Name && a.Name.toLowerCase().includes(needle))
        .slice(0, 25);
      return { success: true, apps: matches };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // ---------------------------------------------------------------
  // BOOT ANALYSIS
  // ---------------------------------------------------------------
  ipcMain.handle('tools:boot-report', async () => {
    try {
      return { success: true, ...(await buildBootReport()) };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // ---------------------------------------------------------------
  // REPORT HISTORY
  // ---------------------------------------------------------------
  ipcMain.handle('reports:list', async () => {
    try {
      return { success: true, reports: await listReports() };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:add', async (_event, entry) => {
    try {
      const saved = await addReport(entry);
      return { success: true, report: saved };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:clear', async () => {
    try {
      await clearReports();
      return { success: true, reports: [] };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // ---------------------------------------------------------------
  // WATCHDOG / DO NOT DISTURB
  // ---------------------------------------------------------------
  ipcMain.handle('watchdog:status', async () => {
    try {
      return { success: true, ...getWatchdogStatus() };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('watchdog:start', async (_event, intervalMinutes) => {
    try {
      // Interval and "on" state are persisted so the feature survives a restart.
      if (intervalMinutes !== undefined && intervalMinutes !== null) {
        await setSetting('watchdogIntervalMinutes', Number(intervalMinutes));
      }
      await setSetting('watchdogEnabled', true);
      const status = startWatchdog(intervalMinutes);
      return { success: true, ...status };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('watchdog:stop', async () => {
    try {
      stopWatchdog();
      await setSetting('watchdogEnabled', false);
      return { success: true, ...getWatchdogStatus() };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  // Accepts either a duration in minutes or { minutes }. 0 turns DND off.
  ipcMain.handle('watchdog:dnd', async (_event, payload) => {
    try {
      const minutes = payload && typeof payload === 'object' ? Number(payload.minutes) : Number(payload);
      setDndMinutes(minutes);
      // Persisted so closing the app does not silently cancel a quiet period.
      await setSetting('watchdogDndUntil', getWatchdogStatus().dndUntil);
      // The full status is returned so the UI can show the remaining time
      // without recomputing it from a bare timestamp.
      return { success: true, ...getWatchdogStatus() };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });
}

module.exports = { registerAll, getMainWindow };
