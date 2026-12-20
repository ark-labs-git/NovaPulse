// Check the source dictionaries for missing keys, changed placeholders and
// untranslated sentences. Product names and technical abbreviations may match.
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'src', 'shared', 'locales');
const read = (lang) => JSON.parse(fs.readFileSync(path.join(dir, lang + '.json'), 'utf8'));
const base = read('en');
const placeholders = (value) => (String(value).match(/\{[a-zA-Z0-9_]+\}/g) || []).sort().join('|');
const allowed = new Set(['drv_open_wu', 'drv_open_dm']);
let issues = 0;
for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json') && name !== 'en.json')) {
  const dict = read(file.slice(0, -5));
  for (const [key, value] of Object.entries(base)) {
    const translated = dict[key];
    if (typeof translated !== 'string' || placeholders(translated) !== placeholders(value) ||
        (translated === value && value.length >= 20 && /\b[a-zA-Z]{3,}\s+[a-zA-Z]{3,}\b/.test(value) && !allowed.has(key))) {
      console.error(file + ': ' + key);
      issues++;
    }
  }
}
if (issues) process.exitCode = 1;
else console.log('Locale values and placeholders OK.');
