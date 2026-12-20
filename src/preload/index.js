const { contextBridge, ipcRenderer } = require('electron');

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

contextBridge.exposeInMainWorld('api', {
  openCommunityLink: (key) => ipcRenderer.invoke('community:open', key),
  openFeedbackDraft: (draft) => ipcRenderer.invoke('feedback:open-draft', draft),
  // Window controls
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('window:close'),

  // Floating quick panel (separate always-on-top window)
  quickPanelState: () => ipcRenderer.invoke('quick-panel:state'),
  toggleQuickPanel: () => ipcRenderer.invoke('quick-panel:toggle'),
  setQuickPanelVisible: (visible) => ipcRenderer.invoke('quick-panel:set-visible', visible),
  setQuickPanelExpanded: (expanded) => ipcRenderer.invoke('quick-panel:set-expanded', expanded),
  runQuickPanelAction: (action) => ipcRenderer.invoke('quick-panel:action', action),
  quickPanelDragStart: () => ipcRenderer.invoke('quick-panel:drag-start'),
  quickPanelDragMove: (x, y) => ipcRenderer.send('quick-panel:drag-move', x, y),
  quickPanelDragEnd: () => ipcRenderer.invoke('quick-panel:drag-end'),
  onQuickPanelState: (callback) => ipcRenderer.on('quick-panel:state', (_event, state) => callback(state)),
  onQuickPanelAction: (callback) => ipcRenderer.on('quick-panel:run-action', (_event, action) => callback(action)),
  onThemeChanged: (callback) => ipcRenderer.on('app:theme', (_event, theme) => callback(theme)),
  onPaletteChanged: (callback) => ipcRenderer.on('app:palette', (_event, palette) => callback(palette)),

  // Hardware & Diagnostics
  getHardwareInfo: (forceRefresh) => ipcRenderer.invoke('system:get-hardware', forceRefresh),
  getFingerprint: () => ipcRenderer.invoke('system:get-fingerprint'),
  getLiveMetrics: () => ipcRenderer.invoke('system:get-live'),
  getTemperatures: () => ipcRenderer.invoke('system:get-temperatures'),
  exportReport: () => ipcRenderer.invoke('system:export-report'),
  savePdfReport: () => ipcRenderer.invoke('report:save-pdf'),
  savePerformanceCsv: (points) => ipcRenderer.invoke('report:save-performance-csv', points),
  saveCardImage: (base64) => ipcRenderer.invoke('system:save-card-image', base64),
  openPath: (targetPath) => ipcRenderer.invoke('system:open-path', targetPath),
  getProcesses: () => ipcRenderer.invoke('system:get-processes'),
  getSystemLanguage: () => ipcRenderer.invoke('system:get-system-language'),
  getAccountInfo: () => ipcRenderer.invoke('system:account-info'),
  relaunchElevated: () => ipcRenderer.invoke('system:relaunch-elevated'),
  openAccountSettings: () => ipcRenderer.invoke('system:open-account-settings'),
  getAdvice: (extra, forceRefresh) => ipcRenderer.invoke('advice:get', extra, forceRefresh),
  applyAdviceAction: (action) => ipcRenderer.invoke('advice:apply-action', action),
  openSettings: (key) => ipcRenderer.invoke('system:open-settings', key),
  openFolder: (key) => ipcRenderer.invoke('system:open-folder', key),
  openTool: (key) => ipcRenderer.invoke('system:open-tool', key),

  // Extra tools
  scanRecycleBin: () => ipcRenderer.invoke('tools:scan-recycle-bin'),
  emptyRecycleBin: () => ipcRenderer.invoke('tools:empty-recycle-bin'),
  scanBrowserCaches: () => ipcRenderer.invoke('tools:scan-browser-caches'),
  cleanBrowserCaches: (ids) => ipcRenderer.invoke('tools:clean-browser-caches', ids),
  scanBloatware: () => ipcRenderer.invoke('tools:scan-bloatware'),
  removeBloatware: (packages) => ipcRenderer.invoke('tools:remove-bloatware', packages),
  searchApps: (query) => ipcRenderer.invoke('tools:search-apps', query),
  launchApp: (app) => ipcRenderer.invoke('tools:launch-app', app),

  // Boot analysis
  bootReport: () => ipcRenderer.invoke('tools:boot-report'),

  // Report history
  listReports: () => ipcRenderer.invoke('reports:list'),
  addReport: (entry) => ipcRenderer.invoke('reports:add', entry),
  clearReports: () => ipcRenderer.invoke('reports:clear'),

  // Watchdog / Do Not Disturb
  watchdogStatus: () => ipcRenderer.invoke('watchdog:status'),
  watchdogStart: (interval) => ipcRenderer.invoke('watchdog:start', interval),
  watchdogStop: () => ipcRenderer.invoke('watchdog:stop'),
  watchdogDnd: (until) => ipcRenderer.invoke('watchdog:dnd', until),

  showConfirm: (title, message, detail, danger) =>
    ipcRenderer.invoke('ui:confirm', { title, message, detail, danger }),

  // Cleaner & Optimizations
  scanJunk: () => ipcRenderer.invoke('cleaner:scan'),
  cleanJunk: (categories) => ipcRenderer.invoke('cleaner:clean', categories),
  quickOptimize: () => ipcRenderer.invoke('cleaner:quick-optimize'),
  findLargeFiles: () => ipcRenderer.invoke('cleaner:find-large'),
  toggleTurbo: () => ipcRenderer.invoke('cleaner:toggle-turbo'),
  getTurboState: () => ipcRenderer.invoke('cleaner:turbo-state'),

  // Benchmark
  runBenchmark: () => ipcRenderer.invoke('benchmark:run'),

  // CCleaner Features: Registry
  scanRegistry: () => ipcRenderer.invoke('registry:scan'),
  cleanRegistry: (issueIds) => ipcRenderer.invoke('registry:clean', issueIds),

  // CCleaner Features: Startup Manager
  listStartup: () => ipcRenderer.invoke('tools:startup-list'),
  removeStartup: (item) => ipcRenderer.invoke('tools:startup-remove', item),

  // CCleaner Features: App Uninstaller & Leftovers
  listApps: () => ipcRenderer.invoke('tools:apps-list'),
  uninstallApp: (uninstallString, quiet) => ipcRenderer.invoke('tools:apps-uninstall', uninstallString, quiet),
  findAppLeftovers: (appName) => ipcRenderer.invoke('tools:apps-leftovers', appName),
  clearAppCache: (appName) => ipcRenderer.invoke('tools:apps-clear-cache', appName),

  // CCleaner Features: Duplicate Finder
  chooseDuplicateFolders: () => ipcRenderer.invoke('tools:duplicates-pick-folders'),
  scanDuplicates: (customDirs) => ipcRenderer.invoke('tools:duplicates-scan', customDirs),
  deleteDuplicates: (filePaths) => ipcRenderer.invoke('tools:duplicates-delete', filePaths),

  // CCleaner Premium Features: Drive Wiper & Software Updater
  wipeFreeSpace: (driveLetter) => ipcRenderer.invoke('tools:drive-wiper-start', driveLetter),
  scanSoftwareUpdates: () => ipcRenderer.invoke('tools:software-updater-scan'),
  updateSoftwarePackage: (packageId) => ipcRenderer.invoke('tools:software-updater-run', packageId),

  // Pro gaming tools
  pickGamingGame: () => ipcRenderer.invoke('gaming:pick-game'),
  removeGamingGame: (executablePath) => ipcRenderer.invoke('gaming:remove-game', executablePath),
  launchGamingGame: (executablePath) => ipcRenderer.invoke('gaming:launch-game', executablePath),
  getGamingStorage: (executablePath) => ipcRenderer.invoke('gaming:storage', executablePath),
  setGamingAutoMode: (enabled) => ipcRenderer.invoke('gaming:auto-mode', enabled),
  getGamingStatus: () => ipcRenderer.invoke('gaming:status'),
  testGamingNetwork: (host, count) => ipcRenderer.invoke('gaming:network-test', host, count),

  // Driver & device assistant (read-only)
  scanDrivers: () => ipcRenderer.invoke('drivers:scan'),
  createDriverRestorePoint: () => ipcRenderer.invoke('drivers:create-restore-point'),
  openWindowsUpdate: () => ipcRenderer.invoke('drivers:open-windows-update'),
  openDeviceManager: () => ipcRenderer.invoke('drivers:open-device-manager'),

  // Automation & monitoring
  automationStatus: () => ipcRenderer.invoke('automation:status'),
  runScheduledCleanNow: () => ipcRenderer.invoke('automation:run-scheduled-now'),
  runJunkMonitorNow: () => ipcRenderer.invoke('automation:run-junk-now'),
  onAutomationEvent: (callback) => ipcRenderer.on('automation:event', (_event, data) => callback(data)),

  // Browser privacy: cache, history and cookies
  scanBrowserPrivacy: () => ipcRenderer.invoke('browser:scan-privacy'),
  cleanBrowserPrivacy: (browserIds, categories) => ipcRenderer.invoke('browser:clean-privacy', browserIds, categories),

  // Network diagnostics (read-only + disposable cache flush)
  networkDiagnostics: () => ipcRenderer.invoke('network:diagnostics'),
  flushDnsCache: () => ipcRenderer.invoke('network:flush-dns'),

  // Disk maintenance & native Windows optimisation (TRIM / defrag)
  analyzeDisks: () => ipcRenderer.invoke('disk:analyze'),
  optimizeDisk: (driveLetter) => ipcRenderer.invoke('disk:optimize', driveLetter),

  // Full health check
  runHealthCheck: () => ipcRenderer.invoke('health:full-check'),

  // Settings, Logs & Auto-Clean
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSetting: (key, value) => ipcRenderer.invoke('settings:set', key, value),
  toggleStartup: () => ipcRenderer.invoke('settings:toggle-startup'),
  getLogs: () => ipcRenderer.invoke('settings:get-logs'),
  setLanguage: (lang) => ipcRenderer.invoke('settings:set-language', lang),
  onLanguageChanged: (callback) => ipcRenderer.on('app:language', (_event, code) => callback(code)),

  // Updater
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  getUpdateState: () => ipcRenderer.invoke('updater:state'),
  onUpdateProgress: (callback) => ipcRenderer.on('updater:progress', (_event, data) => callback(data)),
  onNotification: (callback) => ipcRenderer.on('updater:notification', (_event, data) => callback(data)),

  // Utilities
  escapeHtml: (str) => escapeHtml(str)
});
