import { File, Paths } from 'expo-file-system';
import { parseSaved, type SavedData } from './model';

const file = () => new File(Paths.document, 'novapulse-data.json');

export async function loadData(locale: string): Promise<SavedData> {
  const target = file();
  if (!target.exists) return parseSaved('{}', locale);
  return parseSaved(await target.text(), locale);
}

export function saveData(data: SavedData): void {
  const target = file();
  if (!target.exists) target.create();
  target.writeSync(JSON.stringify(data));
}
