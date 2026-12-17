/**
 * One-shot "full PC check-up".
 *
 * Aggregates the existing scans instead of duplicating them, then turns the
 * numbers into a small score and a list of checks. Wording stays in the
 * renderer: the service returns identifiers, statuses and values only, so the
 * result is identical in every language.
 */
const { scanJunkFiles } = require('./cleaner');
const { scanBrowserPrivacy } = require('./browser-cleaner');
const { analyzeDisks } = require('./disk-maintenance');
const { getSystemHealth } = require('./health-probe');

function settledValue(result, fallback = null) {
  return result && result.status === 'fulfilled' ? result.value : fallback;
}

function statusFromBytes(bytes, warnAt, badAt) {
  if (bytes >= badAt) return 'bad';
  if (bytes >= warnAt) return 'warn';
  return 'ok';
}

function analyzeSecurity(health) {
  if (!health || health.available === false) {
    return { status: 'unknown', issueCount: 0 };
  }
  let bad = 0;
  let warn = 0;
  if (health.firewallEnabled === false) bad++;
  if (health.defenderPresent === true && health.defenderRealtime === false) warn++;
  if (Number(health.defenderSigAgeDays) > 7) warn++;
  if (health.restorePoints === 0) warn++;
  if (health.windowsActivated === false) warn++;
  if (health.uacEnabled === false) warn++;
  const status = bad > 0 ? 'bad' : warn > 0 ? 'warn' : 'ok';
  return { status, issueCount: bad + warn };
}

function analyzeReliability(health) {
  if (!health || health.available === false) {
    return { status: 'unknown', issueCount: 0 };
  }
  let bad = 0;
  let warn = 0;
  if (health.pendingReboot === true) warn++;
  if (Number(health.eventErrors7d) > 20) bad++;
  else if (Number(health.eventErrors7d) > 0) warn++;
  if (Number(health.deviceProblems) > 0) warn++;
  if (health.batteryPresent === true && Number(health.batteryHealthPct) < 60) warn++;
  const status = bad > 0 ? 'bad' : warn > 0 ? 'warn' : 'ok';
  return { status, issueCount: bad + warn };
}

function analyzeStartup(health) {
  const count = Number(health && health.startupCount);
  if (!Number.isFinite(count)) return { status: 'unknown', count: null };
  if (count > 20) return { status: 'bad', count };
  if (count > 10) return { status: 'warn', count };
  return { status: 'ok', count };
}

function chooseDisk(disks) {
  const volumes = disks && Array.isArray(disks.volumes) ? disks.volumes : [];
  if (!volumes.length) return null;
  return volumes.reduce((lowest, volume) => {
    if (!lowest) return volume;
    return volume.freePct < lowest.freePct ? volume : lowest;
  }, null);
}

async function runFullHealthCheck() {
  const [junkResult, browserResult, diskResult, healthResult] = await Promise.allSettled([
    scanJunkFiles(),
    scanBrowserPrivacy(),
    analyzeDisks(),
    getSystemHealth(false)
  ]);

  const junk = settledValue(junkResult, null);
  const browsers = settledValue(browserResult, null);
  const disks = settledValue(diskResult, null);
  const health = settledValue(healthResult, null);

  const junkBytes = Number(junk && junk.totalBytes) || 0;
  const browserBytes = Number(browsers && browsers.totals && browsers.totals.totalBytes) || 0;
  const disk = chooseDisk(disks);
  const security = analyzeSecurity(health);
  const reliability = analyzeReliability(health);
  const startup = analyzeStartup(health);

  const checks = [
    {
      id: 'junk',
      status: junk ? statusFromBytes(junkBytes, 1024 * 1024 * 1024, 5 * 1024 * 1024 * 1024) : 'unknown',
      bytes: junkBytes,
      files: Number(junk && junk.totalFiles) || 0
    },
    {
      id: 'browsers',
      status: browsers
        ? statusFromBytes(browserBytes, 500 * 1024 * 1024, 2 * 1024 * 1024 * 1024)
        : 'unknown',
      bytes: browserBytes,
      cacheBytes: Number(browsers && browsers.totals && browsers.totals.cacheBytes) || 0,
      historyBytes: Number(browsers && browsers.totals && browsers.totals.historyBytes) || 0,
      cookieBytes: Number(browsers && browsers.totals && browsers.totals.cookieBytes) || 0,
      browserCount: browsers && Array.isArray(browsers.browsers) ? browsers.browsers.length : 0,
      runningCount: browsers && Array.isArray(browsers.browsers)
        ? browsers.browsers.filter((b) => b.running).length
        : 0
    },
    {
      id: 'disk',
      status: disk
        ? (disk.freePct < 5 ? 'bad' : disk.freePct < 10 ? 'warn' : 'ok')
        : 'unknown',
      drive: disk ? disk.letter : '',
      freeBytes: disk ? disk.free : 0,
      totalBytes: disk ? disk.size : 0,
      freePct: disk ? disk.freePct : 0,
      media: disk ? disk.media : 'unknown',
      trimKnown: Boolean(disks && disks.trim && disks.trim.known),
      trimEnabled: disks && disks.trim ? disks.trim.enabled : null
    },
    {
      id: 'security',
      status: security.status,
      issueCount: security.issueCount
    },
    {
      id: 'reliability',
      status: reliability.status,
      issueCount: reliability.issueCount
    },
    {
      id: 'startup',
      status: startup.status,
      count: startup.count
    }
  ];

  let score = 100;
  if (junkBytes >= 5 * 1024 * 1024 * 1024) score -= 20;
  else if (junkBytes >= 1024 * 1024 * 1024) score -= 10;
  else if (junkBytes >= 500 * 1024 * 1024) score -= 5;

  if (browserBytes >= 2 * 1024 * 1024 * 1024) score -= 10;
  else if (browserBytes >= 500 * 1024 * 1024) score -= 5;

  if (disk) {
    if (disk.freePct < 5) score -= 30;
    else if (disk.freePct < 10) score -= 20;
    else if (disk.freePct < 20) score -= 10;
  }

  if (security.status === 'bad') score -= 20;
  else if (security.status === 'warn') score -= 10;

  if (reliability.status === 'bad') score -= 15;
  else if (reliability.status === 'warn') score -= 6;

  if (startup.status === 'bad') score -= 10;
  else if (startup.status === 'warn') score -= 5;

  score = Math.max(0, Math.min(100, Math.round(score)));

  return {
    success: true,
    score,
    checks,
    generatedAt: Date.now(),
    partial: !junk || !browsers || !disks || !health
  };
}

module.exports = { runFullHealthCheck };
