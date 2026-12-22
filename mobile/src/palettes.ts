export type Palette = 'monochrome' | 'gold' | 'champagne' | 'platinum' | 'midnight' | 'emerald' | 'bordeaux';
export type PaletteMode = 'dark' | 'light';

export const paletteIds: Palette[] = [
  'monochrome', 'gold', 'champagne', 'platinum', 'midnight', 'emerald', 'bordeaux'
];

const definitions: Record<Exclude<Palette, 'monochrome'>, Record<PaletteMode, { bg: string; text: string; accent: string }>> = {
  gold: {
    dark: { bg: '#000000', text: '#f5f5f5', accent: '#d4af37' },
    light: { bg: '#ffffff', text: '#0a0a0a', accent: '#b8962e' }
  },
  champagne: {
    dark: { bg: '#0c0b09', text: '#efe9df', accent: '#c9a227' },
    light: { bg: '#faf7f2', text: '#1c1915', accent: '#a8891f' }
  },
  platinum: {
    dark: { bg: '#0a0a0c', text: '#eaeaef', accent: '#b8b8c4' },
    light: { bg: '#f5f5f7', text: '#111114', accent: '#6f6f7c' }
  },
  midnight: {
    dark: { bg: '#05070d', text: '#e8edf4', accent: '#7ba3c4' },
    light: { bg: '#f4f6f9', text: '#0d1118', accent: '#3d6485' }
  },
  emerald: {
    dark: { bg: '#040806', text: '#e6f0eb', accent: '#4d9a78' },
    light: { bg: '#f6faf7', text: '#0f1412', accent: '#236349' }
  },
  bordeaux: {
    dark: { bg: '#0a0608', text: '#f2e8ea', accent: '#c45c6e' },
    light: { bg: '#faf6f6', text: '#1a0f12', accent: '#8c2f3f' }
  }
};

const monochrome: Record<PaletteMode, Record<string, string>> = {
  dark: {
    '--bg-deep': '#050507', '--bg-subtle': '#0c0c0f', '--bg-card': '#131317', '--bg-card-hover': '#19191f',
    '--border-dim': '#202026', '--border-light': '#34343e', '--border-bright': '#ffffff',
    '--text-white': '#ffffff', '--text-gray': '#a2a2ad', '--text-dim': '#82828f',
    '--glow-faint': 'rgba(255, 255, 255, 0.03)', '--glow-soft': 'rgba(255, 255, 255, 0.08)',
    '--glow-sm': 'rgba(255, 255, 255, 0.15)', '--glow-md': 'rgba(255, 255, 255, 0.22)',
    '--glow-lg': 'rgba(255, 255, 255, 0.3)', '--glow-max': 'rgba(255, 255, 255, 0.45)',
    '--glow-ring': 'rgba(255, 255, 255, 0.9)', '--shadow-soft': '0 2px 10px rgba(0, 0, 0, 0.35)',
    '--shadow-card': '0 4px 18px rgba(0, 0, 0, 0.4)', '--shadow-float': '0 10px 34px rgba(0, 0, 0, 0.5)',
    '--hero-grad-a': '#141419', '--hero-grad-b': '#0c0c10', '--inverse-bg': '#ffffff', '--inverse-fg': '#000000',
    '--inverse-bg-hover': '#ececed', '--accent': '#ffffff', '--accent-soft': 'rgba(255, 255, 255, 0.08)',
    '--accent-border': 'rgba(255, 255, 255, 0.15)'
  },
  light: {
    '--bg-deep': '#e9edf3', '--bg-subtle': '#f4f6fa', '--bg-card': '#ffffff', '--bg-card-hover': '#f0f4f9',
    '--border-dim': '#dde3ec', '--border-light': '#eaeff6', '--border-bright': '#b9c4d4',
    '--text-white': '#101826', '--text-gray': '#4b5768', '--text-dim': '#616a7d',
    '--glow-faint': 'rgba(16, 24, 38, 0.03)', '--glow-soft': 'rgba(16, 24, 38, 0.06)',
    '--glow-sm': 'rgba(16, 24, 38, 0.09)', '--glow-md': 'rgba(16, 24, 38, 0.13)',
    '--glow-lg': 'rgba(16, 24, 38, 0.16)', '--glow-max': 'rgba(16, 24, 38, 0.2)',
    '--glow-ring': 'rgba(16, 24, 38, 0.45)', '--shadow-soft': '0 2px 10px rgba(15, 23, 42, 0.07)',
    '--shadow-card': '0 6px 20px rgba(15, 23, 42, 0.09)', '--shadow-float': '0 14px 40px rgba(15, 23, 42, 0.13)',
    '--hero-grad-a': '#ffffff', '--hero-grad-b': '#e8edf5', '--inverse-bg': '#101826', '--inverse-fg': '#ffffff',
    '--inverse-bg-hover': '#1c2740', '--accent': '#101826', '--accent-soft': 'rgba(16, 24, 38, 0.08)',
    '--accent-border': 'rgba(16, 24, 38, 0.15)'
  }
};

