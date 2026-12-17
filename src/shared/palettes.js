/**
 * NOVA PULSE PC - shared colour palettes.
 *
 * Monochrome is the default palette and reproduces the original black-and-white
 * theme exactly. The colour palettes mirror the premium presets used by ARK
 * Search: each one supplies a background, a text colour and an accent for the
 * dark and light modes, and the derived tokens below tint every surface.
 *
 * Works as a CommonJS module (main process, tests) and as a plain browser script
 * (renderer + floating quick panel).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NovaPalettes = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_PALETTE = 'monochrome';

  var PALETTES = [
    {
      id: 'monochrome',
      labelKey: 'palette_monochrome',
      dark: { bg: '#131317', text: '#ffffff', accent: '#ffffff' },
      light: { bg: '#ffffff', text: '#101826', accent: '#101826' }
    },
    {
      id: 'gold',
      labelKey: 'palette_gold',
      dark: { bg: '#000000', text: '#f5f5f5', accent: '#d4af37' },
      light: { bg: '#ffffff', text: '#0a0a0a', accent: '#b8962e' }
    },
    {
      id: 'champagne',
      labelKey: 'palette_champagne',
      dark: { bg: '#0c0b09', text: '#efe9df', accent: '#c9a227' },
      light: { bg: '#faf7f2', text: '#1c1915', accent: '#a8891f' }
    },
    {
      id: 'platinum',
      labelKey: 'palette_platinum',
      dark: { bg: '#0a0a0c', text: '#eaeaef', accent: '#b8b8c4' },
      light: { bg: '#f5f5f7', text: '#111114', accent: '#6f6f7c' }
    },
    {
      id: 'midnight',
      labelKey: 'palette_midnight',
      dark: { bg: '#05070d', text: '#e8edf4', accent: '#7ba3c4' },
      light: { bg: '#f4f6f9', text: '#0d1118', accent: '#3d6485' }
    },
    {
      id: 'emerald',
      labelKey: 'palette_emerald',
      dark: { bg: '#040806', text: '#e6f0eb', accent: '#4d9a78' },
      light: { bg: '#f6faf7', text: '#0f1412', accent: '#236349' }
    },
    {
      id: 'bordeaux',
      labelKey: 'palette_bordeaux',
      dark: { bg: '#0a0608', text: '#f2e8ea', accent: '#c45c6e' },
      light: { bg: '#faf6f6', text: '#1a0f12', accent: '#8c2f3f' }
    }
  ];

  // The original theme, kept verbatim so selecting Monochrome is pixel-perfect.
  var MONOCHROME_TOKENS = {
    dark: {
      '--bg-deep': '#050507',
      '--bg-subtle': '#0c0c0f',
      '--bg-card': '#131317',
      '--bg-card-hover': '#19191f',
      '--border-dim': '#202026',
      '--border-light': '#34343e',
      '--border-bright': '#ffffff',
      '--text-white': '#ffffff',
      '--text-gray': '#a2a2ad',
      '--text-dim': '#82828f',
      '--glow-faint': 'rgba(255, 255, 255, 0.03)',
      '--glow-soft': 'rgba(255, 255, 255, 0.08)',
      '--glow-sm': 'rgba(255, 255, 255, 0.15)',
      '--glow-md': 'rgba(255, 255, 255, 0.22)',
      '--glow-lg': 'rgba(255, 255, 255, 0.3)',
      '--glow-max': 'rgba(255, 255, 255, 0.45)',
      '--glow-ring': 'rgba(255, 255, 255, 0.9)',
      '--shadow-soft': '0 2px 10px rgba(0, 0, 0, 0.35)',
      '--shadow-card': '0 4px 18px rgba(0, 0, 0, 0.4)',
      '--shadow-float': '0 10px 34px rgba(0, 0, 0, 0.5)',
      '--hero-grad-a': '#141419',
      '--hero-grad-b': '#0c0c10',
      '--inverse-bg': '#ffffff',
      '--inverse-fg': '#000000',
      '--inverse-bg-hover': '#ececed',
      '--accent': '#ffffff',
      '--accent-soft': 'rgba(255, 255, 255, 0.08)',
      '--accent-border': 'rgba(255, 255, 255, 0.15)'
    },
    light: {
      '--bg-deep': '#e9edf3',
      '--bg-subtle': '#f4f6fa',
      '--bg-card': '#ffffff',
      '--bg-card-hover': '#f0f4f9',
      '--border-dim': '#dde3ec',
      '--border-light': '#eaeff6',
      '--border-bright': '#b9c4d4',
      '--text-white': '#101826',
      '--text-gray': '#4b5768',
      '--text-dim': '#616a7d',
      '--glow-faint': 'rgba(16, 24, 38, 0.03)',
      '--glow-soft': 'rgba(16, 24, 38, 0.06)',
      '--glow-sm': 'rgba(16, 24, 38, 0.09)',
      '--glow-md': 'rgba(16, 24, 38, 0.13)',
      '--glow-lg': 'rgba(16, 24, 38, 0.16)',
      '--glow-max': 'rgba(16, 24, 38, 0.2)',
      '--glow-ring': 'rgba(16, 24, 38, 0.45)',
      '--shadow-soft': '0 2px 10px rgba(15, 23, 42, 0.07)',
      '--shadow-card': '0 6px 20px rgba(15, 23, 42, 0.09)',
      '--shadow-float': '0 14px 40px rgba(15, 23, 42, 0.13)',
      '--hero-grad-a': '#ffffff',
      '--hero-grad-b': '#e8edf5',
      '--inverse-bg': '#101826',
      '--inverse-fg': '#ffffff',
      '--inverse-bg-hover': '#1c2740',
      '--accent': '#101826',
      '--accent-soft': 'rgba(16, 24, 38, 0.08)',
      '--accent-border': 'rgba(16, 24, 38, 0.15)'
    }
  };

  var SHADOWS = {
    dark: {
      '--shadow-soft': '0 2px 10px rgba(0, 0, 0, 0.35)',
      '--shadow-card': '0 4px 18px rgba(0, 0, 0, 0.4)',
      '--shadow-float': '0 10px 34px rgba(0, 0, 0, 0.5)'
    },
    light: {
      '--shadow-soft': '0 2px 10px rgba(15, 23, 42, 0.07)',
      '--shadow-card': '0 6px 20px rgba(15, 23, 42, 0.09)',
      '--shadow-float': '0 14px 40px rgba(15, 23, 42, 0.13)'
    }
  };

  var GLOW_ALPHAS = [0.03, 0.08, 0.15, 0.22, 0.3, 0.45, 0.9];
  var GLOW_NAMES = ['--glow-faint', '--glow-soft', '--glow-sm', '--glow-md', '--glow-lg', '--glow-max', '--glow-ring'];

  var BY_ID = {};
  for (var i = 0; i < PALETTES.length; i++) BY_ID[PALETTES[i].id] = PALETTES[i];

  function clampByte(value) {
    return Math.max(0, Math.min(255, Math.round(value)));
  }

  function parseHex(hex) {
    var match = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!match) return null;
    var value = parseInt(match[1], 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  }

  function byteToHex(value) {
    var out = clampByte(value).toString(16);
    return out.length === 1 ? '0' + out : out;
  }

  function toHex(rgb) {
    return '#' + byteToHex(rgb[0]) + byteToHex(rgb[1]) + byteToHex(rgb[2]);
  }

  /** Mix `to` into `from`; weight is how much of `to` (0..1) is used. */
  function mix(from, to, weight) {
    var a = parseHex(from);
    var b = parseHex(to);
    if (!a || !b) return from;
    var w = Math.max(0, Math.min(1, Number(weight) || 0));
    return toHex([
      a[0] + (b[0] - a[0]) * w,
      a[1] + (b[1] - a[1]) * w,
      a[2] + (b[2] - a[2]) * w
    ]);
  }

  function rgba(hex, alpha) {
    var rgb = parseHex(hex);
    if (!rgb) return 'rgba(255, 255, 255, ' + alpha + ')';
    return 'rgba(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ', ' + alpha + ')';
  }

  function channelLuminance(channel) {
    var value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
  }

  function luminance(hex) {
    var rgb = parseHex(hex);
    if (!rgb) return 0;
    return 0.2126 * channelLuminance(rgb[0]) +
      0.7152 * channelLuminance(rgb[1]) +
      0.0722 * channelLuminance(rgb[2]);
  }

  /** Black or white, whichever reads best on top of `hex`. */
  function contrastText(hex) {
    return luminance(hex) > 0.179 ? '#000000' : '#ffffff';
  }

  function normalize(id) {
    return BY_ID[id] ? id : DEFAULT_PALETTE;
  }

  function get(id) {
    return BY_ID[normalize(id)];
  }

  /**
   * CSS custom properties for one palette + theme combination. Everything the
   * monochrome sheet defines at the token level is returned, so the renderer can
   * swap palettes by writing inline properties on <body> without fighting the
   * `theme-light` class (inline wins, and every theme-aware token is included).
   */
  function tokens(id, theme) {
    var palette = get(id);
    var mode = theme === 'light' ? 'light' : 'dark';
    if (palette.id === 'monochrome') {
      var mono = {};
      var monoSource = MONOCHROME_TOKENS[mode];
      for (var monoKey in monoSource) {
        if (Object.prototype.hasOwnProperty.call(monoSource, monoKey)) mono[monoKey] = monoSource[monoKey];
      }
      return mono;
    }

    var colors = palette[mode];
    var accentInk = contrastText(colors.accent);
    var hover = mix(colors.accent, mode === 'dark' ? '#ffffff' : '#000000', mode === 'dark' ? 0.12 : 0.1);
    var result = {
      '--bg-deep': colors.bg,
      '--bg-subtle': mix(colors.bg, colors.text, 0.04),
      '--bg-card': mix(colors.bg, colors.text, 0.07),
      '--bg-card-hover': mix(colors.bg, colors.text, 0.11),
      '--border-dim': mix(colors.bg, colors.text, 0.14),
      '--border-light': mix(colors.bg, colors.text, 0.24),
      '--border-bright': colors.accent,
      '--text-white': colors.text,
      '--text-gray': mix(colors.text, colors.bg, 0.34),
      '--text-dim': mix(colors.text, colors.bg, 0.48),
      '--hero-grad-a': mix(colors.bg, colors.text, 0.08),
      '--hero-grad-b': colors.bg,
      '--inverse-bg': colors.accent,
      '--inverse-fg': accentInk,
      '--inverse-bg-hover': hover,
      '--accent': colors.accent,
      '--accent-soft': mix(colors.bg, colors.accent, 0.12),
      '--accent-border': mix(colors.bg, colors.accent, 0.45)
    };
    for (var g = 0; g < GLOW_NAMES.length; g++) {
      result[GLOW_NAMES[g]] = rgba(colors.accent, GLOW_ALPHAS[g]);
    }
    var shadows = SHADOWS[mode];
    for (var shadowKey in shadows) {
      if (Object.prototype.hasOwnProperty.call(shadows, shadowKey)) result[shadowKey] = shadows[shadowKey];
    }
    return result;
  }

  /**
   * Apply a palette to a DOM element (the body by default). Returns the resolved
   * palette descriptor so callers can update their own UI state.
   */
  function apply(id, theme, target) {
    var palette = get(id);
    var values = tokens(palette.id, theme);
    var element = target;
    if (!element && typeof document !== 'undefined') element = document.body;
    if (element && element.style && element.style.setProperty) {
      for (var key in values) {
        if (Object.prototype.hasOwnProperty.call(values, key)) {
          element.style.setProperty(key, values[key]);
        }
      }
      if (element.dataset) element.dataset.palette = palette.id;
    }
    return palette;
  }

  return {
    DEFAULT_PALETTE: DEFAULT_PALETTE,
    PALETTES: PALETTES,
    normalize: normalize,
    get: get,
    tokens: tokens,
    apply: apply,
    mix: mix,
    rgba: rgba,
    contrastText: contrastText,
    parseHex: parseHex,
    luminance: luminance
  };
});
