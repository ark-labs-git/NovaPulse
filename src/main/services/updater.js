const { app } = require('electron');
const https = require('https');
const http = require('http');
const { mt } = require('../i18n');

const GITHUB_REPO = 'novapulse/novapulse-pc';
const UPDATE_CHECK_INTERVAL = 6 * 60 * 60 * 1000;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 15000;

class HttpStatusError extends Error {
  constructor(code) {
    super(mt('upd_err_http', { code }));
    this.name = 'HttpStatusError';
    this.statusCode = code;
  }
}

function getCurrentVersion() {
  return app ? app.getVersion() : '1.0.0';
}

function compareVersions(a, b) {
  const partsA = String(a).replace(/^v/, '').split(/[.-]/).map(x => parseInt(x, 10) || 0);
  const partsB = String(b).replace(/^v/, '').split(/[.-]/).map(x => parseInt(x, 10) || 0);
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const va = partsA[i] || 0;
    const vb = partsB[i] || 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  return 0;
}

function fetchJson(url, redirectsLeft = MAX_REDIRECTS) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    const request = client.get(url, { headers: { 'User-Agent': 'NovaPulse-PC-Updater' } }, (res) => {
      // Follow redirects: release APIs and asset URLs commonly answer with 3xx.
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) {
          reject(new Error(mt('upd_bad_response')));
          return;
        }
        const next = new URL(res.headers.location, url).toString();
        fetchJson(next, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new HttpStatusError(res.statusCode));
        return;
      }
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error(mt('upd_bad_response')));
        }
      });
    }).on('error', reject);

    request.setTimeout(REQUEST_TIMEOUT_MS, () => {
      request.destroy(new Error(mt('upd_error')));
    });
  });
}

async function checkForUpdates() {
  try {
    const release = await fetchJson('https://api.github.com/repos/' + GITHUB_REPO + '/releases/latest');
    const latestVersion = (release.tag_name || release.name || '0.0.0').replace(/^v/i, '');
    const isNewer = compareVersions(latestVersion, getCurrentVersion()) > 0;

    let downloadUrl = null;
    if (isNewer && Array.isArray(release.assets)) {
      const exeAsset = release.assets.find((asset) =>
        asset && typeof asset.name === 'string' && /\.(exe|msi)$/i.test(asset.name)
      );
      if (exeAsset) downloadUrl = exeAsset.browser_download_url;
    }
    // Repositories without a packaged asset can still point at the release page.
    if (isNewer && !downloadUrl) downloadUrl = release.html_url || null;

    return {
      success: true,
      hasUpdate: isNewer,
      currentVersion: getCurrentVersion(),
      latestVersion,
      releaseNotes: release.body || '',
      downloadUrl,
      publishedAt: release.published_at || ''
    };
  } catch (err) {
    // A build whose update feed does not exist yet must not look broken to the
    // user, and must never become a periodic notification.
    if (err && err.statusCode === 404) {
      return {
        success: true,
        hasUpdate: false,
        unavailable: true,
        currentVersion: getCurrentVersion(),
        latestVersion: getCurrentVersion(),
        releaseNotes: '',
        downloadUrl: null,
        publishedAt: ''
      };
    }
    return { success: false, error: err.message };
  }
}

async function checkForUpdatesWithNotify(sendNotification) {
  try {
    const info = await checkForUpdates();
    if (!info.success) {
      return info;
    }

    if (info.hasUpdate && info.downloadUrl) {
      sendNotification({
        title: mt('upd_title_notify'),
        body: mt('upd_body_notify', { version: info.latestVersion }),
        data: { downloadUrl: info.downloadUrl, latestVersion: info.latestVersion }
      });
    }

    return info;
  } catch (err) {
    return { success: false, error: err.message };
  }
}

module.exports = {
  checkForUpdates,
  checkForUpdatesWithNotify,
  compareVersions,
  UPDATE_CHECK_INTERVAL
};
