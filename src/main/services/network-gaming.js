'use strict';

const { execFile } = require('child_process');
const net = require('net');

function normalizeHost(value) {
  const host = String(value || '').trim();
  if (net.isIP(host)) return host;
  if (host.length > 253 || !/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(host)) return '';
  if (host.includes('..') || host.split('.').some(label => label.length > 63 || label.startsWith('-') || label.endsWith('-'))) return '';
  return host;
}

function summarizeNetworkSamples(host, samples, requested = 10) {
  const sent = Math.max(0, Math.round(Number(requested) || 0));
  const valid = (Array.isArray(samples) ? samples : [])
    .map(value => value === null || value === undefined || String(value).trim() === '' ? NaN : Number(value))
    .filter(value => Number.isFinite(value) && value >= 0)
    .slice(0, sent);
  const sum = valid.reduce((total, value) => total + value, 0);
  const deltas = valid.slice(1).map((value, index) => Math.abs(value - valid[index]));
  return {
    success: true,
    host,
    sent,
    received: valid.length,
    lost: sent - valid.length,
    lossPct: sent > 0 ? Math.round((sent - valid.length) / sent * 100) : 0,
    minMs: valid.length ? Math.min(...valid) : null,
    averageMs: valid.length ? Math.round(sum / valid.length * 10) / 10 : null,
    maxMs: valid.length ? Math.max(...valid) : null,
    jitterMs: deltas.length ? Math.round(deltas.reduce((total, value) => total + value, 0) / deltas.length * 10) / 10 : null,
    samples: valid
  };
}

async function testGamingNetwork(hostInput, countInput = 10) {
  if (process.platform !== 'win32') return { success: false, error: 'unsupported_platform' };
  const host = normalizeHost(hostInput);
  if (!host) return { success: false, error: 'invalid_host' };
  const count = Math.min(20, Math.max(5, Math.round(Number(countInput) || 10)));
  const script = `$ErrorActionPreference = 'Stop'; $ping = New-Object System.Net.NetworkInformation.Ping; $times = @(); $failure = ''; try { for ($i = 0; $i -lt ${count}; $i++) { try { $reply = $ping.Send('${host}', 1000); if ($reply.Status -eq [System.Net.NetworkInformation.IPStatus]::Success) { $times += [int64]$reply.RoundtripTime } } catch { $failure = $_.Exception.Message; break }; if ($i -lt ${count - 1}) { Start-Sleep -Milliseconds 100 } } } finally { $ping.Dispose() }; [pscustomobject]@{ samples = @($times); failure = $failure } | ConvertTo-Json -Compress`;
  const output = await new Promise(resolve => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: count * 2500 + 10000, windowsHide: true, encoding: 'utf8', maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => resolve({ error, stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() })
    );
  });
  if (output.error && !output.stdout) {
    return { success: false, error: output.stderr || output.error.message };
  }
  let samples = [];
  if (output.stdout) {
    try {
      const parsed = JSON.parse(output.stdout);
      if (parsed && !Array.isArray(parsed) && parsed.failure) {
        return { success: false, error: 'network_probe_failed' };
      }
      samples = parsed && !Array.isArray(parsed) && Array.isArray(parsed.samples)
        ? parsed.samples
        : Array.isArray(parsed) ? parsed : parsed == null ? [] : [parsed];
    } catch {
      return { success: false, error: 'network_result_unavailable' };
    }
  }
  return summarizeNetworkSamples(host, samples, count);
}

module.exports = { normalizeHost, summarizeNetworkSamples, testGamingNetwork };
