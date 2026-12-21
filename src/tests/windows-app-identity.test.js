const assert = require('assert');
const path = require('path');
const { APP_ID, repairWindowsShortcuts } = require('../main/services/windows-app-identity');

const root = path.resolve('virtual-identity');
const roamingAppData = path.join(root, 'roaming');
const localAppData = path.join(root, 'local');
const programData = path.join(root, 'common');
const executable = path.join(root, 'installed', 'NovaPulse PC.exe');
const programs = path.join('Microsoft', 'Windows', 'Start Menu', 'Programs');
const legacy = path.join(roamingAppData, programs, 'NovaPulsePC.lnk');
const canonical = path.join(roamingAppData, programs, 'NovaPulse.lnk');
const common = path.join(programData, programs, 'NovaPulse.lnk');
const oldTarget = path.join(localAppData, 'Programs', 'NovaPulse PC', 'NovaPulse PC.exe');

function fixture(old, userLink, commonLink, canWrite = true) {
  const links = new Map([[legacy, old], [canonical, userLink], [common, commonLink]].filter(([, v]) => v));
  const moved = [];
  const files = {
    existsSync: file => file === executable || links.has(file),
    mkdirSync: () => {},
    renameSync: (from, to) => { moved.push([from, to]); links.delete(from); }
  };
  const shell = {
    readShortcutLink: file => links.get(file),
    writeShortcutLink: (file, _operation, details) => {
      if (!canWrite) return false;
      links.set(file, details);
      return true;
    }
  };
  repairWindowsShortcuts({ shell, executable, roamingAppData, localAppData, programData, fileSystem: files });
  return { links, moved };
}
const installed = { target: executable, appUserModelId: APP_ID };
assert.strictEqual(fixture({ target: oldTarget }, null, installed).moved.length, 1);
const created = fixture({ target: oldTarget }, null, null);
assert.strictEqual(created.links.get(canonical).appUserModelId, APP_ID);
assert.strictEqual(created.moved[0][0], legacy);
assert.strictEqual(fixture({ target: path.join(root, 'another.exe') }, null, installed).moved.length, 0);
assert.strictEqual(fixture({ target: oldTarget }, { target: path.join(root, 'other.exe') }, installed).moved.length, 0);
assert.strictEqual(fixture({ target: oldTarget }, null, null, false).moved.length, 0);
console.log('Windows app identity tests passed.');
