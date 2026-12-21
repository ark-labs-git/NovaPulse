// Run with Electron on Windows. The fixture removes scripts so no PC actions run.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const profile = process.env.NOVAPULSE_LAYOUT_PROFILE;
const fixture = process.env.NOVAPULSE_LAYOUT_FIXTURE;
if (!profile || !fixture) throw new Error('Run this test with npm run test:layout.');
const renderer = path.join(__dirname, '../renderer');
app.setPath('userData', profile);

app.whenReady().then(async () => {
  const html = fs.readFileSync(path.join(renderer, 'index.html'), 'utf8')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  fs.writeFileSync(fixture, html, { flag: 'wx' });
  const win = new BrowserWindow({
    show: false, useContentSize: true, width: 800, height: 600,
    webPreferences: { backgroundThrottling: false }
  });
  try {
    await win.loadFile(fixture);
    for (const width of [320, 640, 800, 1280, 1920]) {
      win.setContentSize(width, 720);
      await new Promise(resolve => setTimeout(resolve, 120));
      for (const tab of ['home', 'performance', 'hardware', 'settings', 'feedback']) {
        const result = await win.webContents.executeJavaScript(`(() => {
          document.body.classList.remove('startup-loading');
          document.querySelector('.app-layout').inert = false;
          document.querySelectorAll('.view-panel').forEach(el => el.classList.toggle('active', el.id === 'tab-${tab}'));
          const panel = document.getElementById('tab-${tab}');
          const content = document.querySelector('.content-body');
          return { panel: panel.clientWidth, content: content.clientWidth, overflow: panel.scrollWidth };
        })()`);
        if (!result.panel || result.panel > result.content + 1 || result.overflow > result.panel + 2) {
          throw new Error(width + 'px ' + tab + ': ' + JSON.stringify(result));
        }
      }
      const intro = await win.webContents.executeJavaScript(`(() => {
        const dialog = document.getElementById('intro-dialog');
        dialog.dataset.stage = '3';
        dialog.querySelectorAll('[data-intro-copy]').forEach((el, i) => { el.hidden = i !== 3; });
        dialog.showModal();
        return {
          width: dialog.clientWidth,
          scrollWidth: dialog.scrollWidth,
          logo: dialog.querySelector('.intro-art-reveal svg').getBoundingClientRect().width
        };
      })()`);
      if (!intro.width || intro.scrollWidth > intro.width + 2 || !intro.logo) {
        throw new Error(width + 'px introduction: ' + JSON.stringify(intro));
      }
      if (width === 1280 && process.env.NOVAPULSE_INTRO_SCREENSHOT) {
        await win.webContents.executeJavaScript(`document.querySelectorAll('.intro-art, .intro-copy section').forEach(el => {
          el.style.animation = 'none';
        })`);
        await new Promise(resolve => setTimeout(resolve, 200));
        const shot = await win.webContents.capturePage();
        fs.writeFileSync(process.env.NOVAPULSE_INTRO_SCREENSHOT, shot.toPNG());
      }
      await win.webContents.executeJavaScript("document.getElementById('intro-dialog').close()");
    }
    console.log('Layout smoke tests passed at five window widths.');
  } finally {
    win.destroy();
    try { fs.unlinkSync(fixture); } catch { /* Fixture may not have been created. */ }
  }
}).then(() => app.exit(0), error => {
  console.error(error);
  try { fs.unlinkSync(fixture); } catch { /* Already removed. */ }
  app.exit(1);
});
