import { AppState } from 'react-native';
import type { Benchmark } from './model';

// Measures a fixed JavaScript workload. Yield between chunks to keep the UI responsive.
export async function runBenchmark(
  progress: (percent: number) => void, cancelled: () => boolean
): Promise<Benchmark | null> {
  const rounds = 3, chunks = 20, iterations = 150_000;
  const rates: number[] = [];
  let checksum = 1;
  for (let round = 0; round < rounds; round++) {
    let elapsed = 0;
    for (let chunk = 0; chunk < chunks; chunk++) {
      if (cancelled() || AppState.currentState !== 'active') return null;
      const start = performance.now();
      for (let i = 0; i < iterations; i++) {
        checksum = (Math.imul(checksum ^ i, 1664525) + 1013904223) | 0;
      }
      elapsed += performance.now() - start;
      const completed = round * chunks + chunk + 1;
      progress(Math.round(completed / (rounds * chunks) * 100));
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    rates.push((chunks * iterations) / Math.max(elapsed, 0.01) * 1000);
  }
  // Keep the result of the workload observable to the runtime.
  if (!Number.isFinite(checksum) || cancelled()) return null;
  return { at: Date.now(), rates };
}
