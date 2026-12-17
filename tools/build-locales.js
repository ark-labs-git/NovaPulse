/**
 * Generates the UMD locale modules consumed at runtime.
 *
 *   src/shared/locales/<lang>.json   <- source of truth, hand-edited
 *   src/shared/locales/<lang>.js     <- generated, loaded by main (require) and renderer (script)
 *
 * Usage: node tools/build-locales.js
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'src', 'shared', 'locales');

const LANGS = fs.readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''));

let total = 0;
for (const lang of LANGS) {
  const jsonPath = path.join(DIR, lang + '.json');
  const dict = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

  const header = '// GENERATED FILE - do not edit. Source: locales/' + lang + '.json\n';
  const body =
    "(function (root, factory) {\n" +
    "  var dict = factory();\n" +
    "  if (typeof module !== 'undefined' && module.exports) module.exports = dict;\n" +
    "  root.NovaLocales = root.NovaLocales || {};\n" +
    "  root.NovaLocales['" + lang + "'] = dict;\n" +
    "})(typeof globalThis !== 'undefined' ? globalThis : this, function () {\n" +
    "  return " + JSON.stringify(dict, null, 2).split('\n').join('\n  ') + ";\n" +
    "});\n";

  fs.writeFileSync(path.join(DIR, lang + '.js'), header + body, 'utf8');
  total += Object.keys(dict).length;
  process.stdout.write(lang + ':' + Object.keys(dict).length + '  ');
}

const en = JSON.parse(fs.readFileSync(path.join(DIR, 'en.json'), 'utf8'));
const enKeys = Object.keys(en);
const report = [];
for (const lang of LANGS) {
  if (lang === 'en') continue;
  const d = JSON.parse(fs.readFileSync(path.join(DIR, lang + '.json'), 'utf8'));
  const missing = enKeys.filter((k) => d[k] === undefined);
  report.push(lang + ': ' + (enKeys.length - missing.length) + '/' + enKeys.length +
    (missing.length ? ' (missing ' + missing.length + ')' : ''));
}
console.log('\n\nen keys: ' + enKeys.length + '\n' + report.join('\n'));