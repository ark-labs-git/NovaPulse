/**
 * Local, read-only network diagnostics plus a safe DNS/ARP cache refresh.
 *
 * No Winsock reset, no proxy changes and no adapter enable/disable: those can
 * break VPN, antivirus or corporate network setups until a reboot. Everything
 * here either reads Windows state or removes disposable resolver caches.
 */
const { execFile } = require('child_process');
const dns = require('dns').promises;
const net = require('net');

const ADAPTER_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$out = @()
foreach ($a in (Get-NetAdapter -ErrorAction SilentlyContinue)) {
  if ($a.Status -ne 'Up') { continue }
  $gw = (Get-NetRoute -InterfaceIndex $a.InterfaceIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
    Sort-Object RouteMetric | Select-Object -First 1).NextHop
  $servers = @(Get-DnsClientServerAddress -InterfaceIndex $a.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty ServerAddresses)
  $out += [pscustomobject]@{
    name = [string]$a.Name
    type = [string]$a.InterfaceType
    speedMbps = [long]$a.LinkSpeed / 1000000
    gateway = [string]$gw
    dns = @($servers | Where-Object { $_ })
  }
}
if ($out.Count -gt 0) { $out | ConvertTo-Json -Compress -Depth 6 }
`;

function runPowerShell(script, timeout = 20000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({
        success: !err,
        stdout: String(stdout || '').trim(),
        error: err ? (String(stderr || '').trim() || err.message) : null
      })
    );
  });
}

function parseAdapters(stdout) {
  const text = String(stdout || '').trim();
  if (!text) return [];
  const parsed = JSON.parse(text);
  return (Array.isArray(parsed) ? parsed : [parsed])
    .map((raw) => ({
      name: String(raw.name || '').trim(),
      type: String(raw.type || '').trim(),
      speedMbps: Number(raw.speedMbps) || 0,
      gateway: String(raw.gateway || '').trim(),
      dns: Array.isArray(raw.dns) ? raw.dns.map(String).filter(Boolean) : []
    }))
    .filter((adapter) => adapter.name);
}

async function getNetworkDiagnostics() {
  const result = {
    success: false,
    adapters: [],
    dnsWorking: null,
    gatewayReachable: null,
    error: null
  };

  if (process.platform !== 'win32') {
    result.error = 'unsupported_platform';
    return result;
  }

  try {
    const [adapters, dnsCheck] = await Promise.all([
      runPowerShell(ADAPTER_SCRIPT),
      dns.resolve4('dns.google').then(() => true).catch(() => false)
    ]);

    result.adapters = adapters.success ? parseAdapters(adapters.stdout) : [];
    result.dnsWorking = dnsCheck;
    const gateway = result.adapters.find((adapter) => adapter.gateway)?.gateway;
    if (gateway && net.isIP(gateway)) {
      const { err } = await runSystemCommand('ping.exe', ['-n', '1', '-w', '1000', gateway], 3000);
      result.gatewayReachable = !err;
    }
    result.success = true;
    return result;
  } catch (err) {
    result.error = err.message;
    return result;
  }
}

/** DNS + ARP refresh only. Never resets Winsock or modifies adapters. */
async function flushDnsCacheOnly() {
  if (process.platform !== 'win32') {
    return { success: false, error: 'unsupported_platform' };
  }
  try {
    const dnsFlush = await runSystemCommand('ipconfig.exe', ['/flushdns'], 10000);
    const arpFlush = await runSystemCommand('netsh.exe', ['interface', 'ip', 'delete', 'arpcache'], 10000);
    return {
      success: !dnsFlush.err && !arpFlush.err,
      dnsFlushed: !dnsFlush.err,
      arpFlushed: !arpFlush.err,
      error: dnsFlush.err || arpFlush.err || null
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function runSystemCommand(file, args, timeout) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
      resolve({ err, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

module.exports = {
  ADAPTER_SCRIPT,
  parseAdapters,
  getNetworkDiagnostics,
  flushDnsCacheOnly
};
