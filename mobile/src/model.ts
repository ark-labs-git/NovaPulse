import { normalizePalette, type Palette } from './palettes';

export type Language = 'fr' | 'en';
export type Theme = 'dark' | 'light' | 'system';
export type { Palette } from './palettes';
export type BatteryState = 'charging' | 'full' | 'unplugged' | 'notCharging' | 'unknown';

export type Reading = {
  at: number;
  model: string | null;
  os: string | null;
  memory: number | null;
  battery: number | null;
  batteryState: BatteryState;
  lowPower: boolean | null;
  free: number | null;
  total: number | null;
};

export type Preferences = {
  language: Language;
  theme: Theme;
  palette: Palette;
  introSeen: boolean;
  showBattery: boolean;
  showStorage: boolean;
  showDevice: boolean;
  autoUpdates: boolean;
  largeText: boolean;
  highContrast: boolean;
  simpleMode: boolean;
  alertsEnabled: boolean;
};

export type Benchmark = { at: number; rates: number[] };
export type UpdateCheck = { checkedAt: number; version: string | null };
export type SavedData = { preferences: Preferences; history: Reading[]; benchmarks: Benchmark[]; update: UpdateCheck | null };

export function defaults(locale = 'en'): SavedData {
  return {
    preferences: {
      language: locale.toLowerCase().startsWith('fr') ? 'fr' : 'en',
      theme: 'dark', palette: 'monochrome', introSeen: false,
      showBattery: true, showStorage: true, showDevice: true, autoUpdates: true,
      largeText: false, highContrast: false, simpleMode: false, alertsEnabled: true
    },
    history: [], benchmarks: [], update: null
  };
}

export function batteryPercent(level: number | null): number | null {
  return level !== null && Number.isFinite(level) && level >= 0 && level <= 1
    ? Math.round(level * 100) : null;
}

export function storageUsage(free: number | null, total: number | null): number | null {
  if (free === null || total === null || !Number.isFinite(free) || !Number.isFinite(total) ||
      total <= 0 || free < 0 || free > total) return null;
  return Math.round((total - free) / total * 100);
}

export function formatBytes(bytes: number | null, language: Language): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = bytes === 0 ? 0 : Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** Math.max(0, index);
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value) + ' ' + units[Math.max(0, index)];
}

export function addReading(history: Reading[], reading: Reading): Reading[] {
  return [reading, ...history].slice(0, 30);
}

export function medianRate(rates: number[]): number {
  const sorted = [...rates].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export type Advice = 'storageAdvice' | 'batteryAdvice' | 'noAdvice' | 'noData';
export function recommendations(reading: Reading | null): Advice[] {
  if (!reading) return ['noData'];
  const result: Advice[] = [];
  const usage = storageUsage(reading.free, reading.total);
  if (reading.free !== null && (reading.free < 2 * 1024 ** 3 || (usage !== null && usage >= 90))) {
    result.push('storageAdvice');
  }
  if (reading.battery !== null && reading.battery <= 20 && reading.batteryState === 'unplugged') {
    result.push('batteryAdvice');
  }
  return result.length ? result : [usage === null && reading.battery === null ? 'noData' : 'noAdvice'];
}

// Ignore malformed saved values and keep the app usable after an interrupted write.
export function parseSaved(text: string, locale: string): SavedData {
  const fallback = defaults(locale);
  try {
    const data = JSON.parse(text);
    const p = data?.preferences ?? {};
    return {
      preferences: {
        language: p.language === 'fr' || p.language === 'en' ? p.language : fallback.preferences.language,
        theme: ['dark', 'light', 'system'].includes(p.theme) ? p.theme : 'dark',
        palette: normalizePalette(p.palette),
        introSeen: p.introSeen === true,
        showBattery: typeof p.showBattery === 'boolean' ? p.showBattery : true,
        showStorage: typeof p.showStorage === 'boolean' ? p.showStorage : true,
        showDevice: typeof p.showDevice === 'boolean' ? p.showDevice : true,
        autoUpdates: typeof p.autoUpdates === 'boolean' ? p.autoUpdates : true,
        largeText: p.largeText === true,
        highContrast: p.highContrast === true,
        simpleMode: p.simpleMode === true,
        alertsEnabled: typeof p.alertsEnabled === 'boolean' ? p.alertsEnabled : true
      },
      benchmarks: Array.isArray(data?.benchmarks) ? data.benchmarks.filter((b: Benchmark) =>
        b && Number.isFinite(b.at) && Math.abs(b.at) <= 8.64e15 && Array.isArray(b.rates) &&
        b.rates.length === 3 && b.rates.every(n => typeof n === 'number' && Number.isFinite(n) && n > 0)
      ).slice(0, 30) : [],
      update: data?.update && Number.isFinite(data.update.checkedAt) && data.update.checkedAt > 0 &&
        (data.update.version === null || (typeof data.update.version === 'string' && /^\d+\.\d+\.\d+$/.test(data.update.version)))
        ? { checkedAt: data.update.checkedAt, version: data.update.version } : null,
      history: Array.isArray(data?.history) ? data.history.filter((r: Reading) =>
        r && Number.isFinite(r.at) && Math.abs(r.at) <= 8.64e15
      ).slice(0, 30).map((r: Reading) => {
        const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
        const text = (v: unknown) => typeof v === 'string' ? v.slice(0, 200) : null;
        const battery = number(r.battery);
        return {
          at: r.at, model: text(r.model), os: text(r.os), memory: number(r.memory),
          battery: battery !== null && battery <= 100 ? battery : null,
          batteryState: ['charging', 'full', 'unplugged', 'notCharging', 'unknown'].includes(r.batteryState)
            ? r.batteryState : 'unknown',
          lowPower: typeof r.lowPower === 'boolean' ? r.lowPower : null,
          free: number(r.free), total: number(r.total)
        };
      }) : []
    };
  } catch {
    return fallback;
  }
}
