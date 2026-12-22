import { File, Paths } from 'expo-file-system';

// Only exports created by NovaPulse use this filename pattern.
function exportsInCache(): File[] {
  return Paths.cache.list().filter((entry): entry is File =>
    entry instanceof File && /^novapulse-\d+\.csv$/.test(entry.name));
}

export function cacheSummary(): { count: number; bytes: number } {
  const files = exportsInCache();
  return { count: files.length, bytes: files.reduce((sum, file) => sum + (file.size ?? 0), 0) };
}

export function cleanExports(): void {
  for (const file of exportsInCache()) file.delete();
}
