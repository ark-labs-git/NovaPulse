const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '../renderer/startup.js'), 'utf8');

function createStartup() {
  const elements = {};
  for (const id of ['startup-screen', 'startup-status', 'startup-progress', 'startup-count', 'startup-continue']) {
    elements[id] = {
      dataset: {}, hidden: id === 'startup-continue', listeners: {},
      addEventListener(name, fn) { this.listeners[name] = fn; }
    };
  }
  const layout = { inert: true };
  const events = [];
  let watchdog;
  const document = {
    getElementById: (id) => elements[id],
    querySelector: () => layout,
    body: { classList: { remove: (name) => events.push(name) } },
    dispatchEvent: (event) => events.push(event.type)
  };
  const window = { NovaI18n: { t: (key) => key } };
  vm.runInNewContext(source, {
    document, window, Event: class { constructor(type) { this.type = type; } },
    setTimeout: (fn) => { watchdog = fn; return 1; }, clearTimeout: () => {}
  });
  return { elements, layout, events, run: window.NovaStartup.run, watchdog: () => watchdog() };
}

async function main() {
  const success = createStartup();
  const order = [];
  await success.run([
    ['first', async () => { order.push(1); }],
    ['second', async () => { order.push(2); }]
  ]);
  assert.deepStrictEqual(order, [1, 2]);
  assert.strictEqual(success.elements['startup-progress'].value, 2);
  assert.strictEqual(success.layout.inert, false);
  assert(success.events.includes('novapulse:ready'));

  const partial = createStartup();
  await partial.run([['failed', async () => false]]);
  assert.strictEqual(partial.layout.inert, true);
  assert.strictEqual(partial.elements['startup-continue'].hidden, false);
  partial.elements['startup-continue'].listeners.click();
  assert.strictEqual(partial.layout.inert, false);

  const slow = createStartup();
  slow.watchdog();
  assert.strictEqual(slow.elements['startup-status'].textContent, 'startup_waiting');
  assert.strictEqual(slow.elements['startup-continue'].hidden, false);
  console.log('Startup tests passed.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
