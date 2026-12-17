const { execFile } = require('child_process');
const { listStartupPrograms } = require('./tools-manager');

/**
 * Boot performance analysis.
 *
 * Windows records the real numbers of every boot in the
 * Microsoft-Windows-Diagnostics-Performance/Operational log, event ID 100, which
 * carries BootTime (ms), MainPathBootTime, BootPostBootTime and DegradationTime.
 * Reading it is far more accurate than any timer we could start ourselves.
 *
 * Reading the log needs the Diagnostics-Performance channel, so when it is not
 * readable the report falls back to a heuristic built from the startup programs
 * and never claims a precise duration it did not measure.
 */

function runPs(script, timeout = 25000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout, windowsHide: true, encoding: 'utf8' },
      (err, stdout) => resolve(err ? '' : String(stdout || '').trim())
    );
  });
}

/** Parses the boot event and returns the raw measurements, or null. */
async function readLastBootEvent() {
  const ps =
    "$ErrorActionPreference = 'SilentlyContinue'\n" +
    "$e = Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Diagnostics-Performance/Operational'; Id = 100 } -MaxEvents 1\n" +
    "if ($e) {\n" +
    "  $x = [xml]$e.ToXml()\n" +
    "  $d = @{}\n" +
    "  foreach ($n in $x.Event.EventData.Data) { $d[$n.Name] = $n.'#text' }\n" +
    "  [pscustomobject]@{\n" +
    "    time = $d.BootTime\n" +
    "    mainPath = $d.MainPathBootTime\n" +
    "    postBoot = $d.BootPostBootTime\n" +
    "    degradation = $d.DegradationTime\n" +
    "    slow = $d.BootDegradationTime\n" +
    "  } | ConvertTo-Json -Compress\n" +
    "}";

  const raw = await runPs(ps);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const time = Number(parsed.time);
    if (!Number.isFinite(time) || time <= 0) return null;
    return {
      bootTimeMs: time,
      mainPathMs: Number(parsed.mainPath) || 0,
      postBootMs: Number(parsed.postBoot) || 0,
      degradationMs: Number(parsed.degradation) || 0
    };
  } catch {
    return null;
  }
}

/**
 * Normalizes the startup list coming from tools-manager, which returns
 * `{ success, items: [{ Name, Command, Location, Enabled }] }`.
 */
function normalizeStartup(startup) {
  const items = Array.isArray(startup) ? startup : (startup && startup.items) || [];
  return items
    .filter((p) => p && (p.Name || p.name))
    .map((p) => ({
      name: p.Name || p.name || '',
      command: p.Command || p.command || '',
      location: p.Location || p.location || '',
      scope: p.Scope || p.scope || '',
      enabled: (p.Enabled !== false) && (p.enabled !== false)
    }));
}

/**
 * Score from 0 to 100 where 100 is a very fast boot. The duration thresholds
 * follow the ranges Microsoft documents for a healthy Windows 10/11 boot.
 */
function scoreBoot(bootTimeMs, startupCount, measured) {
  let score = 100;
  if (measured && bootTimeMs) {
    // 10 s or less is excellent, 40 s or more is bad.
    score -= Math.max(0, Math.round((bootTimeMs - 10000) / 300));
  } else {
    // No measurement available: only the startup load can be judged, so the
    // score is capped below 100 to avoid claiming a perfect boot out of thin air.
    score = 70;
  }
  // Each startup program costs roughly 0.4 s of main path time.
  score -= Math.min(30, startupCount * 4);
  return Math.max(0, Math.min(100, score));
}

async function buildBootReport() {
  const [event, startup] = await Promise.all([
    readLastBootEvent(),
    listStartupPrograms().catch(() => ({ items: [] }))
  ]);

  const programs = normalizeStartup(startup);
  const enabled = programs.filter((p) => p.enabled);

  if (event) {
    return {
      measured: true,
      bootTimeMs: event.bootTimeMs,
      mainPathMs: event.mainPathMs,
      postBootMs: event.postBootMs,
      degradationMs: event.degradationMs,
      startupCount: enabled.length,
      totalPrograms: programs.length,
      score: scoreBoot(event.bootTimeMs, enabled.length, true),
      programs: programs.slice(0, 12)
    };
  }

  // No log access: only the startup load is known, so no duration is invented.
  return {
    measured: false,
    bootTimeMs: 0,
    mainPathMs: 0,
    postBootMs: 0,
    degradationMs: 0,
    startupCount: enabled.length,
    totalPrograms: programs.length,
    score: scoreBoot(0, enabled.length, false),
    programs: programs.slice(0, 12)
  };
}

module.exports = { buildBootReport, scoreBoot, readLastBootEvent };