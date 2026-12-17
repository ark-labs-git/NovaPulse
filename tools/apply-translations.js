/**
 * Applies tools/i18n/batch-*.json into src/shared/locales/<lang>.json.
 *
 * English is the master: a translation is only accepted if it keeps exactly the
 * same {placeholders} as the English source. That is what stops a bad hand
 * translation from silently blanking a value at runtime.
 */
const fs = require('fs');
const path = require('path');

const LOCALES = path.join(__dirname, '..', 'src', 'shared', 'locales');
const BATCH_DIR = path.join(__dirname, 'i18n');

const placeholders = (s) =>
  (String(s).match(/\{[a-zA-Z0-9_]+\}/g) || []).sort();

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

/**
 * Writes via a temp file + rename so an interrupted run can never leave a
 * truncated (0-byte) locale dictionary behind.
 */
function writeJsonAtomic(file, data) {
  const text = JSON.stringify(data, null, 2) + '\n';
  JSON.parse(text);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

const en = readJson(path.join(LOCALES, 'en.json'));
const enKeys = Object.keys(en);

const batches = fs
  .readdirSync(BATCH_DIR)
  .filter((f) => /^batch-\d+\.json$/.test(f))
  .sort();

if (!batches.length) {
  console.error('No batch files found in ' + BATCH_DIR);
  process.exit(1);
}

const merged = Object.create(null);
const applied = new Set();
const problems = [];

for (const file of batches) {
  const data = readJson(path.join(BATCH_DIR, file));
  for (const [lang, dict] of Object.entries(data)) {
    if (lang !== 'en' && !fs.existsSync(path.join(LOCALES, lang + '.json'))) {
      problems.push(file + ': unknown locale "' + lang + '"');
      continue;
    }
    if (!merged[lang]) merged[lang] = Object.create(null);
    for (const [key, value] of Object.entries(dict)) {
      if (!Object.prototype.hasOwnProperty.call(en, key)) {
        problems.push(file + ' [' + lang + ']: key "' + key + '" is not in en.json');
        continue;
      }
      const want = placeholders(en[key]);
      const got = placeholders(value);
      if (want.join('|') !== got.join('|')) {
        problems.push(
          file + ' [' + lang + '] ' + key + ': placeholders ' +
          JSON.stringify(got) + ' != English ' + JSON.stringify(want)
        );
        continue;
      }
      // Batch files are numbered, and a later batch may deliberately re-word a
      // key an earlier batch already supplied. Last one wins instead of being
      // rejected: a hard error here aborts the run before the completeness pass
      // below, which would freeze every locale at whatever it last had.
      merged[lang][key] = value;
    }
  }
}

if (problems.length) {
  console.error('Rejected ' + problems.length + ' translation(s):');
  problems.forEach((p) => console.error('  - ' + p));
  process.exit(1);
}

const LOCALE_FILE = Object.create(null); // lang -> [file, ...]

/**
 * Translations for locales that are not part of the batch files. Only languages
 * listed here are touched; every other locale keeps falling back to English.
 */
const TARGETED = {
  fr: {
    set_privileges: "Privilèges et administration",
    set_privileges_desc:
      "Accorder l'accès complet pour vraiment modifier les fichiers verrouillés, le registre et les entrées de démarrage",
    admin_status_checking: 'Vérification des privilèges...',
    admin_status_elevated: 'Administrateur',
    admin_status_limited: 'Limité',
    adv_no_restore_points:
      "Aucun point de restauration système n'existe. Créez-le maintenant : sans lui, impossible d'annuler une mise à jour de pilote ou de Windows ratée.",
    adv_no_defender:
      "Microsoft Defender n'indique pas son état. Vérifiez qu'un antivirus tiers ne l'a pas remplacé sans vous prévenir.",
    adv_defender_realtime_off:
      "La protection en temps réel de Microsoft Defender est désactivée. Réactivez-la pour analyser les nouveaux téléchargements.",
    adv_defender_sig_stale:
      "Les définitions de virus datent de {days} jours. Mettez-les à jour pour détecter les menaces les plus récentes.",
    adv_uac_off:
      "Le contrôle des comptes d'utilisateurs (UAC) est désactivé. Activez-le pour empêcher les installateurs inconnus de s'exécuter avec tous les droits.",
    adv_pending_reboot:
      "Windows a des mises à jour en attente de redémarrage. Redémarrez pour les appliquer réellement.",
    adv_power_high_perf:
      "Le plan d'alimentation est sur « Performances élevées ». Il maintient le CPU à haute fréquence, ce qui explique une utilisation CPU toujours élevée et vide la batterie plus vite. « Équilibré » est presque toujours meilleur.",
    adv_power_saver_slow:
      "Le plan d'alimentation est sur « Économie d'énergie », ce qui bride le CPU. Passez sur « Équilibré » pour un usage normal.",
    adv_trim_off:
      "TRIM est désactivé sur votre SSD. Sans lui, le disque perd progressivement en vitesse d'écriture et s'use plus vite.",
    adv_hdd_defrag:
      "Votre disque système est un HDD mécanique. La défragmentation planifiée par Windows le garde réactif ; vérifiez qu'elle n'est pas désactivée.",
    adv_pagefile_manual:
      "Le fichier d'échange est défini sur une taille fixe, donc Windows ne peut pas l'agrandir quand un programme a besoin de plus de mémoire. Laissez Windows le gérer automatiquement.",
    adv_recycle_bin: "La Corbeille occupe encore {size}. Videz-la pour libérer cet espace définitivement.",
    adv_hibernation_file:
      "Le fichier d'hibernation occupe {size} sur le disque. Si vous n'utilisez jamais l'hibernation ni le démarrage rapide, désactivez-la pour libérer cet espace.",
    adv_winupdate_cache:
      "Windows Update a laissé {size} d'installateurs dans son cache de téléchargement. Ils peuvent être supprimés sans risque.",
    adv_delivery_opt:
      "Delivery Optimization conserve {size} de données de mise à jour pour d'autres PC. Elles peuvent être supprimées sans risque.",
    adv_logs_big: "Les journaux système occupent {size}. Les anciens journaux peuvent être purgés sans risque.",
    adv_dumps:
      "Les vidages mémoire de plantage occupent {size}. Ils ne servent qu'au débogage et peuvent être supprimés.",
    adv_action_btn: 'Corriger',
    adv_action_done: 'Appliqué',
    adv_action_failed: "Impossible d'appliquer cette correction",
    adv_action_admin: 'Droits administrateur requis'
  },
  uk: {
    set_privileges: 'Права та адміністрування',
    set_privileges_desc:
      'Надати повний доступ, щоб насправді змінювати заблоковані файли, реєстр і записи автозавантаження',
    admin_status_checking: 'Перевірка прав...',
    admin_status_elevated: 'Адміністратор',
    admin_status_limited: 'Обмежено',
    adv_no_restore_points:
      'Точки відновлення системи відсутні. Створіть її зараз: без неї неможливо скасувати невдале оновлення драйвера.',
    adv_no_defender:
      'Microsoft Defender не повідомляє свій стан. Перевірте, чи не замінив його сторонній антивірус без попередження.',
    adv_defender_realtime_off:
      'Захист Microsoft Defender у реальному часі вимкнено. Увімкніть його, щоб нові завантаження перевірялися.',
    adv_defender_sig_stale:
      'Визначення антивірусу застаріли на {days} днів. Оновіть їх, щоб виявляти нові загрози.',
    adv_uac_off:
      'Контроль облікових записів (UAC) вимкнено. Увімкніть його, щоб невідомі інсталятори не запускалися з повними правами.',
    adv_pending_reboot:
      'Windows чекає на перезавантаження для застосування оновлень. Перезавантажте комп’ютер.',
    adv_power_high_perf:
      'Активний план живлення — «Висока продуктивність». Він тримає процесор на високих частотах, що пояснює постійне високе навантаження та швидшу розрядку батареї. Звичайний план кращий.',
    adv_power_saver_slow:
      'Активний план живлення — «Економія енергії», він обмежує процесор. Для звичайної роботи краще «Збалансований».',
    adv_trim_off:
      'TRIM вимкнено на вашому SSD. Без нього диск поступово втрачає швидкість запису та швидше зношується.',
    adv_hdd_defrag:
      'Ваш системний диск — механічний HDD. Заплановане дефрагментування Windows тримає його швидким; переконайтеся, що воно не вимкнено.',
    adv_pagefile_manual:
      'Файл підкачки має фіксований розмір, тому Windows не може збільшити його, коли програмі потрібно більше пам’яті. Дозвольте Windows керувати ним автоматично.',
    adv_recycle_bin: 'Кошик досі займає {size}. Очистіть його, щоб назавжди звільнити місце.',
    adv_hibernation_file:
      'Файл гібернації займає {size} на диску. Якщо ви не використовуєте гібернацію чи швидкий запуск, вимкніть її, щоб звільнити місце.',
    adv_winupdate_cache:
      'Windows Update залишив {size} інсталяторів у кеші завантаження. Їх можна безпечно видалити.',
    adv_delivery_opt:
      'Delivery Optimization зберігає {size} даних оновлень для інших комп’ютерів. Їх можна безпечно видалити.',
    adv_logs_big: 'Системні журнали займають {size}. Старі журнали можна безпечно очистити.',
    adv_dumps:
      'Дампи пам’яті з падінь займають {size}. Вони потрібні лише для налагодження, тому їх можна видалити.',
    adv_action_btn: 'Виправити',
    adv_action_done: 'Застосовано',
    adv_action_failed: 'Не вдалося застосувати це виправлення',
    adv_action_admin: 'Потрібні права адміністратора'
  },
  de: {
    set_privileges: 'Rechte & Verwaltung',
    set_privileges_desc:
      'Voller Zugriff, um gesperrte Dateien, die Registry und Autostart-Einträge wirklich ändern zu können',
    admin_status_checking: 'Rechte werden geprüft...',
    admin_status_elevated: 'Administrator',
    admin_status_limited: 'Eingeschränkt',
    adv_no_restore_points:
      'Es existiert kein Wiederherstellungspunkt. Jetzt einen anlegen: sonst lässt sich ein fehlgeschlagenes Treiber- oder Systemupdate nicht rückgängig machen.',
    adv_no_defender:
      'Microsoft Defender meldet keinen Status. Prüfen Sie, ob unbemerkt ein Drittanbieter-Virenschutz übernommen hat.',
    adv_defender_realtime_off:
      'Der Echtzeitschutz von Microsoft Defender ist ausgeschaltet. Schalten Sie ihn wieder ein, damit neue Downloads geprüft werden.',
    adv_defender_sig_stale:
      'Die Virensignaturen sind {days} Tage alt. Aktualisieren Sie sie, um die neuesten Bedrohungen zu erkennen.',
    adv_uac_off:
      'Die Benutzerkontensteuerung (UAC) ist deaktiviert. Aktivieren Sie sie, damit unbekannte Installer nicht mit vollen Rechten laufen.',
    adv_pending_reboot:
      'Windows wartet auf einen Neustart, um Updates anzuwenden. Starten Sie den PC neu.',
    adv_power_high_perf:
      'Der Energieschema steht auf "Höchstleistung". Das hält die CPU dauerhaft hochgetaktet, erklärt die konstante hohe CPU-Last und belastet den Akku schneller. "Ausbalanciert" ist fast immer besser.',
    adv_power_saver_slow:
      'Das Energieschema steht auf "Energiesparmodus", was die CPU drosselt. Für den Normalbetrieb auf "Ausbalanciert" wechseln.',
    adv_trim_off:
      'TRIM ist auf Ihrer SSD deaktiviert. Ohne TRIM verliert das Laufwerk langsam Schreibgeschwindigkeit und nutzt sich schneller ab.',
    adv_hdd_defrag:
      'Ihre Systempartition ist eine mechanische HDD. Die geplante Windows-Defragmentierung hält sie reaktionsfähig; prüfen Sie, ob sie deaktiviert ist.',
    adv_pagefile_manual:
      'Die Auslagerungsdatei ist auf eine feste Größe gesetzt, sodass Windows sie nicht vergrößern kann, wenn ein Programm mehr Speicher braucht. Lassen Sie die Größe automatisch verwalten.',
    adv_recycle_bin: 'Der Papierkorb belegt noch {size}. Leeren Sie ihn, um den Platz dauerhaft freizugeben.',
    adv_hibernation_file:
      'Die Ruhezustandsdatei belegt {size} auf der Festplatte. Wenn Sie Ruhezustand oder Schnellstart nie nutzen, hilft das Deaktivieren, Platz freizugeben.',
    adv_winupdate_cache:
      'Windows Update hat {size} Installationsdateien im Download-Cache hinterlassen. Sie können bedenkenlos gelöscht werden.',
    adv_delivery_opt:
      'Delivery Optimization behält {size} Update-Daten für andere PCs. Sie können bedenkenlos gelöscht werden.',
    adv_logs_big: 'Systemprotokolle belegen {size}. Alte Protokolle lassen sich bedenkenlos leeren.',
    adv_dumps:
      'Absturz-Speicherabbilder belegen {size}. Sie dienen nur der Fehlersuche und können gelöscht werden.',
    adv_action_btn: 'Beheben',
    adv_action_done: 'Angewendet',
    adv_action_failed: 'Diese Korrektur konnte nicht angewendet werden',
    adv_action_admin: 'Administratorrechte erforderlich'
  },
  es: {
    set_privileges: 'Privilegios y administración',
    set_privileges_desc:
      'Conceder acceso total para modificar realmente los archivos bloqueados, el registro y las entradas de inicio',
    admin_status_checking: 'Comprobando privilegios...',
    admin_status_elevated: 'Administrador',
    admin_status_limited: 'Limitado',
    adv_no_restore_points:
      'No existe ningún punto de restauración del sistema. Crea uno ahora: sin él no podrás deshacer una actualización de controlador fallida.',
    adv_no_defender:
      'Microsoft Defender no informa de su estado. Comprueba que ningún antivirus de terceros lo haya sustituido sin avisarte.',
    adv_defender_realtime_off:
      'La protección en tiempo real de Microsoft Defender está desactivada. Vuelve a activarla para escanear las nuevas descargas.',
    adv_defender_sig_stale:
      'Las definiciones de antivirus tienen {days} días. Actualízalas para detectar las amenazas más recientes.',
    adv_uac_off:
      'El Control de cuentas de usuario (UAC) está desactivado. Actívalo para que los instaladores desconocidos no se ejecuten con todos los permisos.',
    adv_pending_reboot:
      'Windows tiene actualizaciones pendientes de reinicio. Reinicia para aplicarlas realmente.',
    adv_power_high_perf:
      'El plan de energía es "Al Alto rendimiento". Mantiene el CPU a frecuencias altas, lo que explica un uso de CPU siempre elevado y gasta más batería. "Equilibrado" suele ser mejor.',
    adv_power_saver_slow:
      'El plan de energía es "Economizar energía", que limita el CPU. Cambia a "Equilibrado" para un uso normal.',
    adv_trim_off:
      'TRIM está desactivado en tu SSD. Sin él, el disco pierde velocidad de escritura y se desgasta antes.',
    adv_hdd_defrag:
      'Tu unidad del sistema es un disco mecánico HDD. La desfragmentación programada de Windows lo mantiene ágil; comprueba que no esté desactivada.',
    adv_pagefile_manual:
      'El archivo de paginación tiene un tamaño fijo, así que Windows no puede aumentarlo cuando un programa necesita más memoria. Deja que Windows lo gestione automáticamente.',
    adv_recycle_bin: 'La Papelera todavía ocupa {size}. Vacíala para liberar ese espacio definitivamente.',
    adv_hibernation_file:
      'El archivo de hibernación ocupa {size} en disco. Si nunca usas la hibernación ni el Inicio rápido, desactívala para liberar ese espacio.',
    adv_winupdate_cache:
      'Windows Update ha dejado {size} de instaladores en su caché de descarga. Se pueden borrar sin riesgo.',
    adv_delivery_opt:
      'Optimización de entrega conserva {size} de datos de actualización para otros equipos. Se pueden borrar sin riesgo.',
    adv_logs_big: 'Los registros del sistema ocupan {size}. Los registros antiguos se pueden limpiar sin riesgo.',
    adv_dumps:
      'Los volcados de memoria de fallos ocupan {size}. Solo sirven para depurar, así que se pueden borrar.',
    adv_action_btn: 'Corregir',
    adv_action_done: 'Aplicado',
    adv_action_failed: 'No se pudo aplicar esta corrección',
    adv_action_admin: 'Se requieren permisos de administrador'
  }
};

for (const [lang, dict] of Object.entries(TARGETED)) {
  const file = path.join(LOCALES, lang + '.json');
  if (!fs.existsSync(file)) {
    console.error('targeted: unknown locale "' + lang + '"');
    process.exit(1);
  }
  const current = readJson(file);
  let changed = 0;
  for (const [key, value] of Object.entries(dict)) {
    if (!Object.prototype.hasOwnProperty.call(en, key)) {
      console.error('targeted [' + lang + ']: key "' + key + '" is not in en.json');
      process.exit(1);
    }
    const want = placeholders(en[key]);
    const got = placeholders(value);
    if (want.join('|') !== got.join('|')) {
      console.error(
        'targeted [' + lang + '] ' + key + ': placeholders ' +
        JSON.stringify(got) + ' != English ' + JSON.stringify(want)
      );
      process.exit(1);
    }
    if (current[key] !== value) { current[key] = value; changed++; }
  }
  if (changed) {
    const ordered = {};
    for (const key of enKeys) {
      if (Object.prototype.hasOwnProperty.call(current, key)) ordered[key] = current[key];
    }
    writeJsonAtomic(file, ordered);
    console.log(lang.padEnd(3) + ': +' + String(changed).padStart(3) + ' targeted translated');
  }
  applied.add(lang);
}

for (const [lang, dict] of Object.entries(merged)) {
  const target = lang === 'en' ? 'en.json' : lang + '.json';
  const file = path.join(LOCALES, target);
  const current = readJson(file);
  let changed = 0;
  for (const [key, value] of Object.entries(dict)) {
    if (current[key] !== value) { current[key] = value; changed++; }
  }
  // Keep key order aligned with the English master.
  const ordered = {};
  for (const key of enKeys) {
    if (Object.prototype.hasOwnProperty.call(current, key)) ordered[key] = current[key];
  }
  // A key that has no entry at all is seeded from English rather than left
  // absent, so every dictionary stays complete and self-describing. The runtime
  // fallback would cover it anyway, but an explicit value is easier to audit
  // and to spot when a real translation finally lands.
  let seeded = 0;
  for (const key of enKeys) {
    if (!Object.prototype.hasOwnProperty.call(ordered, key)) {
      ordered[key] = en[key];
      seeded++;
    }
  }
  writeJsonAtomic(file, ordered);
  (LOCALE_FILE[lang] = LOCALE_FILE[lang] || []).push(changed);
  console.log(
    lang.padEnd(3) + ': +' + String(changed).padStart(3) + ' translated' +
    (seeded ? ', ' + seeded + ' seeded from English' : '') +
    '  ->  ' + Object.keys(ordered).length + ' keys total'
  );
  applied.add(lang);
}

// Pass over every locale file, not just the ones this run translated, so adding
// a new English key can never leave a dictionary incomplete. Locales handled by
// TARGETED are included too: a targeted block only covers the keys it lists, so
// skipping them would freeze any later English addition out of fr/uk/de/es.
for (const file of fs.readdirSync(LOCALES).filter((f) => f.endsWith('.json'))) {
  const lang = file.replace('.json', '');
  const full = path.join(LOCALES, file);
  const current = readJson(full);
  const ordered = {};
  let seeded = 0;
  for (const key of enKeys) {
    if (Object.prototype.hasOwnProperty.call(current, key)) ordered[key] = current[key];
    else { ordered[key] = en[key]; seeded++; }
  }
  // Drop keys that no longer exist in the English master.
  for (const key of Object.keys(current)) {
    if (!Object.prototype.hasOwnProperty.call(en, key)) delete ordered[key];
  }
  if (seeded) {
    writeJsonAtomic(full, ordered);
    console.log(
      lang.padEnd(3) + ': ' + seeded + ' seeded from English  ->  ' +
      Object.keys(ordered).length + ' keys total'
    );
  }
}

const translated = {};
for (const file of fs.readdirSync(LOCALES).filter((f) => f.endsWith('.json'))) {
  const lang = file.replace('.json', '');
  const d = readJson(path.join(LOCALES, file));
  let same = 0;
  for (const key of enKeys) if (d[key] === en[key]) same++;
  translated[lang] = same;
}
console.log('\nstill identical to English (intentional or not yet translated):');
for (const lang of Object.keys(translated).sort()) {
  console.log('  ' + lang.padEnd(3) + ': ' + translated[lang] + ' / ' + enKeys.length);
}