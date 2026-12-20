/**
 * Audit: reports any user-visible text that is still hardcoded French, or any
 * data-i18n* key missing from the English dictionary.
 * Usage: node tools/audit-i18n.js
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const en = require(path.join(ROOT, 'src/shared/locales/en.js'));

const FR = /(é|è|ê|à|ç|û|ô|î|ù|œ|É|È|Ê|À|Ç|Û|Ô|Î|Ù|Œ)|\b(le|la|les|des|une|du|de|pour|avec|vous|votre|est|sont|sur|par|qui|que|aux|ce|cette|fichiers|afficher|fermer|ouvrir|supprimer|detect|analys|systeme|parametr|memoire|processeur|disque|reseau|batterie|chargement|reussi|termine|demarrage|nettoyage|optimis|rechercher|filtrer|rafraich|sauvegard|reparer|cliquer|attente|volumineux|installee|geants|actif|inactif|empeche|actives|capacite|resume|principale|stockage|rapport|historique|incident|plantage|amenees|equilibre|haute|performant|graphiques|calculs|adapt|multitache|haussement|ultra|entree|gamme|polyvalent|creations|numerique|integr|complet|generique|systeme|standard|precis|serie|emplacements|cours|physiques|barrette|installee|presente|lecteur|libres|utilise|principale|resoution|rafraichissement|technologie|barrettes|alimentation|niveau|sante|cycles|locale|autorite|operation|interrompue|irreversible|systematique|selec|fichiers|integres|residus|donnees|quotidiennes|logiciels|populaires|utilitaires|audition|sur|garantie|securise|traiter|local|secondaire|nettoy|reglages|graphismes)\b/i;

let bad = 0;

function report(where, line, text) {
  bad++;
  console.log(where + ':' + line + ':  ' + text.slice(0, 130));
}

// ---------- 1. index.html : visible text nodes + placeholder/title attrs ----------
const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
html.split(/\r?\n/).forEach((ln, i) => {
  // strip comments
  const line = ln.replace(/<!--[\s\S]*?-->/g, '');
  // Language names are intentionally displayed in their own language in the selector.
  if (/<option[^>]*>\s*(Français|Português|Türkçe)\s*<\/option>/i.test(line)) return;
  // elements carrying a data-i18n* hook are translated
  const withoutHooked = line.replace(/<(\w+)[^>]*data-i18n[^>]*>[\s\S]*?<\/\1>/g, '');
  // visible text nodes
  const texts = withoutHooked.replace(/<[^>]+>/g, m => ' ').split(/\s{2,}/);
  texts.forEach((tx) => {
    const v = tx.trim();
    if (v.length < 3) return;
    if (FR.test(v)) report('index.html', i + 1, v);
  });
  // unhooked attributes
  ['placeholder', 'title'].forEach((attr) => {
    const re = new RegExp(attr + '="([^"]+)"', 'gi');
    let m;
    while ((m = re.exec(line))) {
      if (FR.test(m[1]) && line.indexOf('data-i18n-' + attr) === -1) {
        report('index.html', i + 1, attr + '="' + m[1] + '"');
      }
    }
  });
});

// ---------- 2. renderer JS + main process : literals not wrapped in t()/mt() ----------
const JS = [
  'src/renderer/app.js',
  'src/renderer/quick.js',
  'src/main/index.js',
  'src/main/ipc/handlers.js',
  'src/main/services/cleaner.js',
  'src/main/services/system-info.js',
  'src/main/services/tools-manager.js',
  'src/main/services/registry-cleaner.js',
  'src/main/services/benchmark.js',
  'src/main/services/settings.js',
  'src/main/services/updater.js',
  'src/main/services/desktop-integration.js',
  'src/main/services/automation.js',
  'src/main/services/browser-cleaner.js',
  'src/main/services/disk-maintenance.js',
  'src/main/services/driver-manager.js',
  'src/main/services/gaming.js',
  'src/main/services/health-check.js',
  'src/main/services/network-diagnostics.js',
  'src/main/services/network-gaming.js'
];

JS.forEach((rel) => {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  src.split(/\r?\n/).forEach((ln, i) => {
    // ignore comments and console.* logging
    let line = ln.replace(/\/\/.*$/, '');
    if (/^\s*(\*|\/\*)/.test(ln)) return;
    if (/console\.(log|error|warn|info)\(/.test(line)) return;
    // These are search terms, internal enum/DOM names, filesystem metadata,
    // or a universal temperature unit rather than hardcoded UI copy.
    if (/keywords:/.test(line) || /['"]standard['"]/.test(line) ||
        /hw-bat-cycles|°C|parts\.join\(/.test(line) ||
        /path\.join\(/.test(line) || /cacheFolderNames|local storage|blob_storage|file_system|indexeddb/i.test(line) ||
        /output-locale/.test(line) ||
        /HKCU:|HKEY_CURRENT_USER|MuiCache|Intel®?/.test(line)) return;
    if (rel.endsWith('system-info.js') && /\/[^\/]*\/(.*)\//.test(line)) return;
    if (rel.endsWith('driver-manager.js') && /\/\(system protection\|/.test(line)) return;

    const lit = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
    let m;
    while ((m = lit.exec(line))) {
      const v = m[2];
      if (v.length < 5) continue;
      // skip identifiers, paths, commands, regex-ish, numbers
      if (/^[\x00-\x7F]*$/.test(v) && !FR.test(v)) continue;
      const before = line.slice(0, m.index);
      if (/\b(t|mt)\($/.test(before)) continue;      // t('key')
      report(rel, i + 1, v);
    }
  });
});

// ---------- 3. every data-i18n key must exist in en ----------
const keys = new Set();
html.replace(/data-i18n(?:-ph|-title|-html)?="([^"]+)"/g, (_, k) => { keys.add(k); return _; });
const quickHtml = fs.readFileSync(path.join(ROOT, 'src/renderer/quick.html'), 'utf8');
quickHtml.replace(/data-i18n(?:-ph|-title|-html)?="([^"]+)"/g, (_, k) => { keys.add(k); return _; });
keys.forEach((k) => {
  if (en[k] === undefined) { bad++; console.log('missing key: ' + k); }
});

// ---------- 4. every t('key') in JS must exist in en ----------
JS.forEach((rel) => {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  src.replace(/\b(?:t|mt)\('([a-z0-9_]+)'/gi, (_, k) => {
    if (en[k] === undefined) { bad++; console.log('missing key: ' + k + '  (' + rel + ')'); }
    return _;
  });
});

console.log(bad === 0 ? '\nOK - no hardcoded French, no missing keys.' : '\nissues: ' + bad);
if (bad > 0) process.exitCode = 1;
