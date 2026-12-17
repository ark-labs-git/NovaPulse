/**
 * NOVA PULSE PC - shared internationalisation core.
 *
 * Works both as a CommonJS module (Electron main process) and as a plain browser
 * script (renderer), where the dictionaries are pre-loaded into
 * `globalThis.NovaLocales` by the per-language files in ./locales/.
 *
 * English is the single source of truth: it is the base language, the fallback
 * for every missing key, and the default when no language is configured.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NovaI18nCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var BASE_LANG = 'en';

  // Language selector content. `native` is intentionally in its own language.
  var LANG_LIST = [
    { code: 'en', native: 'English', english: 'English' },
    { code: 'fr', native: 'Fran\u00e7ais', english: 'French' },
    { code: 'uk', native: '\u0423\u043a\u0440\u0430\u0457\u043d\u0441\u044c\u043a\u0430', english: 'Ukrainian' },
    { code: 'de', native: 'Deutsch', english: 'German' },
    { code: 'es', native: 'Espa\u00f1ol', english: 'Spanish' },
    { code: 'it', native: 'Italiano', english: 'Italian' },
    { code: 'pt', native: 'Portugu\u00eas', english: 'Portuguese' },
    { code: 'nl', native: 'Nederlands', english: 'Dutch' },
    { code: 'pl', native: 'Polski', english: 'Polish' },
    { code: 'tr', native: 'T\u00fcrk\u00e7e', english: 'Turkish' },
    { code: 'ru', native: '\u0420\u0443\u0441\u0441\u043a\u0438\u0439', english: 'Russian' },
    { code: 'ar', native: '\u0627\u0644\u0639\u0631\u0628\u064a\u0629', english: 'Arabic', rtl: true },
    { code: 'hi', native: '\u0939\u093f\u0928\u094d\u0926\u0940', english: 'Hindi' },
    { code: 'ja', native: '\u65e5\u672c\u8a9e', english: 'Japanese' },
    { code: 'ko', native: '\ud55c\uad6d\uc5b4', english: 'Korean' },
    { code: 'zh', native: '\u4e2d\u6587', english: 'Chinese' },
    { code: 'sv', native: 'Svenska', english: 'Swedish' }
  ];

  var RTL_LANGS = LANG_LIST.filter(function (l) { return l.rtl; })
    .map(function (l) { return l.code; });

  function langMeta(code) {
    for (var i = 0; i < LANG_LIST.length; i++) {
      if (LANG_LIST[i].code === code) return LANG_LIST[i];
    }
    return null;
  }

  function isRtl(code) {
    return RTL_LANGS.indexOf(code) !== -1;
  }

  /**
   * Maps a raw OS/BCP-47 tag to a dictionary we actually ship.
   * 'fr-FR' -> 'fr', 'uk-UA' -> 'uk', 'zh-Hans-CN' -> 'zh', unknown -> null.
   */
  function normalizeLocale(raw) {
    if (!raw || typeof raw !== 'string') return null;
    var base = raw.toLowerCase().replace(/_/g, '-').split('-')[0];
    return langMeta(base) ? base : null;
  }

  function createI18n(options) {
    var opts = options || {};
    var load = opts.load;                 // function(code) -> dict | undefined
    var current = BASE_LANG;
    var cache = Object.create(null);

    function dictFor(code) {
      if (cache[code]) return cache[code];
      var d = load(code);
      cache[code] = d || null;
      return cache[code];
    }

    function hasDict(code) {
      return !!dictFor(code);
    }

    /** selected -> english -> key. Never leaks a raw key when english exists. */
    function t(key, params) {
      var str = (dictFor(current) || {})[key];
      if (str == null) str = (dictFor(BASE_LANG) || {})[key];
      if (str == null) return key;
      if (params) {
        Object.keys(params).forEach(function (k) {
          str = String(str).split('{' + k + '}').join(String(params[k]));
        });
      }
      return str;
    }

    function setLang(code) {
      current = hasDict(code) ? code : BASE_LANG;
      var html = typeof document !== 'undefined' ? document.documentElement : null;
      if (html) {
        html.setAttribute('lang', current);
        html.setAttribute('dir', isRtl(current) ? 'rtl' : 'ltr');
      }
      return current;
    }

    function getLang() { return current; }

    /** Reads the optional data-i18n-args='{"k":"v"}' interpolation payload. */
    function argsOf(el) {
      var raw = el.getAttribute('data-i18n-args');
      if (!raw) return undefined;
      try { return JSON.parse(raw); } catch (e) { return undefined; }
    }

    /** Translates every [data-i18n*] element under `scope`. */
    function applyI18n(scope) {
      var root = scope || (typeof document !== 'undefined' ? document : null);
      if (!root || !root.querySelectorAll) return;
      root.querySelectorAll('[data-i18n]').forEach(function (el) {
        el.textContent = t(el.getAttribute('data-i18n'), argsOf(el));
      });
      root.querySelectorAll('[data-i18n-ph]').forEach(function (el) {
        el.setAttribute('placeholder', t(el.getAttribute('data-i18n-ph')));
      });
      root.querySelectorAll('[data-i18n-title]').forEach(function (el) {
        el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
      });
      root.querySelectorAll('[data-i18n-html]').forEach(function (el) {
        el.innerHTML = t(el.getAttribute('data-i18n-html'));
      });
    }

    /** Human-readable name of a language code, in that language. */
    function langLabel(code) {
      var m = langMeta(code);
      return m ? m.native : code;
    }

    /**
   * BCP-47 tag for the current language, for `toLocaleDateString` & friends.
   * Arabic gets an explicit tag so its calendar/number formatting is stable.
   */
  function localeTag(code) {
    var c = code || current;
    return c === 'zh' ? 'zh-CN' : c;
  }

  return {
      t: t,
      setLang: setLang,
      getLang: getLang,
      applyI18n: applyI18n,
      hasDict: hasDict,
      isRtl: isRtl,
      langLabel: langLabel,
      normalizeLocale: normalizeLocale,
      localeTag: localeTag,
      langList: LANG_LIST,
      BASE_LANG: BASE_LANG,
      baseLang: BASE_LANG
    };
  }

  return {
    LANG_LIST: LANG_LIST,
    BASE_LANG: BASE_LANG,
    langMeta: langMeta,
    isRtl: isRtl,
    normalizeLocale: normalizeLocale,
    createI18n: createI18n
  };
});