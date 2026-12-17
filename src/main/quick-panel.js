'use strict';

const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const { getSettings, setSetting } = require('./services/settings');
const geo = require('./quick-panel-geometry');

// The quick panel is its own always-on-top window: it can leave the NovaPulse
// window, survives the main window being hidden, and remembers where the user
// dropped it. `anchor` is the top-left of the collapsed bubble window.
let quickWindow = null;
let getMainWindow = () => null;
let onStateChange = () => {};
let anchor = null;
let expanded = false;
let flipped = false;
let visible = true;
let ipcReady = false;
let topmostTimer = null;

// Windows only has one "topmost" band, so another topmost window (or the user
// clicking another app) can still cover the panel even with alwaysOnTop set.
// Re-asserting the z-order on a slow timer keeps the bubble above every normal
// window, which is what a floating quick panel is expected to do.
const TOPMOST_INTERVAL_MS = 2000;

function raisePanel() {
  if (!quickWindow || quickWindow.isDestroyed() || !visible) return;
  // Re-assert the level every time: a fullscreen app or another topmost window
  // can push the panel down the z-order, and only a fresh setAlwaysOnTop() +
  // moveTop() puts it back.
  quickWindow.setAlwaysOnTop(true, 'screen-saver');
  try {
    quickWindow.moveTop();
  } catch {
    /* moveTop is not available on every platform */
  }
}

function startTopmostWatch() {
  if (topmostTimer) return;
  topmostTimer = setInterval(raisePanel, TOPMOST_INTERVAL_MS);
}

function stopTopmostWatch() {
  if (topmostTimer) clearInterval(topmostTimer);
  topmostTimer = null;
}

function areaFor(point) {
  const display = point ? screen.getDisplayNearestPoint(point) : screen.getPrimaryDisplay();
  return display.workArea;
}

function anchorArea(a) {
  return areaFor({ x: a.x + geo.COLLAPSED_SIZE / 2, y: a.y + geo.COLLAPSED_SIZE / 2 });
}

function currentSize() {
  return expanded
    ? { width: geo.EXPANDED_WIDTH, height: geo.EXPANDED_HEIGHT }
    : { width: geo.COLLAPSED_SIZE, height: geo.COLLAPSED_SIZE };
}

function applyBounds() {
  if (!quickWindow || quickWindow.isDestroyed() || !anchor) return;
  const size = currentSize();
  if (!expanded) {
    const pos = geo.clampToArea(anchor.x, anchor.y, size.width, size.height, anchorArea(anchor));
    quickWindow.setBounds({ x: pos.x, y: pos.y, ...size });
    return;
  }
  const bounds = geo.expandedBounds(anchor, anchorArea(anchor));
  flipped = bounds.flipped;
  quickWindow.setBounds({ x: bounds.x, y: bounds.y, ...size });
}

function statePayload() {
  return { visible, expanded, flipped };
}

function broadcast() {
  const payload = statePayload();
  for (const win of BrowserWindow.getAllWindows()) {
    if (win && !win.isDestroyed()) win.webContents.send('quick-panel:state', payload);
  }
  try {
    onStateChange(payload);
  } catch {
    /* the tray refresh must never break the toggle */
  }
}

function showPanel() {
  visible = true;
  expanded = false;
  flipped = false;
  applyBounds();
  if (quickWindow && !quickWindow.isDestroyed()) {
    quickWindow.showInactive();
    raisePanel();
  }
  startTopmostWatch();
  broadcast();
}

function hidePanel() {
  visible = false;
  expanded = false;
  stopTopmostWatch();
  if (quickWindow && !quickWindow.isDestroyed()) quickWindow.hide();
  broadcast();
}

function togglePanel() {
  if (visible) hidePanel();
  else showPanel();
}

function setVisible(next) {
  if (next) showPanel();
  else hidePanel();
}

function setExpanded(next) {
  if (!visible) {
    if (!next) return;
    showPanel();
  }
  expanded = Boolean(next);
  applyBounds();
  broadcast();
}

function dragMove(x, y) {
  if (!quickWindow || quickWindow.isDestroyed()) return;
  // Windows enlarges transparent windows a little on every move while the
  // pointer is held down at a fractional display scale (125%, 150%...). Set the
  // size explicitly on each step so the window only ever translates.
  const size = currentSize();
  const area = areaFor({ x: x + size.width / 2, y: y + size.height / 2 });
  const pos = geo.clampToArea(x, y, size.width, size.height, area);
  quickWindow.setBounds({ x: pos.x, y: pos.y, ...size }, false);
}

