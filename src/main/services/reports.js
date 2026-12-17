const fs = require('fs').promises;
const path = require('path');
const os = require('os');

/**
 * Persistent log of everything the user did with NovaPulse: analyses, clean-ups
 * and system actions. It is a plain JSON file next to the other app data so it
 * can be inspected or deleted by hand, and it is capped so it can never grow
 * without bound.
 */

const HISTORY_PATH = path.join(os.homedir(), '.novapulse-history.json');
const MAX_ENTRIES = 60;

/**
 * Translation key describing each kind of entry. The renderer resolves it
 * through the shared i18n table, so the wording lives in the locale files and
 * not here.
 */
const TYPE_LABELS = {
  scan: 'hist_scan',
  clean: 'hist_clean',
  action: 'hist_action',
  boot: 'hist_boot',
  bloatware: 'hist_bloat',
  browser: 'hist_browser',
  recycle: 'hist_recycle'
};

async function readHistory() {
  try {
    const raw = await fs.readFile(HISTORY_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Writes the file through a temp file so a crash mid-write can never leave a
 * truncated (unreadable) history behind.
 */
async function writeHistory(entries) {
  const tmp = `${HISTORY_PATH}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(entries, null, 2), 'utf8');
  await fs.rename(tmp, HISTORY_PATH);
}

async function listReports() {
  const entries = await readHistory();
  return entries.map((e) => ({
    ...e,
    labelKey: TYPE_LABELS[e.type] || TYPE_LABELS.scan
  }));
}

/**
 * Appends one entry. Missing or malformed fields are normalized so the renderer
 * never has to guard against a partial record.
 */
async function addReport(entry) {
  const history = await readHistory();

  const record = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    date: new Date().toISOString(),
    type: TYPE_LABELS[entry && entry.type] ? entry.type : 'scan',
    title: String((entry && entry.title) || '').slice(0, 160),
    detail: String((entry && entry.detail) || '').slice(0, 200),
    sizeBytes: Number(entry && entry.sizeBytes) || 0,
    items: Number(entry && entry.items) || 0,
    score: entry && typeof entry.score === 'number' ? entry.score : null
  };

  history.unshift(record);
  const trimmed = history.slice(0, MAX_ENTRIES);
  await writeHistory(trimmed);
  return record;
}

async function clearReports() {
  await writeHistory([]);
}

module.exports = { listReports, addReport, clearReports };
