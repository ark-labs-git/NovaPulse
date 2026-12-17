const fs = require('fs');
const path = require('path');
const { LangConfigurator } = require(path.join(__dirname, '..', 'node_modules', 'app-builder-lib', 'out', 'targets', 'nsis', 'nsisLang.js'));
const { lcid } = require(path.join(__dirname, '..', 'node_modules', 'app-builder-lib', 'out', 'util', 'langs.js'));
const pkg = require(path.join(__dirname, '..', 'package.json'));

const lc = new LangConfigurator(pkg.build.nsis);
console.log('displayLanguageSelector: ' + pkg.build.nsis.displayLanguageSelector);
console.log('multiLanguageInstaller: ' + pkg.build.nsis.multiLanguageInstaller);
console.log('isMultiLang: ' + lc.isMultiLang);
console.log('resolved languages (' + lc.langs.length + '): ' + lc.langs.join(', '));

const allowed = new Set(require(path.join(__dirname, '..', 'node_modules', 'app-builder-lib', 'out', 'util', 'langs.js')).bundledLanguages);
const bad = pkg.build.nsis.installerLanguages.filter((l) => !allowed.has(l));

const problems = [];
if (bad.length) {
  problems.push('Unsupported installer languages: ' + bad.join(', '));
}
if (pkg.build.nsis.displayLanguageSelector !== false) {
  problems.push('displayLanguageSelector must be false: the custom first page replaces the native NSIS language dialog.');
}
if (pkg.build.nsis.multiLanguageInstaller !== true) {
  problems.push('multiLanguageInstaller must be true so every installer language is embedded.');
}

const nsisInclude = path.join(__dirname, '..', 'assets', 'installer.nsh');
const nsis = fs.readFileSync(nsisInclude, 'utf8');

for (const marker of ['customWelcomePage', 'NovaPulseWelcomePageShow', 'NovaPulseLanguageChanged', 'customInit']) {
  if (!nsis.includes(marker)) {
    problems.push('assets/installer.nsh is missing ' + marker + '.');
  }
}

// Same mapping electron-builder uses for `!insertmacro MUI_LANGUAGE "<name>"`.
function nsisLanguageName(langWithRegion) {
  if (langWithRegion === 'zh_CN') return 'SimpChinese';
  if (langWithRegion === 'pt_BR') return 'PortugueseBR';
  if (langWithRegion === 'nb_NO') return 'Norwegian';
  const byLanguage = {
    en: 'ENGLISH',
    fr: 'FRENCH',
    de: 'GERMAN',
    es: 'SPANISHINTERNATIONAL',
    it: 'ITALIAN',
    pt: 'PORTUGUESE',
    nl: 'DUTCH',
    pl: 'POLISH',
    tr: 'TURKISH',
    ru: 'RUSSIAN',
    uk: 'UKRAINIAN',
    ar: 'ARABIC',
    ja: 'JAPANESE',
    ko: 'KOREAN',
    zh: 'SIMPCHINESE',
    sv: 'SWEDISH',
  };
  return byLanguage[langWithRegion.slice(0, 2)];
}

for (const lang of lc.langs) {
  const name = nsisLanguageName(lang);
  if (!name) {
    problems.push('No NSIS language constant mapped for ' + lang + '.');
    continue;
  }
  const defineName = `NP_LANG_${name.toUpperCase()}`;
  const expectedId = lcid[lang];
  if (!nsis.includes(`!define ${defineName} ${expectedId}`)) {
    problems.push(`Missing or incorrect ${defineName} (expected ${expectedId}) in assets/installer.nsh.`);
  }
  for (const key of ['NP_WELCOME_TITLE', 'NP_WELCOME_TEXT', 'NP_LANGUAGE_LABEL']) {
    if (!nsis.includes(`LangString ${key} \${${defineName}}`)) {
      problems.push(`Missing ${key} translation for ${lang} (\${${defineName}}).`);
    }
  }
}

if (problems.length) {
  for (const problem of problems) console.error('ERROR: ' + problem);
  process.exitCode = 1;
} else {
  console.log('All requested installer languages are bundled by NSIS.');
  console.log('Custom first page and all NP_* translations are present.');
}
