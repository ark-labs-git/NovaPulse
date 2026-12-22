import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { Benchmark, Reading } from './model';
import { makeCsv } from './csv';
import { makePdf } from './pdf';
import type { Language } from './model';

export async function shareCsv(history: Reading[], benchmarks: Benchmark[]): Promise<void> {
  if (!await Sharing.isAvailableAsync()) throw new Error('Sharing unavailable');
  const file = new File(Paths.cache, 'novapulse-' + Date.now() + '.csv');
  file.create();
  await file.write(makeCsv(history, benchmarks));
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });
}

export async function sharePdf(history: Reading[], benchmarks: Benchmark[], language: Language): Promise<void> {
  if (!await Sharing.isAvailableAsync()) throw new Error('Sharing unavailable');
  const file = new File(Paths.cache, 'novapulse-report-' + Date.now() + '.pdf');
  file.create();
  await file.write(makePdf(history, benchmarks, language));
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
}