const shadows = {
  dark: {
    '--shadow-soft': '0 2px 10px rgba(0, 0, 0, 0.35)', '--shadow-card': '0 4px 18px rgba(0, 0, 0, 0.4)',
    '--shadow-float': '0 10px 34px rgba(0, 0, 0, 0.5)'
  },
  light: {
    '--shadow-soft': '0 2px 10px rgba(15, 23, 42, 0.07)', '--shadow-card': '0 6px 20px rgba(15, 23, 42, 0.09)',
    '--shadow-float': '0 14px 40px rgba(15, 23, 42, 0.13)'
  }
};
const glowNames = ['--glow-faint', '--glow-soft', '--glow-sm', '--glow-md', '--glow-lg', '--glow-max', '--glow-ring'];
const glowAlphas = [0.03, 0.08, 0.15, 0.22, 0.3, 0.45, 0.9];

function parseHex(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!match) return null;
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function mix(from: string, to: string, weight: number): string {
  const a = parseHex(from), b = parseHex(to);
  if (!a || !b) return from;
  const w = Math.max(0, Math.min(1, Number(weight) || 0));
  return '#' + a.map((channel, index) => Math.round(channel + (b[index] - channel) * w)
    .toString(16).padStart(2, '0')).join('');
}

function rgba(hex: string, alpha: number): string {
  const rgb = parseHex(hex);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : `rgba(255, 255, 255, ${alpha})`;
}

function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const channel = (byte: number) => {
    const value = byte / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

function contrastText(hex: string): string {
  return luminance(hex) > 0.179 ? '#000000' : '#ffffff';
}

export function normalizePalette(value: unknown): Palette {
  if (value === 'mono') return 'monochrome';
  if (value === 'blue') return 'midnight';
  if (value === 'green') return 'emerald';
  return typeof value === 'string' && (paletteIds as string[]).includes(value) ? value as Palette : 'monochrome';
}

export function paletteSwatch(id: Palette): { bg: string; accent: string } {
  if (id === 'monochrome') return { bg: '#131317', accent: '#ffffff' };
  const colors = definitions[id].dark;
  return { bg: colors.bg, accent: colors.accent };
}

export function paletteTokens(id: Palette, mode: PaletteMode): Record<string, string> {
  if (id === 'monochrome') return { ...monochrome[mode] };
  const colors = definitions[id][mode];
  const accentInk = contrastText(colors.accent);
  const hover = mix(colors.accent, mode === 'dark' ? '#ffffff' : '#000000', mode === 'dark' ? 0.12 : 0.1);
  const result: Record<string, string> = {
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
  for (let i = 0; i < glowNames.length; i++) result[glowNames[i]] = rgba(colors.accent, glowAlphas[i]);
  return { ...result, ...shadows[mode] };
}

export function highContrastTokens(tokens: Record<string, string>, mode: PaletteMode): Record<string, string> {
  return {
    ...tokens,
    '--text-white': mode === 'light' ? '#000000' : '#ffffff',
    '--text-gray': mode === 'light' ? '#202020' : '#eeeeee',
    '--text-dim': mode === 'light' ? '#333333' : '#d3d3d3',
    '--border-light': mode === 'light' ? '#626262' : '#a7a7a7',
    '--border-dim': '#777777'
  };
}
