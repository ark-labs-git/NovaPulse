'use strict';

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');

const APP_ID = 'com.novapulse.pc';
const samePath = (a, b) => typeof a === 'string' && typeof b === 'string' &&
  path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// Only repair NovaPulse's own legacy shortcut when its target is this
// installation or the known, now-missing per-user installation.
function repairWindowsShortcuts({ shell, executable, roamingAppData, localAppData, programData, fileSystem = fs }) {
  const files = fileSystem;
  if (!roamingAppData || !localAppData || !programData || !files.existsSync(executable)) return;
  const programs = path.join('Microsoft', 'Windows', 'Start Menu', 'Programs');
  const userPrograms = path.join(roamingAppData, programs);
  const commonPrograms = path.join(programData, programs);
  const legacy = path.join(userPrograms, 'NovaPulsePC.lnk');
  const canonical = path.join(userPrograms, 'NovaPulse.lnk');
  const common = path.join(commonPrograms, 'NovaPulse.lnk');
  const read = (file) => {
    try { return files.existsSync(file) ? shell.readShortcutLink(file) : null; } catch { return null; }
  };
  const matches = (link) => link && samePath(link.target, executable);
  const old = read(legacy);
  const oldTarget = old?.target;
  const oldLocation = path.join(localAppData, 'Programs', 'NovaPulse PC', 'NovaPulse PC.exe');
  const isMissingOld = samePath(oldTarget, oldLocation) && !files.existsSync(oldTarget);
  if (!matches(old) && !isMissingOld) return;

  const userLink = read(canonical);
  const commonLink = read(common);
  if (userLink && !matches(userLink)) return;
  const details = { target: executable, icon: executable, iconIndex: 0, appUserModelId: APP_ID };
  if (userLink) {
    if (!shell.writeShortcutLink(canonical, 'update', details)) return;
  } else if (!matches(commonLink) || commonLink.appUserModelId !== APP_ID) {
    files.mkdirSync(userPrograms, { recursive: true });
    if (!shell.writeShortcutLink(canonical, 'create', { ...details, description: 'NovaPulse PC' })) return;
  }

  // Keep the old link outside the Start Menu so Windows no longer selects it.
  const backupDir = path.join(localAppData, 'NovaPulse PC', 'Shortcut Backups');
  files.mkdirSync(backupDir, { recursive: true });
  files.renameSync(legacy, path.join(backupDir, 'NovaPulsePC-' + randomUUID() + '.lnk'));
}

module.exports = { APP_ID, repairWindowsShortcuts };
