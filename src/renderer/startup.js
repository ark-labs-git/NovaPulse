(() => {
  const screen = document.getElementById('startup-screen');
  const status = document.getElementById('startup-status');
  const progress = document.getElementById('startup-progress');
  const count = document.getElementById('startup-count');
  const proceed = document.getElementById('startup-continue');
  const layout = document.querySelector('.app-layout');
  let finished = false;
  let started = false;
  function message(key) {
    status.dataset.i18n = key;
    status.textContent = window.NovaI18n.t(key);
  }
  function enter() {
    if (finished) return;
    finished = true;
    window.NovaIntro?.finishStartup();
    clearTimeout(watchdog);
    screen.hidden = true;
    layout.inert = false;
    document.body.classList.remove('startup-loading');
    document.dispatchEvent(new Event('novapulse:ready'));
  }
  function offerContinue(key) {
    if (finished) return;
    window.NovaIntro?.finishStartup();
    message(key);
    proceed.hidden = false;
  }
  const watchdog = setTimeout(() => offerContinue('startup_waiting'), 45000);
  proceed.addEventListener('click', enter);
  window.NovaStartup = {
    async run(tasks) {
      if (started) return;
      started = true;
      progress.max = tasks.length;
      count.textContent = '0 / ' + tasks.length;
      let failed = false;
      let intro;
      for (let i = 0; i < tasks.length; i++) {
        if (finished) return;
        const [key, task] = tasks[i];
        message(key);
        try {
          if (await task() === false) failed = true;
        } catch {
          failed = true;
        }
        progress.value = i + 1;
        count.textContent = (i + 1) + ' / ' + tasks.length;
        window.NovaIntro?.updateProgress(i + 1, tasks.length);
        if (i === 1 && !failed && !finished) intro = window.NovaIntro?.beginStartup();
      }
      if (failed) offerContinue('startup_partial');
      else {
        await intro;
        enter();
      }
    }
  };
})();