async function persistAnchor() {
  if (!quickWindow || quickWindow.isDestroyed()) return { success: false };
  const bounds = quickWindow.getBounds();
  const next = geo.anchorFromBounds(bounds, expanded, flipped);
  const clamped = geo.clampToArea(next.x, next.y, geo.COLLAPSED_SIZE, geo.COLLAPSED_SIZE, anchorArea(next));
  anchor = clamped;
  try {
    await setSetting('quickPanelPos', anchor);
  } catch {
    /* position persistence is best-effort */
  }
  return { success: true, anchor };
}

async function runAction(action) {
  if (action !== 'boost' && action !== 'scan') return { success: false };
  const win = getMainWindow();
  if (!win || win.isDestroyed()) return { success: false };
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send('quick-panel:run-action', action);
  return { success: true };
}

function registerIpc() {
  if (ipcReady) return;
  ipcReady = true;

  ipcMain.handle('quick-panel:state', () => statePayload());
  ipcMain.handle('quick-panel:toggle', () => {
    togglePanel();
    return statePayload();
  });
  ipcMain.handle('quick-panel:set-visible', (_event, next) => {
    setVisible(Boolean(next));
    return statePayload();
  });
  ipcMain.handle('quick-panel:set-expanded', (_event, next) => {
    setExpanded(Boolean(next));
    return statePayload();
  });
  ipcMain.handle('quick-panel:action', (_event, action) => runAction(action));
  ipcMain.handle('quick-panel:drag-start', () => {
    if (!quickWindow || quickWindow.isDestroyed()) return null;
    // Snap back to the canonical size before any move, in case a previous drag
    // left the window with Windows' drift.
    applyBounds();
    return { bounds: quickWindow.getBounds(), expanded, flipped };
  });
  ipcMain.on('quick-panel:drag-move', (_event, x, y) => {
    if (Number.isFinite(x) && Number.isFinite(y)) dragMove(x, y);
  });
  ipcMain.handle('quick-panel:drag-end', async () => {
    const result = await persistAnchor();
    applyBounds();
    return result;
  });
}

function handleDisplayChange() {
  if (!anchor) return;
  anchor = geo.clampToArea(anchor.x, anchor.y, geo.COLLAPSED_SIZE, geo.COLLAPSED_SIZE, anchorArea(anchor));
  applyBounds();
}

function createQuickWindow() {
  quickWindow = new BrowserWindow({
    x: anchor.x,
    y: anchor.y,
    width: geo.COLLAPSED_SIZE,
    height: geo.COLLAPSED_SIZE,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    // No system frame at all: WS_THICKFRAME/rounded corners would draw a faint
    // square around the transparent bubble.
    thickFrame: false,
    roundedCorners: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });

  // Highest topmost level: the bubble has to stay above every application
  // window, not only the NovaPulse window.
  quickWindow.setAlwaysOnTop(true, 'screen-saver');
  if (process.platform === 'darwin') {
    quickWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  quickWindow.loadFile(path.join(__dirname, '../renderer/quick.html'));

  quickWindow.webContents.once('did-finish-load', () => {
    if (visible) {
      applyBounds();
      quickWindow.showInactive();
      raisePanel();
      startTopmostWatch();
    }
    broadcast();
  });

  // When the user clicks another application the panel loses focus: bring it
  // back above immediately instead of waiting for the next timer tick.
  quickWindow.on('blur', () => {
    if (visible) setTimeout(raisePanel, 50);
  });

  quickWindow.on('closed', () => {
    stopTopmostWatch();
    quickWindow = null;
  });
}

async function initQuickPanel(options) {
  getMainWindow = options.getMainWindow || getMainWindow;
  onStateChange = options.onStateChange || onStateChange;

  let saved = null;
  try {
    const settings = await getSettings();
    saved = settings.quickPanelPos;
    // Opt-in: hidden on first launch, then the user's choice (tray, titlebar,
    // settings or global shortcut) is restored at startup.
    visible = Boolean(settings.quickPanelAutoShow);
  } catch {
    /* first launch without a config file */
  }
  anchor = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)
    ? { x: Math.round(saved.x), y: Math.round(saved.y) }
    : geo.defaultAnchor(screen.getPrimaryDisplay().workArea);

  registerIpc();
  createQuickWindow();

  screen.on('display-metrics-changed', handleDisplayChange);
  screen.on('display-added', handleDisplayChange);
  screen.on('display-removed', handleDisplayChange);
}

function isQuickPanelVisible() {
  return visible;
}

module.exports = {
  initQuickPanel,
  isQuickPanelVisible,
  showPanel,
  hidePanel,
  togglePanel
};
