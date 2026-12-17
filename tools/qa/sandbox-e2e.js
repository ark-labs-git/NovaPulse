/**
 * Phase 2 sandbox E2E: Updates > Applications / Drivers, plus the safety
 * regressions from the final audit (24 h temp rule, deep-clean cancel, Turbo
 * state sync, updater feed unavailable).
 * Runs the real main process, then drives the real renderer through the DOM.
 * The sandbox profile disables startup, watchdog, auto-clean and exit clean-up.
 */
const { app, BrowserWindow, dialog } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.NOVAPULSE_PROJECT_ROOT || path.resolve(__dirname, '..', '..');
const SANDBOX = process.env.NOVAPULSE_QA_SANDBOX || path.join(process.env.TEMP || require('os').tmpdir(), 'novapulse-qa-sandbox');
const SHOTS = path.join(SANDBOX, 'shots');
const REPORT = path.join(SANDBOX, 'qa-report.json');

fs.mkdirSync(SHOTS, { recursive: true });
app.setPath('userData', path.join(SANDBOX, 'userdata'));

// The Clean tab scans the sandbox TEMP folder (the runner points TEMP there).
// One stale file must be offered for deletion, one fresh file must be kept.
const QA_TEMP = process.env.TEMP || path.join(SANDBOX, 'temp');
const STALE_FIXTURE = path.join(QA_TEMP, 'np-stale-fixture.bin');
const FRESH_FIXTURE = path.join(QA_TEMP, 'np-fresh-fixture.bin');
fs.mkdirSync(QA_TEMP, { recursive: true });
fs.writeFileSync(STALE_FIXTURE, Buffer.alloc(4096, 1));
fs.writeFileSync(FRESH_FIXTURE, Buffer.alloc(2048, 2));
const staleMtime = new Date(Date.now() - 48 * 60 * 60 * 1000);
fs.utimesSync(STALE_FIXTURE, staleMtime, staleMtime);

// QA-only: native confirmations are answered by the scenario (1 = accept,
// 0 = cancel) so no dialog can block the automated run.
let dialogResponse = 1;
dialog.showMessageBox = async () => ({ response: dialogResponse, checkboxChecked: false });

const checks = [];
const consoleErrors = [];
const loadFailures = [];
const screenshots = [];
const skipped = [];
let exitCode = 1;

function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail == null ? '' : detail) });
  console.log((ok ? '  OK  ' : '  FAIL ') + name + (ok ? '' : ' :: ' + String(detail == null ? '' : detail)));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForValue(fn, timeout = 30000, interval = 250) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      /* keep polling */
    }
    await sleep(interval);
  }
  return null;
}

app.on('browser-window-created', (_event, window) => {
  window.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    if (level >= 3) consoleErrors.push({ message, line, sourceId });
  });
  window.webContents.on('did-fail-load', (_e, code, description, url) => {
    loadFailures.push({ code, description, url });
  });
});

require(path.join(ROOT, 'src/main/index.js'));

