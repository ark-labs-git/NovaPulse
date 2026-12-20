// NOVAPULSE MONOCHROME - CONTROLEUR COMPLET PROFESSIONNEL (SANS EMOJI)

document.addEventListener('DOMContentLoaded', () => {
  let globalHardwareInfo = null;
  let liveIntervalId = null;
  let tempIntervalId = null;
  let duplicateDirs = [];
  let duplicateScanStats = null;
  let gamingPanelIntervalId = null;
  // Mirrors the floating quick panel window state so labels survive a language
  // switch (the window itself lives in the main process, not this DOM).
  let quickPanelVisible = true;

  function animateNumber(element, start, end, duration = 800, suffix = '') {
    if (!element) return;
    const startTime = performance.now();
    const isFloat = end % 1 !== 0;

    function update(now) {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 3);
      const current = start + (end - start) * ease;

      element.textContent = (isFloat ? current.toFixed(1) : Math.round(current)) + suffix;

      if (progress < 1) {
        requestAnimationFrame(update);
      } else {
        element.textContent = (isFloat ? end.toFixed(1) : end) + suffix;
      }
    }
    requestAnimationFrame(update);
  }

  const escapeHtml = window.api?.escapeHtml || ((str) => {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  });

  /**
   * Formats a byte count the way the rest of the app does (Mo / Go), so a value
   * coming straight from a service reads identically to one the main process
   * already formatted.
   */
  function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    const units = ['unit_bytes', 'unit_kb', 'unit_mb', 'unit_gb', 'unit_tb'];
    if (value <= 0) return '0 ' + t(units[0]);
    let n = value;
    let i = 0;
    while (n >= 1024 && i < units.length - 1) {
      n /= 1024;
      i++;
    }
    return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${t(units[i])}`;
  }

  /**
   * Placeholders that carry a size unit are not [data-i18n] nodes, so they are
   * refreshed here instead of freezing the language they were authored in.
   */
  function localizePlaceholders() {
    const rate = `-- ${t('unit_mb')}/s`;
    ['bench-bw-val', 'bench-disk-write-val', 'bench-disk-read-val'].forEach((id) => {
      const el = document.getElementById(id);
      if (el && /^--/.test(el.textContent.trim())) el.textContent = rate;
    });
    const cleanSize = document.getElementById('clean-found-size');
    if (cleanSize && !cleanSize.dataset.filled) cleanSize.textContent = t('clean_calc');
  }

  // Transient confirmation at the bottom ("you successfully freed 4.5 MB"). Long
  // enough to actually read, and each new message restarts the countdown instead
  // of letting an older timer hide a newer message early.
  const TOAST_DURATION = 5000;
  let toastTimerId = null;

  function showToast(msg) {
    const toast = document.getElementById('toast-bar');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    if (toastTimerId) clearTimeout(toastTimerId);
    toastTimerId = setTimeout(() => {
      toast.classList.remove('show');
      toastTimerId = null;
    }, TOAST_DURATION);
  }

  // Translation helper: delegates to the shared i18n core.
  function t(key, params) {
    if (window.NovaI18n && typeof window.NovaI18n.t === 'function') {
      return window.NovaI18n.t(key, params);
    }
    return key;
  }

  // -------------------------------------------------------------
  // RECOMMANDATIONS (CONSEILS REELS APRES ANALYSE)
  // -------------------------------------------------------------
  const recoList = document.getElementById('reco-list');
  const recoFilters = document.getElementById('reco-filters');
  const recoCount = document.getElementById('reco-count');
  const btnRecoRefresh = document.getElementById('btn-reco-refresh');
  let lastJunkCtx = {};

  // Actions attached to the advice currently on screen, indexed by the
  // `data-adv-action` attribute of their button.
  let adviceActions = [];

  // Raw advice from the main process, kept so category filters and language
  // switches can re-render without another scan.
  let lastAdvice = [];
  let activeRecoCategory = 'all';

  // `run` values that are in-app navigation rather than a system change.
  const NAV_RUNS = new Set(['scan', 'clean']);

  function isSystemAction(action) {
    return Boolean(action && action.run && !NAV_RUNS.has(action.run));
  }

  function adviceButtonLabel(action) {
    if (action.settings) return t('adv_action_settings');
    if (action.folder) return t('adv_action_folder');
    if (action.tool) return t('adv_action_tool');
    if (isSystemAction(action)) return t('adv_action_btn');
    return t('adv_action_open');
  }

  function adviceState(btn, state) {
    btn.classList.remove('is-done', 'is-failed');
    if (state === 'done') btn.classList.add('is-done');
    if (state === 'failed') btn.classList.add('is-failed');
  }

  function gotoTab(tab, subtab) {
    if (!tab) return;
    document.querySelector('[data-tab="' + tab + '"]')?.click();
    if (subtab) {
      document.querySelector('[data-subtab="' + subtab + '"]')?.click();
    }
  }

  function revealSettingsTarget(id) {
    const target = document.getElementById(id);
    if (!target) return;
    for (let parent = target.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS') parent.open = true;
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function runAdviceNavigation(action) {
    gotoTab(action.tab, action.subtab);
    if (action.run === 'scan') {
      await runJunkScan();
    } else if (action.run === 'clean') {
      if (!hasScannedCleaner) await runJunkScan();
      document.getElementById('btn-execute-deep-clean')?.click();
    }
  }

  async function onAdviceActionClick(ev) {
    const btn = ev.target.closest('[data-adv-action]');
    if (!btn) return;
    const action = adviceActions[Number(btn.dataset.advAction)];
    if (!action) return;

    // Windows Settings / known folder / Windows tool. The main process only
    // accepts whitelisted keys, so nothing arbitrary reaches the shell.
    const openers = [
      ['settings', 'openSettings'],
      ['folder', 'openFolder'],
      ['tool', 'openTool']
    ];
    for (const [key, api] of openers) {
      if (!action[key]) continue;
      btn.disabled = true;
      btn.textContent = t('common_loading');
      try {
        const res = await window.api[api](action[key]);
        if (!res || res.success === false) showToast(t('adv_action_failed'));
      } catch {
        showToast(t('adv_action_failed'));
      } finally {
        btn.textContent = adviceButtonLabel(action);
        btn.disabled = false;
      }
      return;
    }

    // Pure navigation: send the user to the screen that can solve the issue.
    if (!isSystemAction(action)) {
      await runAdviceNavigation(action);
      return;
    }

    btn.disabled = true;
    btn.textContent = t('common_loading');
    try {
      const res = await window.api.applyAdviceAction(action.run);
      if (res && res.success) {
        btn.textContent = t('adv_action_done');
        adviceState(btn, 'done');
        showToast(t('adv_action_done'));
        await loadAdvice();
        updateLiveMetrics();
      } else if (res && res.needsAdmin) {
        btn.textContent = t('adv_action_admin');
        adviceState(btn, 'failed');
        showToast(t('adv_action_admin'));
        btn.disabled = false;
      } else {
        btn.textContent = t('adv_action_failed');
        adviceState(btn, 'failed');
        btn.disabled = false;
      }
    } catch {
      btn.textContent = t('adv_action_failed');
      adviceState(btn, 'failed');
      btn.disabled = false;
    }
  }

  function renderRecoFilters() {
    if (!recoFilters) return;
    const categories = [];
    for (const a of lastAdvice) {
      if (a.category && !categories.includes(a.category)) categories.push(a.category);
    }
    if (categories.length < 2) {
      recoFilters.hidden = true;
      recoFilters.innerHTML = '';
      activeRecoCategory = 'all';
      return;
    }
    if (activeRecoCategory !== 'all' && !categories.includes(activeRecoCategory)) {
      activeRecoCategory = 'all';
    }
    const categoryLabels = {
      security: 'adv_cat_security',
      performance: 'adv_cat_performance',
      storage: 'adv_cat_storage',
      privacy: 'adv_cat_privacy',
      reliability: 'adv_cat_reliability',
      hardware: 'adv_cat_hardware',
      maintenance: 'adv_cat_maintenance',
      general: 'adv_cat_general'
    };
    const chips = [{ key: 'all', label: t('adv_cat_all') }].concat(
      categories.map((category) => ({
        key: category,
        label: t(categoryLabels[category] || 'adv_cat_general')
      }))
    );
    recoFilters.hidden = false;
    recoFilters.innerHTML = chips.map((c) => {
      const active = c.key === activeRecoCategory ? ' is-active' : '';
      return `<button type="button" class="reco-chip${active}" data-reco-cat="${escapeHtml(c.key)}">${escapeHtml(c.label)}</button>`;
    }).join('');
  }

  function renderAdvice() {
    if (!recoList) return;

    if (recoCount) {
      recoCount.textContent = String(lastAdvice.length);
      recoCount.hidden = lastAdvice.length === 0;
    }

    if (lastAdvice.length === 0) {
      if (recoFilters) recoFilters.hidden = true;
      recoList.innerHTML = `<div class="loading-state">${escapeHtml(t('adv_no_data'))}</div>`;
      adviceActions = [];
      return;
    }

    renderRecoFilters();

    const visible = activeRecoCategory === 'all'
      ? lastAdvice
      : lastAdvice.filter((a) => a.category === activeRecoCategory);

    if (visible.length === 0) {
      recoList.innerHTML = `<div class="loading-state">${escapeHtml(t('adv_empty_filter'))}</div>`;
      adviceActions = [];
      return;
    }

    adviceActions = [];
    recoList.innerHTML = visible.map((a) => {
      const level = a.level === 'warn' ? 'warn' : (a.level === 'good' ? 'good' : 'info');
      const text = t(a.code, a.params || {});
      let btn = '';
      const action = a.action;
      if (action && (action.run || action.tab || action.settings || action.folder || action.tool)) {
        const idx = adviceActions.push(action) - 1;
        // `admin` comes from the main process, so the renderer never has to
        // keep its own copy of which fixes need elevation.
        const needsAdmin = action.admin ? ' data-needs-admin' : '';
        btn = `<button type="button" class="reco-action-btn" data-adv-action="${idx}"${needsAdmin}>${escapeHtml(adviceButtonLabel(action))}</button>`;
      }
      return `<div class="reco-item reco-${level}">
        <span class="reco-dot"></span>
        <span class="reco-text">${escapeHtml(text)}</span>
        ${btn}
      </div>`;
    }).join('');
  }

  async function loadAdvice(forceRefresh = false) {
    if (!recoList) return false;
    let success = true;
    recoList.innerHTML = `<div class="loading-state">${escapeHtml(t('home_reco_loading'))}</div>`;
    try {
      const res = await window.api.getAdvice(lastJunkCtx, forceRefresh);
      if (!res || !res.success || !Array.isArray(res.advice)) {
        lastAdvice = [];
        if (recoFilters) recoFilters.hidden = true;
        recoList.innerHTML = `<div class="loading-state">${escapeHtml(t('adv_no_data'))}</div>`;
        if (recoCount) recoCount.hidden = true;
        return false;
      }
      lastAdvice = res.advice;
      renderAdvice();
    } catch {
      success = false;
      lastAdvice = [];
      if (recoFilters) recoFilters.hidden = true;
      recoList.innerHTML = `<div class="loading-state">${escapeHtml(t('adv_no_data'))}</div>`;
      if (recoCount) recoCount.hidden = true;
    }

    // The recommendation list is rebuilt on every scan, so the admin gating
    // has to be applied to the freshly inserted buttons.
    applyAdminGating();
    return success;
  }

  // -------------------------------------------------------------
  // LANGUAGE: system detection + explicit user choice
  // -------------------------------------------------------------
  const BASE_LANG = (window.NovaI18n && window.NovaI18n.BASE_LANG) || 'en';
  let systemLangCode = BASE_LANG;
  let langSettingValue = 'auto';
  let langListenerBound = false;
  let langSelectBound = false;
  let langChangeInFlight = false;

  function normalizeLang(raw) {
    if (window.NovaI18n && window.NovaI18n.normalizeLocale) {
      return window.NovaI18n.normalizeLocale(raw) || BASE_LANG;
    }
    const base = String(raw || '').toLowerCase().split('-')[0];
    return window.NovaI18n && window.NovaI18n.hasDict && window.NovaI18n.hasDict(base) ? base : BASE_LANG;
  }

  function effectiveLang(settingValue) {
    if (!settingValue || settingValue === 'auto') return systemLangCode;
    return normalizeLang(settingValue);
  }

  function applyLanguage(code, opts = {}) {
    if (!window.NovaI18n) return;
    const requested = normalizeLang(code);
    const applied = window.NovaI18n.setLang(requested);
    const label = window.NovaI18n.langLabel ? window.NovaI18n.langLabel(applied) : applied;

    // Re-translate every [data-i18n*] node. Without this the static markup keeps
    // whatever language it was authored in and switching language looks broken.
    if (typeof window.NovaI18n.applyI18n === 'function') {
      window.NovaI18n.applyI18n(document);
    }

    const info = document.getElementById('lang-detected-info');
    if (info) {
      info.textContent = (opts.mode === 'auto')
        ? t('set_lang_detected', { lang: label })
        : t('set_lang_selected', { lang: label });
    }
    if (opts.toast) {
      showToast((opts.mode === 'auto')
        ? t('set_lang_detected', { lang: label })
        : t('set_lang_selected', { lang: label }));
    }
    if (opts.warnPartial && requested !== applied) {
      showToast(t('set_lang_partial', { lang: code }));
    }

    // applyI18n only covers the static markup, so the dynamic regions have to be
    // rebuilt: settings toggles, counters, tables and tool panels.
    refreshDynamicRegions();
    document.dispatchEvent(new Event('novapulse:language-changed'));
  }

  function refreshDynamicRegions() {
    if (globalHardwareInfo) renderHardwareInfo(globalHardwareInfo);
    renderProcesses();
    const rerun = (fn) => {
      if (typeof fn !== 'function') return;
      try {
        const out = fn();
        if (out && typeof out.catch === 'function') out.catch(() => {});
      } catch {
        /* a refresh failure must never break the language switch */
      }
    };
    if (!document.body.classList.contains('startup-loading')) rerun(loadAdvice);
    rerun(loadSettings);
    rerun(loadHardware);
    rerun(updateLiveMetrics);
    rerun(refreshDriverLanguage);
    rerun(syncTurboState);
    localizePlaceholders();
    renderAccountCard();
    applyAdminGating();
    renderQuickPanelState({ visible: quickPanelVisible });
    const sel = document.getElementById('lang-select');
    if (sel) sel.value = langSettingValue;
  }

  /**
   * Bound once at startup, not when the settings panel happens to be opened:
   * a language change (including a direct `window.api.setLanguage()` call)
   * must refresh dynamic labels even if the selector was never rendered.
   */
  function bindLanguageListener() {
    if (langListenerBound || typeof window.api.onLanguageChanged !== 'function') return;
    langListenerBound = true;

    window.api.onLanguageChanged((code) => {
      if (langChangeInFlight) return;
      const applied = normalizeLang(code);

      // Re-read the persisted choice so 'auto' stays distinguishable from an
      // explicit language, then rebuild every dynamic region.
      window.api.getSettings().then((settings) => {
        const stored = !settings || !settings.language || settings.language === 'auto'
          ? 'auto'
          : normalizeLang(settings.language);
        langSettingValue = stored;
        applyLanguage(applied, { mode: stored === 'auto' ? 'auto' : 'manual' });
        updateDuplicateScope();
      }).catch(() => {
        applyLanguage(applied, { mode: langSettingValue === 'auto' ? 'auto' : 'manual' });
        updateDuplicateScope();
      });
    });
  }

  // -------------------------------------------------------------
  // ACCOUNT / ADMIN RIGHTS
  //
  // Two situations are deliberately kept apart, because the fix is different:
  //   - admin account, app not elevated  -> a relaunch will ask for consent
  //   - standard account                -> no relaunch can ever grant rights
  // -------------------------------------------------------------
  let accountState = {
    user: '',
    elevated: false,
    adminMember: false,
    uacEnabled: true,
    canElevate: false,
    needsPrompt: false,
    accountType: 'unknown',
    loaded: false,
    probeFailed: false
  };

  /**
   * The single state that drives every privileged control on screen:
   *
   *   'elevated'  the process already holds an Administrator token
   *   'available' the account is an administrator but this window is not elevated
   *               yet, so restarting can unlock everything
   *   'standard'  the account is not an administrator; no restart can help, so
   *               admin-only controls are hidden rather than shown greyed out
   *   'unknown'   the probe has not answered or failed; keep the controls visible
   *               but locked instead of hiding a feature that might really work
   */
  function adminMode() {
    if (!accountState.loaded || accountState.probeFailed) return 'unknown';
    if (accountState.elevated) return 'elevated';
    if (accountState.adminMember) return 'available';
    return 'standard';
  }

  function accountCanUseAdminFeatures() {
    return adminMode() === 'elevated';
  }

  function accountCanEverGetAdmin() {
    const mode = adminMode();
    return mode === 'elevated' || mode === 'available';
  }

  // Admin controls are removed from view only for a confirmed standard account,
  // so a slow or failed probe never makes a working feature disappear.
  function adminFeaturesVisible() {
    return adminMode() !== 'standard';
  }

  // Reason carried by every admin-only control that is currently locked.
  function adminUnavailableReason() {
    switch (adminMode()) {
      case 'elevated': return '';
      case 'available': return t('acc_need_admin_now');
      case 'standard': return t('acc_standard_block');
      default:
        return accountState.probeFailed ? t('acc_probe_failed') : t('acc_checking');
    }
  }

  async function loadAccountState(force = false) {
    if (accountState.loaded && !force) return accountState;
    try {
      const res = await window.api.getAccountInfo();
      if (res && res.success) {
        accountState = { ...accountState, ...res, loaded: true, probeFailed: false };
      } else {
        accountState = { ...accountState, loaded: true, probeFailed: true };
      }
    } catch {
      accountState = { ...accountState, loaded: true, probeFailed: true };
    }
    return accountState;
  }

  function renderAccountCard() {
    const box = document.getElementById('account-box');
    if (!box) return;

    const badge = document.getElementById('admin-status-badge');
    const elUser = document.getElementById('account-user');
    const elType = document.getElementById('account-type');
    const elUac = document.getElementById('account-uac');
    const note = document.getElementById('account-note');
    const actions = document.getElementById('account-actions');
    const btnRelaunch = document.getElementById('btn-relaunch-admin');

    // The badge reads from the very same probe as the card, so the two can never
    // contradict each other and the expensive PowerShell probe only runs once.
    if (badge) {
      const mode = adminMode();
      badge.dataset.state = mode === 'available' ? 'limited' : (mode === 'unknown' ? 'checking' : mode);
      badge.textContent =
        mode === 'elevated' ? t('admin_status_elevated') :
        mode === 'available' ? t('admin_status_limited') :
        mode === 'standard' ? t('admin_status_standard') :
        t('admin_status_checking');
    }

    if (!accountState.loaded) {
      box.hidden = true;
      return;
    }
    box.hidden = false;

    if (elUser) elUser.textContent = accountState.user || '-';
    if (elType) {
      elType.textContent = accountState.probeFailed ? t('acc_type_unknown')
        : accountCanEverGetAdmin() ? t('acc_type_admin') : t('acc_type_standard');
    }
    if (elUac) {
      elUac.textContent = accountState.probeFailed ? '-'
        : accountState.uacEnabled ? t('acc_uac_on') : t('acc_uac_off');
    }

    if (note) {
      if (accountState.probeFailed) {
        note.textContent = t('acc_probe_failed');
      } else if (accountCanUseAdminFeatures()) {
        note.textContent = t('acc_note_elevated');
      } else if (accountCanEverGetAdmin()) {
        note.textContent = t('acc_note_can_promote');
      } else {
        note.textContent = t('acc_note_standard');
      }
      note.dataset.state = accountState.probeFailed
        ? 'unknown'
        : (accountCanUseAdminFeatures() ? 'ok' : (accountCanEverGetAdmin() ? 'warn' : 'blocked'));
    }

    // Relaunch only makes sense when the account can actually gain the rights.
    if (btnRelaunch) btnRelaunch.hidden = !accountCanEverGetAdmin() || accountCanUseAdminFeatures();
    if (actions) actions.hidden = false;
  }

  /**
   * Applies the current admin mode to every declarative control:
   *
   *   [data-needs-admin]  one action/button that changes the operating system
   *   [data-admin-only]   a whole control (e.g. the Drive Wiper tab) that is
   *                       meaningless without administrator rights
   *   [data-admin-notice] the explanation shown only when those are hidden
   *
   * Locked controls are marked and carry the reason as a tooltip; the capture
   * click handler below refuses the click and shows that reason. Their own
   * `disabled` state is left untouched so the scan-driven buttons keep working.
   * On a confirmed standard account the admin controls are hidden instead.
   */
  function applyAdminGating() {
    const visible = adminFeaturesVisible();
    const unlocked = accountCanUseAdminFeatures();
    const reason = adminUnavailableReason();

    // Whole controls that only make sense with administrator rights are simply
    // hidden on a standard account and otherwise left fully usable.
    document.querySelectorAll('[data-admin-only]').forEach((el) => {
      el.hidden = !visible;
    });

    // Individual system-changing actions stay visible but lock when the rights
    // are not held yet; their own `disabled` state is never touched so the
    // scan-driven buttons keep working normally.
    document.querySelectorAll('[data-needs-admin]').forEach((el) => {
      el.hidden = !visible;
      if (!visible || unlocked) {
        el.removeAttribute('data-admin-blocked');
        el.classList.remove('is-locked');
        if (unlocked) el.removeAttribute('title');
        return;
      }
      el.dataset.adminBlocked = '1';
      if (reason) el.setAttribute('title', reason);
      el.classList.add('is-locked');
    });

    document.querySelectorAll('[data-admin-notice]').forEach((el) => {
      el.hidden = visible;
    });

    // A hidden admin-only subtab must not stay the active one, otherwise its
    // panel keeps showing while its tab has disappeared.
    const activeHidden = document.querySelector('[data-subtab][data-admin-only].active');
    if (activeHidden && activeHidden.hidden) {
      const firstVisible = Array.from(document.querySelectorAll('[data-subtab]:not([data-admin-only])'))
        .find((b) => !b.hidden);
      if (firstVisible) firstVisible.click();
    }
  }

  document.getElementById('btn-relaunch-admin')?.addEventListener('click', async () => {
    showToast(t('acc_relaunch_prompt'));
    const res = await window.api.relaunchElevated();
    if (res && res.success) return;
    if (res && res.cannotElevate) showToast(t('acc_standard_block'));
    else if (res && res.cancelled) showToast(t('op_cancelled'));
  });

  document.getElementById('btn-account-settings')?.addEventListener('click', () => {
    window.api.openAccountSettings();
  });

  document.getElementById('btn-admin-banner-settings')?.addEventListener('click', () => {
    window.api.openAccountSettings();
  });

  // Blocked controls must not fire even if a click is dispatched programmatically.
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest ? ev.target.closest('[data-admin-blocked]') : null;
    if (!el) return;
    ev.preventDefault();
    ev.stopPropagation();
    const reason = adminUnavailableReason();
    if (reason) showToast(reason);
  }, true);

  // -------------------------------------------------------------
  // QUICK LAUNCHER (Ctrl+K)
  // -------------------------------------------------------------

  /**
   * Starts the vendor uninstaller. Shared by the app list and the launcher so
   * both paths behave identically (same confirmation-free flow, same toast).
   */
  async function runUninstall(app) {
    const cmd = app && app.UninstallString;
    if (!cmd) return;
    try {
      const result = await window.api.uninstallApp(cmd, false);
      if (result && result.success) {
        showToast(result.message || t('apps_launching'));
      } else {
        showToast(t('error_prefix', { msg: result?.error || t('tm_uninstall_cmd_missing') }));
      }
    } catch (error) {
      showToast(t('error_prefix', { msg: error?.message || t('tm_uninstall_cmd_missing') }));
    }
  }

  const launcherOverlay = document.getElementById('launcher-overlay');
  const launcherInput = document.getElementById('launcher-input');
  const launcherResults = document.getElementById('launcher-results');
  let launcherApps = [];
  let launcherIndex = 0;
  let launcherRows = [];

  // -------------------------------------------------------------
  // UNIVERSAL SEARCH: applications, settings and tool commands
  //
  // The search used to be an app list whose only action was "uninstall",
  // which made it useless for anything else. It now answers three kinds of
  // query at once, in one ranked list:
  //   1. applications        -> launch / uninstall / leftover files
  //   2. settings            -> jump to the screen holding that switch
  //   3. tool commands       -> run a scan or a clean straight from the box
  // -------------------------------------------------------------

  /** Every setting and action reachable from the launcher, with the screen it lives on. */
  function launcherCommands() {
    return [
      { id: 'go-settings', kind: 'cmd', title: t('lc_go_settings'), hint: t('lc_go_settings_hint'), keywords: 'settings preferences options parametres reglages', run: () => gotoTab('tab-settings') },
      { id: 'go-home', kind: 'cmd', title: t('lc_go_home'), hint: t('lc_go_home_hint'), keywords: 'home dashboard boost score accueil', run: () => gotoTab('tab-home') },
      { id: 'go-hardware', kind: 'cmd', title: t('lc_go_hardware'), hint: t('lc_go_hardware_hint'), keywords: 'hardware cpu ram processes temperature materiel', run: () => gotoTab('tab-hardware') },
      { id: 'go-account', kind: 'cmd', title: t('lc_go_account'), hint: t('lc_go_account_hint'), keywords: 'account admin rights uac administrator compte droits', run: () => { gotoTab('tab-settings'); setTimeout(() => document.getElementById('account-box')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 220); } },
      { id: 'go-theme', kind: 'cmd', title: t('lc_go_theme'), hint: t('lc_go_theme_hint'), keywords: 'theme dark light theme sombre clair', run: () => document.getElementById('btn-theme-toggle')?.click() },
      { id: 'go-language', kind: 'cmd', title: t('lc_go_language'), hint: t('lc_go_language_hint'), keywords: 'language langue idioma sprache', run: () => { gotoTab('tab-settings'); setTimeout(() => document.getElementById('lang-select')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 220); } },
      { id: 'go-watchdog', kind: 'cmd', title: t('lc_go_watchdog'), hint: t('lc_go_watchdog_hint'), keywords: 'watchdog alerts monitoring surveillance alertes', run: () => { gotoTab('tab-settings'); setTimeout(() => revealSettingsTarget('btn-watch-toggle'), 220); } },
      { id: 'go-automation', kind: 'cmd', title: t('lc_go_automation'), hint: t('lc_go_automation_hint'), keywords: 'automation schedule scheduled clean planification automatique minuterie', run: () => { gotoTab('tab-settings'); setTimeout(() => revealSettingsTarget('btn-toggle-schedule'), 220); } },
      { id: 'go-privacy', kind: 'cmd', title: t('lc_go_privacy'), hint: t('lc_go_privacy_hint'), keywords: 'browser privacy cookies history cache confidentialite navigateur', run: () => { gotoTab('tab-settings'); setTimeout(() => revealSettingsTarget('browser-privacy-results'), 220); } },
      { id: 'go-history', kind: 'cmd', title: t('lc_go_history'), hint: t('lc_go_history_hint'), keywords: 'history historique journal reports', run: () => { gotoTab('tab-settings'); setTimeout(() => revealSettingsTarget('history-list'), 220); } },
      { id: 'run-disk-scan', kind: 'cmd', title: t('lc_run_disk_scan'), hint: t('lc_run_disk_scan_hint'), keywords: 'disk trim defrag optimize disque maintenance', run: () => { gotoTab('tab-tools', 'tool-maintenance'); setTimeout(() => document.getElementById('btn-analyze-disks')?.click(), 380); } },
      { id: 'run-health-check', kind: 'cmd', title: t('lc_run_health_check'), hint: t('lc_run_health_check_hint'), keywords: 'health check bilan diagnostic score verification', run: () => { gotoTab('tab-tools', 'tool-health'); setTimeout(() => document.getElementById('btn-run-health-check')?.click(), 380); } },
      { id: 'run-trash-scan', kind: 'cmd', title: t('lc_run_trash_scan'), hint: t('trash_title'), keywords: 'recycle bin scan corbeille', run: () => { gotoTab('tab-clean'); setTimeout(() => document.getElementById('btn-tab-trash')?.click(), 120); setTimeout(() => document.getElementById('btn-scan-trash')?.click(), 380); } },
      { id: 'run-browsers-scan', kind: 'cmd', title: t('lc_run_browsers_scan'), hint: t('brows_title'), keywords: 'browser cache scan navigateur cache', run: () => { gotoTab('tab-clean'); setTimeout(() => document.getElementById('btn-tab-trash')?.click(), 120); setTimeout(() => document.getElementById('btn-scan-browsers')?.click(), 380); } },
      { id: 'run-bloat-scan', kind: 'cmd', title: t('lc_run_bloat_scan'), hint: t('tool_bloat_title'), keywords: 'bloatware preinstalled scan bloat', run: () => { gotoTab('tab-tools', 'tool-bloatware'); setTimeout(() => document.getElementById('btn-scan-bloatware')?.click(), 380); } },
      { id: 'run-boot-report', kind: 'cmd', title: t('lc_run_boot_report'), hint: t('tool_boot_title'), keywords: 'boot startup analyse demarrage', run: () => { gotoTab('tab-tools', 'tool-boot'); setTimeout(() => document.getElementById('btn-boot-analyse')?.click(), 380); } },
      { id: 'run-junk-scan', kind: 'cmd', title: t('lc_run_junk_scan'), hint: t('nav_clean'), keywords: 'junk scan temporary fichiers temporaires scan', run: () => { gotoTab('tab-clean'); setTimeout(() => document.getElementById('btn-tab-junk')?.click(), 120); setTimeout(() => runJunkScan(), 380); } },
      { id: 'run-large-scan', kind: 'cmd', title: t('lc_run_large_scan'), hint: t('clean_tab_large'), keywords: 'large files big fichiers gros scan', run: () => { gotoTab('tab-clean'); setTimeout(() => document.getElementById('btn-tab-large')?.click(), 120); setTimeout(() => runLargeFilesScan(), 380); } },
      { id: 'run-registry-scan', kind: 'cmd', title: t('lc_run_registry_scan'), hint: t('tools_registry'), keywords: 'registry scan registre', run: () => { gotoTab('tab-tools', 'tool-registry'); setTimeout(() => document.getElementById('btn-scan-registry')?.click(), 380); } },
      { id: 'run-startup-scan', kind: 'cmd', title: t('lc_run_startup_scan'), hint: t('tools_startup'), keywords: 'startup programs demarrage', run: () => { gotoTab('tab-tools', 'tool-startup'); setTimeout(() => loadStartupList(), 260); } },
      { id: 'run-boost', kind: 'cmd', title: t('lc_run_boost'), hint: t('home_boost'), keywords: 'boost optimise one click optimisation', run: () => gotoTab('tab-home') }
    ];
  }

  /**
   * Ranks an application against the query. A name that starts with what the
   * user typed always wins over a publisher match, otherwise typing "adobe"
   * would surface Acrobat before Adobe Reader.
   */
  function scoreApp(app, needle) {
    const name = String(app.Name || '').toLowerCase();
    const publisher = String(app.Publisher || '').toLowerCase();
    let score = 0;
    if (name === needle) score = 100;
    else if (name.startsWith(needle)) score = 80;
    else if (name.split(/[\s\-_]+/).some((w) => w.startsWith(needle))) score = 60;
    else if (name.includes(needle)) score = 40;
    else if (publisher.includes(needle)) score = 20;
    return score;
  }

  function scoreCommand(cmd, needle) {
    const title = String(cmd.title || '').toLowerCase();
    const keywords = String(cmd.keywords || '').toLowerCase();
    if (title === needle) return 95;
    if (title.startsWith(needle)) return 75;
    if (title.includes(needle)) return 50;
    if (keywords.split(' ').some((w) => w === needle)) return 30;
    if (keywords.includes(needle)) return 15;
    return 0;
  }

  function buildLauncherRows(query) {
    const needle = String(query || '').trim().toLowerCase();
    const rows = [];

    for (const cmd of launcherCommands()) {
      const score = needle ? scoreCommand(cmd, needle) : 12;
      if (score > 0) {
        rows.push({ score, kind: 'cmd', title: cmd.title, hint: cmd.hint, cmd });
      }
    }

    for (const app of launcherApps) {
      if (!app || !app.Name) continue;
      const score = needle ? scoreApp(app, needle) : 8;
      if (score > 0) {
        rows.push({ score, kind: 'app', title: app.Name, hint: app.Publisher || app.Version || '', app });
      }
    }

    rows.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    // Applications get a small edge at equal relevance so they stay on top.
    return rows.slice(0, 24);
  }

  function appActionLabel(app, action) {
    if (action === 'launch') return t('lc_action_launch');
    if (action === 'uninstall') return t('lc_action_uninstall');
    if (action === 'leftovers') return t('lc_action_leftovers');
    if (action === 'folder') return t('lc_action_folder');
    if (action === 'clear_cache') return t('lc_action_clear_cache');
    return '';
  }

function renderLauncherResults(state) {
    if (!launcherResults) return;

    // Settings and commands answer straight away; only the application list
    // waits for the slow registry read. Hiding everything behind that read
    // would make the box feel broken for 12 seconds on every cold start.
    const pendingApps = state === 'loading';
    const appsFailed = state === 'error';
    launcherRows = buildLauncherRows(launcherInput ? launcherInput.value : '');

    if (!launcherRows.length && pendingApps) {
      launcherResults.innerHTML =
        `<div class="launcher-state is-loading">${escapeHtml(t('launcher_loading'))}</div>`;
      return;
    }

    if (!launcherRows.length) {
      launcherResults.innerHTML =
        `<div class="launcher-state">${escapeHtml(t('launcher_none'))}</div>`;
      return;
    }

    launcherIndex = Math.min(launcherIndex, Math.max(launcherRows.length - 1, 0));

    const html = launcherRows
      .map((row, i) => {
        const sel = i === launcherIndex ? ' active' : '';
        if (row.kind === 'cmd') {
          return `<div class="launcher-row${sel}" data-launcher-idx="${i}" role="option">
            <span class="launcher-kind">${escapeHtml(t('lc_kind_command'))}</span>
            <span class="launcher-text">
              <span class="launcher-name">${escapeHtml(row.title)}</span>
              <span class="launcher-publisher">${escapeHtml(row.hint || '')}</span>
            </span>
          </div>`;
        }

        const app = row.app;
        const actions = [];
        if (app.InstallLocation) {
          actions.push(`<button class="launcher-act" data-act="folder">${escapeHtml(appActionLabel(app, 'folder'))}</button>`);
        }
        actions.push(`<button class="launcher-act" data-act="leftovers">${escapeHtml(appActionLabel(app, 'leftovers'))}</button>`);
        actions.push(`<button class="launcher-act" data-act="clear_cache">${escapeHtml(appActionLabel(app, 'clear_cache'))}</button>`);
        if (app.UninstallString) {
          actions.push(`<button class="launcher-act is-danger" data-act="uninstall">${escapeHtml(appActionLabel(app, 'uninstall'))}</button>`);
        }

        return `<div class="launcher-row${sel}" data-launcher-idx="${i}" data-kind-app role="option">
            <span class="launcher-kind">${escapeHtml(t('lc_kind_app'))}</span>
            <span class="launcher-text">
              <span class="launcher-name">${escapeHtml(app.Name)}</span>
              <span class="launcher-publisher">${escapeHtml(app.Publisher || app.Version || '')}</span>
            </span>
            <span class="launcher-actions">${actions.join('')}</span>
          </div>`;
      })
      .join('');

    const tail = pendingApps
      ? `<div class="launcher-state is-loading">${escapeHtml(t('launcher_loading'))}</div>`
      : appsFailed
        ? `<div class="launcher-state is-loading">${escapeHtml(t('launcher_apps_unavailable'))}</div>`
        : '';

    launcherResults.innerHTML = html + tail;
  }

  /** Applies one action of one row, then leaves the launcher open for the next query. */
  async function runLauncherRowAction(row, action) {
    if (!row) return;

    if (row.kind === 'cmd') {
      closeLauncher();
      await row.cmd.run();
      return;
    }

    const app = row.app;

    if (action === 'launch') {
      const res = await window.api.launchApp({ name: app.Name, installLocation: app.InstallLocation });
      if (res && res.success) {
        showToast(t('lc_launched', { name: app.Name }));
        closeLauncher();
      } else {
        showToast(t('lc_launch_failed', { name: app.Name }));
      }
      return;
    }

    if (action === 'uninstall') {
      await runUninstall(app);
      closeLauncher();
      return;
    }

    if (action === 'leftovers') {
      closeLauncher();
      showProgress(t('lc_leftovers_scanning', { name: app.Name }));
      try {
        const res = await window.api.findAppLeftovers(app.Name);
        hideProgress();
        const found = (res && res.leftovers) || [];
        if (!found.length) {
          showToast(t('lc_leftovers_none', { name: app.Name }));
          return;
        }
        showToast(t('lc_leftovers_found', { count: found.length, name: app.Name }));
        renderLeftoversDialog(app, found);
      } catch {
        hideProgress();
        showToast(t('lc_leftovers_failed', { name: app.Name }));
      }
      return;
    }

    if (action === 'folder') {
      const confirmed = await window.api.showConfirm(
        t('lc_open_folder_title'),
        t('lc_open_folder_body', { name: app.Name, path: app.InstallLocation }),
        '',
        false
      );
      if (confirmed) {
        const res = await window.api.openPath(app.InstallLocation);
        if (res && res.success === false) {
          showToast(t('error_prefix', { msg: res.error || t('err_unreachable') }));
        }
      }
    }

    if (action === 'clear_cache') {
      closeLauncher();
      showProgress(t('lc_clearcache_scanning', { name: app.Name }));
      try {
        const res = await window.api.clearAppCache(app.Name);
        hideProgress();
        const cleaned = (res && res.cleaned) || [];
        if (!cleaned.length) {
          showToast(t('lc_clearcache_none', { name: app.Name }));
          return;
        }
        showToast(t('lc_clearcache_done', { count: cleaned.length, size: res.formattedTotal, name: app.Name }));
        renderClearCacheDialog(app, cleaned, res.formattedTotal);
      } catch {
        hideProgress();
        showToast(t('lc_clearcache_failed', { name: app.Name }));
      }
      return;
    }
  }

  /** Lists what an app leaves behind, so "I removed it, is it really gone?" is answerable. */
  function renderLeftoversDialog(app, leftovers) {
    const total = leftovers.reduce((sum, l) => sum + (Number(l.size) || 0), 0);
    const list = leftovers
      .map(
        (l) => `<li class="leftover-item">
        <span class="leftover-path">${escapeHtml(l.path)}</span>
        <span class="leftover-size">${escapeHtml(l.formattedSize || formatBytes(l.size || 0))}</span>
        <button class="btn-outline btn-sm" type="button" data-leftover-open="${escapeHtml(l.path)}">${escapeHtml(t('btn_open'))}</button>
      </li>`
      )
      .join('');

    const overlay = document.createElement('div');
    overlay.className = 'leftovers-overlay';
    overlay.innerHTML = `<div class="leftovers-panel">
      <div class="leftovers-header">
        <span class="leftovers-title">${escapeHtml(t('lc_leftovers_title', { name: app.Name }))}</span>
        <button class="leftovers-close" data-close="1">${escapeHtml(t('win_close'))}</button>
      </div>
      <p class="leftover-summary">${escapeHtml(t('lc_leftovers_summary', { count: leftovers.length, size: formatBytes(total) }))}</p>
      <ul class="leftover-list">${list}</ul>
    </div>`;

    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') close();
    };
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay || ev.target.closest('[data-close]')) close();
    });
    overlay.querySelectorAll('[data-leftover-open]').forEach((button) => {
      button.addEventListener('click', async () => {
        const result = await window.api.openPath(button.getAttribute('data-leftover-open'));
        if (result && result.success === false) {
          showToast(t('error_prefix', { msg: result.error || t('err_unreachable') }));
        }
      });
    });
    document.addEventListener('keydown', onKey);

    document.body.appendChild(overlay);
  }

  /** Shows cache folders removed by clearAppCache. */
  function renderClearCacheDialog(app, cleaned, totalFormatted) {
    const list = cleaned
      .map(
        (l) => `<li class="leftover-item">
        <span class="leftover-path">${escapeHtml(l.path)}</span>
        <span class="leftover-size">${escapeHtml(l.formattedSize || formatBytes(l.size || 0))}</span>
      </li>`
      )
      .join('');

    const overlay = document.createElement('div');
    overlay.className = 'leftovers-overlay';
    overlay.innerHTML = `<div class="leftovers-panel">
      <div class="leftovers-header">
        <span class="leftovers-title">${escapeHtml(t('lc_clearcache_title', { name: app.Name }))}</span>
        <button class="leftovers-close" data-close="1">${escapeHtml(t('win_close'))}</button>
      </div>
      <p class="leftover-summary">${escapeHtml(t('lc_clearcache_summary', { count: cleaned.length, size: totalFormatted }))}</p>
      <ul class="leftover-list">${list}</ul>
    </div>`;

    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') close();
    };
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay || ev.target.closest('[data-close]')) close();
    });
    document.addEventListener('keydown', onKey);

    document.body.appendChild(overlay);
  }

  /**
   * Filtering happens in the renderer on a cached list.
   *
   * Asking the main process on every keystroke meant a 15 s PowerShell call
   * between two characters, which felt broken. The full list is fetched once
   * and reused, so typing is instant after the first open.
   */
  let launcherCache = null;
  let launcherPending = null;

  /**
   * Reads the installed applications once and keeps them.
   *
   * Asking the main process on every keystroke meant a 15 s PowerShell call
   * between two characters, which felt broken. Concurrent callers share the
   * same request, and a failed read is never cached: an empty list cached as
   * "no applications" would stay broken until the app restarted.
   */
  function loadLauncherCache() {
    if (launcherCache) return Promise.resolve(true);
    if (launcherPending) return launcherPending;

    launcherPending = window.api.searchApps('')
      .then((res) => {
        if (res && res.success && Array.isArray(res.apps) && res.apps.length > 0) {
          launcherCache = res.apps;
          launcherApps = res.apps;
          return true;
        }
        return false;
      })
      .catch(() => false)
      .finally(() => {
        launcherPending = null;
      });

    return launcherPending;
  }

  function filterLauncherLocally() {
    // The application list may still be loading (first open, or a key pressed
    // in the meantime). Settings and commands are rendered regardless, and the
    // slow registry read only fills in the application rows when it lands.
    if (!launcherCache) {
      renderLauncherResults('loading');
      loadLauncherCache().then((ok) => {
        if (!launcherOverlay || launcherOverlay.hidden) return;
        renderLauncherResults(ok ? undefined : 'error');
      });
      return;
    }

    launcherIndex = 0;
    renderLauncherResults();
  }

  function openLauncher() {
    if (!launcherOverlay) return;
    launcherOverlay.hidden = false;
    launcherResults?.scrollTo({ top: 0 });
    if (launcherInput) {
      launcherInput.value = '';
      launcherInput.focus();
    }
    filterLauncherLocally('');
  }

  function closeLauncher() {
    if (!launcherOverlay) return;
    launcherOverlay.hidden = true;
    launcherRows = [];
  }

  document.getElementById('btn-launcher')?.addEventListener('click', openLauncher);

  launcherOverlay?.addEventListener('click', (ev) => {
    // Clicking the dimmed area outside the panel closes it.
    if (ev.target === launcherOverlay) closeLauncher();
  });

  launcherInput?.addEventListener('input', () => {
    filterLauncherLocally();
  });

  launcherResults?.addEventListener('click', async (ev) => {
    const rowEl = ev.target.closest('[data-launcher-idx]');
    if (!rowEl) return;
    const row = launcherRows[Number(rowEl.dataset.launcherIdx)];
    if (!row) return;

    const actionBtn = ev.target.closest('[data-act]');
    if (actionBtn) {
      ev.stopPropagation();
      await runLauncherRowAction(row, actionBtn.dataset.act);
      return;
    }

    // A command runs on a plain click. An application opens a small action
    // menu, because "uninstall" must never be the accidental default.
    if (row.kind === 'cmd') {
      await runLauncherRowAction(row);
    } else {
      openAppActions(row);
    }
  });

  function openAppActions(row) {
    const existing = document.querySelector('.launcher-actmenu');
    if (existing) existing.remove();
    const app = row.app;
    const items = [
      { act: 'launch', label: t('lc_action_launch') },
      { act: 'folder', label: t('lc_action_folder'), disabled: !app.InstallLocation },
      { act: 'leftovers', label: t('lc_action_leftovers') },
      { act: 'clear_cache', label: t('lc_action_clear_cache') },
      { act: 'uninstall', label: t('lc_action_uninstall'), disabled: !app.UninstallString, danger: true }
    ];
    const menu = document.createElement('div');
    menu.className = 'launcher-actmenu';
    menu.innerHTML = items
      .map(
        (i) =>
          `<button class="launcher-actmenu-item${i.danger ? ' is-danger' : ''}${i.disabled ? ' disabled' : ''}" data-act="${i.act}">${escapeHtml(i.label)}</button>`
      )
      .join('');
    menu.addEventListener('click', async (mEv) => {
      const btn = mEv.target.closest('[data-act]');
      if (!btn || btn.classList.contains('disabled')) return;
      menu.remove();
      await runLauncherRowAction(row, btn.dataset.act);
    });
    launcherResults?.appendChild(menu);
  }

  launcherInput?.addEventListener('keydown', async (ev) => {
    const max = launcherRows.length - 1;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      launcherIndex = Math.min(launcherIndex + 1, max);
      renderLauncherResults();
      scrollLauncherToIndex();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      launcherIndex = Math.max(launcherIndex - 1, 0);
      renderLauncherResults();
      scrollLauncherToIndex();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const row = launcherRows[launcherIndex];
      if (!row) return;
      // Enter is the safe action: run a command, launch an app. Uninstall
      // stays on an explicit button so it can never be hit by accident.
      await runLauncherRowAction(row, row.kind === 'app' ? 'launch' : undefined);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      closeLauncher();
    }
  });

  function scrollLauncherToIndex() {
    const active = launcherResults?.querySelector('.launcher-row.active');
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  // -------------------------------------------------------------
  // KEYBOARD SHORTCUTS
  // -------------------------------------------------------------
  function currentTabId() {
    const active = document.querySelector('.nav-btn.active');
    return active ? active.getAttribute('data-tab') : 'tab-home';
  }

  function refreshCurrentTab() {
    const tab = currentTabId();
    if (tab === 'tab-home') { updateLiveMetrics(); updateTemperatures(); loadAdvice(); }
    else if (tab === 'tab-hardware') { loadHardware(true); loadProcesses(); }
    else if (tab === 'tab-clean') {
      if (!hasScannedCleaner) runJunkScan();
    } else if (tab === 'tab-tools') {
      const activeSub = document.querySelector('.tool-subview.active')?.id;
      const refreshButtons = {
        'tool-registry': 'btn-scan-registry',
        'tool-startup': 'btn-refresh-startup',
        'tool-uninstaller': 'btn-refresh-apps',
        'tool-duplicates': 'btn-scan-duplicates',
        'tool-bloatware': 'btn-scan-bloatware',
        'tool-boot': 'btn-boot-analyse',
        'tool-gaming': 'btn-gaming-refresh'
      };
      // The Updates subtab hosts two modes, so refresh whichever one is open.
      const driversPanel = document.getElementById('updater-panel-drivers');
      const refreshId = activeSub === 'tool-updater'
        ? (driversPanel && !driversPanel.hidden ? 'btn-scan-drivers' : 'btn-scan-updates')
        : refreshButtons[activeSub];
      const refreshButton = document.getElementById(refreshId);
      if (refreshButton && !refreshButton.disabled) refreshButton.click();
    }
    else if (tab === 'tab-settings') loadSettings();
  }

  document.addEventListener('keydown', (ev) => {
    const inField = ev.target && /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName);

    if (ev.key === 'Escape') {
      if (launcherOverlay && !launcherOverlay.hidden) { closeLauncher(); return; }
      if (inField) ev.target.blur();
      return;
    }

    // Ctrl+K opens the launcher from anywhere, including while typing.
    if (ev.ctrlKey && (ev.key === 'k' || ev.key === 'K')) {
      ev.preventDefault();
      openLauncher();
      return;
    }

    if (ev.ctrlKey && (ev.key === 'f' || ev.key === 'F')) {
      ev.preventDefault();
      openLauncher();
      return;
    }

    if (inField) return;

    if (ev.ctrlKey && /^[1-5]$/.test(ev.key)) {
      ev.preventDefault();
      gotoTab('tab-' + { 1: 'home', 2: 'hardware', 3: 'clean', 4: 'tools', 5: 'settings' }[ev.key]);
      return;
    }

    if (ev.key === 'F5') {
      ev.preventDefault();
      refreshCurrentTab();
    }
  });

  async function initLanguage() {
    try {
      const detected = await window.api.getSystemLanguage();
      if (detected && detected.success && detected.language) {
        systemLangCode = normalizeLang(detected.language);
      }
    } catch { /* keep the English base language */ }
    let settingValue = 'auto';
    try {
      const settings = await window.api.getSettings();
      if (settings && settings.language) settingValue = settings.language;
    } catch { /* ignore */ }
    langSettingValue = settingValue === 'auto' ? 'auto' : normalizeLang(settingValue);
    applyLanguage(effectiveLang(settingValue), { mode: settingValue === 'auto' ? 'auto' : 'manual' });
  }

  // -------------------------------------------------------------
  // BARRE DE PROGRESSION (OPÉRATIONS LONGUES, SANS EMOJI)
  // -------------------------------------------------------------
  const progressOverlay = document.getElementById('progress-overlay');
  const progressLabel = document.getElementById('progress-label');
  const progressHint = document.getElementById('progress-hint');

  function showProgress(label, hint) {
    if (!progressOverlay) return;
    progressLabel.textContent = label || t('progress_default_label');
    progressHint.textContent = hint || t('progress_default_hint');
    progressOverlay.style.display = 'flex';
  }

  function hideProgress() {
    if (progressOverlay) progressOverlay.style.display = 'none';
  }

  // -------------------------------------------------------------
  // NAVIGATION PRINCIPALE (SIDEBAR)
  // -------------------------------------------------------------
  const navButtons = document.querySelectorAll('.nav-btn');
  const viewPanes = document.querySelectorAll('.view-panel');

  let hasScannedCleaner = false;
  let hasScannedLarge = false;
  let hasLoadedProcesses = false;
  let hasLoadedSettings = false;
  let hasLoadedStartup = false;
  let hasLoadedApps = false;

  recoList?.addEventListener('click', onAdviceActionClick);
  recoFilters?.addEventListener('click', (ev) => {
    const chip = ev.target.closest('[data-reco-cat]');
    if (!chip) return;
    activeRecoCategory = chip.dataset.recoCat || 'all';
    renderAdvice();
  });
  btnRecoRefresh?.addEventListener('click', async () => {
    btnRecoRefresh.disabled = true;
    // A manual refresh also re-runs the system probe instead of reusing the
    // 90-second health cache, so a just-applied fix disappears immediately.
    try {
      await loadAdvice(true);
    } finally {
      btnRecoRefresh.disabled = false;
    }
  });

  navButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-tab');
      if (target === 'tab-tools' && document.body.dataset.experience === 'simple') return;
      navButtons.forEach(b => b.classList.remove('active'));
      viewPanes.forEach(p => p.classList.remove('active'));

      btn.classList.add('active');
      const activePane = document.getElementById(target);
      if (activePane) {
        activePane.classList.add('active');
      }

      if (btn.dataset.tutorialNavigation === 'true') return;

      if (target === 'tab-clean' && !hasScannedCleaner) {
        runJunkScan();
      }
      if (target === 'tab-home') {
        updateLiveMetrics();
        updateTemperatures();
      }
      if (target === 'tab-hardware' && !hasLoadedProcesses) {
        loadProcesses();
      }
      if (target === 'tab-tools') {
        const activeSub = document.querySelector('.tool-subview.active')?.id || 'tool-registry';
        if (activeSub === 'tool-startup' && !hasLoadedStartup) loadStartupList();
        if (activeSub === 'tool-uninstaller' && !hasLoadedApps) loadAppsList();
        if (activeSub === 'tool-bloatware' && !hasScannedBloatware) scanBloatware();
        if (activeSub === 'tool-boot' && !hasLoadedBoot) loadBootReport();
        if (activeSub === 'tool-maintenance' && !hasAnalyzedDisks) analyzeDiskMaintenance();
      }
      // History and watchdog state are refreshed on every visit: both can change
      // while the user is on another tab. loadSettings() owns hasLoadedSettings,
      // so these are not gated on it.
      if (target === 'tab-settings') {
        // loadSettings() sets hasLoadedSettings only once it actually succeeds,
        // so a failed first load is retried on the next visit.
        if (!hasLoadedSettings) {
          loadSettings();
        }
        loadHistory();
        refreshWatchdogStatus();
        refreshAutomationStatus();
      }
    });
  });

  // Contrôles de la fenêtre
  document.getElementById('btn-minimize')?.addEventListener('click', () => window.api?.minimize());
  document.getElementById('btn-maximize')?.addEventListener('click', () => window.api?.maximize());
  document.getElementById('btn-close')?.addEventListener('click', () => window.api?.close());

  // -------------------------------------------------------------
  // GESTION DU THEME ET DES PALETTES
  //
  // `theme` is dark/light; `palette` is the accent set (Monochrome by default).
  // Both live on <body>: the class drives the built-in light overrides, while
  // the palette writes inline custom properties that win over them.
  // -------------------------------------------------------------
  const THEME_CACHE_KEY = 'novapulse_theme';
  const PALETTE_CACHE_KEY = 'novapulse_palette';
  let activePalette = window.NovaPalettes ? window.NovaPalettes.DEFAULT_PALETTE : 'monochrome';

  function currentTheme() {
    return document.body.classList.contains('theme-light') ? 'light' : 'dark';
  }

  function applyPalette(paletteId, persistCache) {
    const palettes = window.NovaPalettes;
    if (!palettes) return;
    activePalette = palettes.normalize(paletteId);
    palettes.apply(activePalette, currentTheme(), document.body);
    document.querySelectorAll('.palette-option').forEach((option) => {
      const isActive = option.getAttribute('data-palette') === activePalette;
      option.classList.toggle('is-active', isActive);
      option.setAttribute('aria-selected', String(isActive));
    });
    if (persistCache) {
      try {
        localStorage.setItem(PALETTE_CACHE_KEY, activePalette);
      } catch {
        // A blocked storage must not break the palette switch.
      }
    }
  }

  // Restore the cached appearance before the async settings round-trip so the
  // window does not flash back to Monochrome on every launch.
  try {
    if (localStorage.getItem(THEME_CACHE_KEY) === 'light') {
      document.body.classList.add('theme-light');
    }
    applyPalette(localStorage.getItem(PALETTE_CACHE_KEY) || activePalette);
  } catch {
    applyPalette(activePalette);
  }

  async function loadTheme() {
    try {
      const settings = await window.api.getSettings();
      const isLight = !!(settings && settings.theme === 'light');
      document.body.classList.toggle('theme-light', isLight);
      applyPalette(settings && settings.palette, true);
      try {
        localStorage.setItem(THEME_CACHE_KEY, isLight ? 'light' : 'dark');
      } catch {
        // Cache is an optimisation only.
      }
    } catch (e) {
      console.error('Erreur chargement thème:', e);
      applyPalette(activePalette);
    }
  }

  async function toggleThemeAction() {
    const isLight = document.body.classList.toggle('theme-light');
    // The palette has distinct dark and light values, so re-derive its tokens.
    applyPalette(activePalette);
    try {
      await window.api.setSetting('theme', isLight ? 'light' : 'dark');
      try {
        localStorage.setItem(THEME_CACHE_KEY, isLight ? 'light' : 'dark');
      } catch {
        // Non-blocking.
      }
    } catch {
      // Échec de persistance du thème : non bloquant
    }
  }

  document.getElementById('btn-theme-toggle')?.addEventListener('click', toggleThemeAction);
  document.getElementById('btn-toggle-theme')?.addEventListener('click', toggleThemeAction);

  document.querySelectorAll('.palette-option').forEach((option) => {
    option.addEventListener('click', async () => {
      applyPalette(option.getAttribute('data-palette'), true);
      try {
        await window.api.setSetting('palette', activePalette);
      } catch {
        // La palette reste appliquée localement même si la sauvegarde échoue.
      }
    });
  });

  // -------------------------------------------------------------
  // 1. CHARGEMENT DU MATERIEL ET DIAGNOSTIC COMPLET
  //    (CACHE LOCALSTORAGE + INVALIDATION PAR EMPREINTE MATERIELLE)
  // -------------------------------------------------------------
  const HW_CACHE_KEY = 'novapulse_hw_cache_v1';

  function readHwCache() {
    try {
      const raw = localStorage.getItem(HW_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.info && parsed.info.success) return parsed;
    } catch {
      // Cache corrompu ou illisible
    }
    return null;
  }

  function writeHwCache(info, fingerprint) {
    try {
      localStorage.setItem(HW_CACHE_KEY, JSON.stringify({ info, fingerprint }));
    } catch {
      // Quota dépassé : le cache reste optionnel
    }
  }

  function localizedScoreSummary(scores) {
    const parts = [];
    if (scores.cpu >= 90) parts.push(t('cpu_note_ultra'));
    else if (scores.cpu >= 75) parts.push(t('cpu_note_high'));
    parts.push(t(scores.gpu <= 50 ? 'gpu_note_basic' : 'gpu_note_balanced'));
    return parts.join(' ');
  }

  function renderHardwareInfo(res) {
    if (!res || !res.success) return;
    try {
      globalHardwareInfo = res;
      const { scores, specs } = res;

      // Accueil
      const scoreEl = document.getElementById('home-score-val');
      animateNumber(scoreEl, 0, scores.global, 1000);
      document.getElementById('home-tier-tag').textContent = `${t('card_tier_prefix')} ${scores.tier}`;
      document.getElementById('home-summary-text').textContent = localizedScoreSummary(scores);
      document.getElementById('home-cpu-name').textContent = specs.cpu.name || t('cpu_word');

      // Type de PC (Châssis)
      const type = specs.pcType;
      const typeKeys = { portable: 'dev_portable', all_in_one: 'dev_all_in_one', server: 'dev_server', mini_pc: 'dev_mini_pc', desktop: 'dev_desktop' };
      const pcType = type
        ? { label: typeKeys[type.type] ? t(typeKeys[type.type]) : type.label,
          description: t(type.descriptionKey || ('dev_desc_' + type.type)) }
        : { label: t('pc_standard'), description: t('system_word') };
      document.getElementById('sidebar-device-badge').textContent = pcType.label;
      document.getElementById('home-device-type-val').textContent = pcType.label;
      document.getElementById('home-device-desc').textContent = pcType.description;
      document.getElementById('sidebar-os-text').textContent = `${specs.os.name} (${specs.os.arch})`;

      // Onglet Matériel - Identité
      document.getElementById('hw-device-badge').textContent = pcType.label;
      document.getElementById('hw-device-model').textContent = specs.identity.model;
      document.getElementById('hw-device-type-full').textContent = `${pcType.label} (${pcType.description})`;
      document.getElementById('hw-device-mfg').textContent = specs.identity.manufacturer;
      document.getElementById('hw-device-serial').textContent = specs.identity.serial;
      const seconds = specs.uptimeSeconds;
      const uptimeParts = [];
      if (seconds >= 60) {
        const days = Math.floor(seconds / 86400);
        const hours = Math.floor((seconds % 86400) / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        if (days) uptimeParts.push(t('si_uptime_days', { count: days }));
        if (hours) uptimeParts.push(t('si_uptime_hours', { count: hours }));
        if (minutes) uptimeParts.push(t('si_uptime_minutes', { count: minutes }));
      }
      document.getElementById('hw-device-uptime').textContent = seconds == null
        ? specs.identity.uptime : uptimeParts.join(', ') || t('si_less_than_minute');

      // Carte Mère & BIOS
      document.getElementById('hw-mb-title').textContent = specs.motherboard.model;
      document.getElementById('hw-mb-vendor').textContent = `${specs.motherboard.manufacturer} (v${specs.motherboard.version})`;
      document.getElementById('hw-bios-version').textContent = `${specs.bios.vendor} ${specs.bios.version}`;
      document.getElementById('hw-bios-date').textContent = specs.bios.date;
      document.getElementById('hw-mb-slots').textContent = t('mb_slots_line', { count: specs.motherboard.memSlots });

      // CPU
      document.getElementById('hw-cpu-pill').textContent = t('disk_score', { score: scores.cpu });
      document.getElementById('hw-cpu-title').textContent = specs.cpu.name;
      document.getElementById('hw-cpu-cores').textContent = t('cpu_cores_line', { cores: specs.cpu.cores, threads: specs.cpu.threads });
      document.getElementById('hw-cpu-freq').textContent = t('cpu_freq_line', { base: specs.cpu.speed, max: specs.cpu.speedMax });
      document.getElementById('hw-cpu-socket').textContent = specs.cpu.socket;
      document.getElementById('hw-cpu-caches').textContent = `L1: ${specs.cpu.cacheL1} | L2: ${specs.cpu.cacheL2} | L3: ${specs.cpu.cacheL3}`;

      // GPU & Écrans
      document.getElementById('hw-gpu-pill').textContent = t('disk_score', { score: scores.gpu });
      document.getElementById('hw-gpu-title').textContent = specs.gpu.primary.name;
      document.getElementById('hw-gpu-vram').textContent = specs.gpu.primary.vram;
      document.getElementById('hw-gpu-driver').textContent = specs.gpu.primary.driverVersion;

      if (specs.gpu.displays && specs.gpu.displays.length > 0) {
        const d0 = specs.gpu.displays[0];
        document.getElementById('hw-display-res').textContent = `${d0.model} (${d0.resolution})`;
        document.getElementById('hw-display-hz').textContent = d0.refreshRate;
      } else {
        document.getElementById('hw-display-res').textContent = t('display_generic');
        document.getElementById('hw-display-hz').textContent = '60 Hz';
      }

      // RAM
      document.getElementById('hw-ram-pill').textContent = t('disk_score', { score: scores.ram });
      document.getElementById('hw-ram-title').textContent = specs.ram.totalFormatted;
      document.getElementById('hw-ram-type').textContent = specs.ram.type;
      document.getElementById('hw-ram-slots').textContent = specs.ram.slots;
      document.getElementById('hw-ram-modules-count').textContent = t('ram_modules_count', { count: specs.ram.modules.length });

      const ramListContainer = document.getElementById('hw-ram-modules-list');
      if (ramListContainer) {
        if (specs.ram.modules.length > 0) {
          ramListContainer.innerHTML = specs.ram.modules.map(m => `
            <div class="ram-slot-item">
              <span>[${escapeHtml(m.slot)}] ${escapeHtml(m.manufacturer)} ${escapeHtml(m.type)} (${escapeHtml(m.formFactor)})</span>
              <b>${escapeHtml(m.sizeFormatted)} @ ${escapeHtml(m.clockSpeed)}</b>
            </div>
          `).join('');
        } else {
          ramListContainer.innerHTML = '<div class="ram-slot-item"><span>' + escapeHtml(t('ram_soldered')) + '</span><b>' + specs.ram.totalFormatted + '</b></div>';
        }
      }

      // Stockage & Disques
      document.getElementById('hw-disk-pill').textContent = t('disk_score', { score: scores.storage });
      const diskLinesContainer = document.getElementById('hw-disks-list');
      if (specs.storage.partitions && specs.storage.partitions.length > 0) {
        const cDrive = specs.storage.partitions[0];
        document.getElementById('hw-disk-free').textContent = t('disk_free_line', { free: cDrive.freeFormatted, total: cDrive.totalFormatted, pct: cDrive.usePercent });
      }

      if (diskLinesContainer) {
        const disksHtml = (specs.storage.physicalDisks || []).map(d => `
          <div class="disk-item-row">
            <span>${escapeHtml(d.name)} (${escapeHtml(d.type)})</span>
            <b>${escapeHtml(d.sizeFormatted)} - ${escapeHtml(t('disk_health', { status: d.smartStatus }))}</b>
          </div>
        `).join('');
        diskLinesContainer.innerHTML = disksHtml || `<div class="disk-item-row"><span>${escapeHtml(t('disk_system'))}</span><b>${escapeHtml(t('disk_standard'))}</b></div>`;
      }

      // Peupler le sélecteur de lecteur du Drive Wiper avec les partitions réelles
      const wiperSelect = document.getElementById('wiper-drive-choice');
      if (wiperSelect && specs.storage.partitions && specs.storage.partitions.length > 0) {
        const drives = specs.storage.partitions.filter(p => /^[A-Za-z]:$/.test(p.mount || ''));
        if (drives.length > 0) {
          wiperSelect.innerHTML = drives.map(p =>
            `<option value="${escapeHtml(p.mount.toUpperCase())}">${escapeHtml(t('wiper_drive_option', { drive: p.mount.toUpperCase(), free: p.freeFormatted, total: p.totalFormatted }))}</option>`
          ).join('');
        }
      }

      // Alimentation & Batterie
      if (specs.battery && specs.battery.hasBattery) {
        const batBox = document.getElementById('sidebar-battery-box');
        batBox.style.display = 'flex';
        document.getElementById('sidebar-battery-val').textContent = `${specs.battery.percent}%`;

        document.getElementById('hw-bat-pill').textContent = specs.battery.isCharging ? t('bat_charging') : t('bat_on_battery');
        document.getElementById('hw-bat-power-type').textContent = t('pc_portable', { type: specs.battery.type });
        document.getElementById('hw-bat-percent').textContent = `${specs.battery.percent}% (${specs.battery.timeRemaining})`;
        document.getElementById('hw-bat-health').textContent = specs.battery.health;
        document.getElementById('hw-bat-cycles').textContent = String(specs.battery.cycleCount);
      } else {
        document.getElementById('sidebar-battery-box').style.display = 'none';
        document.getElementById('hw-bat-pill').textContent = t('power_ac_direct');
        document.getElementById('hw-bat-power-type').textContent = t('pc_desktop_ac');
        document.getElementById('hw-bat-percent').textContent = t('power_permanent');
        document.getElementById('hw-bat-health').textContent = t('bat_na');
        document.getElementById('hw-bat-cycles').textContent = 'N/A';
      }

      // Réseau
      if (specs.network && specs.network.interfaces && specs.network.interfaces.length > 0) {
        const net0 = specs.network.interfaces[0];
        document.getElementById('hw-net-pill').textContent = net0.speed;
        document.getElementById('hw-net-title').textContent = net0.name;
        document.getElementById('hw-net-ip').textContent = net0.ip4;
        document.getElementById('hw-net-mac').textContent = net0.mac;
      } else {
        document.getElementById('hw-net-pill').textContent = t('net_inactive');
        document.getElementById('hw-net-title').textContent = t('net_none_active');
        document.getElementById('hw-net-ip').textContent = '127.0.0.1';
        document.getElementById('hw-net-mac').textContent = 'N/A';
      }

    } catch (e) {
      console.error('Erreur rendu matériel:', e);
    }
  }

  // The language switch and the initial boot both ask for hardware, which used
  // to launch two identical WMI scans in parallel (two overlays, two toasts).
  let hardwareLoadInFlight = null;

  function loadHardware(forceRefresh = false) {
    if (hardwareLoadInFlight) return hardwareLoadInFlight;
    hardwareLoadInFlight = loadHardwareNow(forceRefresh).finally(() => {
      hardwareLoadInFlight = null;
    });
    return hardwareLoadInFlight;
  }

  async function loadHardwareNow(forceRefresh = false) {
    // 1. Affichage instantané depuis le cache local si disponible
    const cached = readHwCache();
    if (cached && !forceRefresh) {
      renderHardwareInfo(cached.info);
    }

    // 2. Empreinte matérielle légère : détecte un changement de composant (RAM, CPU, disque)
    let fingerprint = null;
    try {
      const fpRes = await window.api.getFingerprint();
      if (fpRes && fpRes.success) fingerprint = fpRes.fingerprint;
    } catch {
      // Empreinte indisponible : un scan complet suivra par sécurité
    }

    if (!forceRefresh && cached && fingerprint && cached.fingerprint === fingerprint) {
      return true; // Matériel inchangé : le cache reste valable, aucun scan relancé
    }

    // 3. Scan complet uniquement si nécessaire (premier lancement, composant changé, refresh manuel)
    const showHardwareProgress = (forceRefresh || !cached) && !document.body.classList.contains('startup-loading');
    try {
      if (showHardwareProgress) {
        showProgress(t('scan_full_progress'));
      }
      const res = await window.api.getHardwareInfo(forceRefresh);
      if (res && res.success) {
        renderHardwareInfo(res);
        writeHwCache(res, fingerprint);
        if (res.durationMs) {
          showToast(t('scan_done', { sec: (res.durationMs / 1000).toFixed(1) }));
        }
        return true;
      }
      return false;
    } catch (e) {
      console.error('Erreur chargement matériel:', e);
      return false;
    } finally {
      if (showHardwareProgress) hideProgress();
    }
  }

  document.getElementById('btn-refresh-hw')?.addEventListener('click', () => {
    loadHardware(true);
    showToast(t('hw_refreshed'));
  });

  // -------------------------------------------------------------
  // 2. MONITORING TEMPS REEL (CPU, RAM, TEMPERATURES)
  //    Sondes allégées : en pause si la fenêtre est masquée ou
  //    si l'onglet Accueil n'est pas affiché (économie de ressources)
  // -------------------------------------------------------------
  function isHomeTabActive() {
    return document.getElementById('tab-home')?.classList.contains('active');
  }

  async function updateLiveMetrics() {
    if (document.hidden) return true;
    const homeActive = isHomeTabActive();
    if (!homeActive) return true;
    try {
      const live = await window.api.getLiveMetrics();
      if (!(live && live.success)) return false;

      document.getElementById('home-cpu-pct').textContent = `${live.cpuLoad}%`;
      document.getElementById('home-cpu-bar').style.width = `${Math.min(100, live.cpuLoad)}%`;

      document.getElementById('home-ram-pct').textContent = `${live.ramUsage}%`;
      document.getElementById('home-ram-bar').style.width = `${Math.min(100, live.ramUsage)}%`;
      document.getElementById('home-ram-details').textContent = t('home_ram_used', { used: live.ramUsedGB, total: live.ramTotalGB });
      return true;
    } catch (e) {
      console.error('Erreur métriques en direct:', e);
      return false;
    }
  }

  async function updateTemperatures() {
    if (document.hidden || !isHomeTabActive()) return true;
    try {
      const temps = await window.api.getTemperatures();
      if (!temps || !temps.success) return false;

      const cpuTemp = temps.cpu;
      const available = temps.available;

      if (!available || cpuTemp === null || cpuTemp === undefined) {
        document.getElementById('home-cpu-temp').textContent = 'N/A';
        document.getElementById('home-cpu-temp-bar').style.width = '0%';
        document.getElementById('home-cpu-temp-status').textContent = t('temp_sensor_na');
      } else {
        document.getElementById('home-cpu-temp').textContent = `${cpuTemp}°C`;
        document.getElementById('home-cpu-temp-bar').style.width = `${Math.min(100, cpuTemp)}%`;
        document.getElementById('home-cpu-temp-status').textContent = cpuTemp > 85 ? t('temp_status_high') : t('temp_status_normal');
        if (temps.alert) {
          showToast(t('temp_warn'));
        }
      }
      return true;
    } catch (e) {
      console.error('Erreur températures:', e);
      return false;
    }
  }

  // -------------------------------------------------------------
  // 3. BOOST 1-CLIC & MODE TURBO (SANS EMOJI)
  // -------------------------------------------------------------
  const btnBoost = document.getElementById('btn-boost-action');
  const boostFeedback = document.getElementById('boost-feedback');

  btnBoost?.addEventListener('click', async () => {
    btnBoost.disabled = true;
    boostFeedback.style.color = '#ffffff';
    boostFeedback.textContent = t('boost_running');
    showProgress(t('boost_progress'));

    try {
      const res = await window.api.quickOptimize();
      if (res && res.success) {
        boostFeedback.textContent = t('boost_success', { size: res.cleanedFormatted });
        showToast(t('boost_done', { size: res.cleanedFormatted }));
      } else {
        boostFeedback.textContent = t('setting_change_error');
        showToast((res && res.error)
          ? t('error_prefix', { msg: res.error })
          : t('setting_change_error'));
      }
    } catch (e) {
      boostFeedback.textContent = t('setting_change_error');
      showToast(e && e.message ? t('error_prefix', { msg: e.message }) : t('setting_change_error'));
    } finally {
      hideProgress();
      setTimeout(() => {
        btnBoost.disabled = false;
        boostFeedback.style.color = 'var(--text-dim)';
      }, 2500);
    }
  });

  const btnTurbo = document.getElementById('btn-toggle-turbo');
  const turboText = document.getElementById('turbo-btn-text');

  // The active power plan survives a restart. Reading it keeps the button in
  // sync instead of showing "OFF" while High Performance is actually active.
  async function syncTurboState() {
    if (!btnTurbo || typeof window.api.getTurboState !== 'function') return;
    try {
      const res = await window.api.getTurboState();
      if (!res || !res.success) return;
      btnTurbo.classList.toggle('active', Boolean(res.active));
      if (turboText) turboText.textContent = res.active ? t('home_turbo_on') : t('home_turbo_off');
    } catch {
      /* keep the last known state when powercfg is unavailable */
    }
  }

  btnTurbo?.addEventListener('click', async () => {
    btnTurbo.disabled = true;
    try {
      const res = await window.api.toggleTurbo();
      if (res && res.success) {
        if (res.isTurboActive) {
          btnTurbo.classList.add('active');
          turboText.textContent = t('home_turbo_on');
          showToast(res.statusText || t('turbo_on_msg'));
        } else {
          btnTurbo.classList.remove('active');
          turboText.textContent = t('home_turbo_off');
          showToast(res.statusText || t('turbo_restored'));
        }
      } else {
        showToast(res?.error || t('turbo_error'));
      }
    } catch (e) {
      showToast(t('turbo_error'));
    } finally {
      btnTurbo.disabled = false;
    }
  });

  // -------------------------------------------------------------
  // 4. CARTE DE SCORE PNG (SANS EMOJI)
  // -------------------------------------------------------------
  document.getElementById('btn-export-pdf')?.addEventListener('click', async () => {
    const report = document.getElementById('pdf-report');
    const button = document.getElementById('btn-export-pdf');
    button.disabled = true;
    try {
      if (!globalHardwareInfo) await loadHardware();
      if (!globalHardwareInfo) throw new Error('No hardware data');
      const { scores, specs } = globalHardwareInfo;
      report.replaceChildren();
      const append = (tag, text, parent = report) => {
        const element = document.createElement(tag);
        element.textContent = text;
        parent.appendChild(element);
        return element;
      };
      append('h1', t('pdf_title'));
      append('p', new Date().toLocaleString(window.NovaI18n?.localeTag()));
      const list = append('dl', '');
      for (const [label, value] of [
        [t('home_score_eyebrow'), scores.global + '/100'],
        [t('home_cpu'), specs.cpu?.name],
        [t('card_tile_gpu'), specs.gpu?.primary?.name],
        [t('home_ram'), specs.ram?.totalFormatted],
        [t('system_word'), specs.os?.name]
      ]) {
        append('dt', label, list);
        append('dd', value || '—', list);
      }
      append('p', localizedScoreSummary(scores));
      const result = await window.api.savePdfReport();
      if (result.status === 'saved') showToast(t('pdf_saved'));
      else if (result.status !== 'cancelled') showToast(t('pdf_failed'));
    } catch {
      showToast(t('pdf_failed'));
    } finally {
      report.replaceChildren();
      button.disabled = false;
    }
  });

  document.getElementById('btn-share-card')?.addEventListener('click', async () => {
    if (!globalHardwareInfo) {
      showToast(t('loading_data'));
      return;
    }

    showToast(t('generating_card'));
    const canvas = document.getElementById('scorecard-canvas');
    const ctx = canvas.getContext('2d');
    const { scores, specs } = globalHardwareInfo;

    ctx.fillStyle = '#08080a';
    ctx.fillRect(0, 0, 1200, 675);

    ctx.strokeStyle = '#282832';
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, 1152, 627);

    // Titre sans emoji
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(t('card_main_title'), 60, 80);

    ctx.fillStyle = '#888896';
    ctx.font = '16px sans-serif';
    ctx.fillText(t('card_certificate', { device: specs.pcType.label.toUpperCase() }), 60, 110);

    ctx.fillStyle = '#14141a';
    ctx.fillRect(60, 150, 480, 200);
    ctx.strokeStyle = '#383848';
    ctx.lineWidth = 2;
    ctx.strokeRect(60, 150, 480, 200);

    ctx.fillStyle = '#888896';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(t('card_global_score'), 90, 190);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 86px sans-serif';
    ctx.fillText(`${scores.global}`, 90, 280);

    ctx.fillStyle = '#606070';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('/100', 210, 280);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(360, 180, 150, 50);
    ctx.fillStyle = '#000000';
    ctx.font = '900 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${t('card_tier_prefix')} ${scores.tier}`, 435, 212);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#a0a0b0';
    ctx.font = '16px sans-serif';
      const tierKeys = { S: 'tier_ultra', A: 'tier_high', B: 'tier_balanced', C: 'tier_standard_office', D: 'tier_entry' };
      ctx.fillText(t(tierKeys[scores.tier] || 'generic_standard'), 90, 320);

    const tiles = [
      { label: t('card_tile_cpu'), val: specs.cpu.name, score: t('disk_score', { score: scores.cpu }), x: 570, y: 150 },
      { label: t('card_tile_gpu'), val: specs.gpu.primary.name, score: t('disk_score', { score: scores.gpu }), x: 880, y: 150 },
      { label: t('card_tile_ram'), val: `${specs.ram.totalFormatted} (${specs.ram.type})`, score: t('disk_score', { score: scores.ram }), x: 570, y: 260 },
      { label: t('card_tile_storage'), val: specs.storage.partitions[0]?.freeFormatted || t('card_ssd_fast'), score: t('disk_score', { score: scores.storage }), x: 880, y: 260 }
    ];

    tiles.forEach(t => {
      ctx.fillStyle = '#14141a';
      ctx.fillRect(t.x, t.y, 290, 95);
      ctx.strokeStyle = '#282834';
      ctx.strokeRect(t.x, t.y, 290, 95);

      ctx.fillStyle = '#666678';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText(t.label, t.x + 18, t.y + 26);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px sans-serif';
      const truncated = t.val.length > 24 ? t.val.substring(0, 24) + '...' : t.val;
      ctx.fillText(truncated, t.x + 18, t.y + 54);

      ctx.fillStyle = '#a0a0b0';
      ctx.font = '12px sans-serif';
      ctx.fillText(t.score, t.x + 18, t.y + 78);
    });

    ctx.fillStyle = '#101015';
    ctx.fillRect(60, 380, 1080, 140);
    ctx.strokeStyle = '#242430';
    ctx.strokeRect(60, 380, 1080, 140);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(t('card_diag_title'), 90, 420);

    ctx.fillStyle = '#a0a0b0';
    ctx.font = '16px sans-serif';
      ctx.fillText(localizedScoreSummary(scores), 90, 460);

    ctx.fillStyle = '#606070';
    ctx.font = '14px sans-serif';
    ctx.fillText(t('card_specs_line', { device: specs.pcType.label, mb: specs.motherboard.manufacturer + ' ' + specs.motherboard.model, os: specs.os.name }), 90, 494);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(t('card_footer'), 60, 590);

    const base64 = canvas.toDataURL('image/png');
    const res = await window.api.saveCardImage(base64);
    if (res && res.success) {
      showToast(t('card_saved'));
    }
  });

  // -------------------------------------------------------------
  // 5. EXPORT FICHE TECHNIQUE TXT
  // -------------------------------------------------------------
  document.getElementById('btn-export-specs')?.addEventListener('click', async () => {
    try {
      const res = await window.api.exportReport();
      if (res && res.success) {
        showToast(t('specs_saved'));
      }
    } catch {
      showToast(t('export_error'));
    }
  });

  // -------------------------------------------------------------
  // 6. BENCHMARK DE VITESSE
  // -------------------------------------------------------------
  const btnBench = document.getElementById('btn-run-benchmark');
  const benchBox = document.getElementById('benchmark-box');

  btnBench?.addEventListener('click', async () => {
    btnBench.disabled = true;
    benchBox.style.display = 'flex';
    showProgress(t('bench_progress'), t('bench_progress_hint'));
    document.getElementById('bench-badge').textContent = t('bench_running_badge');
    document.getElementById('bench-score-val').textContent = '...';

    try {
      const res = await window.api.runBenchmark();
      if (res && res.success) {
        document.getElementById('bench-badge').textContent = res.rating.toUpperCase();
        const benchScoreEl = document.getElementById('bench-score-val');
        animateNumber(benchScoreEl, 0, res.totalBenchmarkScore, 800, '/100');

        document.getElementById('bench-time-val').textContent = `${res.details.singleThreadDurationMs} ms`;
        document.getElementById('bench-ops-val').textContent = res.details.cryptoThroughput;
        document.getElementById('bench-bw-val').textContent = res.details.memoryBandwidth;
        document.getElementById('bench-disk-write-val').textContent = res.details.diskWriteSpeed;
        document.getElementById('bench-disk-read-val').textContent = res.details.diskReadSpeed;
        showToast(t('bench_done', { score: res.totalBenchmarkScore }));
      }
    } catch {
      showToast(t('bench_error'));
    } finally {
      hideProgress();
      btnBench.disabled = false;
    }
  });

  // -------------------------------------------------------------
  // 7. GRAND NETTOYAGE (SOUS-ONGLETS TEMPORAIRES & GEANTS)
  // -------------------------------------------------------------
  const cleanSubtabs = [
    { btn: document.getElementById('btn-tab-junk'), view: document.getElementById('subview-junk'), onOpen: () => { if (!hasScannedCleaner) runJunkScan(); } },
    { btn: document.getElementById('btn-tab-large'), view: document.getElementById('subview-large'), onOpen: () => { if (!hasScannedLarge) runLargeFilesScan(); } },
    { btn: document.getElementById('btn-tab-trash'), view: document.getElementById('subview-trash'), onOpen: null }
  ];

  cleanSubtabs.forEach((tab) => {
    tab.btn?.addEventListener('click', () => {
      cleanSubtabs.forEach((other) => {
        const isActive = other === tab;
        other.btn?.classList.toggle('active', isActive);
        if (other.view) other.view.style.display = isActive ? 'block' : 'none';
      });
      if (tab.onOpen) tab.onOpen();
    });
  });

  // -------------------------------------------------------------
  // RECYCLE BIN
  // -------------------------------------------------------------
  const trashSummary = document.getElementById('trash-summary');
  const trashSizeEl = document.getElementById('trash-size');
  const trashCountEl = document.getElementById('trash-count');
  const trashNoteEl = document.getElementById('trash-note');
  const trashStatus = document.getElementById('trash-status');
  const btnScanTrash = document.getElementById('btn-scan-trash');
  const btnEmptyTrash = document.getElementById('btn-empty-trash');

  function renderTrash(res) {
    if (!res) return;
    const mb = (Number(res.size) || 0) / 1048576;
    trashSizeEl.textContent = formatBytes(res.size);
    trashCountEl.textContent = t('trash_count', {
      count: res.count || 0,
      orphaned: res.orphaned || 0
    });
    if (res.orphaned > 0) {
      trashNoteEl.hidden = false;
      trashNoteEl.textContent = t('trash_orphaned', { count: res.orphaned });
    } else {
      trashNoteEl.hidden = true;
    }
    trashSummary.hidden = false;
    btnEmptyTrash.disabled = !(res.count > 0);
    trashStatus.hidden = true;

    if (mb > 0) {
      window.api.addReport({
        type: 'recycle',
        title: t('hist_recycle_title'),
        detail: formatBytes(res.size),
        sizeBytes: res.size,
        items: res.count
      }).catch(() => {});
    }
  }

  btnScanTrash?.addEventListener('click', async () => {
    btnScanTrash.disabled = true;
    trashStatus.hidden = false;
    trashStatus.textContent = t('trash_scanning');
    showProgress(t('trash_scanning'));
    try {
      const res = await window.api.scanRecycleBin();
      if (res && res.success && !res.unreadable) {
        renderTrash(res);
        if (!res.count) showToast(t('trash_empty_already'));
      } else if (res && res.success) {
        // The drive list could not be read: saying "empty" here would be a lie.
        trashStatus.hidden = false;
        trashStatus.textContent = t('trash_failed');
      } else {
        trashStatus.textContent = t('trash_failed');
      }
    } catch {
      trashStatus.textContent = t('trash_failed');
    } finally {
      hideProgress();
      btnScanTrash.disabled = false;
    }
  });

  btnEmptyTrash?.addEventListener('click', async () => {
    // Emptying the bin is irreversible: ask first.
    const res = await window.api.showConfirm(
      t('trash_confirm_title'),
      t('trash_confirm_body')
    );
    if (!res) return;

    btnEmptyTrash.disabled = true;
    showProgress(t('trash_emptying'));
    try {
      const out = await window.api.emptyRecycleBin();
      if (out && out.success) {
        renderTrash(out);
        showToast(out.deniedEntries
          ? t('trash_done_partial', { denied: out.deniedEntries })
          : t('trash_done', { count: out.removedEntries || 0 }));
      } else {
        showToast(
          out && out.error === 'unresolved_sid'
            ? t('trash_failed_sid')
            : t('error_prefix', { msg: out?.error || t('trash_failed') })
        );
      }
    } catch {
      showToast(t('trash_failed'));
    } finally {
      hideProgress();
    }
  });

  // -------------------------------------------------------------
  // BROWSER CACHES
  // -------------------------------------------------------------
  const browserList = document.getElementById('browser-list');
  const browserActions = document.getElementById('browser-actions');
  const browsersStatus = document.getElementById('browsers-status');
  const btnScanBrowsers = document.getElementById('btn-scan-browsers');
  const btnCleanBrowsers = document.getElementById('btn-clean-browsers');

  function renderBrowsers(list) {
    if (!Array.isArray(list) || list.length === 0) {
      browserList.innerHTML = `<div class="loading-state">${escapeHtml(t('brows_none'))}</div>`;
      browserActions.hidden = true;
      return;
    }
    browserList.innerHTML = list.map((b) => `
      <label class="browser-row" data-label="${escapeHtml(b.name)}">
        <input type="checkbox" class="browser-check" data-id="${escapeHtml(b.id)}" checked>
        <span class="browser-name">${escapeHtml(b.name)}</span>
        <span class="browser-size">${escapeHtml(formatBytes(b.size))}</span>
      </label>
    `).join('');
    browserActions.hidden = false;
  }

  btnScanBrowsers?.addEventListener('click', async () => {
    btnScanBrowsers.disabled = true;
    browsersStatus.hidden = false;
    // Measuring 2 GB of cache takes time, so say it plainly.
    browsersStatus.textContent = t('brows_scanning');
    showProgress(t('brows_scanning'));
    try {
      const res = await window.api.scanBrowserCaches();
      if (res && res.success) {
        renderBrowsers(res.browsers);
        browsersStatus.hidden = res.browsers.length > 0;
        const total = (res.browsers || []).reduce((a, b) => a + (Number(b.size) || 0), 0);
        window.api.addReport({
          type: 'browser',
          title: t('hist_browser_title'),
          detail: formatBytes(total),
          sizeBytes: total,
          items: (res.browsers || []).length
        }).catch(() => {});
      } else {
        browsersStatus.textContent = t('brows_failed');
      }
    } catch {
      browsersStatus.textContent = t('brows_failed');
    } finally {
      hideProgress();
      btnScanBrowsers.disabled = false;
    }
  });

  btnCleanBrowsers?.addEventListener('click', async () => {
    const ids = Array.from(document.querySelectorAll('.browser-check:checked')).map((c) => c.getAttribute('data-id'));
    if (ids.length === 0) {
      showToast(t('brows_select'));
      return;
    }

    // Deleting a cache folder makes the browser rebuild it from scratch and can
    // sign the user out of anything that stores its state there, so confirm.
    const labels = Array.from(document.querySelectorAll('.browser-check:checked'))
      .map((c) => (c.closest('.browser-row') || {}).dataset?.label || '')
      .filter(Boolean);
    const confirmed = await window.api.showConfirm(
      t('brows_confirm_title'),
      t('brows_confirm_body', { browsers: labels.join(', ') }),
      '',
      true
    );
    if (!confirmed) return;

    btnCleanBrowsers.disabled = true;
    showProgress(t('brows_cleaning'));
    try {
      const res = await window.api.cleanBrowserCaches(ids);
      if (res && res.success) {
        renderBrowsers(res.browsers);
        showToast(res.skippedFolders
          ? t('brows_done_partial', { skipped: res.skippedFolders })
          : t('brows_done', { count: res.removedFolders || 0 }));
      } else {
        showToast(t('error_prefix', { msg: res?.error || t('brows_failed') }));
      }
    } catch {
      showToast(t('brows_failed'));
    } finally {
      hideProgress();
      btnCleanBrowsers.disabled = false;
    }
  });

  const cleanFoundSize = document.getElementById('clean-found-size');
  const cleanContainer = document.getElementById('clean-categories-container');
  const btnExecClean = document.getElementById('btn-execute-deep-clean');

  async function runJunkScan() {
    cleanContainer.innerHTML = `<div class="loading-state">${escapeHtml(t('clean_scanning'))}</div>`;
    showProgress(t('clean_scanning'));
    try {
      const res = await window.api.scanJunk();
      if (res && res.success) {
        hasScannedCleaner = true;
        cleanFoundSize.dataset.filled = '1';
        cleanFoundSize.textContent = res.formattedTotal;

        lastJunkCtx = {
          junkTotalBytes: res.totalBytes || 0,
          junkFormatted: res.formattedTotal || formatBytes(0)
        };

        if (res.totalBytes === 0) {
          cleanContainer.innerHTML = `<div class="loading-state">${escapeHtml(t('clean_pristine'))}</div>`;
          btnExecClean.disabled = true;
        } else {
          btnExecClean.disabled = false;
          cleanContainer.innerHTML = res.categories.map(cat => `
            <div class="clean-row">
              <div class="clean-row-left">
                <input type="checkbox" class="clean-check" data-id="${cat.id}" ${cat.defaultChecked ? 'checked' : ''} ${cat.bytes === 0 ? 'disabled' : ''}>
                <div>
                  <div class="clean-row-title">${escapeHtml(cat.name)}</div>
                  <div class="clean-row-desc">${escapeHtml(cat.description)} (${cat.fileCount} ${escapeHtml(t('clean_files'))})</div>
                </div>
              </div>
              <div class="clean-row-size">${cat.formattedSize}</div>
            </div>
          `).join('');
        }
        loadAdvice();
      }
    } catch {
      cleanContainer.innerHTML = `<div class="loading-state">${escapeHtml(t('clean_scanning'))}</div>`;
    } finally {
      hideProgress();
    }
  }

  btnExecClean?.addEventListener('click', async () => {
    const checks = document.querySelectorAll('.clean-check:checked');
    const ids = Array.from(checks).map(c => c.getAttribute('data-id'));

    if (ids.length === 0) {
      showToast(t('clean_select'));
      return;
    }

    // Cancelling the confirmation dialog or a failed clean must put the real
    // detected size back instead of leaving "Cleaning in progress..." forever.
    const previousFoundText = cleanFoundSize.textContent;

    btnExecClean.disabled = true;
    cleanFoundSize.textContent = t('clean_cleaning');

    try {
      const res = await window.api.cleanJunk(ids);
      if (res && res.cancelled) {
        cleanFoundSize.textContent = previousFoundText;
        showToast(t('clean_cancelled'));
      } else if (res && res.success) {
        const freed = res.formattedTotal || '0 Mo';
        const skippedBytes = res.totalSkippedBytes || 0;
        const skipped = res.formattedSkipped || '0 Mo';
        if (skippedBytes > 0) {
          let msg = t('clean_partial', { size: freed, skipped });
          if (!res.elevated) msg += ' ' + t('clean_admin_hint');
          showToast(msg);
        } else {
          showToast(t('clean_done', { size: freed }));
        }
        lastJunkCtx = {
          junkTotalBytes: 0,
          junkFormatted: '0 Mo',
          skippedBytes,
          skippedFormatted: skipped,
          elevated: !!res.elevated
        };
        await runJunkScan();
        loadAdvice();
      } else {
        cleanFoundSize.textContent = previousFoundText;
        showToast((res && res.error)
          ? t('error_prefix', { msg: res.error })
          : t('clean_failed'));
      }
    } catch {
      cleanFoundSize.textContent = previousFoundText;
      showToast(t('clean_failed'));
    } finally {
      btnExecClean.disabled = false;
    }
  });

  const largeFilesContainer = document.getElementById('large-files-container');
  const btnRescanLarge = document.getElementById('btn-rescan-large');

  async function runLargeFilesScan() {
    largeFilesContainer.innerHTML = `<div class="loading-state">${escapeHtml(t('large_searching'))}</div>`;
    showProgress(t('large_searching'));
    try {
      const res = await window.api.findLargeFiles();
      if (res && res.success) {
        hasScannedLarge = true;
        if (res.files.length === 0) {
          largeFilesContainer.innerHTML = `<div class="loading-state">${escapeHtml(t('large_none'))}</div>`;
        } else {
          largeFilesContainer.innerHTML = res.files.map(f => `
            <div class="large-file-row">
              <div class="large-file-info">
                <span class="large-file-name" title="${escapeHtml(f.path)}">${escapeHtml(f.name)}</span>
                <span class="large-file-path" title="${escapeHtml(f.path)}">${escapeHtml(f.path)}</span>
              </div>
              <div class="large-file-actions">
                <span class="large-file-size">${f.sizeFormatted}</span>
                <button class="btn-outline btn-sm btn-open-folder" data-path="${escapeHtml(f.path)}">${escapeHtml(t('clean_open'))}</button>
              </div>
            </div>
          `).join('');

          document.querySelectorAll('.btn-open-folder').forEach(btn => {
            btn.addEventListener('click', () => {
              const p = btn.getAttribute('data-path');
              if (p) window.api.openPath(p);
            });
          });
        }
      }
    } catch {
      largeFilesContainer.innerHTML = `<div class="loading-state">${escapeHtml(t('large_error'))}</div>`;
    } finally {
      hideProgress();
    }
  }

  btnRescanLarge?.addEventListener('click', runLargeFilesScan);

  // -------------------------------------------------------------
  // 8. PROCESSUS GOURMANDS
  // -------------------------------------------------------------
  let cachedProcesses = [];
  let procSortMode = 'ram'; // 'ram' | 'cpu'

  function barCell(pct, text) {
    const w = Math.max(0, Math.min(100, Number(pct) || 0));
    const cls = w >= 70 ? 'high' : (w >= 35 ? 'mid' : 'low');
    return `<div class="proc-bar-wrap">
      <div class="proc-bar"><div class="proc-bar-fill ${cls}" style="width:${w.toFixed(1)}%;"></div></div>
      <span class="proc-bar-val">${escapeHtml(text)}</span>
    </div>`;
  }

  function renderProcesses() {
    const tbody = document.getElementById('processes-tbody');
    const summary = document.getElementById('proc-summary');
    if (!tbody) return;

    if (!cachedProcesses.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="loading-state">${escapeHtml(t('proc_none'))}</td></tr>`;
      if (summary) summary.textContent = '';
      return;
    }

    const list = cachedProcesses.slice().sort((a, b) =>
      procSortMode === 'cpu'
        ? (b.cpu - a.cpu) || (b.mem - a.mem)
        : (b.mem - a.mem) || (b.cpu - a.cpu)
    );

    tbody.innerHTML = list.map(p => `
      <tr>
        <td>${p.pid}</td>
        <td><b>${escapeHtml(p.name)}</b></td>
        <td>${barCell(p.cpu, (p.cpuText != null ? p.cpuText : p.cpu) + '%')}</td>
        <td>${barCell(p.mem, (p.memText != null ? p.memText : p.mem) + '%')}</td>
        <td>${escapeHtml(p.memFormatted)}</td>
      </tr>
    `).join('');

    if (summary) {
      const topRam = cachedProcesses.slice().sort((a, b) => b.mem - a.mem)[0];
      const topCpu = cachedProcesses.slice().sort((a, b) => b.cpu - a.cpu)[0];
      const parts = [];
      if (topRam) parts.push(t('proc_top_ram', { name: topRam.name, pct: (topRam.memText != null ? topRam.memText : topRam.mem) }));
      if (topCpu) parts.push(t('proc_top_cpu', { name: topCpu.name, pct: (topCpu.cpuText != null ? topCpu.cpuText : topCpu.cpu) }));
      summary.textContent = parts.join('  •  ');
    }
  }

  async function loadProcesses() {
    try {
      const res = await window.api.getProcesses();
      const tbody = document.getElementById('processes-tbody');
      if (!res || !res.success || !tbody) return;

      hasLoadedProcesses = true;
      cachedProcesses = Array.isArray(res.processes) ? res.processes : [];
      renderProcesses();
    } catch (e) {
      console.error('Erreur chargement processus:', e);
    }
  }

  document.getElementById('btn-refresh-processes')?.addEventListener('click', loadProcesses);
  document.getElementById('btn-sort-ram')?.addEventListener('click', () => { procSortMode = 'ram'; renderProcesses(); });
  document.getElementById('btn-sort-cpu')?.addEventListener('click', () => { procSortMode = 'cpu'; renderProcesses(); });

  // -------------------------------------------------------------
  // 9. OUTILS SYSTEME (CCLEANER COMPLET + PREMIUM)
  // -------------------------------------------------------------
  // Gestion des sous-onglets Outils
  const toolSubtabBtns = document.querySelectorAll('[data-subtab]');
  const toolSubviews = document.querySelectorAll('.tool-subview');

  toolSubtabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-subtab');
      toolSubtabBtns.forEach(b => b.classList.remove('active'));
      toolSubviews.forEach(v => {
        v.classList.remove('active');
        v.style.display = 'none';
      });

      btn.classList.add('active');
      const targetView = document.getElementById(targetId);
      if (targetView) {
        targetView.classList.add('active');
        targetView.style.display = 'flex';
      }

      if (targetId === 'tool-startup' && !hasLoadedStartup) loadStartupList();
      if (targetId === 'tool-uninstaller' && !hasLoadedApps) loadAppsList();
      if (targetId === 'tool-bloatware' && !hasScannedBloatware) scanBloatware();
      if (targetId === 'tool-boot' && !hasLoadedBoot) loadBootReport();
      if (targetId === 'tool-maintenance' && !hasAnalyzedDisks) analyzeDiskMaintenance();
      if (targetId === 'tool-gaming') refreshGamingPanel();
    });
  });

  // -------------------------------------------------------------
  // GAMING PRO
  // -------------------------------------------------------------
  let gamingUiBusy = false;

  function gamingStatusText(status) {
    if (!status.supported) return t('gaming_platform_error');
    if (status.turboRestorePending && !status.active) return t('gaming_restore_pending');
    if (!status.autoModeEnabled) return t('gaming_mode_idle');
    if (status.active && status.activeGame) return t('gaming_mode_active', { name: status.activeGame.name });
    return t('gaming_mode_waiting');
  }

  function renderGamingLibrary(games, supported) {
    const box = document.getElementById('gaming-library');
    if (!box) return;
    if (!games.length) {
      box.innerHTML = `<div class="loading-state">${escapeHtml(t('gaming_no_games'))}</div>`;
      return;
    }
    box.innerHTML = games.map((game) => `
      <div class="gaming-game-row">
        <div class="gaming-game-info">
          <b>${escapeHtml(game.name)}</b>
          <span>${escapeHtml(game.path)}</span>
          <small id="gaming-storage-${escapeHtml(game.path)}"></small>
        </div>
        <div class="gaming-game-actions">
          <button class="btn-outline btn-sm" data-game-launch="${escapeHtml(game.path)}">${escapeHtml(t('gaming_launch'))}</button>
          <button class="btn-outline btn-sm" data-game-storage="${escapeHtml(game.path)}">${escapeHtml(t('gaming_storage'))}</button>
          <button class="btn-outline btn-sm" data-game-remove="${escapeHtml(game.path)}">${escapeHtml(t('gaming_remove'))}</button>
        </div>
      </div>`).join('');
    box.querySelectorAll('[data-game-launch]').forEach((button) => {
      button.disabled = !supported;
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          const result = await window.api.launchGamingGame(button.dataset.gameLaunch);
          if (!result?.success) showToast(t('error_prefix', { msg: result?.error || t('gaming_launch_failed') }));
        } catch { showToast(t('gaming_launch_failed')); }
        finally { button.disabled = false; }
      });
    });
    box.querySelectorAll('[data-game-remove]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await window.api.removeGamingGame(button.dataset.gameRemove);
          await refreshGamingPanel();
        } catch { showToast(t('gaming_load_error')); }
      });
    });
    box.querySelectorAll('[data-game-storage]').forEach((button) => {
      button.disabled = !supported;
      button.addEventListener('click', async () => {
        button.disabled = true;
        const detail = box.querySelector(`#gaming-storage-${CSS.escape(button.dataset.gameStorage)}`);
        try {
          const result = await window.api.getGamingStorage(button.dataset.gameStorage);
          if (detail) {
            detail.textContent = result?.success
              ? t(result.lowSpace ? 'gaming_space_low' : 'gaming_space_ok', {
                drive: result.drive, free: formatBytes(result.freeBytes)
              })
              : t('gaming_space_unknown');
            detail.dataset.low = String(Boolean(result?.lowSpace));
          }
        } catch { if (detail) detail.textContent = t('gaming_space_unknown'); }
        finally { button.disabled = false; }
      });
    });
  }

  function renderGamingSessions(sessions) {
    const box = document.getElementById('gaming-sessions');
    if (!box) return;
    if (!sessions.length) {
      box.innerHTML = `<div class="loading-state">${escapeHtml(t('gaming_sessions_empty'))}</div>`;
      return;
    }
    box.innerHTML = sessions.slice(0, 15).map((session, index) => {
      const minutes = Math.max(0, Math.round(Number(session.durationMs) / 60000));
      const cpu = session.averageCpuPct == null ? t('gaming_metric_na') : `${session.averageCpuPct}%`;
      const ram = session.averageRamPct == null ? t('gaming_metric_na') : `${session.averageRamPct}%`;
      const temp = session.averageCpuTempC == null ? t('gaming_metric_na') : `${session.averageCpuTempC}°C`;
      const previous = sessions.slice(index + 1).find(item => item.gamePath === session.gamePath);
      const delta = (current, older) => {
        if (current == null || older == null) return t('gaming_metric_na');
        const difference = Number(current) - Number(older);
        return Number.isFinite(difference)
          ? `${difference > 0 ? '+' : ''}${Math.round(difference * 10) / 10}`
          : t('gaming_metric_na');
      };
      const comparison = previous
        ? `<small class="gaming-session-compare">${escapeHtml(t('gaming_session_compare', {
          cpuDiff: delta(session.averageCpuPct, previous.averageCpuPct),
          ramDiff: delta(session.averageRamPct, previous.averageRamPct),
          durationDiff: delta(minutes, Math.round(Number(previous.durationMs) / 60000))
        }))}</small>`
        : '';
      return `<div class="gaming-session-row"><b>${escapeHtml(session.gameName)}</b><span>${escapeHtml(t('gaming_session_row', {
        minutes, cpu, cpuPeak: session.peakCpuPct == null ? t('gaming_metric_na') : `${session.peakCpuPct}%`,
        ram, temp
      }))}</span>${comparison}<small>${escapeHtml(new Date(session.endedAt).toLocaleString(
        window.NovaI18n?.localeTag(window.NovaI18n.getLang())
      ))}</small></div>`;
    }).join('');
  }

  async function refreshGamingPanel() {
    if (gamingUiBusy) return;
    gamingUiBusy = true;
    try {
      const status = await window.api.getGamingStatus();
      if (!status?.success) throw new Error('gaming status unavailable');
      const statusEl = document.getElementById('gaming-status');
      const toggle = document.getElementById('btn-gaming-auto');
      if (statusEl) {
        statusEl.textContent = gamingStatusText(status);
        statusEl.classList.toggle('gaming-active', Boolean(status.active));
      }
      if (toggle) {
        toggle.disabled = !status.supported;
        toggle.textContent = status.autoModeEnabled ? t('common_disable') : t('common_enable');
      }
      const addButton = document.getElementById('btn-gaming-add');
      const networkButton = document.getElementById('btn-gaming-network');
      if (addButton) addButton.disabled = !status.supported;
      if (networkButton) networkButton.disabled = !status.supported;
      renderGamingLibrary(status.games || [], status.supported);
      renderGamingSessions(status.sessions || []);
      const metrics = document.getElementById('gaming-live-metrics');
      if (metrics) {
        if (status.active && status.metrics) {
          metrics.textContent = t('gaming_live_metrics', {
            cpu: status.metrics.cpuPct,
            ram: status.metrics.ramPct,
            temp: status.metrics.cpuTempC == null ? t('gaming_metric_na') : `${status.metrics.cpuTempC}°C`
          });
        } else {
          metrics.textContent = t('gaming_live_idle');
        }
      }
    } catch (error) {
      const statusEl = document.getElementById('gaming-status');
      if (statusEl) statusEl.textContent = t('gaming_load_error');
      console.error('[gaming] panel refresh failed:', error.message);
    } finally { gamingUiBusy = false; }
  }

  document.getElementById('btn-gaming-refresh')?.addEventListener('click', refreshGamingPanel);
  document.getElementById('btn-gaming-add')?.addEventListener('click', async () => {
    try {
      const result = await window.api.pickGamingGame();
      if (!result?.success) showToast(t('gaming_load_error'));
      else if (!result.canceled && result.duplicate) showToast(t('gaming_duplicate'));
      await refreshGamingPanel();
    } catch { showToast(t('gaming_load_error')); }
  });
  document.getElementById('btn-gaming-auto')?.addEventListener('click', async () => {
    const button = document.getElementById('btn-gaming-auto');
    if (button) button.disabled = true;
    try {
      const status = await window.api.getGamingStatus();
      await window.api.setGamingAutoMode(!status.autoModeEnabled);
      await refreshGamingPanel();
    } catch { showToast(t('gaming_load_error')); }
    finally { if (button) button.disabled = false; }
  });
  document.getElementById('btn-gaming-network')?.addEventListener('click', async () => {
    const button = document.getElementById('btn-gaming-network');
    const resultEl = document.getElementById('gaming-network-result');
    const host = document.getElementById('gaming-network-host')?.value || '';
    if (button) button.disabled = true;
    if (resultEl) resultEl.textContent = t('gaming_network_running');
    try {
      const result = await window.api.testGamingNetwork(host, 10);
      if (!result?.success) {
        if (resultEl) resultEl.textContent = t('gaming_network_failed');
      } else if (resultEl) {
        resultEl.textContent = t('gaming_network_result', {
          host: result.host, average: result.averageMs == null ? t('gaming_metric_na') : `${result.averageMs} ms`,
          jitter: result.jitterMs == null ? t('gaming_metric_na') : `${result.jitterMs} ms`,
          loss: result.lossPct, received: result.received, sent: result.sent
        });
      }
    } catch { if (resultEl) resultEl.textContent = t('gaming_network_failed'); }
    finally { if (button) button.disabled = false; }
  });

  // -------------------------------------------------------------
  // BLOATWARE
  // -------------------------------------------------------------
  let hasScannedBloatware = false;
  const bloatwareBox = document.getElementById('bloatware-results-box');
  const btnScanBloatware = document.getElementById('btn-scan-bloatware');

  async function scanBloatware() {
    if (!bloatwareBox) return;
    bloatwareBox.innerHTML = `<div class="loading-state">${escapeHtml(t('bloat_scanning'))}</div>`;
    showProgress(t('bloat_scanning'));
    try {
      const res = await window.api.scanBloatware();
      if (!res || !res.success) {
        bloatwareBox.innerHTML = `<div class="loading-state">${escapeHtml(t('error_prefix', { msg: res?.error || t('bloat_failed') }))}</div>`;
        return;
      }
      hasScannedBloatware = true;
      renderBloatware(res.apps || []);
      window.api.addReport({
        type: 'bloatware',
        title: t('hist_bloat_title'),
        detail: t('bloat_found', { count: (res.apps || []).length }),
        items: (res.apps || []).length
      }).catch(() => {});
    } catch {
      bloatwareBox.innerHTML = `<div class="loading-state">${escapeHtml(t('bloat_failed'))}</div>`;
    } finally {
      hideProgress();
    }
  }

  function renderBloatware(apps) {
    if (!bloatwareBox) return;
    if (!apps.length) {
      bloatwareBox.innerHTML = `<div class="loading-state">${escapeHtml(t('bloat_none'))}</div>`;
      return;
    }

    bloatwareBox.innerHTML = `
      <div class="tools-result-head">
        <span>${escapeHtml(t('bloat_found', { count: apps.length }))}</span>
        <button class="btn-outline btn-sm" id="btn-bloat-select-none">${escapeHtml(t('bloat_select_none'))}</button>
      </div>
      <div class="bloatware-list">
        ${apps.map((a) => `
          <label class="bloatware-row">
            <input type="checkbox" class="bloat-check" data-pkg="${escapeHtml(a.fullName || '')}" checked>
            <span class="bloatware-name">${escapeHtml(a.name || '')}</span>
            <span class="bloatware-publisher">${escapeHtml(a.publisher || t('bloat_unknown'))}</span>
          </label>
        `).join('')}
      </div>
      <div class="tools-bar-btns">
        <button class="btn-boost btn-sm" id="btn-remove-bloatware">${escapeHtml(t('bloat_remove'))}</button>
      </div>
    `;

    document.getElementById('btn-bloat-select-none')?.addEventListener('click', () => {
      document.querySelectorAll('.bloat-check').forEach((c) => { c.checked = false; });
    });

    document.getElementById('btn-remove-bloatware')?.addEventListener('click', async () => {
      const packages = Array.from(document.querySelectorAll('.bloat-check:checked')).map((c) => c.getAttribute('data-pkg'));
      if (!packages.length) {
        showToast(t('bloat_select'));
        return;
      }
      const ok = await window.api.showConfirm(t('bloat_confirm_title'), t('bloat_confirm_body', { count: packages.length }));
      if (!ok) return;

      showProgress(t('bloat_removing'));
      try {
        const res = await window.api.removeBloatware(packages);
        if (res && res.success) {
          renderBloatware(res.apps || []);
          showToast(t('bloat_done', { removed: res.removed || 0, failed: res.failed || 0 }));
          window.api.addReport({
            type: 'bloatware',
            title: t('hist_bloat_title'),
            detail: t('bloat_done_short', { count: res.removed || 0 }),
            items: res.removed || 0
          }).catch(() => {});
        } else {
          showToast(t('error_prefix', { msg: res?.error || t('bloat_failed') }));
        }
      } catch {
        showToast(t('bloat_failed'));
      } finally {
        hideProgress();
      }
    });
  }

  btnScanBloatware?.addEventListener('click', scanBloatware);

  // -------------------------------------------------------------
  // BOOT ANALYSIS
  // -------------------------------------------------------------
  let hasLoadedBoot = false;
  const bootBox = document.getElementById('boot-results-box');
  const btnBootAnalyse = document.getElementById('btn-boot-analyse');

  async function loadBootReport() {
    if (!bootBox) return;
    bootBox.innerHTML = `<div class="loading-state">${escapeHtml(t('boot_scanning'))}</div>`;
    showProgress(t('boot_scanning'));
    try {
      const res = await window.api.bootReport();
      if (!res || !res.success) {
        bootBox.innerHTML = `<div class="loading-state">${escapeHtml(t('error_prefix', { msg: res?.error || t('boot_failed') }))}</div>`;
        return;
      }
      hasLoadedBoot = true;
      renderBootReport(res);
    } catch {
      bootBox.innerHTML = `<div class="loading-state">${escapeHtml(t('boot_failed'))}</div>`;
    } finally {
      hideProgress();
    }
  }

  /**
   * Turns the raw measurement into localized cards.
   *
   * The service only returns numbers on purpose: wording, units and the
   * "could not measure" case are decided here, in the user's language.
   */
  function renderBootReport(res) {
    if (!bootBox) return;
    const score = Number(res.score) || 0;
    const tone = score >= 70 ? 'good' : score >= 40 ? 'mid' : 'bad';

    const factors = [];
    if (res.measured) {
      factors.push({
        tone: res.degradationMs > 4000 ? 'bad' : 'good',
        label: t('boot_f_duration'),
        value: (Math.round(res.bootTimeMs) / 1000).toFixed(1).replace('.', t('dec_sep')) + ' s'
      });
      factors.push({
        tone: 'mid',
        label: t('boot_f_mainpath'),
        value: (Math.round(res.mainPathMs) / 1000).toFixed(1).replace('.', t('dec_sep')) + ' s'
      });
      factors.push({
        tone: 'mid',
        label: t('boot_f_postboot'),
        value: (Math.round(res.postBootMs) / 1000).toFixed(1).replace('.', t('dec_sep')) + ' s'
      });
      factors.push({
        tone: res.degradationMs > 4000 ? 'bad' : 'good',
        label: t('boot_f_degradation'),
        value: (Math.round(res.degradationMs) / 1000).toFixed(1).replace('.', t('dec_sep')) + ' s'
      });
    }
    factors.push({
      tone: res.startupCount > 8 ? 'mid' : 'good',
      label: t('boot_f_startup'),
      value: t('boot_prog_count_short', { active: res.startupCount, total: res.totalPrograms })
    });

    const programs = (res.programs || []).map((p) => `
      <tr class="${p.enabled ? '' : 'boot-prog-off'}">
        <td>${escapeHtml(p.name || '-')}</td>
        <td class="boot-prog-loc">${escapeHtml(p.location || p.scope || '-')}</td>
        <td class="boot-prog-impact">${escapeHtml(p.enabled ? t('boot_prog_active') : t('boot_prog_disabled'))}</td>
      </tr>
    `).join('');

    bootBox.innerHTML = `
      <div class="boot-hero boot-hero-${tone}">
        <div class="boot-score"><span>${score}</span><small>/100</small></div>
        <div class="boot-hero-text">
          <div class="boot-hero-title">${escapeHtml(t('boot_score'))}</div>
          <div class="boot-hero-sub">${escapeHtml(
            res.measured ? t('boot_measured_hint') : t('boot_estimated_hint')
          )}</div>
        </div>
      </div>
      ${res.measured ? '' : `<p class="boot-warning">${escapeHtml(t('boot_no_log'))}</p>`}
      <ul class="boot-factors">
        ${factors.map((f) => `
          <li class="boot-factor boot-factor-${f.tone}">
            <span class="boot-factor-label">${escapeHtml(f.label)}</span>
            <span class="boot-factor-value">${escapeHtml(f.value)}</span>
          </li>
        `).join('')}
      </ul>
      ${programs ? `
        <div class="boot-programs">
          <div class="boot-programs-title">${escapeHtml(t('boot_programs', { count: res.programs.length }))}</div>
          <table class="tools-table">
            <thead><tr>
              <th>${escapeHtml(t('boot_prog_name'))}</th>
              <th>${escapeHtml(t('boot_prog_location'))}</th>
              <th>${escapeHtml(t('boot_prog_state'))}</th>
            </tr></thead>
            <tbody>${programs}</tbody>
          </table>
        </div>` : ''}
    `;

    window.api.addReport({
      type: 'boot',
      title: t('hist_boot_title'),
      detail: t('boot_score_short', { score }),
      score
    }).catch(() => {});
  }

  btnBootAnalyse?.addEventListener('click', loadBootReport);

  // -------------------------------------------------------------
  // MAINTENANCE DISQUE (TRIM / DEFRAG)
  // -------------------------------------------------------------
  let hasAnalyzedDisks = false;
  const diskResultsBox = document.getElementById('disk-maintenance-results');
  const btnAnalyzeDisks = document.getElementById('btn-analyze-disks');

  function diskMediaLabel(media) {
    if (media === 'ssd') return t('disk_maint_ssd');
    if (media === 'hdd') return t('disk_maint_hdd');
    return t('disk_maint_unknown');
  }

  function renderDiskMaintenance(res) {
    if (!diskResultsBox) return;
    if (!res || !res.success) {
      diskResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('error_prefix', { msg: res?.error || t('disk_maint_failed') }))}</div>`;
      return;
    }
    if (!res.volumes.length) {
      diskResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('disk_maint_no_disks'))}</div>`;
      return;
    }

    const trimText = res.trim && res.trim.known
      ? (res.trim.enabled ? t('disk_maint_trim_on') : t('disk_maint_trim_off'))
      : t('disk_maint_trim_unknown');

    const rows = res.volumes.map((volume) => {
      const tone = volume.freePct < 5 ? 'bad' : volume.freePct < 10 ? 'warn' : 'ok';
      return `
        <tr>
          <td><b>${escapeHtml(volume.letter)}</b> ${escapeHtml(volume.label || '')}</td>
          <td><span class="disk-media" data-media="${escapeHtml(volume.media)}">${escapeHtml(diskMediaLabel(volume.media))}</span>
              <br><small>${escapeHtml(volume.busType || volume.fileSystem || '')}</small></td>
          <td>${escapeHtml(formatBytes(volume.size))}</td>
          <td>${escapeHtml(formatBytes(volume.free))} (${volume.freePct}%)</td>
          <td>
            <div class="disk-bar"><div class="disk-bar-fill" data-tone="${tone}" style="width:${Math.min(100, volume.usedPct)}%"></div></div>
          </td>
          <td><button type="button" class="btn-outline btn-sm" data-disk-optimize="${escapeHtml(volume.letter)}">${escapeHtml(t('disk_maint_optimize'))}</button></td>
        </tr>
      `;
    }).join('');

    diskResultsBox.innerHTML = `
      <div class="setting-row">
        <span>${escapeHtml(t('disk_maint_trim'))}</span>
        <span class="setting-value">${escapeHtml(trimText)}</span>
      </div>
      <div class="disk-table-wrap">
        <table class="tool-table">
          <thead><tr>
            <th>${escapeHtml(t('disk_maint_volume'))}</th>
            <th>${escapeHtml(t('disk_maint_type'))}</th>
            <th>${escapeHtml(t('disk_maint_size'))}</th>
            <th>${escapeHtml(t('disk_maint_free'))}</th>
            <th>${escapeHtml(t('disk_maint_used'))}</th>
            <th></th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p class="tool-status-line">${escapeHtml(t('disk_maint_note'))}</p>
      ${res.elevated ? '' : `<p class="tool-status-line">${escapeHtml(t('disk_maint_admin_note'))}</p>`}
    `;
  }

  async function analyzeDiskMaintenance() {
    if (!diskResultsBox) return;
    if (btnAnalyzeDisks) btnAnalyzeDisks.disabled = true;
    diskResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('disk_maint_analyzing'))}</div>`;
    showProgress(t('disk_maint_analyzing'));
    try {
      const res = await window.api.analyzeDisks();
      hasAnalyzedDisks = Boolean(res && res.success);
      renderDiskMaintenance(res);
    } catch {
      renderDiskMaintenance({ success: false });
    } finally {
      hideProgress();
      if (btnAnalyzeDisks) btnAnalyzeDisks.disabled = false;
    }
  }

  btnAnalyzeDisks?.addEventListener('click', analyzeDiskMaintenance);

  diskResultsBox?.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-disk-optimize]');
    if (!btn) return;
    const drive = btn.getAttribute('data-disk-optimize');
    btn.disabled = true;
    showProgress(t('disk_maint_optimizing', { drive }));
    try {
      const res = await window.api.optimizeDisk(drive);
      if (res && res.success) {
        showToast(t('disk_maint_optimize_done', { drive }));
        window.api.addReport({
          type: 'action',
          title: t('disk_maint_title'),
          detail: t('disk_maint_optimize_done', { drive })
        }).catch(() => {});
      } else if (res && res.needsAdmin) {
        showToast(t('disk_maint_needs_admin'));
      } else if (!res || !res.cancelled) {
        showToast(t('disk_maint_optimize_failed', { drive }));
      }
    } catch {
      showToast(t('disk_maint_optimize_failed', { drive }));
    } finally {
      hideProgress();
      await analyzeDiskMaintenance();
    }
  });

  // -------------------------------------------------------------
  // BILAN COMPLET DU PC
  // -------------------------------------------------------------
  let hasRunHealthCheck = false;
  const healthResultsBox = document.getElementById('health-check-results');
  const btnRunHealthCheck = document.getElementById('btn-run-health-check');

  function healthStatusText(status) {
    if (status === 'ok') return t('health_check_ok');
    if (status === 'warn') return t('health_check_warn');
    if (status === 'bad') return t('health_check_bad');
    return t('health_check_unknown');
  }

  function healthCheckDetails(check) {
    switch (check.id) {
      case 'junk':
        return check.bytes > 0
          ? t('health_check_junk_value', { size: formatBytes(check.bytes) })
          : t('health_check_junk_ok');
      case 'browsers':
        return check.bytes > 0
          ? t('health_check_browsers_value', { size: formatBytes(check.bytes) })
          : t('health_check_browsers_ok');
      case 'disk':
        return !check.drive
          ? t('health_check_unknown')
          : t('health_check_disk_value', {
            free: formatBytes(check.freeBytes),
            drive: check.drive,
            pct: check.freePct
          });
      case 'security':
        return check.issueCount > 0
          ? t('health_check_security_value', { count: check.issueCount })
          : t('health_check_security_ok');
      case 'reliability':
        return check.issueCount > 0
          ? t('health_check_reliability_value', { count: check.issueCount })
          : t('health_check_reliability_ok');
      case 'startup':
        return Number.isFinite(check.count)
          ? t('health_check_startup_value', { count: check.count })
          : t('health_check_unknown');
      default:
        return '';
    }
  }

  const HEALTH_TARGETS = {
    junk: { id: 'junk', target: 'junk', key: 'health_check_junk' },
    browsers: { id: 'browsers', target: 'browsers', key: 'health_check_browsers' },
    disk: { id: 'disk', target: 'disk', key: 'health_check_disk' },
    security: { id: 'security', target: 'security', key: 'health_check_security' },
    reliability: { id: 'reliability', target: 'reliability', key: 'health_check_reliability' },
    startup: { id: 'startup', target: 'startup', key: 'health_check_startup' }
  };

  function renderHealthCheck(res) {
    if (!healthResultsBox) return;
    if (!res || !res.success) {
      healthResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('error_prefix', { msg: res?.error || t('health_check_failed') }))}</div>`;
      return;
    }

    const score = Number(res.score) || 0;
    const tone = score >= 80 ? 'good' : score >= 50 ? 'warn' : 'bad';
    const counts = { ok: 0, warn: 0, bad: 0, unknown: 0 };
    for (const check of res.checks || []) {
      if (counts[check.status] !== undefined) counts[check.status]++;
    }

    const rows = (res.checks || []).map((check) => {
      const meta = HEALTH_TARGETS[check.id] || { target: '', key: '' };
      return `
        <div class="health-check-row">
          <span class="health-dot" data-status="${escapeHtml(check.status)}"></span>
          <span class="health-check-title">${escapeHtml(t(meta.key))}</span>
          <span class="health-check-detail">${escapeHtml(healthCheckDetails(check))} · ${escapeHtml(healthStatusText(check.status))}</span>
          <button type="button" class="btn-outline btn-sm health-check-btn" data-health-target="${escapeHtml(meta.target)}">${escapeHtml(t('health_check_open'))}</button>
        </div>
      `;
    }).join('');

    healthResultsBox.innerHTML = `
      <div class="health-summary-card">
        <div>
          <span class="health-score-label">${escapeHtml(t('health_check_score'))}</span>
          <span class="health-score-value" data-tone="${tone === 'good' ? '' : tone}">${score}<small>/100</small></span>
        </div>
        <div class="health-check-detail">
          ${escapeHtml(t('health_check_summary', { ok: counts.ok, warn: counts.warn, bad: counts.bad }))}
          ${res.partial ? `<br>${escapeHtml(t('health_check_partial'))}` : ''}
          <br>${escapeHtml(t('health_check_last', { date: formatLocalDate(res.generatedAt) }))}
        </div>
      </div>
      <div class="health-list">${rows}</div>
    `;

    window.api.addReport({
      type: 'action',
      title: t('hist_health_title'),
      detail: t('health_check_score_short', { score }),
      score
    }).catch(() => {});
  }

  async function runHealthCheckNow() {
    if (!healthResultsBox) return;
    if (btnRunHealthCheck) btnRunHealthCheck.disabled = true;
    healthResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('health_check_running'))}</div>`;
    showProgress(t('health_check_running'));
    try {
      const res = await window.api.runHealthCheck();
      hasRunHealthCheck = Boolean(res && res.success);
      renderHealthCheck(res);
    } catch {
      renderHealthCheck({ success: false });
    } finally {
      hideProgress();
      if (btnRunHealthCheck) btnRunHealthCheck.disabled = false;
    }
  }

  btnRunHealthCheck?.addEventListener('click', runHealthCheckNow);

  healthResultsBox?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-health-target]');
    if (!btn) return;
    const target = btn.getAttribute('data-health-target');
    if (target === 'junk') {
      gotoTab('tab-clean');
      setTimeout(() => runJunkScan(), 250);
    } else if (target === 'browsers') {
      gotoTab('tab-settings');
      setTimeout(() => document.getElementById('browser-privacy-results')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 220);
    } else if (target === 'disk') {
      gotoTab('tab-tools', 'tool-maintenance');
    } else if (target === 'startup') {
      gotoTab('tab-tools', 'tool-startup');
    } else {
      gotoTab('tab-home');
      setTimeout(() => document.getElementById('reco-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 220);
    }
  });

  document.getElementById('btn-home-health-check')?.addEventListener('click', () => {
    gotoTab('tab-tools', 'tool-health');
    setTimeout(() => {
      if (!hasRunHealthCheck) runHealthCheckNow();
    }, 260);
  });

  // A. NETTOYEUR DU REGISTRE
  const btnScanRegistry = document.getElementById('btn-scan-registry');
  const btnCleanRegistry = document.getElementById('btn-clean-registry');
  const registryBox = document.getElementById('registry-results-box');

  btnScanRegistry?.addEventListener('click', async () => {
    btnScanRegistry.disabled = true;
    registryBox.innerHTML = `<div class="loading-state">${escapeHtml(t('reg_scanning'))}</div>`;
    showProgress(t('reg_scanning'));

    try {
      const res = await window.api.scanRegistry();
      if (res && res.success) {
        if (res.totalCount === 0) {
          registryBox.innerHTML = `<div class="loading-state">${escapeHtml(t('reg_none'))}</div>`;
          btnCleanRegistry.disabled = true;
        } else {
          btnCleanRegistry.disabled = false;
          btnCleanRegistry.textContent = t('reg_repair_btn', { count: res.totalCount });
          registryBox.innerHTML = `
            <table class="tool-table">
              <thead>
                <tr>
                  <th style="width:30px;"><input type="checkbox" id="reg-check-all" checked></th>
                  <th>${escapeHtml(t('th_category'))}</th>
                  <th>${escapeHtml(t('th_entry_value'))}</th>
                  <th>${escapeHtml(t('th_problem_detected'))}</th>
                </tr>
              </thead>
              <tbody>
                ${res.issues.map(i => `
                  <tr>
                    <td><input type="checkbox" class="reg-check" data-id="${i.id}" checked></td>
                    <td><span class="status-badge badge-warn">${escapeHtml(i.category)}</span></td>
                    <td><b>${escapeHtml(i.valueName)}</b><br><small style="color:var(--text-dim);">${escapeHtml(i.key)}</small></td>
                    <td>${escapeHtml(i.reason)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `;

          document.getElementById('reg-check-all')?.addEventListener('change', (e) => {
            document.querySelectorAll('.reg-check').forEach(c => c.checked = e.target.checked);
          });
        }
      } else {
        registryBox.innerHTML = `<div class="loading-state">${escapeHtml(t('error_prefix', { msg: res?.error || t('reg_scan_failed') }))}</div>`;
      }
    } catch {
      registryBox.innerHTML = `<div class="loading-state">${escapeHtml(t('reg_scan_error'))}</div>`;
    } finally {
      hideProgress();
      btnScanRegistry.disabled = false;
    }
  });

  btnCleanRegistry?.addEventListener('click', async () => {
    const checked = Array.from(document.querySelectorAll('.reg-check:checked')).map(c => c.getAttribute('data-id'));
    if (checked.length === 0) {
      showToast(t('reg_select'));
      return;
    }

    btnCleanRegistry.disabled = true;
    showProgress(t('reg_repair_progress'));
    try {
      const res = await window.api.cleanRegistry(checked);
      if (res && res.cancelled) {
        showToast(t('op_cancelled'));
        btnCleanRegistry.disabled = false;
      } else if (res && res.success) {
        showToast(res.message);
        registryBox.innerHTML = `<div class="loading-state">${escapeHtml(t('reg_fixed', { count: res.cleanedCount }))}</div>`;
      } else {
        showToast(res?.error || t('reg_repair_error'));
        btnCleanRegistry.disabled = false;
      }
    } catch {
      showToast(t('reg_fix_error'));
      btnCleanRegistry.disabled = false;
    } finally {
      hideProgress();
    }
  });

  // B. PROGRAMMES AU DEMARRAGE
  const btnRefreshStartup = document.getElementById('btn-refresh-startup');
  const startupBox = document.getElementById('startup-results-box');

  async function loadStartupList() {
    startupBox.innerHTML = `<div class="loading-state">${escapeHtml(t('startup_loading'))}</div>`;
    try {
      const res = await window.api.listStartup();
      if (res && res.success) {
        hasLoadedStartup = true;
        if (res.items.length === 0) {
          startupBox.innerHTML = `<div class="loading-state">${escapeHtml(t('startup_none'))}</div>`;
        } else {
          startupBox.innerHTML = `
            <table class="tool-table">
              <thead>
                <tr>
                  <th>${escapeHtml(t('th_startup_name'))}</th>
                  <th>${escapeHtml(t('th_scope'))}</th>
                  <th>${escapeHtml(t('th_location'))}</th>
                  <th>${escapeHtml(t('th_command_file'))}</th>
                  <th>${escapeHtml(t('th_action'))}</th>
                </tr>
              </thead>
              <tbody>
                ${res.items.map(item => `
                  <tr>
                    <td><b>${escapeHtml(item.Name)}</b></td>
                    <td><span class="status-badge badge-ok">${escapeHtml(item.Scope)}</span></td>
                    <td><small style="color:var(--text-dim);">${escapeHtml(item.Location)}</small></td>
                    <td><small style="color:var(--text-dim);">${escapeHtml(item.Command)}</small></td>
                    <td>
                      <button class="btn-outline btn-sm btn-delete-startup" data-item='${escapeHtml(JSON.stringify(item))}'>${escapeHtml(t('btn_delete'))}</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `;

          document.querySelectorAll('.btn-delete-startup').forEach(btn => {
            btn.addEventListener('click', async () => {
              try {
                const itemData = JSON.parse(btn.getAttribute('data-item'));
                btn.disabled = true;
                const delRes = await window.api.removeStartup(itemData);
                if (delRes && delRes.success) {
                  showToast(delRes.message);
                  await loadStartupList();
                } else {
                  showToast(delRes?.error || t('startup_cannot_remove'));
                }
              } catch {
                showToast(t('startup_remove_error'));
              }
            });
          });
        }
      }
    } catch {
      startupBox.innerHTML = `<div class="loading-state">${escapeHtml(t('startup_load_error'))}</div>`;
    }
  }

  btnRefreshStartup?.addEventListener('click', loadStartupList);

  // C. DESINSTALLATEUR D'APPLICATIONS
  const btnRefreshApps = document.getElementById('btn-refresh-apps');
  const searchApps = document.getElementById('uninstaller-search');
  const appsBox = document.getElementById('uninstaller-results-box');
  let installedAppsCache = [];

  function renderAppsTable(apps) {
    if (apps.length === 0) {
      appsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('apps_none'))}</div>`;
      return;
    }

    appsBox.innerHTML = `
      <table class="tool-table">
        <thead>
          <tr>
            <th>${escapeHtml(t('th_application'))}</th>
            <th>${escapeHtml(t('th_publisher'))}</th>
            <th>${escapeHtml(t('th_version'))}</th>
            <th>${escapeHtml(t('th_size'))}</th>
            <th>${escapeHtml(t('th_actions'))}</th>
          </tr>
        </thead>
        <tbody>
          ${apps.map(app => `
            <tr>
              <td><b>${escapeHtml(app.Name)}</b></td>
              <td>${escapeHtml(app.Publisher || t('publisher_unknown'))}</td>
              <td>${escapeHtml(app.Version || 'N/A')}</td>
              <td>${escapeHtml(app.formattedSize)}</td>
              <td style="white-space:nowrap;">
                <button class="btn-boost btn-sm btn-uninstall-app" data-uninst="${escapeHtml(app.UninstallString)}" ${!app.UninstallString ? 'disabled' : ''}>${escapeHtml(t('apps_uninstall_btn'))}</button>
                <button class="btn-outline btn-sm btn-leftovers-app" data-name="${escapeHtml(app.Name)}">${escapeHtml(t('apps_leftovers_btn'))}</button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;

    document.querySelectorAll('.btn-uninstall-app').forEach(btn => {
      btn.addEventListener('click', () => runUninstall({ UninstallString: btn.getAttribute('data-uninst') }));
    });

    document.querySelectorAll('.btn-leftovers-app').forEach(btn => {
      btn.addEventListener('click', async () => {
        const name = btn.getAttribute('data-name');
        btn.disabled = true;
        showProgress(t('apps_leftover_search', { name }));
        try {
          const res = await window.api.findAppLeftovers(name);
          if (!res || !res.success) {
            showToast(t('lc_leftovers_failed', { name }));
          } else if (!res.leftovers || res.leftovers.length === 0) {
            showToast(t('apps_leftover_none', { name }));
          } else {
            const app = installedAppsCache.find((item) => item.Name === name) || { Name: name };
            renderLeftoversDialog(app, res.leftovers);
          }
        } catch {
          showToast(t('lc_leftovers_failed', { name }));
        } finally {
          hideProgress();
          btn.disabled = false;
        }
      });
    });
  }

  async function loadAppsList() {
    appsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('apps_scanning'))}</div>`;
    try {
      const res = await window.api.listApps();
      if (res && res.success) {
        hasLoadedApps = true;
        installedAppsCache = res.apps;
        renderAppsTable(installedAppsCache);
      }
    } catch {
      appsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('apps_error'))}</div>`;
    }
  }

  btnRefreshApps?.addEventListener('click', loadAppsList);

  searchApps?.addEventListener('input', (e) => {
    const q = (e.target.value || '').toLowerCase();
    const filtered = installedAppsCache.filter(a => a.Name.toLowerCase().includes(q) || (a.Publisher && a.Publisher.toLowerCase().includes(q)));
    renderAppsTable(filtered);
  });

  // D. RECHERCHE DE DOUBLONS
  const btnScanDupes = document.getElementById('btn-scan-duplicates');
  const btnDeleteDupes = document.getElementById('btn-delete-duplicates');
  const dupesBox = document.getElementById('duplicates-results-box');
  const duplicateScope = document.getElementById('duplicate-scope');
  const duplicateScanSummary = document.getElementById('duplicate-scan-summary');
  const btnChooseDuplicateFolders = document.getElementById('btn-choose-duplicate-folders');
  const btnResetDuplicateFolders = document.getElementById('btn-reset-duplicate-folders');

  function updateDuplicateScope() {
    if (!duplicateScope) return;
    duplicateScope.textContent = duplicateDirs.length
      ? t('dupes_scope_selected', { count: duplicateDirs.length })
      : t('dupes_scope_default');
    if (duplicateScanSummary) {
      if (duplicateScanStats) {
        duplicateScanSummary.textContent = t('dupes_scan_summary', duplicateScanStats);
        duplicateScanSummary.hidden = false;
      } else {
        duplicateScanSummary.hidden = true;
      }
    }
  }

  btnChooseDuplicateFolders?.addEventListener('click', async () => {
    try {
      const result = await window.api.chooseDuplicateFolders();
      if (!result?.success || result.canceled) return;
      duplicateScanStats = null;
      const pathKeys = new Set(duplicateDirs.map(value => value.toLowerCase()));
      for (const folder of result.folders || []) {
        const key = folder.toLowerCase();
        if (!pathKeys.has(key)) {
          duplicateDirs.push(folder);
          pathKeys.add(key);
        }
      }
      updateDuplicateScope();
    } catch {
      showToast(t('dupes_error'));
    }
  });

  btnResetDuplicateFolders?.addEventListener('click', () => {
    duplicateDirs = [];
    duplicateScanStats = null;
    updateDuplicateScope();
  });

  btnScanDupes?.addEventListener('click', async () => {
    btnScanDupes.disabled = true;
    duplicateScanStats = null;
    updateDuplicateScope();
    dupesBox.innerHTML = `<div class="loading-state">${escapeHtml(t('dupes_scanning'))}</div>`;
    showProgress(t('dupes_progress'), t('dupes_progress_hint'));

    try {
      const res = await window.api.scanDuplicates(duplicateDirs);
      if (res && res.success) {
        duplicateScanStats = {
          folders: res.scannedFolders || 0,
          files: res.scannedFiles || 0,
          errors: res.scanErrors || 0
        };
        updateDuplicateScope();
        if (res.totalGroups === 0) {
          dupesBox.innerHTML = `<div class="loading-state">${escapeHtml(t('dupes_none'))}</div>`;
          btnDeleteDupes.disabled = true;
        } else {
          btnDeleteDupes.disabled = false;
          btnDeleteDupes.textContent = t('dupes_delete_btn', { size: res.totalWastedFormatted });

          dupesBox.innerHTML = res.groups.map(group => `
            <div class="dupe-group-card">
              <div class="dupe-group-header">
                <span>${escapeHtml(t('dupes_group_header', { count: group.count, size: group.formattedSize }))}</span>
                <span style="color:var(--text-dim);">${escapeHtml(t('dupes_wasted', { size: group.wastedFormatted }))}</span>
              </div>
              <div class="dupe-group-items">
                ${group.files.map((file, idx) => `
                  <div class="dupe-item-row">
                    <div class="dupe-item-left">
                      <input type="checkbox" class="dupe-check" data-path="${escapeHtml(file.path)}" ${idx > 0 ? 'checked' : ''}>
                      <div>
                        <b>${escapeHtml(file.name)}</b>
                        <div class="dupe-path" title="${escapeHtml(file.path)}">${escapeHtml(file.path)}</div>
                      </div>
                    </div>
                    <button class="btn-outline btn-sm btn-open-folder" data-path="${escapeHtml(file.path)}">${escapeHtml(t('btn_open'))}</button>
                  </div>
                `).join('')}
              </div>
            </div>
          `).join('');

          document.querySelectorAll('.btn-open-folder').forEach(b => {
            b.addEventListener('click', () => {
              const p = b.getAttribute('data-path');
              if (p) window.api.openPath(p);
            });
          });
        }
      } else {
        const errorKey = res?.error === 'dupes_scan_unavailable' ? 'dupes_scan_unavailable' : 'dupes_error';
        dupesBox.textContent = t(errorKey);
        btnDeleteDupes.disabled = true;
      }
    } catch {
      dupesBox.innerHTML = `<div class="loading-state">${escapeHtml(t('dupes_error'))}</div>`;
      btnDeleteDupes.disabled = true;
    } finally {
      hideProgress();
      btnScanDupes.disabled = false;
    }
  });

  btnDeleteDupes?.addEventListener('click', async () => {
    const checked = Array.from(document.querySelectorAll('.dupe-check:checked')).map(c => c.getAttribute('data-path'));
    if (checked.length === 0) {
      showToast(t('dupes_select'));
      return;
    }

    btnDeleteDupes.disabled = true;
    showProgress(t('dupes_delete_progress'));
    try {
      const res = await window.api.deleteDuplicates(checked);
      if (res && res.success) {
        showToast(t('dupes_delete_result', { deleted: res.deletedCount, kept: res.skippedCount }));
        btnScanDupes.click();
      } else if (res && !res.cancelled) {
        showToast(t('dupes_delete_error'));
      }
    } catch {
      showToast(t('dupes_delete_error'));
    } finally {
      hideProgress();
      btnDeleteDupes.disabled = false;
    }
  });

  // E. EFFACEUR DE DISQUE (DRIVE WIPER - PREMIUM)
  const btnStartWipe = document.getElementById('btn-start-wipe');
  const wipeDriveChoice = document.getElementById('wiper-drive-choice');
  const wiperLog = document.getElementById('wiper-status-log');

  btnStartWipe?.addEventListener('click', async () => {
    const drive = wipeDriveChoice.value;
    btnStartWipe.disabled = true;
    wiperLog.textContent = t('wipe_log', { drive });
    showProgress(t('wipe_progress', { drive }), t('wipe_progress_hint'));

    try {
      const res = await window.api.wipeFreeSpace(drive);
      if (res && res.success) {
        wiperLog.textContent = res.message;
        showToast(res.message);
      } else {
        wiperLog.textContent = res?.error || t('wipe_error');
        showToast(res?.error || t('wipe_error'));
      }
    } catch {
      wiperLog.textContent = t('wipe_op_error');
    } finally {
      hideProgress();
      btnStartWipe.disabled = false;
    }
  });

  // F. MISES A JOUR LOGICIELS (SOFTWARE UPDATER - PREMIUM)
  const btnScanUpdates = document.getElementById('btn-scan-updates');
  const updaterBox = document.getElementById('updater-results-box');

  btnScanUpdates?.addEventListener('click', async () => {
    btnScanUpdates.disabled = true;
    updaterBox.innerHTML = `<div class="loading-state">${escapeHtml(t('upd_scanning'))}</div>`;
    showProgress(t('upd_scanning'));

    try {
      const res = await window.api.scanSoftwareUpdates();
      if (res && res.success) {
        if (res.updates.length === 0) {
          updaterBox.innerHTML = `<div class="loading-state">${escapeHtml(t('upd_none'))}</div>`;
        } else {
          updaterBox.innerHTML = `
            <table class="tool-table">
              <thead>
                <tr>
                  <th>${escapeHtml(t('th_application'))}</th>
                  <th>${escapeHtml(t('th_version_detected'))}</th>
                  <th>${escapeHtml(t('th_version_recommended'))}</th>
                  <th>${escapeHtml(t('th_status'))}</th>
                  <th>${escapeHtml(t('th_actions'))}</th>
                </tr>
              </thead>
              <tbody>
                ${res.updates.map(u => `
                  <tr>
                    <td><b>${escapeHtml(u.name)}</b></td>
                    <td>${escapeHtml(u.currentVersion)}</td>
                    <td>${escapeHtml(u.recommendedVersion)}</td>
                    <td>
                      <span class="status-badge ${u.isUpToDate ? 'badge-ok' : 'badge-warn'}">
                        ${u.isUpToDate ? escapeHtml(t('upd_uptodate')) : escapeHtml(t('upd_available_short'))}
                      </span>
                    </td>
                    <td>${u.isUpToDate ? '—' : `<button class="btn-outline btn-sm btn-update-app" data-package-id="${escapeHtml(u.packageId)}">${escapeHtml(t('upd_install_now'))}</button>`}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `;

          updaterBox.querySelectorAll('.btn-update-app').forEach((button) => {
            button.addEventListener('click', async () => {
              const update = res.updates.find((item) => item.packageId === button.getAttribute('data-package-id'));
              if (!update) return;
              const confirmed = await window.api.showConfirm(
                t('tool_upd_title'),
                `${t('upd_available_short')}: ${update.name}`,
                t('upd_installing'),
                false
              );
              if (!confirmed) return;

              button.disabled = true;
              showProgress(t('upd_installing'), update.name);
              try {
                const install = await window.api.updateSoftwarePackage(update.packageId);
                if (install && install.success) {
                  showToast(t('upd_uptodate'));
                  setTimeout(() => btnScanUpdates.click(), 0);
                } else {
                  const message = install?.wingetUnavailable
                    ? t('upd_winget_unavailable')
                    : install?.error || t('upd_error');
                  showToast(message);
                }
              } catch {
                showToast(t('upd_error'));
              } finally {
                hideProgress();
                button.disabled = false;
              }
            });
          });
        }
      } else {
        const error = res?.wingetUnavailable ? t('upd_winget_unavailable') : (res?.error || t('upd_error'));
        updaterBox.innerHTML = `<div class="loading-state">${escapeHtml(error)}</div>`;
      }
    } catch {
      updaterBox.innerHTML = `<div class="loading-state">${escapeHtml(t('upd_error'))}</div>`;
    } finally {
      hideProgress();
      btnScanUpdates.disabled = false;
    }
  });

  // G. PILOTES & PERIPHERIQUES (LECTURE SEULE + OUTILS OFFICIELS)
  const updaterModeButtons = document.querySelectorAll('[data-updater-mode]');
  const updaterAppsPanel = document.getElementById('updater-panel-apps');
  const updaterDriversPanel = document.getElementById('updater-panel-drivers');
  const btnScanDrivers = document.getElementById('btn-scan-drivers');
  const btnDriverRestore = document.getElementById('btn-driver-restore');
  const btnOpenWindowsUpdate = document.getElementById('btn-open-windows-update');
  const btnOpenDeviceManager = document.getElementById('btn-open-device-manager');
  const driverSummary = document.getElementById('driver-summary');
  const driverAdminNote = document.getElementById('driver-admin-note');
  const driverFilter = document.getElementById('driver-filter');
  const driverCount = document.getElementById('driver-count');
  const driverResultsBox = document.getElementById('driver-results-box');

  let activeUpdaterMode = 'apps';
  let driverScanState = null;
  let driverScanning = false;

  function setUpdaterMode(mode) {
    activeUpdaterMode = mode === 'drivers' ? 'drivers' : 'apps';

    updaterModeButtons.forEach((button) => {
      const isActive = button.getAttribute('data-updater-mode') === activeUpdaterMode;
      button.classList.toggle('active', isActive);
      button.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });

    if (updaterAppsPanel) {
      updaterAppsPanel.hidden = activeUpdaterMode !== 'apps';
      updaterAppsPanel.classList.toggle('active', activeUpdaterMode === 'apps');
    }
    if (updaterDriversPanel) {
      updaterDriversPanel.hidden = activeUpdaterMode !== 'drivers';
      updaterDriversPanel.classList.toggle('active', activeUpdaterMode === 'drivers');
    }

    // The inventory takes a few seconds: scan on first use, not at startup.
    if (activeUpdaterMode === 'drivers' && !driverScanState && !driverScanning) {
      scanDrivers();
    }
  }

  function driverStatusBadge(driver) {
    const config = {
      problem: { css: 'badge-danger', key: 'drv_status_problem', hint: 'drv_problem_hint' },
      unsigned: { css: 'badge-warn', key: 'drv_status_unsigned', hint: 'drv_unsigned_hint' },
      old: { css: 'badge-warn', key: 'drv_status_old', hint: 'drv_old_hint' },
      ok: { css: 'badge-ok', key: 'drv_status_ok', hint: '' }
    }[driver.status] || { css: 'badge-ok', key: 'drv_status_ok', hint: '' };

    const title = config.hint ? ` title="${escapeHtml(t(config.hint))}"` : '';
    const code = driver.status === 'problem' && driver.errorCode
      ? `<span class="driver-code">${escapeHtml(t('drv_problem_code', { code: driver.errorCode }))}</span>`
      : '';
    return `<span class="status-badge ${config.css}"${title}>${escapeHtml(t(config.key))}</span>${code}`;
  }

  function renderDriverSummary(result) {
    if (!driverSummary) return;
    const summary = result && result.summary;
    if (!summary) {
      driverSummary.hidden = true;
      return;
    }

    const cards = [
      { label: 'drv_total', value: summary.total, tone: '' },
      { label: 'drv_up_to_date', value: summary.ok, tone: 'ok' },
      {
        label: 'drv_attention',
        value: summary.attention,
        tone: summary.attention ? 'warn' : 'ok',
        hint: 'drv_attention_hint'
      },
      { label: 'drv_problems', value: summary.problems, tone: summary.problems ? 'danger' : 'ok' }
    ];
    driverSummary.innerHTML = cards.map((card) => `
      <div class="driver-summary-card${card.tone ? ' tone-' + card.tone : ''}"${card.hint ? ` title="${escapeHtml(t(card.hint))}"` : ''}>
        <span>${escapeHtml(t(card.label))}</span>
        <b>${Number(card.value) || 0}</b>
      </div>
    `).join('');
    driverSummary.hidden = false;

    if (driverAdminNote) {
      driverAdminNote.textContent = t('drv_admin_note');
      // A successful scan includes the elevation state; show the note only
      // when Windows confirms the window cannot create a restore point now.
      driverAdminNote.hidden = Boolean(result.elevated);
    }
  }

  function renderDriverResults() {
    if (!driverResultsBox || !driverScanState || !driverScanState.success) return;
    const all = Array.isArray(driverScanState.drivers) ? driverScanState.drivers : [];
    const query = driverFilter ? driverFilter.value.trim().toLowerCase() : '';
    const unknown = t('drv_unknown');
    const unknownDevice = t('drv_unknown_device');
    const matches = !query ? all : all.filter((driver) => {
      // Filter the labels the table actually shows, including the fallbacks for
      // nameless devices and empty columns.
      return [
        driver.name || unknownDevice,
        driver.deviceClass || unknown,
        driver.manufacturer || unknown,
        driver.version || unknown,
        driver.deviceId
      ].some((value) => String(value || '').toLowerCase().includes(query));
    });

    if (driverCount) {
      driverCount.textContent = all.length
        ? t('drv_count', { shown: matches.length, total: all.length })
        : '';
    }

    if (!all.length) {
      driverResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('drv_none'))}</div>`;
      return;
    }
    if (!matches.length) {
      driverResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('drv_no_match'))}</div>`;
      return;
    }

    driverResultsBox.innerHTML = `
      <table class="tool-table driver-table">
        <thead>
          <tr>
            <th>${escapeHtml(t('drv_col_device'))}</th>
            <th>${escapeHtml(t('drv_col_class'))}</th>
            <th>${escapeHtml(t('drv_col_version'))}</th>
            <th>${escapeHtml(t('drv_col_date'))}</th>
            <th>${escapeHtml(t('drv_col_publisher'))}</th>
            <th>${escapeHtml(t('drv_col_status'))}</th>
          </tr>
        </thead>
        <tbody>
          ${matches.map((driver) => {
            const name = driver.name || t('drv_unknown_device');
            const sub = !driver.name && driver.deviceId
              ? `<span class="driver-sub" title="${escapeHtml(driver.deviceId)}">${escapeHtml(driver.deviceId)}</span>`
              : '';
            return `
              <tr>
                <td><span class="driver-name">${escapeHtml(name)}</span>${sub}</td>
                <td>${escapeHtml(driver.deviceClass || unknown)}</td>
                <td>${escapeHtml(driver.version || unknown)}</td>
                <td><span class="driver-date">${escapeHtml(driver.date || unknown)}</span></td>
                <td>${escapeHtml(driver.manufacturer || unknown)}</td>
                <td>${driverStatusBadge(driver)}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    `;
  }

  function refreshDriverLanguage() {
    if (!driverScanState) return;
    renderDriverSummary(driverScanState);
    renderDriverResults();
  }

  async function scanDrivers() {
    if (driverScanning || !driverResultsBox) return;
    driverScanning = true;
    if (btnScanDrivers) btnScanDrivers.disabled = true;
    if (driverCount) driverCount.textContent = '';
    driverResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('drv_scanning'))}</div>`;
    showProgress(t('drv_scanning'));

    try {
      const result = await window.api.scanDrivers();
      if (result && result.success) {
        driverScanState = result;
        renderDriverSummary(result);
        renderDriverResults();
      } else {
        driverScanState = null;
        if (driverSummary) driverSummary.hidden = true;
        if (driverAdminNote) driverAdminNote.hidden = true;
        driverResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('drv_error'))}</div>`;
        showToast(t('drv_error'));
      }
    } catch {
      driverScanState = null;
      if (driverSummary) driverSummary.hidden = true;
      if (driverAdminNote) driverAdminNote.hidden = true;
      driverResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('drv_error'))}</div>`;
      showToast(t('drv_error'));
    } finally {
      driverScanning = false;
      if (btnScanDrivers) btnScanDrivers.disabled = false;
      hideProgress();
    }
  }

  updaterModeButtons.forEach((button) => {
    button.addEventListener('click', () => setUpdaterMode(button.getAttribute('data-updater-mode')));
  });

  btnScanDrivers?.addEventListener('click', () => scanDrivers());
  driverFilter?.addEventListener('input', renderDriverResults);

  btnDriverRestore?.addEventListener('click', async () => {
    if (driverScanState && driverScanState.elevated === false) {
      showToast(t('drv_restore_needs_admin'));
      return;
    }

    const confirmed = await window.api.showConfirm(
      t('drv_restore_confirm_title'),
      t('drv_restore_confirm_body'),
      t('drv_restore_confirm_detail'),
      false
    );
    if (!confirmed) return;

    btnDriverRestore.disabled = true;
    showProgress(t('drv_restore_working'));
    try {
      const result = await window.api.createDriverRestorePoint();
      if (result && result.success) showToast(t('drv_restore_ok'));
      else if (result && result.needsAdmin) showToast(t('drv_restore_needs_admin'));
      else if (result && result.systemProtectionDisabled) showToast(t('drv_restore_disabled'));
      else showToast(t('drv_restore_error'));
    } catch {
      showToast(t('drv_restore_error'));
    } finally {
      btnDriverRestore.disabled = false;
      hideProgress();
    }
  });

  btnOpenWindowsUpdate?.addEventListener('click', async () => {
    try {
      const result = await window.api.openWindowsUpdate();
      showToast(result && result.success ? t('drv_wu_opened') : t('drv_open_error'));
    } catch {
      showToast(t('drv_open_error'));
    }
  });

  btnOpenDeviceManager?.addEventListener('click', async () => {
    try {
      const result = await window.api.openDeviceManager();
      showToast(result && result.success ? t('drv_dm_opened') : t('drv_open_error'));
    } catch {
      showToast(t('drv_open_error'));
    }
  });

  // -------------------------------------------------------------
  // 10. PARAMETRES (THEME, AUTO-CLEAN, DEMARRAGE, LOGS)
  // -------------------------------------------------------------
  async function loadSettings() {
    try {
      const settings = await window.api.getSettings();
      if (!settings) return;
      hasLoadedSettings = true;

      const startupBtn = document.getElementById('btn-toggle-startup');
      if (startupBtn) {
        startupBtn.textContent = settings.startup ? t('common_disable') : t('common_enable');
      }

      const autoCleanBtn = document.getElementById('btn-toggle-autoclean');
      if (autoCleanBtn) {
        autoCleanBtn.textContent = settings.autoClean ? t('common_disable') : t('common_enable');
      }

      renderAutomationSettings(settings);
      renderBrowserPrivacySettings(settings);
      refreshAutomationStatus();

      const quickAutoBtn = document.getElementById('btn-toggle-quick-auto');
      if (quickAutoBtn) {
        quickAutoBtn.textContent = settings.quickPanelAutoShow !== false
          ? t('common_disable')
          : t('common_enable');
      }

      const langSelect = document.getElementById('lang-select');
      if (langSelect) {
        langSettingValue = (settings.language === 'auto' || !settings.language)
          ? 'auto'
          : normalizeLang(settings.language);
        langSelect.value = langSettingValue;

        if (!langSelectBound) {
          langSelectBound = true;
          langSelect.addEventListener('change', async () => {
            const selected = langSelect.value;
            if (selected === langSettingValue) return;

            // The main process shows a confirmation dialog first: until the user
            // confirms, the select snaps back to the language actually in use.
            langSelect.value = langSettingValue;

            let applied = null;
            let isAuto = selected === 'auto';
            langChangeInFlight = true;
            try {
              const res = await window.api.setLanguage(selected);
              if (res && res.success) {
                applied = res.language;
                isAuto = Boolean(res.auto);
              }
            } catch { /* confirmation failed: keep the current language */ }
            finally {
              langChangeInFlight = false;
            }

            if (!applied) return;

            langSettingValue = isAuto ? 'auto' : applied;
            langSelect.value = langSettingValue;
            applyLanguage(applied, { mode: isAuto ? 'auto' : 'manual', toast: true });
            updateDuplicateScope();
          });
        }
      }

      // The privilege badge is rendered from the cached account probe (see
      // renderAccountCard), so it never triggers a second, slower PowerShell run.
      renderAccountCard();

      const logsContainer = document.getElementById('logs-container');
      if (logsContainer) {
        const logs = await window.api.getLogs();
        if (logs && logs.length > 0) {
          logsContainer.innerHTML = logs.slice(-50).reverse().map(l => {
            const logDate = new Date(l.timestamp);
            return `
              <div class="log-line">
                <span class="log-time">${logDate.toLocaleTimeString(window.NovaI18n ? window.NovaI18n.localeTag() : undefined)}</span>
                <span class="log-level log-${l.level}">${l.level.toUpperCase()}</span>
                <span class="log-msg">${escapeHtml(l.message)}</span>
              </div>
            `;
          }).join('');
        } else {
          logsContainer.innerHTML = `<div class="loading-state">${escapeHtml(t('logs_none'))}</div>`;
        }
      }
    } catch (e) {
      console.error('Erreur chargement paramètres:', e);
    }
  }

  // -------------------------------------------------------------
  // AUTOMATISATION, ESPACE DISQUE ET CONFIDENTIALITE NAVIGATEURS
  // -------------------------------------------------------------
  const privacyResultsBox = document.getElementById('browser-privacy-results');
  const btnScanBrowserPrivacy = document.getElementById('btn-scan-browser-privacy');
  const btnCleanBrowserPrivacy = document.getElementById('btn-clean-browser-privacy');

  function formatLocalDate(timestamp) {
    const value = Number(timestamp) || 0;
    if (!value) return t('set_never');
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return t('set_never');
    try {
      return date.toLocaleString(window.NovaI18n ? window.NovaI18n.localeTag() : undefined);
    } catch {
      return date.toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  async function saveSettingValue(key, value, { silent = false } = {}) {
    try {
      const res = await window.api.setSetting(key, value);
      if (!res || !res.success) throw new Error('setting_failed');
      return res;
    } catch {
      if (!silent) showToast(t('setting_change_error'));
      return null;
    }
  }

  function renderScheduleDayOptions(frequency, selectedDay) {
    const select = document.getElementById('schedule-day');
    const field = document.getElementById('schedule-day-field');
    if (!select || !field) return;

    const isDaily = frequency === 'daily';
    field.hidden = isDaily;
    select.innerHTML = '';

    if (frequency === 'weekly') {
      const days = ['day_sun', 'day_mon', 'day_tue', 'day_wed', 'day_thu', 'day_fri', 'day_sat'];
      days.forEach((key, index) => {
        const option = document.createElement('option');
        option.value = String(index);
        option.textContent = t(key);
        select.appendChild(option);
      });
    } else if (frequency === 'monthly') {
      for (let day = 1; day <= 28; day++) {
        const option = document.createElement('option');
        option.value = String(day);
        option.textContent = String(day);
        select.appendChild(option);
      }
    } else {
      return;
    }

    const numeric = Number(selectedDay);
    const max = frequency === 'weekly' ? 6 : 28;
    const min = frequency === 'weekly' ? 0 : 1;
    const safe = Number.isFinite(numeric) ? Math.min(max, Math.max(min, Math.round(numeric))) : min;
    select.value = String(safe);
  }

  function renderAutomationSettings(settings) {
    if (!settings) return;

    const autoBtn = document.getElementById('btn-toggle-autoclean');
    if (autoBtn) autoBtn.textContent = settings.autoClean ? t('common_disable') : t('common_enable');
    const junkNowBtn = document.getElementById('btn-run-junk-now');
    if (junkNowBtn) junkNowBtn.disabled = !settings.autoClean;

    const thresholdInput = document.getElementById('auto-clean-threshold');
    if (thresholdInput) {
      const gb = (Number(settings.autoCleanThresholdMB) || 1024) / 1024;
      thresholdInput.value = String(Math.round(gb * 10) / 10);
    }

    const intervalSelect = document.getElementById('auto-clean-interval');
    if (intervalSelect) {
      const value = String(Number(settings.autoCleanIntervalMinutes) || 120);
      if (!Array.from(intervalSelect.options).some((option) => option.value === value)) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = t('set_every_custom', { minutes: value });
        intervalSelect.appendChild(option);
      }
      intervalSelect.value = value;
    }

    const scheduleBtn = document.getElementById('btn-toggle-schedule');
    if (scheduleBtn) scheduleBtn.textContent = settings.scheduledCleanEnabled ? t('common_disable') : t('common_enable');
    const scheduleNowBtn = document.getElementById('btn-run-schedule-now');
    if (scheduleNowBtn) scheduleNowBtn.disabled = !settings.scheduledCleanEnabled;

    const frequencySelect = document.getElementById('schedule-frequency');
    if (frequencySelect) frequencySelect.value = settings.scheduledCleanFrequency || 'daily';
    renderScheduleDayOptions(settings.scheduledCleanFrequency || 'daily', settings.scheduledCleanDay);

    const timeInput = document.getElementById('schedule-time');
    if (timeInput) timeInput.value = settings.scheduledCleanTime || '03:00';

    const lowDiskBtn = document.getElementById('btn-toggle-lowdisk');
    if (lowDiskBtn) lowDiskBtn.textContent = settings.lowDiskGuardEnabled ? t('common_disable') : t('common_enable');

    const lowDiskThreshold = document.getElementById('lowdisk-threshold');
    if (lowDiskThreshold) lowDiskThreshold.value = String(Number(settings.lowDiskThresholdGB) || 10);
  }

  function renderBrowserPrivacySettings(settings) {
    if (!settings) return;
    const cache = document.getElementById('browser-cat-cache');
    const history = document.getElementById('browser-cat-history');
    const cookies = document.getElementById('browser-cat-cookies');
    if (cache) cache.checked = settings.browserCleanupCache !== false;
    if (history) history.checked = settings.browserCleanupHistory === true;
    if (cookies) cookies.checked = settings.browserCleanupCookies === true;

    const exitBtn = document.getElementById('btn-toggle-browser-exit');
    if (exitBtn) exitBtn.textContent = settings.browserCleanupOnExit ? t('common_disable') : t('common_enable');

    const status = document.getElementById('browser-exit-status');
    if (status) {
      status.textContent = t('privacy_last_exit_clean', {
        date: formatLocalDate(settings.lastBrowserCleanupAt)
      });
    }
  }

  function renderAutomationStatus(status) {
    const line = document.getElementById('automation-status');
    const freeValue = document.getElementById('lowdisk-free-space');
    if (!status || status.success === false) {
      if (line) line.textContent = '';
      return;
    }

    const parts = [
      t('automation_status_last_auto', { date: formatLocalDate(status.autoClean && status.autoClean.lastAt) }),
      t('automation_status_last_schedule', { date: formatLocalDate(status.scheduled && status.scheduled.lastAt) })
    ];
    if (status.scheduled && status.scheduled.enabled && status.scheduled.nextAt) {
      parts.push(t('automation_status_next', { date: formatLocalDate(status.scheduled.nextAt) }));
    }
    if (status.disk && status.disk.totalBytes) {
      const text = t('automation_status_free', {
        drive: status.disk.drive,
        size: formatBytes(status.disk.freeBytes)
      });
      parts.push(text);
      if (freeValue) freeValue.textContent = formatBytes(status.disk.freeBytes);
    }
    if (line) line.textContent = parts.join('  |  ');
  }

  async function refreshAutomationStatus() {
    try {
      const status = await window.api.automationStatus();
      renderAutomationStatus(status);
    } catch { /* the settings page keeps its last known values */ }
  }

  function renderNetworkDiagnostics(res) {
    const box = document.getElementById('network-results');
    if (!box) return;
    if (!res || res.success === false) {
      box.innerHTML = `<div class="loading-state">${escapeHtml(t('netdiag_failed'))}</div>`;
      return;
    }
    const adapterLines = (res.adapters || []).map((adapter) => {
      const dnsList = (adapter.dns || []).join(', ') || t('netdiag_none');
      const line = document.createElement('div');
      line.className = 'diag-line';
      line.append(Object.assign(document.createElement('b'), { textContent: adapter.name }));
      line.append(document.createTextNode(' · ' + t('netdiag_gateway') + ': ' + (adapter.gateway || t('netdiag_none'))));
      line.append(document.createTextNode(' · ' + t('netdiag_dns') + ': ' + dnsList));
      return line;
    });
    const status = (value) => value === true ? t('netdiag_ok') : (value === false ? t('netdiag_fail') : t('netdiag_unknown'));
    box.innerHTML = `
      <div class="diag-line">${escapeHtml(t('netdiag_dns'))}: ${escapeHtml(status(res.dnsWorking))}</div>
      <div class="diag-line">${escapeHtml(t('netdiag_gateway_check'))}: ${escapeHtml(status(res.gatewayReachable))}</div>
    `;
    if (adapterLines.length) adapterLines.forEach((line) => box.append(line));
    else box.insertAdjacentHTML('beforeend', `<div class="loading-state">${escapeHtml(t('netdiag_no_adapter'))}</div>`);
  }

  document.getElementById('btn-network-diagnostics')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    if (btn?.disabled) return;
    if (btn) btn.disabled = true;
    const box = document.getElementById('network-results');
    if (box) box.innerHTML = `<div class="loading-state">${escapeHtml(t('common_working'))}</div>`;
    try {
      const res = await window.api.networkDiagnostics();
      renderNetworkDiagnostics(res);
      if (res && res.success) {
        window.api.addReport({
          type: 'scan',
          title: t('hist_network_title'),
          detail: t('hist_network_detail'),
          sizeBytes: 0,
          items: (res.adapters || []).length
        }).catch(() => {});
      }
    } catch {
      renderNetworkDiagnostics(null);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.getElementById('btn-flush-dns')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    if (btn?.disabled) return;
    if (btn) btn.disabled = true;
    try {
      const res = await window.api.flushDnsCache();
      showToast(res && res.success ? t('netdiag_flush_done') : t('netdiag_failed'));
    } catch {
      showToast(t('netdiag_failed'));
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // Recovery/diagnostic shortcuts are delegated: the main process keeps the
  // whitelist, so arbitrary executables can never be launched from the DOM.
  document.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-open-tool], [data-open-settings]');
    if (!btn) return;
    const tool = btn.dataset.openTool;
    const setting = btn.dataset.openSettings;
    if (!tool && !setting) return;
    btn.disabled = true;
    try {
      const res = tool
        ? await window.api.openTool(tool)
        : await window.api.openSettings(setting);
      if (!res || res.success === false) showToast(t('adv_action_failed'));
    } catch {
      showToast(t('adv_action_failed'));
    } finally {
      btn.disabled = false;
    }
  });

  function currentPrivacyCategories() {
    return {
      cache: Boolean(document.getElementById('browser-cat-cache')?.checked),
      history: Boolean(document.getElementById('browser-cat-history')?.checked),
      cookies: Boolean(document.getElementById('browser-cat-cookies')?.checked)
    };
  }

  function renderBrowserPrivacy(res) {
    if (!privacyResultsBox) return;
    const browsers = res && Array.isArray(res.browsers) ? res.browsers : [];
    if (!browsers.length) {
      privacyResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('privacy_none'))}</div>`;
      if (btnCleanBrowserPrivacy) btnCleanBrowserPrivacy.disabled = true;
      return;
    }

    privacyResultsBox.innerHTML = browsers.map((browser) => {
      const categories = browser.categories || {};
      const detail = [
        `${t('privacy_cache')} ${formatBytes(categories.cache?.bytes || 0)}`,
        `${t('privacy_history')} ${browser.historySupported ? formatBytes(categories.history?.bytes || 0) : t('privacy_not_supported')}`,
        `${t('privacy_cookies')} ${formatBytes(categories.cookies?.bytes || 0)}`
      ].join(' · ');
      return `
        <label class="privacy-browser-row${browser.running ? ' is-running' : ''}">
          <input type="checkbox" class="privacy-browser-check" data-id="${escapeHtml(browser.id)}"
                 ${browser.running || !browser.totalBytes ? 'disabled' : 'checked'}>
          <span class="privacy-browser-name">${escapeHtml(browser.name)}
            <span class="privacy-browser-detail">${escapeHtml(detail)}</span>
          </span>
          <span class="privacy-browser-size">${escapeHtml(formatBytes(browser.totalBytes || 0))}</span>
          <span class="privacy-state">${escapeHtml(browser.running ? t('privacy_running') : t('privacy_closed'))}</span>
        </label>
      `;
    }).join('');

    if (btnCleanBrowserPrivacy) {
      btnCleanBrowserPrivacy.disabled = !browsers.some((browser) => !browser.running && browser.totalBytes > 0);
    }
  }

  async function scanBrowserPrivacyNow(showOverlay = true) {
    if (btnScanBrowserPrivacy) btnScanBrowserPrivacy.disabled = true;
    if (privacyResultsBox) {
      privacyResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('privacy_scanning'))}</div>`;
    }
    if (showOverlay) showProgress(t('privacy_scanning'));
    try {
      const res = await window.api.scanBrowserPrivacy();
      if (!res || !res.success) {
        if (privacyResultsBox) {
          privacyResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('error_prefix', { msg: res?.error || t('privacy_failed') }))}</div>`;
        }
        return null;
      }
      renderBrowserPrivacy(res);
      const total = res.totals?.totalBytes || 0;
      if (total > 0) {
        window.api.addReport({
          type: 'browser',
          title: t('hist_privacy_title'),
          detail: formatBytes(total),
          sizeBytes: total,
          items: res.browsers.length
        }).catch(() => {});
      }
      return res;
    } catch {
      if (privacyResultsBox) {
        privacyResultsBox.innerHTML = `<div class="loading-state">${escapeHtml(t('privacy_failed'))}</div>`;
      }
      return null;
    } finally {
      if (showOverlay) hideProgress();
      if (btnScanBrowserPrivacy) btnScanBrowserPrivacy.disabled = false;
    }
  }

  document.getElementById('btn-toggle-schedule')?.addEventListener('click', async () => {
    const settings = await window.api.getSettings();
    const next = !settings.scheduledCleanEnabled;
    if (await saveSettingValue('scheduledCleanEnabled', next)) {
      const btn = document.getElementById('btn-toggle-schedule');
      if (btn) btn.textContent = next ? t('common_disable') : t('common_enable');
      const runBtn = document.getElementById('btn-run-schedule-now');
      if (runBtn) runBtn.disabled = !next;
      showToast(t('setting_saved'));
      refreshAutomationStatus();
    }
  });

  document.getElementById('btn-run-schedule-now')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    if (btn?.disabled) return;
    if (btn) btn.disabled = true;
    try {
      showProgress(t('common_working'));
      const res = await window.api.runScheduledCleanNow();
      if (res && res.success) {
        showToast(t('automation_run_done', { size: res.formatted || formatBytes(res.sizeBytes || 0) }));
      } else {
        showToast(t('automation_run_failed'));
      }
    } catch {
      showToast(t('automation_run_failed'));
    } finally {
      hideProgress();
      const settings = await window.api.getSettings().catch(() => null);
      if (settings) renderAutomationSettings(settings);
      refreshAutomationStatus();
    }
  });

  document.getElementById('btn-run-junk-now')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    if (btn?.disabled) return;
    if (btn) btn.disabled = true;
    try {
      showProgress(t('common_working'));
      const res = await window.api.runJunkMonitorNow();
      if (res && res.success) {
        showToast(t('automation_run_done', { size: res.formatted || formatBytes(res.sizeBytes || 0) }));
      } else {
        showToast(t('automation_run_failed'));
      }
    } catch {
      showToast(t('automation_run_failed'));
    } finally {
      hideProgress();
      const settings = await window.api.getSettings().catch(() => null);
      if (settings) renderAutomationSettings(settings);
      refreshAutomationStatus();
    }
  });

  document.getElementById('btn-toggle-lowdisk')?.addEventListener('click', async () => {
    const settings = await window.api.getSettings();
    const next = !settings.lowDiskGuardEnabled;
    if (await saveSettingValue('lowDiskGuardEnabled', next)) {
      const btn = document.getElementById('btn-toggle-lowdisk');
      if (btn) btn.textContent = next ? t('common_disable') : t('common_enable');
      showToast(t('setting_saved'));
      refreshAutomationStatus();
    }
  });

  document.getElementById('auto-clean-threshold')?.addEventListener('change', async (ev) => {
    const gb = Number(ev.target.value);
    if (!Number.isFinite(gb) || gb <= 0) return;
    await saveSettingValue('autoCleanThresholdMB', Math.round(gb * 1024));
    showToast(t('setting_saved'));
  });

  document.getElementById('auto-clean-interval')?.addEventListener('change', async (ev) => {
    await saveSettingValue('autoCleanIntervalMinutes', Number(ev.target.value));
    showToast(t('setting_saved'));
    refreshAutomationStatus();
  });

  document.getElementById('schedule-frequency')?.addEventListener('change', async (ev) => {
    const frequency = ev.target.value;
    await saveSettingValue('scheduledCleanFrequency', frequency);
    const select = document.getElementById('schedule-day');
    const current = select ? select.value : 1;
    renderScheduleDayOptions(frequency, current);
    const daySelect = document.getElementById('schedule-day');
    if (daySelect) await saveSettingValue('scheduledCleanDay', Number(daySelect.value));
    showToast(t('setting_saved'));
    refreshAutomationStatus();
  });

  document.getElementById('schedule-day')?.addEventListener('change', async (ev) => {
    await saveSettingValue('scheduledCleanDay', Number(ev.target.value));
    showToast(t('setting_saved'));
    refreshAutomationStatus();
  });

  document.getElementById('schedule-time')?.addEventListener('change', async (ev) => {
    await saveSettingValue('scheduledCleanTime', ev.target.value);
    showToast(t('setting_saved'));
    refreshAutomationStatus();
  });

  document.getElementById('lowdisk-threshold')?.addEventListener('change', async (ev) => {
    const gb = Number(ev.target.value);
    if (!Number.isFinite(gb) || gb <= 0) return;
    await saveSettingValue('lowDiskThresholdGB', Math.round(gb));
    showToast(t('setting_saved'));
    refreshAutomationStatus();
  });

  [
    ['browser-cat-cache', 'browserCleanupCache'],
    ['browser-cat-history', 'browserCleanupHistory'],
    ['browser-cat-cookies', 'browserCleanupCookies']
  ].forEach(([id, key]) => {
    document.getElementById(id)?.addEventListener('change', async (ev) => {
      await saveSettingValue(key, Boolean(ev.target.checked), { silent: true });
    });
  });

  document.getElementById('btn-toggle-browser-exit')?.addEventListener('click', async () => {
    const settings = await window.api.getSettings();
    const next = !settings.browserCleanupOnExit;
    if (await saveSettingValue('browserCleanupOnExit', next)) {
      const btn = document.getElementById('btn-toggle-browser-exit');
      if (btn) btn.textContent = next ? t('common_disable') : t('common_enable');
      showToast(t('setting_saved'));
    }
  });

  btnScanBrowserPrivacy?.addEventListener('click', () => scanBrowserPrivacyNow(true));

  btnCleanBrowserPrivacy?.addEventListener('click', async () => {
    const categories = currentPrivacyCategories();
    if (!categories.cache && !categories.history && !categories.cookies) {
      showToast(t('privacy_select_category'));
      return;
    }
    const ids = Array.from(document.querySelectorAll('.privacy-browser-check:checked'))
      .map((input) => input.getAttribute('data-id'))
      .filter(Boolean);
    if (!ids.length) {
      showToast(t('privacy_select_browser'));
      return;
    }

    const confirmed = await window.api.showConfirm(
      t('privacy_confirm_title'),
      t('privacy_confirm_body'),
      '',
      true
    );
    if (!confirmed) return;

    btnCleanBrowserPrivacy.disabled = true;
    showProgress(t('privacy_cleaning'));
    try {
      const res = await window.api.cleanBrowserPrivacy(ids, categories);
      if (res && res.success) {
        showToast(res.skippedRunning && res.skippedRunning.length
          ? t('privacy_done_partial', { size: res.cleanedFormatted, browsers: res.skippedRunning.join(', ') })
          : t('privacy_done', { size: res.cleanedFormatted, count: res.browsers.length }));
        if (res.cleanedBytes > 0) {
          window.api.addReport({
            type: 'browser',
            title: t('hist_privacy_title'),
            detail: res.cleanedFormatted,
            sizeBytes: res.cleanedBytes,
            items: res.browsers.length
          }).catch(() => {});
        }
        await refreshAutomationStatus();
      } else {
        showToast(t('privacy_failed'));
      }
    } catch {
      showToast(t('privacy_failed'));
    } finally {
      hideProgress();
      btnCleanBrowserPrivacy.disabled = false;
    }
    await scanBrowserPrivacyNow(false);
  });

  document.getElementById('btn-toggle-startup')?.addEventListener('click', async () => {
    try {
      const res = await window.api.toggleStartup();
      const btn = document.getElementById('btn-toggle-startup');
      if (res && res.success) {
        btn.textContent = res.startup ? t('common_disable') : t('common_enable');
        showToast(res.startup ? t('startup_on') : t('startup_off'));
      }
    } catch {
      showToast(t('setting_change_error'));
    }
  });

  document.getElementById('btn-toggle-autoclean')?.addEventListener('click', async () => {
    try {
      const settings = await window.api.getSettings();
      const nextVal = !settings.autoClean;
      await window.api.setSetting('autoClean', nextVal);
      const btn = document.getElementById('btn-toggle-autoclean');
      btn.textContent = nextVal ? t('common_disable') : t('common_enable');
      const runBtn = document.getElementById('btn-run-junk-now');
      if (runBtn) runBtn.disabled = !nextVal;
      showToast(nextVal ? t('autoclean_on') : t('autoclean_off'));
      refreshAutomationStatus();
    } catch {
      showToast(t('setting_change_error'));
    }
  });

  // Only affects the next launch: the panel currently on screen is left alone
  // so flipping this switch never makes the window vanish under the cursor.
  document.getElementById('btn-toggle-quick-auto')?.addEventListener('click', async () => {
    try {
      const settings = await window.api.getSettings();
      const nextVal = settings.quickPanelAutoShow === false;
      await window.api.setSetting('quickPanelAutoShow', nextVal);
      const btn = document.getElementById('btn-toggle-quick-auto');
      btn.textContent = nextVal ? t('common_disable') : t('common_enable');
    } catch {
      showToast(t('setting_change_error'));
    }
  });

  document.getElementById('btn-refresh-logs')?.addEventListener('click', loadSettings);

  const updateStatus = document.getElementById('update-status-text');
  const updateNotes = document.getElementById('update-notes');
  const updateProgress = document.querySelector('.update-progress');
  const installUpdateButton = document.getElementById('btn-install-update');
  function displayUpdateState(state) {
    if (!state || state.phase === 'idle') return;
    updateProgress.hidden = !['downloading', 'ready'].includes(state.phase);
    installUpdateButton.hidden = state.phase !== 'ready';
    document.getElementById('update-download-progress').value = state.percent || 0;
    if (state.phase === 'downloading') {
      updateNotes.textContent = t('update_progress', { version: state.version, percent: state.percent });
    } else if (state.phase === 'ready') {
      updateNotes.textContent = t('upd_body_ready', { version: state.version });
    } else if (state.phase === 'failed') {
      updateNotes.textContent = t('appver_check_error');
    }
  }
  window.api.getAppVersion().then(version => {
    updateStatus.dataset.i18n = 'set_version_current';
    updateStatus.dataset.i18nArgs = JSON.stringify({ version });
    updateStatus.textContent = t('set_version_current', { version });
  }).catch(() => {});
  window.api.onUpdateProgress(displayUpdateState);
  document.addEventListener('novapulse:language-changed', () => {
    window.api.getUpdateState().then(displayUpdateState).catch(() => {});
  });
  window.api.getUpdateState().then(displayUpdateState).catch(() => {});
  installUpdateButton.addEventListener('click', () => window.api.installUpdate());
  document.getElementById('btn-check-update')?.addEventListener('click', async () => {
    const button = document.getElementById('btn-check-update');
    button.disabled = true;
    try {
      const res = await window.api.checkForUpdates();
      const statusText = document.getElementById('update-status-text');
      const notes = document.getElementById('update-notes');
      if (res && res.success) {
        if (res.unavailable) {
          notes.textContent = t('appver_note_unavailable');
          showToast(t('appver_note_unavailable'));
        } else {
          statusText.dataset.i18n = 'appver_status';
          statusText.dataset.i18nArgs = JSON.stringify({ current: res.currentVersion, latest: res.latestVersion });
          statusText.textContent = t('appver_status', { current: res.currentVersion, latest: res.latestVersion });
          if (res.hasUpdate) {
            notes.textContent = t('appver_note_available', { version: res.latestVersion });
            showToast(t('appver_toast_available'));
          } else {
            notes.textContent = t('appver_note_uptodate');
            showToast(t('appver_toast_uptodate'));
          }
        }
      } else {
        notes.textContent = (res && res.error)
          ? t('error_prefix', { msg: res.error })
          : t('appver_check_error');
        showToast(t('appver_check_error'));
      }
    } catch {
      showToast(t('appver_check_error'));
    } finally {
      button.disabled = false;
      window.api.getUpdateState().then(displayUpdateState).catch(() => {});
    }
  });

  // Scheduled clean, junk monitor and low-disk guard events.
  window.api?.onAutomationEvent?.((data) => {
    if (data && data.body) showToast(data.body);
    refreshAutomationStatus();
  });

  // -------------------------------------------------------------
  // INITIALISATION
  // -------------------------------------------------------------
  bindLanguageListener();
  // Windows can take 5-10 s to answer the privilege probe, so admin-only controls
  // start locked (the safe assumption) and are unlocked as soon as the real answer
  // arrives instead of flashing as wrongly enabled.
  applyAdminGating();
  loadAccountState().then(() => {
    renderAccountCard();
    applyAdminGating();
  });
  // -------------------------------------------------------------
  // HISTORIQUE DES RAPPORTS
  // -------------------------------------------------------------
  const historyList = document.getElementById('history-list');
  const btnClearHistory = document.getElementById('btn-clear-history');

  const HIST_TYPE_CLASS = {
    recycle: 'hist-recycle',
    browser: 'hist-browser',
    bloatware: 'hist-bloatware',
    boot: 'hist-boot',
    clean: 'hist-clean',
    scan: 'hist-scan',
    action: 'hist-action'
  };

  function formatHistoryDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    try {
      return d.toLocaleString();
    } catch {
      return d.toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  async function loadHistory() {
    if (!historyList) return;
    try {
      const res = await window.api.listReports();
      const reports = res && res.success && Array.isArray(res.reports) ? res.reports : [];

      if (!reports.length) {
        historyList.innerHTML = `<div class="loading-state">${escapeHtml(t('hist_empty'))}</div>`;
        return;
      }

      historyList.innerHTML = reports.map((r) => {
        const cls = HIST_TYPE_CLASS[r.type] || 'hist-scan';
        // The detail line already carries the score when the entry set one, so
        // appending it again would just repeat the same number.
        const detail = [r.detail, r.sizeBytes ? formatBytes(r.sizeBytes) : '']
          .filter(Boolean)
          .join(' - ');
        return `
          <div class="history-row ${cls}">
            <span class="history-type">${escapeHtml(t(r.labelKey || 'hist_scan'))}</span>
            <span class="history-title">${escapeHtml(r.title || '')}</span>
            <span class="history-detail">${escapeHtml(detail)}</span>
            <span class="history-date">${escapeHtml(formatHistoryDate(r.date))}</span>
          </div>
        `;
      }).join('');
    } catch {
      historyList.innerHTML = `<div class="loading-state">${escapeHtml(t('hist_failed'))}</div>`;
    }
  }

  btnClearHistory?.addEventListener('click', async () => {
    const ok = await window.api.showConfirm(t('hist_clear'), t('hist_clear_confirm'), '', false);
    if (!ok) return;
    const res = await window.api.clearReports();
    if (res && res.success) {
      await loadHistory();
      showToast(t('hist_cleared'));
    } else {
      showToast(t('hist_failed'));
    }
  });

  // -------------------------------------------------------------
  // ALERTES EN ARRIERE-PLAN / NE PAS DERANGER
  // -------------------------------------------------------------
  const btnWatchToggle = document.getElementById('btn-watch-toggle');
  const watchStatusEl = document.getElementById('watch-status');

  function renderWatchdogStatus(status) {
    if (btnWatchToggle) {
      btnWatchToggle.textContent = status.running ? t('watch_stop') : t('watch_start');
    }
    if (!watchStatusEl) return;
    const parts = [];
    parts.push(status.running ? t('watch_running', { interval: status.intervalMinutes }) : t('watch_stopped'));
    if (status.dndActive) parts.push(t('watch_dnd_on', { min: status.dndRemainingMinutes }));
    watchStatusEl.textContent = parts.join(' - ');
  }

  async function refreshWatchdogStatus() {
    try {
      const res = await window.api.watchdogStatus();
      if (res && res.success) renderWatchdogStatus(res);
    } catch { /* the panel simply keeps its default text */ }
  }

  btnWatchToggle?.addEventListener('click', async () => {
    btnWatchToggle.disabled = true;
    try {
      const res = await window.api.watchdogStatus();
      const next = res && res.running ? await window.api.watchdogStop() : await window.api.watchdogStart(15);
      if (next && next.success) renderWatchdogStatus(next);
    } catch {
      showToast(t('watch_failed'));
    } finally {
      btnWatchToggle.disabled = false;
    }
  });

  document.querySelectorAll('[data-dnd-min]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const minutes = Number(btn.getAttribute('data-dnd-min')) || 0;
      const res = await window.api.watchdogDnd({ minutes });
      if (res && res.success) renderWatchdogStatus(res);
    });
  });

  // -------------------------------------------------------------
  // PANNEAU RAPIDE FLOTTANT
  //
  // The panel is its own always-on-top window owned by the main process, so it
  // survives the NovaPulse window being hidden and can be moved anywhere on the
  // desktop. This renderer only mirrors its state and forwards user intent.
  // -------------------------------------------------------------
  function renderQuickPanelState(state) {
    const visible = !!(state && state.visible);
    quickPanelVisible = visible;
    const toggle = document.getElementById('btn-toggle-quick');
    if (toggle) toggle.textContent = visible ? t('common_disable') : t('common_enable');
    const side = document.getElementById('btn-quick-side');
    if (side) {
      side.classList.toggle('is-on', visible);
      side.setAttribute('aria-pressed', String(visible));
    }
  }

  async function toggleFloatingPanel() {
    try {
      const state = await window.api.toggleQuickPanel();
      if (state) renderQuickPanelState(state);
    } catch {
      showToast(t('setting_change_error'));
    }
  }

  document.getElementById('btn-toggle-quick')?.addEventListener('click', toggleFloatingPanel);
  document.getElementById('btn-quick-side')?.addEventListener('click', toggleFloatingPanel);

  window.api?.onQuickPanelState?.((state) => renderQuickPanelState(state));

  // The floating window cannot reach this renderer's tab state directly, so it
  // asks the main process to forward the action here.
  window.api?.onQuickPanelAction?.((action) => {
    if (action === 'boost') {
      document.getElementById('btn-boost-action')?.click();
    } else if (action === 'scan') {
      gotoTab('tab-clean');
      runJunkScan();
    }
  });

  window.api?.quickPanelState?.().then((state) => {
    if (state) renderQuickPanelState(state);
  }).catch(() => {});

  gamingPanelIntervalId = setInterval(() => {
    if (currentTabId() === 'tab-tools' && document.getElementById('tool-gaming')?.classList.contains('active')) {
      refreshGamingPanel();
    }
  }, 5000);

  window.NovaStartup.run([
    ['startup_language', initLanguage],
    ['startup_appearance', async () => { await loadTheme(); await syncTurboState(); }],
    ['startup_hardware', () => loadHardware()],
    ['startup_readings', async () => {
      const results = await Promise.all([updateLiveMetrics(), updateTemperatures()]);
      return results.every((result) => result !== false);
    }],
    ['home_reco_loading', () => loadAdvice()],
    ['startup_search', loadLauncherCache]
  ]);
  liveIntervalId = setInterval(() => {
    if (!document.body.classList.contains('startup-loading')) updateLiveMetrics();
  }, 2500);
  tempIntervalId = setInterval(() => {
    if (!document.body.classList.contains('startup-loading')) updateTemperatures();
  }, 10000);

  window.api?.onNotification?.((data) => {
    showToast(data.body);
  });

  window.addEventListener('beforeunload', () => {
    if (liveIntervalId) clearInterval(liveIntervalId);
    if (tempIntervalId) clearInterval(tempIntervalId);
    if (gamingPanelIntervalId) clearInterval(gamingPanelIntervalId);
  });
});
