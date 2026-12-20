document.addEventListener('DOMContentLoaded', () => {
  const dialog = document.getElementById('tutorial-dialog');
  if (!dialog) return;
  const card = dialog.querySelector('.tutorial-card');
  const highlight = dialog.querySelector('.tutorial-highlight');
  const title = document.getElementById('tutorial-title');
  const description = document.getElementById('tutorial-description');
  const stepText = document.getElementById('tutorial-step');
  const progress = document.getElementById('tutorial-progress');
  const back = document.getElementById('tutorial-back');
  const next = document.getElementById('tutorial-next');
  const chapter = document.getElementById('tutorial-chapter-select');
  const steps = [];
  function add(tab, selector, titleKey, descriptionKey) {
    steps.push({ tab: 'tab-' + tab, selector, titleKey, descriptionKey });
  }
  add('home', '.hero-top', 'tutorial_home_title', 'tutorial_home_desc');
  add('home', '#btn-boost-action', 'home_boost', 'home_boost_sub');
  add('home', '#btn-toggle-turbo', 'tutorial_turbo_title', 'tutorial_turbo_desc');
  add('home', '.live-gauges-grid', 'tutorial_metrics_title', 'tutorial_metrics_desc');
  add('home', '.reco-panel', 'home_reco_title', 'home_reco_sub');
  add('performance', '.performance-card', 'nav_performance', 'performance_intro');
  add('performance', '.session-card', 'session_title', 'performance_intro');
  add('hardware', '.panel-header', 'tutorial_hardware_title', 'tutorial_hardware_desc');
  add('hardware', '#btn-run-benchmark', 'hw_bench', 'tutorial_benchmark_desc');
  add('hardware', '#btn-export-specs', 'hw_export', 'tutorial_export_desc');
  add('hardware', '#btn-share-card', 'hw_share', 'tutorial_share_desc');
  add('clean', '.panel-header', 'tutorial_clean_title', 'tutorial_clean_desc');
  add('clean', '[data-i18n="clean_tab_junk"]', 'clean_tab_junk', 'tutorial_junk_desc');
  add('clean', '[data-i18n="clean_tab_large"]', 'clean_tab_large', 'tutorial_large_desc');
  add('clean', '[data-i18n="clean_tab_trash"]', 'clean_tab_trash', 'trash_desc');
  add('clean', '[data-i18n="brows_title"]', 'brows_title', 'tutorial_feature_desc');
  add('tools', '.panel-header', 'tutorial_tools_title', 'tutorial_tools_desc');
  const toolTopics = [
    ['registry', 'tools_registry', 'tutorial_feature_desc'],
    ['startup', 'tools_startup', 'tutorial_startup_desc'],
    ['uninstaller', 'tools_uninstaller', 'tutorial_uninstaller_desc'],
    ['duplicates', 'tools_duplicates', 'tutorial_duplicates_desc'],
    ['wiper', 'tools_wiper', 'tutorial_feature_desc'],
    ['updater', 'tools_updater', 'tutorial_software_desc'],
    ['bloatware', 'tools_bloatware', 'tutorial_bloat_desc'],
    ['boot', 'tools_boot', 'tutorial_boot_desc'],
    ['maintenance', 'tools_maintenance', 'tutorial_disk_desc'],
    ['health', 'tools_health', 'tutorial_health_desc'],
    ['gaming', 'tools_gaming', 'tutorial_gaming_desc']
  ];
  toolTopics.forEach(([id, label, detail]) => {
    add('tools', '[data-subtab="tool-' + id + '"]', label, detail);
  });
  add('settings', '.panel-header', 'tutorial_settings_title', 'tutorial_settings_desc');
  [
    ['set_appearance', 'set_theme_desc'],
    ['set_language', 'tutorial_language_desc'],
    ['set_startup', 'set_startup_desc'],
    ['set_updates', 'tutorial_updates_desc'],
    ['set_quick_panel', 'set_quick_panel_desc'],
    ['set_automation', 'tutorial_automation_desc'],
    ['privacy_title', 'tutorial_feature_desc'],
    ['netdiag_title', 'tutorial_feature_desc'],
    ['shortcuts_title', 'tutorial_feature_desc'],
    ['set_privileges', 'tutorial_feature_desc'],
    ['watch_title', 'tutorial_alerts_desc'],
    ['hist_title', 'hist_desc'],
    ['keys_title', 'tutorial_keys_desc'],
    ['set_logs', 'tutorial_logs_desc']
  ].forEach(([label, detail]) => add('settings', '.setting-title[data-i18n="' + label + '"]', label, detail));
  add('about', '.panel-header', 'tutorial_about_title', 'tutorial_about_desc');
  add('about', '[data-community-link="kofi"]', 'about_donate_title', 'about_donate_desc');
  add('about', '[data-community-link="discord"]', 'about_discord_button', 'about_discord_desc');
  add('feedback', '.panel-header', 'tutorial_feedback_title', 'tutorial_feedback_desc');
  add('feedback', '#feedback-message', 'feedback_message', 'feedback_public');
  const storageKey = 'novapulse_tutorial_seen_v2';
  let index = 0;
  let previousTab = 'tab-home';
  let previousFocus = null;
  let target = null;
  let frame = 0;
  let cardAnimation = null;
  let highlightAnimation = null;
  let previousScroll = 0;
  const openedDetails = new Map();
  const translate = (key, args) => window.NovaI18n.t(key, args);
  function setText(element, key, args) {
    element.dataset.i18n = key;
    if (args) element.dataset.i18nArgs = JSON.stringify(args);
    else delete element.dataset.i18nArgs;
    element.textContent = translate(key, args);
  }
  function place() {
    frame = 0;
    if (!dialog.open || !target) return;
    const r = target.getBoundingClientRect();
    const w = document.documentElement.clientWidth;
    const h = document.documentElement.clientHeight;
    const left = Math.max(4, r.left - 5);
    const top = Math.max(4, r.top - 5);
    const right = Math.min(w - 4, r.right + 5);
    const bottom = Math.min(h - 4, r.bottom + 5);
    const visible = right > left && bottom > top;
    dialog.classList.toggle('tutorial-no-target', !visible);
    highlight.hidden = !visible;
    if (visible) Object.assign(highlight.style, {
      left: left + 'px', top: top + 'px', width: (right - left) + 'px', height: (bottom - top) + 'px'
    });
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    const gap = 14;
    const clamp = (n, max) => Math.max(8, Math.min(n, max - 8));
    const candidates = [
      [clamp(left, w - cw), bottom + gap],
      [clamp(left, w - cw), top - ch - gap],
      [right + gap, clamp(top, h - ch)],
      [left - cw - gap, clamp(top, h - ch)]
    ];
    const position = visible && candidates.find(([x, y]) => x >= 8 && y >= 8 && x + cw <= w - 8 && y + ch <= h - 8);
    card.style.left = (position ? position[0] : Math.max(8, (w - cw) / 2)) + 'px';
    card.style.top = (position ? position[1] : Math.max(8, h - ch - 16)) + 'px';
  }
  function schedulePlace() {
    if (!frame) frame = requestAnimationFrame(place);
  }
  function navigate(tab) {
    const button = document.querySelector('[data-tab="' + tab + '"]');
    if (!button || button.classList.contains('active')) return;
    button.dataset.tutorialNavigation = 'true';
    try { button.click(); } finally { delete button.dataset.tutorialNavigation; }
  }
  function showStep(direction = 1) {
    highlightAnimation?.cancel();
    const previousRect = target && !highlight.hidden ? highlight.getBoundingClientRect() : null;
    while (index >= 0 && index < steps.length) {
      const step = steps[index];
      if (document.body.dataset.experience === 'simple' && step.tab === 'tab-tools') {
        index += direction;
        continue;
      }
      navigate(step.tab);
      target = document.querySelector('#' + step.tab + ' ' + step.selector);
      for (let parent = target?.parentElement; parent; parent = parent.parentElement) {
        if (parent.tagName === 'DETAILS' && !parent.open) {
          if (!openedDetails.has(parent)) openedDetails.set(parent, false);
          parent.open = true;
        }
      }
      if (target && target.getClientRects().length) break;
      index += direction;
    }
    if (index >= steps.length) { finish(); return; }
    if (index < 0) { index = 0; showStep(); return; }
    const step = steps[index];
    target?.scrollIntoView({ block: 'center', behavior: 'instant' });
    setText(stepText, 'tutorial_step', { current: index + 1, total: steps.length });
    setText(title, step.titleKey);
    setText(description, step.descriptionKey);
    setText(next, index === steps.length - 1 ? 'tutorial_finish' : 'tutorial_next');
    chapter.value = step.tab;
    progress.max = steps.length;
    progress.value = index + 1;
    back.disabled = index === 0;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches && card.animate) {
      cardAnimation?.cancel();
      cardAnimation = card.animate(
        [{ opacity: 0, transform: 'translateY(8px) scale(.98)' }, { opacity: 1, transform: 'none' }],
        { duration: 230, easing: 'ease-out' }
      );
    }
    place();
    if (previousRect && !highlight.hidden && highlight.animate &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const currentRect = highlight.getBoundingClientRect();
      if (currentRect.width && currentRect.height) {
        highlightAnimation = highlight.animate([
          {
            transformOrigin: 'top left',
            transform: 'translate(' + (previousRect.left - currentRect.left) + 'px,' +
              (previousRect.top - currentRect.top) + 'px) scale(' +
              previousRect.width / currentRect.width + ',' + previousRect.height / currentRect.height + ')'
          },
          { transformOrigin: 'top left', transform: 'none' }
        ], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    }
    next.focus();
  }
  function start() {
    if (dialog.open) return;
    previousTab = document.querySelector('.nav-btn.active')?.dataset.tab || 'tab-home';
    previousFocus = document.activeElement;
    previousScroll = document.querySelector('.content-body')?.scrollTop || 0;
    index = 0;
    dialog.showModal();
    showStep();
  }
  function finish() {
    if (!dialog.open) return;
    dialog.close();
    try { localStorage.setItem(storageKey, '1'); } catch { /* Storage may be unavailable. */ }
    openedDetails.forEach((open, element) => { element.open = open; });
    openedDetails.clear();
    navigate(previousTab);
    const content = document.querySelector('.content-body');
    if (content) content.scrollTop = previousScroll;
    cardAnimation?.cancel();
    highlightAnimation?.cancel();
    if (previousFocus?.isConnected && previousFocus.getClientRects().length) previousFocus.focus();
    target = null;
  }
  next.addEventListener('click', () => {
    if (index === steps.length - 1) finish();
    else { index++; showStep(1); }
  });
  back.addEventListener('click', () => { if (index > 0) { index--; showStep(-1); } });
  chapter.addEventListener('change', () => {
    const first = steps.findIndex((step) => step.tab === chapter.value);
    if (first >= 0) { index = first; showStep(); }
  });
  document.getElementById('tutorial-skip').addEventListener('click', finish);
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(); });
  document.getElementById('btn-start-tutorial')?.addEventListener('click', start);
  window.addEventListener('resize', schedulePlace);
  document.addEventListener('scroll', schedulePlace, true);
  function offerFirstRun() {
    if (document.hidden || document.body.classList.contains('startup-loading')) return;
    if (window.NovaExperience && !window.NovaExperience.isChosen()) return;
    try { if (localStorage.getItem(storageKey)) return; } catch { return; }
    start();
  }
  setTimeout(offerFirstRun, 1500);
  document.addEventListener('novapulse:ready', offerFirstRun);
  document.addEventListener('novapulse:profile-chosen', offerFirstRun);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) setTimeout(offerFirstRun, 500);
  });
});
