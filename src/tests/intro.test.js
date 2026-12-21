const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../renderer/intro.js'), 'utf8');

function createIntro(initial = {}) {
  const storage = { ...initial };
  const timers = new Map();
  let timerId = 0;
  const element = () => ({
    dataset: {}, hidden: false, listeners: {}, isConnected: true,
    classList: { toggle() {} },
    addEventListener(name, fn) { this.listeners[name] = fn; },
    focus() { this.focused = true; }
  });
  const ids = ['intro-dialog', 'intro-skip', 'intro-next', 'intro-progress',
    'intro-progress-count', 'intro-preview-note', 'intro-step-count', 'btn-replay-intro'];
  const elements = Object.fromEntries(ids.map(id => [id, element()]));
  const sections = Array.from({ length: 4 }, element);
  const steps = Array.from({ length: 4 }, element);
  const dialog = elements['intro-dialog'];
  dialog.querySelectorAll = selector => selector === '[data-intro-copy]' ? sections : steps;
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  const focus = element();
  const window = { NovaI18n: { t: key => key } };
  const schedule = fn => { timers.set(++timerId, fn); return timerId; };
  vm.runInNewContext(source, {
    window, document: { getElementById: id => elements[id], activeElement: focus },
    localStorage: { getItem: key => storage[key] || null, setItem: (key, value) => { storage[key] = value; } },
    setTimeout: schedule, setInterval: schedule,
    clearTimeout: id => timers.delete(id), clearInterval: id => timers.delete(id)
  });
  return { api: window.NovaIntro, elements, dialog, storage, sections, focus };
}

async function main() {
  const intro = createIntro();
  intro.api.updateProgress(2, 6);
  const startup = intro.api.beginStartup();
  assert(intro.dialog.open);
  assert.strictEqual(intro.elements['intro-progress'].value, 2);
  intro.elements['intro-next'].listeners.click();
  intro.elements['intro-next'].listeners.click();
  assert.strictEqual(intro.dialog.dataset.stage, '2');
  intro.api.updateProgress(5, 6);
  assert.strictEqual(intro.elements['intro-progress'].value, 5);
  intro.elements['intro-skip'].listeners.click();
  await startup;
  assert(!intro.dialog.open);
  assert.strictEqual(intro.storage.novapulse_intro_seen_v1, '1');
  await intro.api.beginStartup();
  assert(!intro.dialog.open);
  intro.elements['btn-replay-intro'].listeners.click();
  assert(intro.dialog.open);
  intro.elements['intro-next'].listeners.click();
  intro.elements['intro-next'].listeners.click();
  assert.strictEqual(intro.elements['intro-preview-note'].hidden, false);
  intro.dialog.listeners.cancel({ preventDefault() {} });
  assert(intro.focus.focused);
  assert(!intro.dialog.open);
  const existing = createIntro({ novapulse_experience_v1: '{"mode":"simple"}' });
  await existing.api.beginStartup();
  assert(!existing.dialog.open);
  console.log('Introduction tests passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
