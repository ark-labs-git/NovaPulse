/**
 * Main-process internationalisation bridge.
 *
 * Main owns the native surfaces the renderer cannot translate: message boxes,
 * tray menu, OS notifications and the settings file itself. It therefore needs
 * its own translator, kept in sync with the renderer through
 * `settings:set-language` / `app:language`.
 */
const path = require('path');
const core = require('../shared/i18n.js');

const LOCALES_DIR = path.join(__dirname, '..', 'shared', 'locales');
const dictionaries = Object.create(null);

// Lazily required so unused languages cost nothing at startup.
function loadDict(code) {
  if (dictionaries[code] !== undefined) return dictionaries[code];
  try {
    dictionaries[code] = require(path.join(LOCALES_DIR, code + '.js'));
  } catch (e) {
    console.error('[i18n] cannot load dictionary "' + code + '":', e.message);
    dictionaries[code] = null;
  }
  return dictionaries[code];
}

const i18n = core.createI18n({ load: loadDict });

// English is the universal fallback: if it cannot load, every lookup silently
// degrades to raw keys, so fail loudly at startup instead.
if (!loadDict(core.BASE_LANG)) {
  throw new Error(
    'NovaPulse: base language dictionary missing at ' +
    path.join(LOCALES_DIR, core.BASE_LANG + '.js') +
    ' - run "node tools/build-locales.js".'
  );
}

/** Resolve 'auto' / 'fr-FR' / 'uk-UA' / unknown to a shipped dictionary code. */
function resolveLang(raw) {
  if (!raw || String(raw).trim().toLowerCase() === 'auto') return null;
  const normalized = core.normalizeLocale(raw);
  return normalized && loadDict(normalized) ? normalized : null;
}

/**
 * Applies the language stored in the user settings. Called at startup and
 * whenever the user changes the setting.
 */
async function initFromSettings(getSettings, getSystemLanguage) {
  try {
    const settings = await getSettings();
    let code = resolveLang(settings && settings.language);
    if (!code && getSystemLanguage) {
      try {
        code = resolveLang(await getSystemLanguage());
      } catch {
        // Unsupported or unavailable OS locale: use the base language below.
      }
    }
    return i18n.setLang(code || core.BASE_LANG);
  } catch {
    return i18n.setLang(core.BASE_LANG);
  }
}

function setLang(code) {
  const applied = i18n.setLang(resolveLang(code) || core.BASE_LANG);
  languageListeners.forEach((fn) => {
    try {
      fn(applied);
    } catch (e) {
      console.error('[i18n] language listener failed:', e.message);
    }
  });
  return applied;
}

/**
 * Native surfaces built at startup (tray menu, notifications) must be rebuilt
 * when the language changes, so they subscribe here instead of re-reading
 * settings.
 */
const languageListeners = [];

function onLanguageChanged(listener) {
  languageListeners.push(listener);
  return () => {
    const i = languageListeners.indexOf(listener);
    if (i !== -1) languageListeners.splice(i, 1);
  };
}

module.exports = {
  mt: i18n.t,             // main-process translate
  setLang,
  resolveLang,
  onLanguageChanged,
  getLang: i18n.getLang,
  localeTag: i18n.localeTag,
  isRtl: i18n.isRtl,
  initFromSettings,
  langLabel: i18n.langLabel,
  hasDict: i18n.hasDict,
  LANG_LIST: core.LANG_LIST,
  BASE_LANG: core.BASE_LANG,
  normalizeLocale: core.normalizeLocale
};
