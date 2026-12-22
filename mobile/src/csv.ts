import { medianRate, type Benchmark, type Reading } from './model';

export function csvCell(value: string | number | boolean | null): string {
  const text = value === null ? '' : String(value);
  return '"' + text.replace(/"/g, '""') + '"';
}

export function makeCsv(history: Reading[], benchmarks: Benchmark[]): string {
  const lines: (string | number | boolean | null)[][] = [
    ['type', 'date', 'model', 'os', 'memory_bytes', 'battery_percent', 'battery_state', 'low_power', 'free_bytes', 'total_bytes', 'js_iterations_per_second'],
    ...history.map(r => ['analysis', new Date(r.at).toISOString(), r.model, r.os, r.memory, r.battery, r.batteryState, r.lowPower, r.free, r.total, null]),
    ...benchmarks.map(b => ['benchmark', new Date(b.at).toISOString(), null, null, null, null, null, null, null, null, Math.round(medianRate(b.rates))])
  ];
  return lines.map(line => line.map(csvCell).join(',')).join('\n');
}
