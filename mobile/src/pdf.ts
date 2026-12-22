import { formatBytes, medianRate, type Benchmark, type Language, type Reading } from './model';

const winAnsi: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87,
  'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91,
  '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99,
  'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f
};
const plain = (value: string) => Array.from(value).map(character => {
  const code = character.codePointAt(0)!;
  if (winAnsi[character] !== undefined) return String.fromCharCode(winAnsi[character]);
  return code >= 32 && code <= 255 ? character : '?';
}).join('');
const escapePdf = (value: string) => plain(value).replace(/[\\()]/g, '\\$&');

export function makePdf(history: Reading[], benchmarks: Benchmark[], language: Language): Uint8Array {
  const reading = history[0];
  const benchmark = benchmarks[0];
  const french = language === 'fr';
  const date = (value: number) => new Date(value).toLocaleString(language);
  const lines = [
    'NovaPulse Mobile - ' + (french ? 'rapport de l appareil' : 'device report'),
    (french ? 'Genere le ' : 'Generated on ') + new Date().toLocaleString(language),
    '',
    reading ? (french ? 'DERNIERE ANALYSE' : 'LATEST ANALYSIS') : (french ? 'AUCUNE ANALYSE ENREGISTREE' : 'NO SAVED ANALYSIS'),
    ...(reading ? [
      (french ? 'Date : ' : 'Date: ') + date(reading.at),
      (french ? 'Modele : ' : 'Model: ') + (reading.model || '-'),
      (french ? 'Systeme : ' : 'System: ') + (reading.os || '-'),
      (french ? 'Memoire : ' : 'Memory: ') + formatBytes(reading.memory, language),
      (french ? 'Batterie : ' : 'Battery: ') + (reading.battery === null ? '-' : reading.battery + '%') + ' (' + reading.batteryState + ')',
      (french ? 'Stockage libre : ' : 'Free storage: ') + formatBytes(reading.free, language),
      (french ? 'Stockage total : ' : 'Total storage: ') + formatBytes(reading.total, language)
    ] : []),
    '',
    benchmark ? (french ? 'DERNIER TEST DE CALCUL' : 'LATEST CALCULATION TEST') : (french ? 'AUCUN TEST ENREGISTRE' : 'NO SAVED TEST'),
    ...(benchmark ? [
      (french ? 'Date : ' : 'Date: ') + date(benchmark.at),
      (french ? 'Operations JavaScript par seconde : ' : 'JavaScript operations per second: ') +
        new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(medianRate(benchmark.rates))
    ] : []),
    '',
    french ? 'Les valeurs sont fournies par le systeme du telephone.' : 'Values are provided by the phone operating system.'
  ].slice(0, 25);
  const commands = ['BT', '/F1 18 Tf', '54 790 Td', '(' + escapePdf(lines[0]) + ') Tj', '/F1 10 Tf'];
  for (const line of lines.slice(1)) commands.push('0 -25 Td', '(' + escapePdf(line) + ') Tj');
  commands.push('ET');
  const stream = commands.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  });
  const xref = pdf.length;
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return Uint8Array.from(pdf, character => character.charCodeAt(0));
}
