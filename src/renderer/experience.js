(() => {
  const key = 'novapulse_experience_v1';
  const cards = ['home-cpu-card', 'home-ram-card', 'home-cpu-temp-card', 'home-type-card', 'reco-panel'];
  const defaults = { mode: 'simple', size: 'normal', contrast: false, cards: Object.fromEntries(cards.map((id) => [id, true])) };
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* Use defaults if storage is unavailable. */ }
  const state = {
    mode: ['simple', 'advanced'].includes(saved?.mode) ? saved.mode : defaults.mode,
    size: ['normal', 'large', 'extra'].includes(saved?.size) ? saved.size : defaults.size,
    contrast: saved?.contrast === true,
    cards: Object.fromEntries(cards.map((id) => [id, saved?.cards?.[id] !== false]))
  };
  let chosen = Boolean(saved && ['simple', 'advanced'].includes(saved.mode));
  function apply() {
    document.body.dataset.experience = state.mode;
    document.body.dataset.contrast = state.contrast ? 'high' : 'normal';
    document.documentElement.dataset.textSize = state.size;
    for (const id of cards) {
      const el = document.getElementById(id);
      if (el) el.hidden = !state.cards[id];
    }
    const mode = document.getElementById('experience-mode');
    const size = document.getElementById('experience-text-size');
    const contrast = document.getElementById('experience-contrast');
    if (mode) mode.value = state.mode;
    if (size) size.value = state.size;
    if (contrast) contrast.checked = state.contrast;
    const toolsChapter = document.querySelector('#tutorial-chapter-select option[value="tab-tools"]');
    if (toolsChapter) toolsChapter.hidden = state.mode === 'simple';
    document.querySelectorAll('[data-dashboard-card]').forEach((input) => {
      input.checked = state.cards[input.dataset.dashboardCard] !== false;
    });
    document.dispatchEvent(new Event('novapulse:experience-changed'));
  }
  function persist() {
    chosen = true;
    try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* Keep this session's choices. */ }
    apply();
  }
  window.NovaExperience = { isChosen: () => chosen };
  apply();
  document.addEventListener('DOMContentLoaded', () => {
    const welcome = document.getElementById('welcome-dialog');
    function offerWelcome() {
      if (!chosen && !welcome.open) welcome.showModal();
    }
    document.addEventListener('novapulse:ready', offerWelcome);
    if (!document.body.classList.contains('startup-loading')) offerWelcome();
    function completeWelcome() {
      state.mode = document.querySelector('input[name="welcome-mode"]:checked')?.value || 'simple';
      persist();
      welcome.close();
      document.dispatchEvent(new Event('novapulse:profile-chosen'));
    }
    document.getElementById('welcome-confirm').addEventListener('click', completeWelcome);
    welcome.addEventListener('cancel', (event) => { event.preventDefault(); completeWelcome(); });
    document.getElementById('experience-mode').addEventListener('change', (event) => {
      state.mode = event.target.value === 'advanced' ? 'advanced' : 'simple';
      persist();
    });
    document.getElementById('experience-text-size').addEventListener('change', (event) => {
      state.size = event.target.value;
      persist();
    });
    document.getElementById('experience-contrast').addEventListener('change', (event) => {
      state.contrast = event.target.checked;
      persist();
    });
    document.querySelectorAll('[data-dashboard-card]').forEach((input) => {
      input.addEventListener('change', () => {
        state.cards[input.dataset.dashboardCard] = input.checked;
        persist();
      });
    });
  });
})();
