/**
 * Renderer-side internationalisation bootstrap.
 *
 * Dictionaries come from src/shared/locales/*.js (loaded by index.html before
 * this file) and the resolution logic is shared with the main process via
 * ../shared/i18n.js. English is the base language and the universal fallback.
 */
(function () {
  'use strict';

  var core = window.NovaI18nCore;
  var i18n = core.createI18n({
    load: function (code) {
      var all = window.NovaLocales || {};
      return all[code] || null;
    }
  });

  // `t` is intentionally global: app.js calls it thousands of times per render.
  window.t = i18n.t;
  window.NovaI18n = {
    t: i18n.t,
    setLang: i18n.setLang,
    getLang: i18n.getLang,
    applyI18n: i18n.applyI18n,
    hasDict: i18n.hasDict,
    isRtl: i18n.isRtl,
    langLabel: i18n.langLabel,
    localeTag: i18n.localeTag,
    LANG_LIST: core.LANG_LIST,
    BASE_LANG: core.BASE_LANG,
    normalizeLocale: core.normalizeLocale
  };

  // Default to English until the real preference is resolved asynchronously.
  i18n.setLang(core.BASE_LANG);
})();