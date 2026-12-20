(function () {
  'use strict';

  const api = window.api;
  const bubble = document.getElementById('quick-bubble');
  const panel = document.getElementById('quick-panel');
  const head = document.getElementById('quick-head');
  const win = document.getElementById('quick-window');
  const collapseBtn = document.getElementById('quick-collapse');
  const closeBtn = document.getElementById('quick-close');
  const boostBtn = document.getElementById('quick-boost');
  const scanBtn = document.getElementById('quick-scan');

  let expanded = false;
  let liveTimer = null;
  let gameTimer = null;
  let lastTemperatureSampleAt = 0;
  let lastTemps = null;
  let hasTemperatureSample = false;
  let drag = null;
  let activePalette = window.NovaPalettes ? window.NovaPalettes.DEFAULT_PALETTE : 'monochrome';

  function applyPalette(paletteId) {
    if (!window.NovaPalettes) return;
    activePalette = window.NovaPalettes.normalize(paletteId);
    window.NovaPalettes.apply(
      activePalette,
      document.body.classList.contains('theme-light') ? 'light' : 'dark',
      document.body
    );
  }

  function applyTheme(theme) {
    document.body.classList.toggle('theme-light', theme === 'light');
    // The palette has separate dark/light tokens: re-apply it after the class.
    applyPalette(activePalette);
  }

  function renderMetrics(live) {
    if (!live || !live.success) return;
    const cpu = Math.max(0, Math.min(100, Number(live.cpuLoad) || 0));
    const ram = Math.max(0, Math.min(100, Number(live.ramUsage) || 0));
    const cpuValue = document.getElementById('quick-cpu');
    const cpuBar = document.getElementById('quick-cpu-bar');
    const ramValue = document.getElementById('quick-ram');
    const ramBar = document.getElementById('quick-ram-bar');
    if (cpuValue) cpuValue.textContent = Math.round(cpu) + '%';
    if (cpuBar) cpuBar.style.width = cpu + '%';
    if (ramValue) ramValue.textContent = Math.round(ram) + '%';
    if (ramBar) ramBar.style.width = ram + '%';
  }

  function renderTemperature(temps) {
    lastTemps = temps;
    hasTemperatureSample = true;
    const value = document.getElementById('quick-temp');
    const bar = document.getElementById('quick-temp-bar');
    const meter = document.getElementById('quick-temp-meter');
    if (!value || !bar || !meter) return;
    const cpu = temps && temps.success ? Number(temps.cpu) : NaN;
    if (!Number.isFinite(cpu) || cpu <= 0) {
      value.textContent = window.NovaI18n.t('home_temp_na');
      bar.style.width = '0%';
      meter.classList.remove('quick-hot');
      return;
    }
    value.textContent = Math.round(cpu) + '°C';
    bar.style.width = Math.max(0, Math.min(100, cpu)) + '%';
    meter.classList.toggle('quick-hot', cpu >= 85);
  }

  async function refreshMetrics() {
    if (!expanded || document.hidden) return;
    try {
      renderMetrics(await api.getLiveMetrics());
      if (Date.now() - lastTemperatureSampleAt >= 10000) {
        lastTemperatureSampleAt = Date.now();
        try {
          renderTemperature(await api.getTemperatures());
        } catch {
          renderTemperature(null);
        }
      }
    } catch {
      /* a failed sample must not clear the previous values */
    }
  }

  async function refreshGameStatus() {
    if (!expanded || document.hidden) return;
    const statusEl = document.getElementById('quick-game-status');
    if (!statusEl) return;
    try {
      const status = await api.getGamingStatus();
      if (status && status.active && status.activeGame) {
        statusEl.textContent = window.NovaI18n.t('gaming_quick_active', { name: status.activeGame.name });
        statusEl.hidden = false;
      } else {
        statusEl.hidden = true;
        statusEl.textContent = '';
      }
    } catch { statusEl.hidden = true; }
  }

  function startMetrics() {
    if (liveTimer) return;
    refreshMetrics();
    liveTimer = setInterval(refreshMetrics, 2500);
    refreshGameStatus();
    gameTimer = setInterval(refreshGameStatus, 5000);
  }

  function stopMetrics() {
    if (liveTimer) clearInterval(liveTimer);
    if (gameTimer) clearInterval(gameTimer);
    liveTimer = null;
    gameTimer = null;
  }

  function setExpanded(next, fromMain) {
    expanded = Boolean(next);
    panel.hidden = !expanded;
    bubble.setAttribute('aria-expanded', String(expanded));
    win.classList.toggle('panel-open', expanded);
    if (expanded) startMetrics();
    else stopMetrics();
    if (!fromMain) api.setQuickPanelExpanded(expanded);
  }

  function applyState(state) {
    if (!state) return;
    // Near the left edge the panel window grows to the right of the bubble, so
    // the flex order has to mirror as well.
    win.classList.toggle('flip', !!state.flipped);
    if (state.expanded !== expanded) setExpanded(state.expanded, true);
  }

  // ------------------------------------------------------------------
  // Drag: the window itself moves on the desktop (it is not constrained by
  // the NovaPulse window). Pointer coordinates are read in screen space.
  // ------------------------------------------------------------------
  function beginDrag(event) {
    if (!event.isPrimary || event.button !== 0) return;
    if (event.target.closest && event.target.closest('.quick-icon-btn, .quick-action')) return;
    drag = {
      id: event.pointerId,
      startScreenX: event.screenX,
      startScreenY: event.screenY,
      moved: false,
      source: event.currentTarget,
      base: null,
      pending: null,
      frame: 0
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is an optimisation, not a requirement */
    }
    api.quickPanelDragStart().then((info) => {
      if (drag && info && info.bounds) drag.base = info.bounds;
    }).catch(() => {});
  }

  function moveDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.screenX - drag.startScreenX;
    const dy = event.screenY - drag.startScreenY;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    drag.pending = { dx, dy };
    if (drag.frame) return;
    drag.frame = requestAnimationFrame(() => {
      drag.frame = 0;
      if (!drag || !drag.base || !drag.pending) return;
      api.quickPanelDragMove(
        Math.round(drag.base.x + drag.pending.dx),
        Math.round(drag.base.y + drag.pending.dy)
      );
    });
  }

  function endDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const moved = drag.moved;
    const source = drag.source;
    try {
      source.releasePointerCapture(event.pointerId);
    } catch {
      /* already released */
    }
    drag = null;
    if (moved) {
      api.quickPanelDragEnd();
    } else if (source === bubble) {
      setExpanded(!expanded);
    }
  }

  [bubble, head].forEach((el) => {
    if (!el) return;
    el.addEventListener('pointerdown', beginDrag);
    el.addEventListener('pointermove', moveDrag);
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
  });

  // Enter/Space on the bubble never fires pointer events; `detail === 0` is
  // the browser's signal for a keyboard-generated click.
  bubble.addEventListener('click', (event) => {
    if (event.detail !== 0) return;
    setExpanded(!expanded);
  });

  collapseBtn.addEventListener('click', () => setExpanded(false));
  closeBtn.addEventListener('click', () => api.setQuickPanelVisible(false));

  boostBtn.addEventListener('click', () => {
    setExpanded(false);
    api.runQuickPanelAction('boost');
  });
  scanBtn.addEventListener('click', () => {
    setExpanded(false);
    api.runQuickPanelAction('scan');
  });

  api.onQuickPanelState(applyState);
  api.onLanguageChanged((code) => {
    window.NovaI18n.setLang(code);
    window.NovaI18n.applyI18n(document);
    if (hasTemperatureSample) renderTemperature(lastTemps);
    refreshGameStatus();
  });
  api.onThemeChanged(applyTheme);
  api.onPaletteChanged(applyPalette);

  (async function boot() {
    try {
      const settings = await api.getSettings();
      if (settings) {
        applyPalette(settings.palette);
        applyTheme(settings.theme);
        let code = window.NovaI18n.normalizeLocale(settings.language);
        if (!code) {
          try {
            const system = await api.getSystemLanguage();
            code = window.NovaI18n.normalizeLocale(system && system.language);
          } catch {
            /* keep the English fallback */
          }
        }
        if (code) window.NovaI18n.setLang(code);
      }
    } catch {
      /* settings unavailable: English defaults are already applied */
    }
    window.NovaI18n.applyI18n(document);
    try {
      applyState(await api.quickPanelState());
    } catch {
      /* the main process sets the state on the next broadcast */
    }
  })();
})();
