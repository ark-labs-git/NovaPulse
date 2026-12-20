(() => {
  const key = 'novapulse_performance_v1';
  const minute = 60000;
  const canvas = document.getElementById('performance-chart');
  const range = document.getElementById('performance-range');
  const summary = document.getElementById('performance-summary');
  if (!canvas || !range || !summary) return;
  const { validPoint: valid, createSession } = window.NovaPerformanceReport;
  const session = createSession();
  const exportButton = document.getElementById('performance-export');
  const exportStatus = document.getElementById('performance-export-status');
  function renderSession() {
    const element = document.getElementById('session-summary');
    const stats = session.summary();
    element.textContent = translate(stats ? 'session_stats' : 'session_empty', stats || undefined);
  }
  const prune = (points) => points.filter(p => valid(p) &&
    p.time <= Date.now() && p.time >= Date.now() - 168 * 60 * minute)
    .sort((a, b) => a.time - b.time).slice(-10080);
  let points = [];
  try { points = prune(JSON.parse(localStorage.getItem(key)) || []); } catch { /* Start empty. */ }
  let ready = false;
  let busy = false;
  const translate = (name, args) => window.NovaI18n.t(name, args);
  function save() {
    try { localStorage.setItem(key, JSON.stringify(points)); } catch { /* Keep this session's history. */ }
  }
  function render() {
    if (!document.getElementById('tab-performance').classList.contains('active')) return;
    const now = Date.now();
    const duration = Number(range.value) * 60 * minute;
    const visible = points.filter(p => p.time >= now - duration);
    exportButton.disabled = !visible.length;
    const ctx = canvas.getContext('2d');
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);
    const left = 40, right = Math.max(left + 1, width - 12);
    const top = 14, bottom = Math.max(top + 1, height - 20);
    const color = getComputedStyle(canvas).color;
    ctx.font = '12px system-ui';
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    for (let value = 0; value <= 100; value += 25) {
      const y = bottom - value / 100 * (bottom - top);
      ctx.globalAlpha = 0.22;
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillText(value + '%', 0, y + 4);
    }
    for (const [field, stroke] of [['cpu', '#488cf4'], ['ram', '#d67b23']]) {
      ctx.strokeStyle = stroke;
      ctx.fillStyle = stroke;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      let previous = null;
      for (const p of visible) {
        const x = left + (p.time - (now - duration)) / duration * (right - left);
        const y = bottom - p[field] / 100 * (bottom - top);
        if (!previous || p.time - previous.time > 3 * minute) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        previous = p;
      }
      ctx.stroke();
      if (previous) {
        const x = left + (previous.time - (now - duration)) / duration * (right - left);
        const y = bottom - previous[field] / 100 * (bottom - top);
        ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (!visible.length) summary.textContent = translate('performance_empty');
    else {
      const average = field => Math.round(visible.reduce((sum, p) => sum + p[field], 0) / visible.length);
      summary.textContent = translate('performance_summary', { count: visible.length, cpu: average('cpu'), ram: average('ram') });
    }
  }
  async function sample(force = false) {
    if (!ready || document.hidden || busy) return;
    const last = points[points.length - 1];
    if (!force && last && Date.now() - last.time < minute) return;
    busy = true;
    try {
      const live = await window.api.getLiveMetrics();
      const p = { time: Date.now(), cpu: live?.cpuLoad, ram: live?.ramUsage };
      if (live?.success && valid(p)) {
        session.add(p);
        renderSession();
        if (!last || p.time - last.time >= minute) {
          points = prune([...points, p]);
          save();
        }
        render();
      }
    } catch { /* A missed reading is left as a gap. */ }
    finally { busy = false; }
  }
  document.addEventListener('novapulse:ready', () => { ready = true; sample(true); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sample(); });
  document.querySelector('[data-tab="tab-performance"]')?.addEventListener('click', () => requestAnimationFrame(render));
  range.addEventListener('change', render);
  document.getElementById('session-reset').addEventListener('click', () => {
    session.reset();
    renderSession();
    sample(true);
  });
  exportButton.disabled = true;
  exportButton.addEventListener('click', async () => {
    const since = Date.now() - Number(range.value) * 60 * minute;
    const selected = points.filter(p => p.time >= since);
    if (!selected.length) return;
    exportButton.disabled = true;
    try {
      const result = await window.api.savePerformanceCsv(selected);
      if (result.status !== 'cancelled') {
        exportStatus.hidden = false;
        exportStatus.dataset.i18n = result.status === 'saved' ? 'performance_export_saved' : 'performance_export_failed';
        exportStatus.textContent = translate(exportStatus.dataset.i18n);
      }
    } catch {
      exportStatus.hidden = false;
      exportStatus.dataset.i18n = 'performance_export_failed';
      exportStatus.textContent = translate('performance_export_failed');
    } finally { render(); }
  });
  document.getElementById('performance-clear').addEventListener('click', () => {
    if (!window.confirm(translate('performance_confirm'))) return;
    points = [];
    save();
    render();
  });
  document.addEventListener('novapulse:experience-changed', render);
  document.addEventListener('novapulse:language-changed', () => { renderSession(); render(); });
  new ResizeObserver(render).observe(canvas);
  setInterval(sample, minute);
})();