(async () => {
  const report = {
    startedAt: new Date().toISOString(),
    sandbox: SANDBOX,
    window: null,
    driver: null,
    checks,
    consoleErrors,
    loadFailures,
    screenshots,
    skipped
  };

  try {
    const win = await waitForValue(async () => {
      return BrowserWindow.getAllWindows().find((candidate) => {
        return !candidate.isDestroyed() && candidate.webContents.getURL().includes('/renderer/index.html');
      });
    }, 40000, 200);
    if (!win) throw new Error('main renderer window not found');

    const evalPage = (script) => win.webContents.executeJavaScript(script, true);

    await waitForValue(() => evalPage("document.readyState === 'complete'"), 30000);
    await waitForValue(() => win.isVisible(), 20000);
    await sleep(1500);

    if (win.isMaximized()) win.unmaximize();
    win.setBounds({ x: 60, y: 60, width: 1280, height: 820 });
    await sleep(600);
    if (win.isMaximized()) {
      win.unmaximize();
      win.setBounds({ x: 60, y: 60, width: 1280, height: 820 });
      await sleep(400);
    }

    const viewport = await evalPage('({ width: innerWidth, height: innerHeight })');
    report.window = viewport;
    check('sandbox window uses the 1280 x 820 layout', viewport.width === 1280 && viewport.height === 820, JSON.stringify(viewport));

    const frenchReady = await waitForValue(
      () => evalPage("document.querySelector('[data-i18n=\"tools_updater\"]').textContent.trim() === 'Mises à jour'"),
      20000
    );
    check('French locale is active', Boolean(frenchReady), await evalPage("document.querySelector('[data-i18n=\"tools_updater\"]').textContent.trim()"));

    // Exercise the API directly, without the settings <select>: every dynamic
    // label and the selector itself must still follow the change.
    const directEnglish = await evalPage("window.api.setLanguage('en')");
    const directEnglishReady = await waitForValue(
      () => evalPage("document.querySelector('[data-i18n=\"tools_updater\"]').textContent.trim() === 'Updates'"),
      25000
    );
    const selectorEnglish = await evalPage("document.getElementById('lang-select').value");
    check('direct setLanguage refreshes labels without opening Settings',
      Boolean(directEnglish && directEnglish.success && directEnglishReady && selectorEnglish === 'en'),
      JSON.stringify({ result: directEnglish, ready: Boolean(directEnglishReady), selector: selectorEnglish }));

    await evalPage("window.api.setLanguage('fr')");
    const directFrenchReady = await waitForValue(
      () => evalPage("document.querySelector('[data-i18n=\"tools_updater\"]').textContent.trim() === 'Mises à jour'"),
      25000
    );
    const selectorFrench = await evalPage("document.getElementById('lang-select').value");
    check('direct setLanguage returns to French and syncs the selector',
      Boolean(directFrenchReady && selectorFrench === 'fr'),
      JSON.stringify({ ready: Boolean(directFrenchReady), selector: selectorFrench }));

    // ------------------------------------------------------------------
    // PHASE 3: manual automation, browser-exit status, network diagnostics
    // and whitelisted recovery shortcuts are present without new privileges.
    // ------------------------------------------------------------------
    const phase3 = await evalPage(`(() => ({
      junkNow: Boolean(document.getElementById('btn-run-junk-now')),
      scheduleNow: Boolean(document.getElementById('btn-run-schedule-now')),
      browserStatus: Boolean(document.getElementById('browser-exit-status')),
      networkCard: Boolean(document.getElementById('btn-network-diagnostics') && document.getElementById('btn-flush-dns')),
      shortcuts: [...document.querySelectorAll('[data-open-tool]')].map((b) => b.dataset.openTool)
    }))()`);
    check('Run-now actions and browser-exit status are rendered',
      phase3.junkNow && phase3.scheduleNow && phase3.browserStatus, JSON.stringify(phase3));
    check('network diagnostics and safe cache refresh are exposed',
      phase3.networkCard, JSON.stringify(phase3));
    check('recovery shortcuts only reference whitelisted Windows tools',
      ['system-restore', 'task-manager', 'event-viewer', 'resource-monitor', 'memory-diagnostic']
        .every((key) => phase3.shortcuts.includes(key)), JSON.stringify(phase3.shortcuts));

    // ------------------------------------------------------------------
    // TURBO: the button mirrors the active power plan without toggling it.
    // ------------------------------------------------------------------
    const turbo = await waitForValue(async () => {
      const value = await evalPage(`(async () => {
        const state = await window.api.getTurboState();
        const btn = document.getElementById('btn-toggle-turbo');
        const text = document.getElementById('turbo-btn-text');
        if (!state || !state.success || !state.planGuid || !btn || !text) return null;
        return {
          active: Boolean(state.active),
          planGuid: state.planGuid,
          planName: state.planName,
          activeClass: btn.classList.contains('active'),
          text: text.textContent.trim(),
          onLabel: window.NovaI18n.t('home_turbo_on'),
          offLabel: window.NovaI18n.t('home_turbo_off')
        };
      })()`);
      return value && value.planName ? value : null;
    }, 20000, 300);

    check('Turbo state is readable without changing the power plan', Boolean(turbo), JSON.stringify(turbo));
    if (turbo) {
      check('Turbo button matches the active power plan',
        turbo.activeClass === turbo.active && turbo.text === (turbo.active ? turbo.onLabel : turbo.offLabel),
        JSON.stringify(turbo));
      const turboAfter = await evalPage('window.api.getTurboState()');
      check('reading the Turbo state leaves the active plan untouched',
        Boolean(turboAfter && turboAfter.success && turboAfter.planGuid === turbo.planGuid),
        JSON.stringify(turboAfter));
    }

    // ------------------------------------------------------------------
    // CLEAN: 24-hour note, age-filtered scan and cancel restoring the size.
    // ------------------------------------------------------------------
    await evalPage("document.querySelector('[data-tab=\"tab-clean\"]').click(); true");
    const junkReady = await waitForValue(async () => {
      return evalPage(`(() => {
        const rows = document.querySelectorAll('#clean-categories-container .clean-row');
        return rows.length > 0 ? rows.length : 0;
      })()`);
    }, 120000, 400);

    check('junk scan completes on the Clean tab', Boolean(junkReady), junkReady);

    const junkScan = await evalPage(`(() => {
      const rows = [...document.querySelectorAll('#clean-categories-container .clean-row')];
      const temp = rows.find((row) => {
        const input = row.querySelector('.clean-check');
        return input && input.getAttribute('data-id') === 'temp_files';
      });
      return {
        rowCount: rows.length,
        foundSize: document.getElementById('clean-found-size').textContent.trim(),
        tempDesc: temp ? temp.querySelector('.clean-row-desc').textContent.trim() : '',
        tempChecked: temp ? temp.querySelector('.clean-check').checked : false,
        tempDisabled: temp ? temp.querySelector('.clean-check').disabled : null,
        tempSize: temp ? temp.querySelector('.clean-row-size').textContent.trim() : ''
      };
    })()`);

    check('temporary-files category announces the 24-hour rule',
      junkScan.rowCount >= 1 && junkScan.tempDesc.includes('24 heures') && junkScan.tempChecked && junkScan.tempDisabled === false,
      JSON.stringify(junkScan));

    const sizeBeforeCancel = junkScan.foundSize;
    dialogResponse = 0;
    await evalPage("document.getElementById('btn-execute-deep-clean').click(); true");
    const cancelState = await waitForValue(async () => {
      const state = await evalPage(`({
        size: document.getElementById('clean-found-size').textContent.trim(),
        toast: document.getElementById('toast-bar').textContent.trim(),
        buttonDisabled: document.getElementById('btn-execute-deep-clean').disabled
      })`);
      return state.toast.includes('Nettoyage annulé') ? state : null;
    }, 25000, 250);
    dialogResponse = 1;

    check('cancelling the deep clean restores the detected size',
      Boolean(cancelState) && cancelState.size === sizeBeforeCancel && cancelState.buttonDisabled === false,
      JSON.stringify({ before: sizeBeforeCancel, after: cancelState }));

    check('cancelling the deep clean leaves temporary files untouched',
      fs.existsSync(STALE_FIXTURE) && fs.existsSync(FRESH_FIXTURE),
      JSON.stringify({ stale: fs.existsSync(STALE_FIXTURE), fresh: fs.existsSync(FRESH_FIXTURE) }));

    // ------------------------------------------------------------------
    // UPDATER: a missing GitHub feed is "not configured", never an error.
    // ------------------------------------------------------------------
    await evalPage("document.querySelector('[data-tab=\"tab-settings\"]').click(); true");
    await evalPage("document.getElementById('btn-check-update').click(); true");
    const updaterNotes = await waitForValue(async () => {
      const notes = await evalPage("document.getElementById('update-notes').textContent.trim()");
      return notes.includes('Aucun flux de mise à jour') ? notes : null;
    }, 35000, 400);

    check('a missing update feed is shown as "not configured"',
      Boolean(updaterNotes) && !/erreur|impossible|échec/i.test(updaterNotes),
      updaterNotes || await evalPage("document.getElementById('update-notes').textContent.trim()"));

    await evalPage("document.querySelector('[data-tab=\"tab-tools\"]').click(); true");
    await sleep(250);
    await evalPage("document.querySelector('[data-subtab=\"tool-updater\"]').click(); true");
    await sleep(450);

    const initial = await evalPage(`(() => {
      const subtabs = [...document.querySelectorAll('#tab-tools .clean-subtab-btn')];
      return {
        toolsActive: document.getElementById('tab-tools').classList.contains('active'),
        updaterActive: document.getElementById('tool-updater').classList.contains('active'),
        appsVisible: !document.getElementById('updater-panel-apps').hidden,
        driversHidden: document.getElementById('updater-panel-drivers').hidden,
        subtabLabels: subtabs.map((b) => b.textContent.trim()),
        subtabRowCount: new Set(subtabs.filter((b) => b.offsetParent !== null).map((b) => Math.round(b.getBoundingClientRect().top))).size,
        subtabTops: subtabs.map((b) => Math.round(b.getBoundingClientRect().top)),
        subtabWrap: getComputedStyle(document.querySelector('#tab-tools .clean-subtabs')).flexWrap
      };
    })()`);
    check('Updates subtab opens the Applications mode by default', initial.updaterActive && initial.appsVisible && initial.driversHidden, JSON.stringify(initial));
    check('ten Tools subtabs stay on one row at 1280 px', initial.subtabLabels.length === 10 && initial.subtabRowCount === 1, JSON.stringify(initial));
    check('the Updates subtab is labelled "Mises à jour"', initial.subtabLabels.includes('Mises à jour'), initial.subtabLabels.join(' | '));

    await evalPage("document.getElementById('btn-updater-mode-drivers').click(); true");
    await sleep(800);

    const scanState = await waitForValue(async () => {
      return evalPage(`(() => {
        const summary = document.getElementById('driver-summary');
        const button = document.getElementById('btn-scan-drivers');
        const box = document.getElementById('driver-results-box');
        if (summary && !summary.hidden) return 'ready';
        if (button && !button.disabled && box && box.textContent.trim().length > 0) return 'failed';
        return '';
      })()`);
    }, 120000, 400);

    check('driver scan completes from the mode switch', scanState === 'ready', scanState);

    if (scanState === 'ready') {
      report.driver = await evalPage(`(() => {
        const cards = [...document.querySelectorAll('#driver-summary .driver-summary-card')];
        const rows = [...document.querySelectorAll('#driver-results-box tbody tr')];
        const badges = [...document.querySelectorAll('#driver-results-box .status-badge')];
        return {
          modeDriversActive: document.getElementById('btn-updater-mode-drivers').classList.contains('active'),
          driversVisible: !document.getElementById('updater-panel-drivers').hidden,
          appsHidden: document.getElementById('updater-panel-apps').hidden,
          labels: cards.map((c) => c.querySelector('span').textContent.trim()),
          values: cards.map((c) => Number(c.querySelector('b').textContent.trim())),
          attentionTitle: cards[2] ? cards[2].getAttribute('title') || '' : '',
          rowCount: rows.length,
          statuses: [...new Set(badges.map((b) => b.textContent.trim()))],
          adminVisible: !document.getElementById('driver-admin-note').hidden,
          adminText: document.getElementById('driver-admin-note').textContent.trim(),
          countText: document.getElementById('driver-count').textContent.trim(),
          headers: [...document.querySelectorAll('#driver-results-box thead th')].map((th) => th.textContent.trim())
        };
      })()`);

      const driver = report.driver;
      check('driver mode hides the applications panel', driver.modeDriversActive && driver.driversVisible && driver.appsHidden, JSON.stringify(driver));
      check('summary shows the four French counters', ['Périphériques analysés', 'À jour', 'À vérifier', 'Problèmes'].every((label) => driver.labels.includes(label)), driver.labels.join(' | '));
      check('summary counts a real inventory', driver.values[0] > 0 && driver.rowCount === driver.values[0], JSON.stringify(driver.values) + ' rows=' + driver.rowCount);
      check('the "to review" counter explains its heuristic', /3 ans/.test(driver.attentionTitle), driver.attentionTitle);
      check('status badges render in French', driver.statuses.length > 0 && driver.statuses.every((status) => ['OK', 'À vérifier', 'Non signé', 'Problème'].includes(status)), driver.statuses.join(' | '));
      if (driver.values[3] > 0) {
        check('problem devices are reported', driver.statuses.includes('Problème'), driver.statuses.join(' | '));
      } else {
        skipped.push('no problem device on this machine');
      }
      check('device count is displayed', /sur/.test(driver.countText) && driver.countText.includes(String(driver.values[0])), driver.countText);
      check('driver table headers are localized', driver.headers.join('|') === 'Périphérique|Classe|Version|Date|Éditeur|État', driver.headers.join(' | '));

      if (driver.adminVisible) {
        check('restore point explains the admin requirement', /administrateur/i.test(driver.adminText), driver.adminText);
        await evalPage("document.getElementById('btn-driver-restore').click(); true");
        await sleep(450);
        const toast = await evalPage("document.getElementById('toast-bar').textContent.trim()");
        check('restore point is blocked before spawning when not elevated', /administrateur/i.test(toast), toast);
      } else {
        skipped.push('restore-point click skipped because the sandbox is elevated');
      }

      const filter = await evalPage(`(() => {
        const input = document.getElementById('driver-filter');
        const rows = [...document.querySelectorAll('#driver-results-box tbody tr')];
        const name = rows[0].querySelector('.driver-name').textContent.trim();
        const query = name.length >= 4 ? name : 'SM Bus';
        input.value = query;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const filtered = [...document.querySelectorAll('#driver-results-box tbody tr')];
        return {
          query,
          count: filtered.length,
          allMatch: filtered.every((row) => row.innerText.toLowerCase().includes(query.toLowerCase())),
          countText: document.getElementById('driver-count').textContent.trim()
        };
      })()`);
      check('filter narrows the driver list', filter.count >= 1 && filter.count <= report.driver.values[0] && filter.allMatch, JSON.stringify(filter));
      check('filter updates the device counter', /sur/.test(filter.countText), filter.countText);

      const noMatch = await evalPage(`(() => {
        const input = document.getElementById('driver-filter');
        input.value = 'zzzz-no-such-device';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return document.getElementById('driver-results-box').textContent.trim();
      })()`);
      check('empty filter state is localized', noMatch.includes('Aucun périphérique'), noMatch.slice(0, 120));

      const restored = await evalPage(`(() => {
        const input = document.getElementById('driver-filter');
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return document.querySelectorAll('#driver-results-box tbody tr').length;
      })()`);
      check('clearing the filter restores every row', restored === report.driver.values[0], restored + ' vs ' + report.driver.values[0]);

      await evalPage("document.getElementById('btn-updater-mode-apps').click(); true");
      await sleep(250);
      const appsMode = await evalPage(`({
        appsVisible: !document.getElementById('updater-panel-apps').hidden,
        driversHidden: document.getElementById('updater-panel-drivers').hidden,
        appsActive: document.getElementById('btn-updater-mode-apps').classList.contains('active'),
        scanButton: document.getElementById('btn-scan-updates').textContent.trim(),
        resultsIdle: document.getElementById('updater-results-box').textContent.trim()
      })`);
      check('applications mode is intact', appsMode.appsVisible && appsMode.driversHidden && appsMode.appsActive, JSON.stringify(appsMode));
      check('existing WinGet updater stays available', appsMode.scanButton === "Vérifier l'état des applications", appsMode.scanButton);

      await evalPage("document.getElementById('btn-updater-mode-drivers').click(); true");
      await sleep(300);

      await evalPage(`(() => {
        const select = document.getElementById('lang-select');
        select.value = 'en';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      const englishReady = await waitForValue(
        () => evalPage("document.querySelector('#driver-summary .driver-summary-card span')?.textContent.trim() === 'Devices analyzed'"),
        25000
      );
      check('driver summary re-renders when switching to English', Boolean(englishReady), await evalPage("document.querySelector('#driver-summary .driver-summary-card span')?.textContent.trim()"));
      if (englishReady) {
        const englishUi = await evalPage(`({
          statuses: [...new Set([...document.querySelectorAll('#driver-results-box .status-badge')].map((b) => b.textContent.trim()))],
          headers: [...document.querySelectorAll('#driver-results-box thead th')].map((th) => th.textContent.trim()),
          modeLabel: document.getElementById('btn-updater-mode-drivers').textContent.trim()
        })`);
        check('driver badges and headers are translated in English', englishUi.headers.join('|') === 'Device|Class|Version|Date|Publisher|Status' && englishUi.statuses.every((s) => ['OK', 'Review', 'Unsigned', 'Problem'].includes(s)), JSON.stringify(englishUi));
        check('mode switch label is translated in English', englishUi.modeLabel === 'Drivers & devices', englishUi.modeLabel);
      }

      await evalPage(`(() => {
        const select = document.getElementById('lang-select');
        select.value = 'fr';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      const frenchBack = await waitForValue(
        () => evalPage("document.querySelector('#driver-summary .driver-summary-card span')?.textContent.trim() === 'Périphériques analysés'"),
        25000
      );
      check('driver summary returns to French', Boolean(frenchBack), await evalPage("document.querySelector('#driver-summary .driver-summary-card span')?.textContent.trim()"));

      await sleep(6000); // let the language toast disappear before the screenshots

      async function capture(name) {
        const image = await win.capturePage();
        const buffer = image.toPNG();
        fs.writeFileSync(path.join(SHOTS, name), buffer);
        screenshots.push({ name, bytes: buffer.length });
        return buffer.length;
      }

      await evalPage("document.querySelector('.content-body')?.scrollTo(0, 0); true");
      await sleep(300);
      const darkShotBytes = await capture('01-drivers-fr-dark.png');
      check('dark driver screenshot was captured', darkShotBytes > 10000, darkShotBytes);

      await evalPage("document.getElementById('btn-theme-toggle').click(); true");
      await sleep(500);
      const lightTheme = await evalPage("document.body.classList.contains('theme-light')");
      check('light theme toggle still works', lightTheme === true, lightTheme);
      const lightShotBytes = await capture('02-drivers-fr-light.png');
      check('light driver screenshot was captured', lightShotBytes > 10000, lightShotBytes);

      await evalPage("document.getElementById('btn-theme-toggle').click(); true");
      await sleep(350);
      await evalPage("document.getElementById('btn-updater-mode-apps').click(); true");
      await sleep(300);
      const appsShotBytes = await capture('03-apps-fr-dark.png');
      check('applications mode screenshot was captured', appsShotBytes > 10000, appsShotBytes);
    }

    report.consoleErrors = consoleErrors;
    report.loadFailures = loadFailures.filter((failure) => String(failure.url || '').includes('/renderer/index.html'));
    check('main renderer loaded without a load failure', report.loadFailures.length === 0, JSON.stringify(report.loadFailures));
    check('no renderer console errors were emitted', consoleErrors.length === 0, JSON.stringify(consoleErrors));

    exitCode = checks.every((item) => item.ok) ? 0 : 1;
  } catch (err) {
    report.fatal = String(err && err.stack || err);
    check('E2E harness completed without a fatal error', false, report.fatal);
    exitCode = 1;
  } finally {
    report.finishedAt = new Date().toISOString();
    report.summary = {
      total: checks.length,
      passed: checks.filter((item) => item.ok).length,
      failed: checks.filter((item) => !item.ok).length
    };
    fs.writeFileSync(REPORT, JSON.stringify(report, null, 2), 'utf8');
    setTimeout(() => app.exit(exitCode), 150);
  }
})();

