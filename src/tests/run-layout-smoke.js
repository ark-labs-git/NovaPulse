const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { spawn } = require('child_process');

const temp = path.resolve(os.tmpdir());
const profile = fs.mkdtempSync(path.join(temp, 'novapulse-layout-'));
const fixture = path.join(__dirname, '../renderer', '.layout-' + randomUUID() + '.tmp.html');
function cleanup() {
  try { fs.unlinkSync(fixture); } catch { /* The test may have removed it. */ }
  if (path.dirname(profile) === temp && path.basename(profile).startsWith('novapulse-layout-')) {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Windows may still hold a file. */ }
  }
}
const child = spawn(require('electron'), [path.join(__dirname, 'layout-smoke.js')], {
  stdio: 'inherit',
  env: { ...process.env, NOVAPULSE_LAYOUT_PROFILE: profile, NOVAPULSE_LAYOUT_FIXTURE: fixture }
});
child.on('error', () => { cleanup(); process.exitCode = 1; });
child.on('close', code => { cleanup(); process.exitCode = code === 0 ? 0 : 1; });
