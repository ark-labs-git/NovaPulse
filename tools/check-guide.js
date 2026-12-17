/**
 * Consistency check for download-guide/guide.js.
 *
 * Runs the guide in a tiny mocked browser context and verifies that every
 * language exposes exactly the same keys as the English baseline.
 *
 * Usage: node tools/check-guide.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const file = path.join(__dirname, '..', 'download-guide', 'guide.js');
const source = fs.readFileSync(file, 'utf8');

const store = Object.create(null);
const fakeElement = () => ({
  value: '',
  textContent: '',
  appendChild() {},
  setAttribute() {},
  addEventListener() {}
});
const document = {
  documentElement: {},
  title: '',
  getElementById: () => fakeElement(),
  createElement: () => fakeElement(),
  querySelectorAll: () => []
};
const window = {
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  }
};
const context = {
  window,
  document,
  navigator: { languages: ['fr-FR', 'en'], language: 'fr-FR' },
  console
};
context.globalThis = context;

vm.runInNewContext(source, context, { filename: 'guide.js' });

const guide = window.NovaGuide;
if (!guide) throw new Error('guide.js did not expose window.NovaGuide');

const languages = guide.LANG_LIST.map((l) => l.code);
const baseline = Object.keys(guide.I18N.en);
let failed = false;

// Detection: French browser must resolve to French.
if (guide.detectLanguage() !== 'fr') {
  console.error('detectLanguage() expected "fr", got "' + guide.detectLanguage() + '"');
  failed = true;
}

for (const code of languages) {
  const dict = guide.I18N[code];
  if (!dict) {
    console.error('missing dictionary: ' + code);
    failed = true;
    continue;
  }
  const keys = Object.keys(dict);
  const missing = baseline.filter((k) => dict[k] === undefined);
  const extra = keys.filter((k) => baseline.indexOf(k) === -1);
  const empty = keys.filter((k) => !String(dict[k]).trim());
  if (missing.length || extra.length || empty.length) {
    failed = true;
    console.error(
      code + ': missing=' + missing.length +
      ' extra=' + extra.length +
      ' empty=' + empty.length +
      (missing.length ? ' [' + missing.join(', ') + ']' : '') +
      (extra.length ? ' [' + extra.join(', ') + ']' : '')
    );
  } else {
    console.log(code + ': ' + keys.length + ' keys OK');
  }
}

if (languages.length < 17) {
  console.error('expected at least 17 languages, got ' + languages.length);
  failed = true;
}

if (failed) process.exitCode = 1;
else console.log('\nAll ' + languages.length + ' guide languages are complete.');
