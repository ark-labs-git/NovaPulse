import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { Benchmark, Reading } from './model';
import { makeCsv } from './csv';

export async function shareCsv(history: Reading[], benchmarks: Benchmark[]): Promise<void> {
  if (!await Sharing.isAvailableAsync()) throw new Error('Sharing unavailable');
  const file = new File(Paths.cache, 'novapulse-' + Date.now() + '.csv');
  file.create();
  await file.write(makeCsv(history, benchmarks));
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });
}
