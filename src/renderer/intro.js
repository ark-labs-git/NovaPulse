(() => {
  const dialog = document.getElementById('intro-dialog');
  if (!dialog) return;
  const skip = document.getElementById('intro-skip');
  const next = document.getElementById('intro-next');
  const progress = document.getElementById('intro-progress');
  const count = document.getElementById('intro-progress-count');
  const previewNote = document.getElementById('intro-preview-note');
  const sections = [...dialog.querySelectorAll('[data-intro-copy]')];
  const steps = [...dialog.querySelectorAll('.intro-steps span')];
  const durations = [2800, 3600, 3400, 2800];
  const seenKey = 'novapulse_intro_seen_v1';
  let mode = null;
  let stage = 0;
  let timer;
  let previewTimer;
  let resolveStartup;
  let previousFocus;
  let completed = 0;
  let total = 0;

  function hasSeen() {
    try {
      return Boolean(localStorage.getItem(seenKey) ||
        localStorage.getItem('novapulse_experience_v1') ||
        localStorage.getItem('novapulse_tutorial_seen_v2'));
    } catch {
      return true;
    }
  }

  function renderProgress(value, max) {
    progress.max = Math.max(1, max);
    progress.value = Math.min(value, progress.max);
    count.textContent = value + ' / ' + max;
  }

  function updateProgress(value, max) {
    completed = value;
    total = max;
    if (mode === 'startup') renderProgress(value, max);
  }

  function clearSceneTimers() {
    clearTimeout(timer);
    clearInterval(previewTimer);
  }

  function finish() {
    if (!mode) return;
    const finishedMode = mode;
    mode = null;
    clearSceneTimers();
    if (dialog.open) dialog.close();
    if (finishedMode === 'startup') {
      try { localStorage.setItem(seenKey, '1'); } catch { /* Storage is optional. */ }
      if (resolveStartup) resolveStartup();
      resolveStartup = null;
    } else if (previousFocus?.isConnected) {
      previousFocus.focus();
    }
    previousFocus = null;
  }

  function showStage(index) {
    clearSceneTimers();
    stage = index;
    dialog.dataset.stage = String(index);
    sections.forEach((section, i) => { section.hidden = i !== index; });
    steps.forEach((step, i) => step.classList.toggle('is-current', i <= index));
    document.getElementById('intro-step-count').textContent = '0' + (index + 1) + ' / 04';
    next.textContent = window.NovaI18n.t(index === 3 ? 'intro_done' : 'intro_next');
    next.dataset.i18n = index === 3 ? 'intro_done' : 'intro_next';
    previewNote.hidden = mode !== 'replay';
    if (mode === 'replay' && index === 2) {
      let value = 0;
      renderProgress(value, 10);
      previewTimer = setInterval(() => {
        value = Math.min(10, value + 1);
        renderProgress(value, 10);
      }, 280);
    } else if (mode === 'startup') {
      renderProgress(completed, total);
    }
    timer = setTimeout(advance, durations[index]);
  }

  function advance() {
    if (!mode) return;
    if (stage === durations.length - 1) finish();
    else showStage(stage + 1);
  }

  function open(kind) {
    if (mode) return false;
    previousFocus = document.activeElement;
    try {
      dialog.showModal();
    } catch {
      previousFocus = null;
      return false;
    }
    mode = kind;
    showStage(0);
    skip.focus();
    return true;
  }

  skip.addEventListener('click', finish);
  next.addEventListener('click', advance);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finish();
  });
  document.getElementById('btn-replay-intro')?.addEventListener('click', () => open('replay'));

  window.NovaIntro = {
    beginStartup() {
      if (hasSeen()) return Promise.resolve();
      return new Promise((resolve) => {
        resolveStartup = resolve;
        if (!open('startup')) {
          resolveStartup = null;
          resolve();
        }
      });
    },
    updateProgress,
    finishStartup() {
      if (mode === 'startup') finish();
    }
  };
})();
