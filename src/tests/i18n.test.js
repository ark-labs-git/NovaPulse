// Smoke test for the shared i18n core: main (CommonJS) and renderer (UMD) paths.
const path = require('path');
const assert = require('assert');

const core = require(path.join(__dirname, '../shared/i18n.js'))
const main = require(path.join(__dirname, '../main/i18n.js'));

let pass = 0;
const fail = [];
function check(name, fn) {
  try { fn(); pass++; console.log('  OK  ' + name); }
  catch (e) { fail.push(name + ' -> ' + e.message); console.log('  FAIL ' + name + ': ' + e.message); }
}

console.log('Test: shared core (main process)');

check('LANG_LIST ships 17 languages', () => {
  assert.strictEqual(core.LANG_LIST.length, 17);
});

check('every listed language has a dictionary on disk', () => {
  for (const l of core.LANG_LIST) {
    assert.ok(main.hasDict(l.code), 'missing dictionary: ' + l.code);
  }
});

check('every dictionary has every English key', () => {
  const en = require(path.join(__dirname, '../shared/locales/en.js'));
  const enKeys = Object.keys(en);
  for (const l of core.LANG_LIST) {
    const d = require(path.join(__dirname, '../shared/locales/' + l.code + '.js'));
    for (const k of enKeys) {
      assert.ok(d[k] != null, l.code + ' is missing key ' + k);
    }
  }
});

check('no key leaks for every language', () => {
  const en = require(path.join(__dirname, '../shared/locales/en.js'));
  for (const l of core.LANG_LIST) {
    main.setLang(l.code);
    for (const k of Object.keys(en)) {
      const out = main.mt(k);
      assert.notStrictEqual(out, k, l.code + ' leaks raw key ' + k);
      assert.ok(typeof out === 'string' && out.length > 0, l.code + ' empty for ' + k);
    }
  }
});

check('English is the default before any explicit choice', () => {
  main.setLang('xx-YY');
  assert.strictEqual(main.getLang(), 'en');
});

check('normalizeLocale maps BCP-47 tags and rejects unknowns', () => {
  assert.strictEqual(main.normalizeLocale('fr-FR'), 'fr');
  assert.strictEqual(main.normalizeLocale('uk_UA'), 'uk');
  assert.strictEqual(main.normalizeLocale('zh-Hans-CN'), 'zh');
  assert.strictEqual(main.normalizeLocale('pt-BR'), 'pt');
  assert.strictEqual(main.normalizeLocale('xx'), null);
  assert.strictEqual(main.normalizeLocale(''), null);
});

check('interpolation substitutes every placeholder', () => {
  main.setLang('en');
  assert.strictEqual(
    main.mt('reg_repaired_count', { count: 3 }),
    '3 registry issue(s) repaired. Backup available on the Desktop.'
  );
  assert.strictEqual(
    main.mt('reg_issue_apppath_desc', { name: 'Foo', path: 'C:\\x' }),
    'Application "Foo" not found in "C:\\x"'
  );
});

check('unknown keys fall back to the key name', () => {
  main.setLang('fr');
  assert.strictEqual(main.mt('definitely_not_a_key'), 'definitely_not_a_key');
});

check('Arabic is flagged right-to-left, others are not', () => {
  assert.strictEqual(main.isRtl('ar'), true);
  assert.strictEqual(main.isRtl('en'), false);
  assert.strictEqual(main.isRtl('he'), false);
});

check('setLang notifies subscribers exactly once', () => {
  let hits = 0;
  const off = main.onLanguageChanged(() => { hits++; });
  main.setLang('de');
  main.setLang('es');
  off();
  main.setLang('it');
  assert.strictEqual(hits, 2, 'listener called ' + hits + ' times');
});

check('resolveLang keeps "auto" and rejects unshipped locales', () => {
  assert.strictEqual(main.resolveLang('auto'), null);
  assert.strictEqual(main.resolveLang('fr-CA'), 'fr');
  assert.strictEqual(main.resolveLang('he'), null);
});

check('localeTag produces a usable Intl tag', () => {
  main.setLang('zh');
  assert.strictEqual(main.localeTag(), 'zh-CN');
  main.setLang('fr');
  assert.strictEqual(main.localeTag(), 'fr');
});

check('langLabel returns the endonym', () => {
  assert.strictEqual(main.langLabel('fr'), 'Fran\u00e7ais');
  assert.strictEqual(main.langLabel('uk'), '\u0423\u043a\u0440\u0430\u0457\u043d\u0441\u044c\u043a\u0430');
});

check('a second instance does not share mutable state', () => {
  const isolated = core.createI18n({
    load: (c) => require(path.join(__dirname, '../shared/locales/' + c + '.js'))
  });
  isolated.setLang('ru');
  main.setLang('ja');
  assert.strictEqual(isolated.getLang(), 'ru');
  assert.strictEqual(main.getLang(), 'ja');
});

main.setLang('en');

console.log('\nTest: renderer UMD path');

check('core registers on globalThis for the browser', () => {
  assert.strictEqual(typeof globalThis.NovaI18nCore.createI18n, 'function');
});

check('renderer instance translates without Node require', () => {
  const renderer = globalThis.NovaI18nCore.createI18n({
    load: (c) => require(path.join(__dirname, '../shared/locales/' + c + '.js'))
  });
  renderer.setLang('fr');
  assert.strictEqual(renderer.getLang(), 'fr');
  assert.strictEqual(renderer.t('common_cancel'), 'Annuler');
});

console.log('\n' + pass + ' passed, ' + fail.length + ' failed');
if (fail.length) { fail.forEach(f => console.log('  - ' + f)); process.exit(1); }