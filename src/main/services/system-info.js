const si = require('systeminformation');
const os = require('os');
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { formatBytes, escapeHtml } = require('./utils');
const { mt, getLang, BASE_LANG } = require('../i18n');

// Empreinte matérielle ultra-légère (synchrone, < 5 ms) :
// permet de détecter un changement de composant (RAM, CPU, disque)
// sans relancer un scan complet du système.
function getSystemFingerprint() {
  const parts = [];
  try {
    const cpus = os.cpus();
    parts.push(cpus[0] ? cpus[0].model.trim() : 'cpu-unknown');
    parts.push(String(cpus.length));
    parts.push(String(os.totalmem()));
    parts.push(os.hostname());
  } catch {
    parts.push('base-unknown');
  }

  if (process.platform === 'win32') {
    for (const letter of ['C', 'D', 'E', 'F', 'G', 'H']) {
      try {
        const st = fsSync.statfsSync(letter + ':\\');
        parts.push(letter + ':' + String(BigInt(st.blocks) * BigInt(st.bsize)));
      } catch {
        // Drive absent or inaccessible: ignored
      }
    }
  } else {
    // POSIX systems expose mounted filesystems rather than Windows drive letters.
    // Include the home volume so replacing a disk also invalidates the cache.
    try {
      const homeVolume = path.parse(os.homedir()).root || '/';
      const st = fsSync.statfsSync(homeVolume);
      parts.push(homeVolume + ':' + String(BigInt(st.blocks) * BigInt(st.bsize)));
    } catch {
      // Filesystem details are optional; the CPU/RAM/hostname fingerprint remains.
    }
  }

  return parts.join('|');
}

function cleanCpuName(brand) {
  if (!brand) return mt('si_cpu_generic');
  return brand
    .replace(/^Intel\s+Gen\s+Intel®?\s*/i, 'Intel® ')
    .replace(/^AMD\s+AMD\s*/i, 'AMD ')
    .replace(/\(R\)/gi, '®')
    .replace(/\(TM\)/gi, '™')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatUptime(uptimeSeconds) {
  if (!uptimeSeconds || uptimeSeconds < 60) return mt('si_less_than_minute');
  const days = Math.floor(uptimeSeconds / (24 * 3600));
  const hours = Math.floor((uptimeSeconds % (24 * 3600)) / 3600);
  const minutes = Math.floor((uptimeSeconds % 3600) / 60);

  const parts = [];
  if (days > 0) parts.push(mt('si_uptime_days', { count: days }));
  if (hours > 0) parts.push(mt('si_uptime_hours', { count: hours }));
  if (minutes > 0) parts.push(mt('si_uptime_minutes', { count: minutes }));
  return parts.join(', ');
}

function determineComputerType(chassisType, systemModel, hasBattery) {
  const c = (chassisType || '').toLowerCase();
  const m = (systemModel || '').toLowerCase();

  if (c.includes('notebook') || c.includes('laptop') || c.includes('portable') || c.includes('sub notebook') || c.includes('convertible') || c.includes('detachable') || m.includes('laptop') || m.includes('notebook')) {
    return {
      type: 'portable',
      descriptionKey: 'dev_desc_portable',
      label: mt('dev_portable'),
      raw: chassisType || 'Notebook',
      description: mt('dev_desc_portable')
    };
  }

  if (c.includes('all in one') || c.includes('all-in-one') || m.includes('aio') || m.includes('all-in-one')) {
    return {
      type: 'all_in_one',
      descriptionKey: 'dev_desc_all_in_one',
      label: mt('dev_all_in_one'),
      raw: chassisType || 'All-in-One',
      description: mt('dev_desc_all_in_one')
    };
  }

  if (c.includes('server') || c.includes('blade') || c.includes('rack') || c.includes('mainframe')) {
    return {
      type: 'server',
      descriptionKey: 'dev_desc_server',
      label: mt('dev_server'),
      raw: chassisType || 'Server',
      description: mt('dev_desc_server')
    };
  }

  if (c.includes('mini') || c.includes('small form') || c.includes('nuc') || m.includes('nuc') || m.includes('mini pc')) {
    return {
      type: 'mini_pc',
      descriptionKey: 'dev_desc_mini_pc',
      label: mt('dev_mini_pc'),
      raw: chassisType || 'Mini PC',
      description: mt('dev_desc_mini_pc')
    };
  }

  if (c.includes('desktop') || c.includes('tower') || c.includes('space-saving') || c.includes('pizza box')) {
    return {
      type: 'desktop',
      descriptionKey: 'dev_desc_desktop',
      label: mt('dev_desktop'),
      raw: chassisType || 'Desktop',
      description: mt('dev_desc_desktop')
    };
  }

  if (hasBattery) {
    return {
      type: 'portable',
      descriptionKey: 'dev_desc_battery',
      label: mt('dev_portable'),
      raw: chassisType || 'Notebook',
      description: mt('dev_desc_battery')
    };
  }

  return {
    type: 'desktop',
    descriptionKey: 'dev_desc_desktop',
    label: mt('dev_desktop'),
    raw: chassisType || 'Unknown',
    description: mt('dev_desc_desktop')
  };
}

let cachedHardwareData = null;
let lastHardwareFetch = 0;
let hardwareScanInFlight = null;

// ============================================================
// SCAN MATERIEL RAPIDE : requêtes PowerShell groupées et
// exécutées en parallèle + APIs natives (os.*) instantanées.
// Remplace ~13 appels WMI séquentiels de systeminformation.
// ============================================================
const HW_SCAN_PS = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '$sw = [System.Diagnostics.Stopwatch]::StartNew()',
  '$cs   = Get-CimInstance -ClassName Win32_ComputerSystem',
  '$csp  = Get-CimInstance -ClassName Win32_ComputerSystemProduct',
  '$bios = Get-CimInstance -ClassName Win32_BIOS',
  '$bb   = Get-CimInstance -ClassName Win32_BaseBoard',
  '$cpu  = Get-CimInstance -ClassName Win32_Processor | Select-Object -First 1',
  '$ram  = @(Get-CimInstance -ClassName Win32_PhysicalMemory)',
  '$gpu  = @(Get-CimInstance -ClassName Win32_VideoController)',
  '$dd   = @(Get-CimInstance -ClassName Win32_DiskDrive)',
  '$bat  = @(Get-CimInstance -ClassName Win32_Battery)',
  '$ch   = Get-CimInstance -ClassName Win32_SystemEnclosure',
  '$result = [ordered]@{}',
  '$result.system = if ($cs) { @{ manufacturer = [string]$cs.Manufacturer; model = [string]$cs.Model; serial = [string]$csp.IdentifyingNumber } } else { $null }',
  "$result.bios = if ($bios) { @{ vendor = [string]$bios.Manufacturer; version = [string]$bios.SMBIOSBIOSVersion; releaseDate = $(if ($bios.ReleaseDate) { $bios.ReleaseDate.ToString('yyyy-MM-dd') } else { '' }) } } else { $null }",
  '$result.baseboard = if ($bb) { @{ manufacturer = [string]$bb.Manufacturer; model = [string]$bb.Product; version = [string]$bb.Version; memSlots = $(if ($bb.MemorySlots) { [int]$bb.MemorySlots } else { 0 }) } } else { $null }',
  '$result.chassisTypes = if ($ch -and $ch.ChassisTypes) { @($ch.ChassisTypes | ForEach-Object { [int]$_ }) } else { @() }',
  '$result.cpu = if ($cpu) { @{ name = [string]$cpu.Name; physicalCores = [int]$cpu.NumberOfCores; threads = [int]$cpu.NumberOfLogicalProcessors; maxClockMHz = [int]$cpu.MaxClockSpeed; socket = [string]$cpu.SocketDesignation; l2KB = $(if ($cpu.L2CacheSize) { [int]$cpu.L2CacheSize } else { 0 }); l3KB = $(if ($cpu.L3CacheSize) { [int]$cpu.L3CacheSize } else { 0 }) } } else { $null }',
  '$result.ram = @($ram | ForEach-Object { @{ bank = [string]$(if ($_.BankLabel) { $_.BankLabel } else { $_.DeviceLocator }); capacity = [int64]$_.Capacity; speed = [int]$(if ($_.ConfiguredClockSpeed) { $_.ConfiguredClockSpeed } else { $_.Speed }); manufacturer = [string]$_.Manufacturer; partNum = [string]$_.PartNumber; smbiosType = [int]$_.SMBIOSMemoryType; formFactor = [int]$_.FormFactor } })',
  '$result.gpu = @($gpu | ForEach-Object { @{ model = [string]$_.Name; vendor = [string]$_.AdapterCompatibility; vramBytes = [int64]$_.AdapterRAM; driverVersion = [string]$_.DriverVersion; resX = [int]$_.CurrentHorizontalResolution; resY = [int]$_.CurrentVerticalResolution; refreshRate = [int]$_.CurrentRefreshRate } })',
  '$result.disks = @($dd | ForEach-Object { @{ index = [string]$_.Index; name = [string]$_.Model; size = [int64]$_.Size; interface = [string]$_.InterfaceType; serial = [string]$_.SerialNumber } })',
  '$result.battery = if ($bat -and $bat.Count -gt 0) { @{ hasBattery = $true; percent = [int]$bat[0].EstimatedChargeRemaining; status = [int]$bat[0].BatteryStatus; chemistry = [int]$bat[0].Chemistry } } else { @{ hasBattery = $false } }',
  "$result.storage = @(Get-CimInstance -Namespace root/Microsoft/Windows/Storage -ClassName MSFT_PhysicalDisk | ForEach-Object { @{ id = [string]$_.DeviceId; mediaType = [int]$_.MediaType; health = [int]$_.HealthStatus } })",
  '$result.elapsedMs = $sw.ElapsedMilliseconds',
  '$result | ConvertTo-Json -Depth 5 -Compress'
].join('\r\n');

// Codes renvoyés par MSFT_PhysicalDisk : MediaType 3=HDD 4=SSD 5=SCM ; HealthStatus 0=sain 1=avertissement 2=critique.
const MEDIA_TYPE_LABELS = { 3: 'HDD', 4: 'SSD', 5: 'SSD' };
// Neutral codes, never displayed: advisor.js branches on them, so they must not
// change when the UI language does.
const HEALTH_CODES = { 0: 'good', 1: 'warning', 2: 'critical' };
const SMART_LABEL_KEYS = {
  good: 'si_smart_good',
  warning: 'si_smart_warning',
  critical: 'si_smart_critical'
};

function getHwScriptPath(name) {
  try {
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function') {
      return path.join(app.getPath('userData'), name);
    }
  } catch {
    // Exécution hors Electron (tests) : dossier temporaire
  }
  return path.join(os.tmpdir(), 'novapulse-' + name);
}

function runPsScript(scriptContent, fileName) {
  return new Promise((resolve) => {
    try {
      const scriptPath = getHwScriptPath(fileName);
      fsSync.writeFileSync(scriptPath, scriptContent, 'utf8');
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
        { timeout: 60000, maxBuffer: 20 * 1024 * 1024, windowsHide: true },
        (err, stdout) => {
          if (err || !stdout) {
            resolve(null);
            return;
          }
          try {
            resolve(JSON.parse(stdout));
          } catch {
            resolve(null);
          }
        }
      );
    } catch {
      resolve(null);
    }
  });
}

function normalizeOsInfo(info = {}, platform = process.platform) {
  const platformLabels = {
    win32: 'Windows',
    darwin: 'macOS',
    linux: 'Linux'
  };
  const rawArch = info.arch || os.arch();
  const arch = ['x64', 'arm64', 'ia32', 'arm'].includes(rawArch)
    ? (rawArch === 'ia32' || rawArch === 'arm' ? '32-bit' : '64-bit')
    : rawArch;

  return {
    distro: info.distro || platformLabels[platform] || platform,
    build: info.build || info.release || os.release(),
    arch,
    kernel: info.kernel || os.release(),
    hostname: info.hostname || os.hostname()
  };
}

// On Windows, the registry is much faster than systeminformation. Other systems
// use systeminformation so Linux distributions and macOS versions are identified
// accurately instead of falling through to a misleading Windows label.
async function getOsInfoFast() {
  if (process.platform !== 'win32') {
    try {
      return normalizeOsInfo(await si.osInfo());
    } catch {
      return normalizeOsInfo();
    }
  }

  return new Promise((resolve) => {
    const fallback = normalizeOsInfo({}, 'win32');
    execFile(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'],
      { timeout: 8000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          resolve(fallback);
          return;
        }
        const get = (key) => {
          const m = stdout.match(new RegExp(key + '\\s+REG_SZ\\s+(.+)'));
          return m ? m[1].trim() : '';
        };
        let productName = get('ProductName') || 'Windows';
        const build = get('CurrentBuild') || os.release();
        const displayVersion = get('DisplayVersion');
        // Les builds >= 22000 sont Windows 11 même si ProductName indique Windows 10
        if (parseInt(build, 10) >= 22000) {
          productName = productName.replace('Windows 10', 'Windows 11');
        }
        resolve(normalizeOsInfo({
          distro: displayVersion ? `${productName} ${displayVersion}` : productName,
          build,
          arch: os.arch() === 'x64' ? 'x64' : os.arch(),
          kernel: os.release(),
          hostname: os.hostname()
        }, 'win32'));
      }
    );
  });
}

// Interfaces réseau via os.networkInterfaces() (instantané) au lieu de si (~4 s)
function getNetworkInterfacesFast() {
  const nets = [];
  try {
    const ifaces = os.networkInterfaces();
    for (const [name, addrs] of Object.entries(ifaces)) {
      for (const a of addrs || []) {
        if (a.family === 'IPv4' && !a.internal) {
          nets.push({
            iface: name,
            ifaceName: name,
            ip4: a.address,
            mac: a.mac,
            type: /wi-?fi|wireless|wlan/i.test(name) ? 'Wi-Fi' : 'Ethernet',
            speed: null,
            default: false
          });
        }
      }
    }
  } catch {
    // Interfaces unavailable
  }
  return nets;
}

function getMemFast() {
  const total = os.totalmem();
  const free = os.freemem();
  return { total, free, available: free, used: total - free };
}

// Codes DMTF du châssis (Win32_SystemEnclosure.ChassisTypes)
const CHASSIS_TYPE_LABELS = {
  2: 'blade', 3: 'desktop', 4: 'desktop', 5: 'desktop', 6: 'desktop', 7: 'tower',
  8: 'portable', 9: 'laptop', 10: 'notebook', 11: 'notebook', 12: 'notebook',
  13: 'all in one', 14: 'sub notebook', 15: 'space-saving', 16: 'lunch box',
  17: 'server', 18: 'server', 23: 'rack mount', 24: 'mini', 30: 'tablet',
  31: 'convertible', 32: 'detachable', 35: 'small form', 36: 'pizza box'
};

function chassisTypesToLabel(types) {
  if (!Array.isArray(types) || types.length === 0) return '';
  return CHASSIS_TYPE_LABELS[types[0]] || '';
}

const SMBIOS_MEM_TYPES = {
  18: 'DDR', 19: 'DDR2', 20: 'DDR', 21: 'DDR2', 24: 'DDR3',
  26: 'DDR4', 30: 'LPDDR4', 34: 'DDR5', 35: 'LPDDR5'
};

function smbiosMemTypeLabel(t) {
  return SMBIOS_MEM_TYPES[t] || 'DDR';
}

function formFactorLabel(ff) {
  if (ff === 8) return 'DIMM';
  if (ff === 12) return 'SO-DIMM';
  return mt('generic_standard');
}

// Codes hexadécimaux JEP106 renvoyés par SMBIOS pour certains fabricants
const RAM_MANUFACTURERS = {
  '802C': 'Micron', '859B': 'Crucial', '014F': 'Transcend', '7F7F': 'Kingston',
  '0198': 'Kingston', '029E': 'Corsair', '80AD': 'SK Hynix', '04CB': 'Samsung',
  'CE00': 'SK Hynix', '017A': 'Apacer', '059B': 'Crucial', 'AD01': 'Avant'
};

function cleanRamManufacturer(m) {
  const raw = (m || '').trim();
  if (!raw || /^0+$/.test(raw)) return mt('generic_standard');
  const upper = raw.toUpperCase();
  return RAM_MANUFACTURERS[upper] || raw;
}

const BATTERY_CHEMISTRY = {
  1: 'Other', 3: 'Lead-acid', 4: 'NiCd', 5: 'NiMH',
  6: 'Li-Ion', 7: 'Zinc-air', 8: 'Li-Polymer'
};

async function gatherViaCim() {
  if (process.platform !== 'win32') return null;

  const mem = getMemFast();
  const netInterfaces = getNetworkInterfacesFast();

  // Une seule requête PowerShell groupée (CIM) + infos OS (registre)
  // et partitions (si.fsSize) en parallèle.
  const [cim, osInfo, fsSize] = await Promise.all([
    runPsScript(HW_SCAN_PS, 'hwscan.ps1'),
    getOsInfoFast(),
    si.fsSize().catch(() => [])
  ]);

  if (!cim || !cim.cpu) return null;

  const storageById = new Map();
  for (const s of (Array.isArray(cim.storage) ? cim.storage : (cim.storage ? [cim.storage] : []))) {
    if (s && s.id != null) storageById.set(String(s.id), s);
  }

  const c = cim.cpu;
  const speedGHz = c.maxClockMHz ? (c.maxClockMHz / 1000).toFixed(1) : null;
  const cpu = {
    brand: c.name,
    physicalCores: c.physicalCores || 0,
    cores: c.threads || 0,
    threads: c.threads || 0,
    speed: speedGHz,
    speedMax: speedGHz,
    socket: c.socket,
    cache: { l1d: null, l2: c.l2KB ? c.l2KB * 1024 : null, l3: c.l3KB ? c.l3KB * 1024 : null }
  };

  const memLayout = (Array.isArray(cim.ram) ? cim.ram : [])
    .filter(m => m.capacity > 0)
    .map(m => ({
      bank: m.bank || '',
      size: m.capacity,
      clockSpeed: m.speed || 0,
      type: smbiosMemTypeLabel(m.smbiosType),
      manufacturer: cleanRamManufacturer(m.manufacturer),
      partNum: (m.partNum || '').trim(),
      formFactor: formFactorLabel(m.formFactor)
    }));

  const gpuList = Array.isArray(cim.gpu) ? cim.gpu : [];
  const controllers = gpuList.map(g => ({
    model: g.model,
    vendor: g.vendor || '',
    // AdapterRAM est un uint32 : au-delà de 4 Go la valeur sature et devient fausse
    vram: (g.vramBytes > 0 && g.vramBytes < 4294967295) ? Math.round(g.vramBytes / 1048576) : 0,
    driverVersion: g.driverVersion || ''
  }));
  const displays = gpuList
    .filter(g => g.resX > 0 && g.resY > 0)
    .map((g, i) => ({
      model: g.model,
      currentResX: g.resX,
      currentResY: g.resY,
      currentRefreshRate: g.refreshRate || 60,
      main: i === 0
    }));

  const diskLayout = (Array.isArray(cim.disks) ? cim.disks : []).map(d => {
    const s = storageById.get(String(d.index)) || {};
    const smartCode = HEALTH_CODES[s.health] || null;
    return {
      name: d.name,
      vendor: '',
      size: d.size,
      type: MEDIA_TYPE_LABELS[s.mediaType] || mt('si_generic_disk'),
      interfaceType: d.interface || '',
      smartCode,
      smartStatus: smartCode ? mt(SMART_LABEL_KEYS[smartCode]) : mt('si_not_available'),
      temperature: null,
      serialNum: d.serial || ''
    };
  });

  const b = cim.battery || {};
  const status = b.status || 0;
  const isCharging = status >= 6 && status <= 11;
  const battery = {
    hasBattery: Boolean(b.hasBattery),
    percent: b.percent || 0,
    isCharging,
    isOnAC: status === 2 || isCharging,
    designedCapacity: 0,
    maxCapacity: 0,
    cycleCount: 0,
    type: BATTERY_CHEMISTRY[b.chemistry] || mt('generic_standard'),
    timeRemaining: null
  };

  return {
    system: cim.system || {},
    chassis: { type: chassisTypesToLabel(cim.chassisTypes) },
    bios: cim.bios || {},
    baseboard: cim.baseboard || {},
    cpu,
    mem,
    memLayout,
    graphics: { controllers, displays },
    diskLayout,
    fsSize,
    battery,
    netInterfaces,
    osInfo
  };
}

async function gatherViaSi() {
  const [
    system, chassis, bios, baseboard,
    cpu, mem, memLayout,
    graphics, diskLayout, fsSize,
    battery, netInterfaces, osInfo
  ] = await Promise.all([
    si.system().catch(() => ({})),
    si.chassis().catch(() => ({})),
    si.bios().catch(() => ({})),
    si.baseboard().catch(() => ({})),
    si.cpu().catch(() => ({})),
    si.mem().catch(() => ({})),
    si.memLayout().catch(() => []),
    si.graphics().catch(() => ({ controllers: [], displays: [] })),
    si.diskLayout().catch(() => []),
    si.fsSize().catch(() => []),
    si.battery().catch(() => ({ hasBattery: false })),
    si.networkInterfaces().catch(() => []),
    si.osInfo().catch(() => ({}))
  ]);

  return {
    system, chassis, bios, baseboard, cpu, mem, memLayout,
    graphics, diskLayout, fsSize, battery, netInterfaces,
    osInfo: normalizeOsInfo(osInfo)
  };
}


function calculateCpuScore(cpu) {
  let score = 40;
  const physicalCores = cpu.physicalCores || Math.floor((cpu.cores || 4) / 2);
  const threads = cpu.threads || (physicalCores * 2) || 4;
  const speed = parseFloat(cpu.speedMax || cpu.speed || 2.5);
  const brand = (cpu.brand || '').toLowerCase();

  if (threads >= 24) score += 35;
  else if (threads >= 16) score += 30;
  else if (threads >= 12) score += 24;
  else if (threads >= 8) score += 18;
  else if (threads >= 4) score += 12;
  else score += 5;

  if (speed >= 4.8) score += 20;
  else if (speed >= 4.0) score += 16;
  else if (speed >= 3.2) score += 12;
  else if (speed >= 2.5) score += 8;
  else score += 4;

  if (brand.includes('13900') || brand.includes('14900') || brand.includes('7950') || brand.includes('7900') || brand.includes('9900') || brand.includes('9950')) {
    score += 15;
  } else if (brand.includes('13700') || brand.includes('14700') || brand.includes('7800') || brand.includes('7700') || brand.includes('5800x3d')) {
    score += 12;
  } else if (brand.includes('i9') || brand.includes('ryzen 9')) {
    score += 10;
  } else if (brand.includes('i7') || brand.includes('ryzen 7')) {
    score += 8;
  } else if (brand.includes('i5') || brand.includes('ryzen 5')) {
    score += 5;
  }

  return Math.min(100, Math.max(25, Math.round(score)));
}

function calculateGpuScore(gpus) {
  if (!gpus || gpus.length === 0) return 35;

  let bestScore = 35;
  for (const gpu of gpus) {
    let currentScore = 35;
    const model = (gpu.model || '').toLowerCase();
    const vram = gpu.vram || 0;

    if (model.includes('4090') || model.includes('7900 xtx') || model.includes('5090')) currentScore = 99;
    else if (model.includes('4080') || model.includes('7900 xt') || model.includes('5080')) currentScore = 95;
    else if (model.includes('4070') || model.includes('3080') || model.includes('7800 xt')) currentScore = 88;
    else if (model.includes('4060') || model.includes('3070') || model.includes('6700 xt') || model.includes('7700')) currentScore = 80;
    else if (model.includes('3060') || model.includes('2070') || model.includes('6600') || model.includes('5700')) currentScore = 72;
    else if (model.includes('3050') || model.includes('2060') || model.includes('1660') || model.includes('rx 580')) currentScore = 60;
    else if (model.includes('1650') || model.includes('1060') || model.includes('1050') || model.includes('arc a770')) currentScore = 52;
    else if (model.includes('iris') || model.includes('arc') || model.includes('radeon 780m') || model.includes('radeon 680m')) {
      currentScore = 45;
    } else if (model.includes('uhd') || model.includes('vega') || model.includes('intel') || model.includes('graphics')) {
      currentScore = 38;
    }

    if (vram >= 16000 && currentScore > 60) currentScore = Math.max(currentScore, 90);
    else if (vram >= 8000 && currentScore > 60) currentScore = Math.max(currentScore, 75);

    if (currentScore > bestScore) bestScore = currentScore;
  }

  return Math.min(100, Math.max(25, Math.round(bestScore)));
}

function calculateRamScore(totalBytes, memLayout) {
  const totalGb = totalBytes / (1024 * 1024 * 1024);
  let score = 40;

  if (totalGb >= 64) score = 98;
  else if (totalGb >= 32) score = 92;
  else if (totalGb >= 16) score = 80;
  else if (totalGb >= 8) score = 60;
  else if (totalGb >= 4) score = 40;
  else score = 25;

  if (memLayout && memLayout.length > 0) {
    const clock = memLayout[0].clockSpeed || 0;
    const type = (memLayout[0].type || '').toUpperCase();
    if (type.includes('DDR5') || clock >= 4800) score += 6;
    else if (type.includes('DDR4') && clock >= 3200) score += 3;
    if (memLayout.length >= 2) score += 2;
  }

  return Math.min(100, Math.max(25, Math.round(score)));
}

function calculateStorageScore(disks, fsSizes) {
  let score = 50;
  if (fsSizes && fsSizes.length > 0) {
    const cDrive = fsSizes.find(d => d.mount === 'C:' || d.mount === '/') || fsSizes[0];
    if (cDrive && cDrive.use > 90) score -= 15;
    else if (cDrive && cDrive.use > 80) score -= 8;
    else if (cDrive && cDrive.use < 50) score += 10;
  }
  return Math.min(100, Math.max(30, Math.round(score)));
}

function generateDiagnosis(cpuScore, gpuScore, ramScore, storageScore) {
  const globalScore = Math.round(
    cpuScore * 0.30 +
    gpuScore * 0.35 +
    ramScore * 0.20 +
    storageScore * 0.15
  );

  let tier = 'C';
  let tierLabel = mt('generic_standard');
  if (globalScore >= 90) {
    tier = 'S';
    tierLabel = mt('tier_ultra');
  } else if (globalScore >= 75) {
    tier = 'A';
    tierLabel = mt('tier_high');
  } else if (globalScore >= 60) {
    tier = 'B';
    tierLabel = mt('tier_balanced');
  } else if (globalScore >= 45) {
    tier = 'C';
    tierLabel = mt('tier_standard_office');
  } else {
    tier = 'D';
    tierLabel = mt('tier_entry');
  }

  let summary = '';
  if (cpuScore >= 90) {
    summary += mt('cpu_note_ultra');
  } else if (cpuScore >= 75) {
    summary += mt('cpu_note_high');
  }

  if (gpuScore <= 50) {
    summary += mt('gpu_note_basic');
  } else {
    summary += mt('gpu_note_balanced');
  }

  return { globalScore, tier, tierLabel, summary };
}

function getFullHardwareInfo(forceRefresh = false) {
  // The home screen and recommendations can request the same WMI scan together.
  // Share one promise so startup never launches duplicate hardware probes.
  if (hardwareScanInFlight) return hardwareScanInFlight;
  const scan = performFullHardwareInfo(forceRefresh);
  hardwareScanInFlight = scan.finally(() => { hardwareScanInFlight = null; });
  return hardwareScanInFlight;
}

async function performFullHardwareInfo(forceRefresh = false) {
  const now = Date.now();
  const startTime = now;
  const CACHE_TTL = 60 * 1000;

  if (!forceRefresh && cachedHardwareData && (now - lastHardwareFetch < CACHE_TTL)) {
    return cachedHardwareData;
  }

  try {
    // Voie rapide : une seule requête PowerShell groupée (CIM),
    // avec repli automatique sur systeminformation en cas d'échec.
    let raw = null;
    try {
      raw = await gatherViaCim();
    } catch (e) {
      console.error('[system-info] CIM scan failed, falling back to systeminformation:', e.message);
    }
    if (!raw) {
      raw = await gatherViaSi();
    }

    const {
      system, chassis, bios, baseboard,
      cpu, mem, memLayout,
      graphics, diskLayout, fsSize,
      battery, netInterfaces, osInfo
    } = raw;

    // si.time() est synchrone (ne renvoie pas une Promise)
    let timeData;
    try {
      timeData = si.time();
    } catch {
      timeData = { uptime: os.uptime() };
    }

    const hasBattery = Boolean(battery.hasBattery || (battery.designedCapacity && battery.designedCapacity > 0));
    const pcType = determineComputerType(chassis.type, system.model, hasBattery);

    const cpuScore = calculateCpuScore(cpu);
    const gpuScore = calculateGpuScore(graphics.controllers || []);
    const ramScore = calculateRamScore(mem.total || os.totalmem(), memLayout);
    const storageScore = calculateStorageScore(diskLayout, fsSize);

    const diag = generateDiagnosis(cpuScore, gpuScore, ramScore, storageScore);
    const cpuCleanName = cleanCpuName(cpu.brand);

    const totalRamBytes = mem.total || os.totalmem();
    const totalRamGB = Math.round(totalRamBytes / (1024 * 1024 * 1024));
    const firstRam = memLayout[0] || {};
    const ramType = firstRam.type || 'DDR4';
    const ramClock = firstRam.clockSpeed ? `${firstRam.clockSpeed} MHz` : '3200 MHz';
    const ramModulesCount = memLayout.length || 1;

    const formattedModules = memLayout.map((m, idx) => ({
      slot: m.bank || `Slot ${idx + 1}`,
      sizeFormatted: formatBytes(m.size || 0),
      type: m.type || 'DDR',
      clockSpeed: m.clockSpeed ? `${m.clockSpeed} MHz` : 'N/A',
      manufacturer: m.manufacturer || mt('generic_standard'),
      partNum: m.partNum || 'N/A',
      formFactor: m.formFactor || 'DIMM'
    }));

    const formattedControllers = (graphics.controllers || []).map(g => ({
      name: g.model || mt('si_gpu_generic'),
      vendor: g.vendor || 'N/A',
      vram: g.vram ? `${Math.round(g.vram / 1024)} GB` : mt('si_vram_unreported'),
      driverVersion: g.driverVersion || 'N/A'
    }));

    const primaryGpu = formattedControllers.length > 0 ? formattedControllers[0] : {
      name: mt('si_gpu_integrated'),
      vendor: 'Intel/AMD',
      vram: mt('si_vram_shared'),
      driverVersion: 'N/A'
    };

    const formattedDisplays = (graphics.displays || []).map(d => ({
      model: d.model || mt('si_display_primary'),
      resolution: `${d.currentResX || d.resolutionX || 1920}x${d.currentResY || d.resolutionY || 1080}`,
      refreshRate: `${d.currentRefreshRate || 60} Hz`,
      isMain: Boolean(d.main)
    }));

    const formattedDisks = (diskLayout || []).map(d => ({
      name: d.name || d.device || mt('si_disk_storage'),
      vendor: d.vendor || '',
      sizeFormatted: formatBytes(d.size || 0),
      type: d.type || (d.interfaceType || 'SSD/HDD'),
      interface: d.interfaceType || 'SATA/NVMe',
      smartCode: d.smartCode || null,
      smartStatus: d.smartStatus || mt('si_smart_good'),
      temperature: d.temperature ? `${d.temperature} °C` : 'N/A',
      serialNum: d.serialNum ? mt('si_serial_present') : 'N/A'
    }));

    const formattedPartitions = (fsSize || []).map(p => ({
      mount: p.mount,
      fs: p.type || 'NTFS',
      totalFormatted: formatBytes(p.size || 0),
      freeFormatted: formatBytes(p.available || 0),
      usePercent: Math.round(p.use || 0)
    }));

    const designedCap = battery.designedCapacity || 0;
    const maxCap = battery.maxCapacity || 0;
    let batteryHealth = mt('si_not_available');
    if (designedCap > 0 && maxCap > 0) {
      batteryHealth = Math.min(100, Math.round((maxCap / designedCap) * 100)) + '%';
    }

    const batteryInfo = {
      hasBattery,
      percent: battery.percent || 0,
      isCharging: Boolean(battery.isCharging),
      health: batteryHealth,
      cycleCount: battery.cycleCount || 'N/A',
      model: battery.model || mt('generic_standard'),
      type: battery.type || 'Li-Ion',
      timeRemaining: battery.timeRemaining ? `${Math.round(battery.timeRemaining)} min` : mt('power_on_mains')
    };

    const activeNetworks = (Array.isArray(netInterfaces) ? netInterfaces : [])
      .filter(n => !n.internal && (n.ip4 || n.mac))
      .map(n => ({
        name: n.ifaceName || n.iface,
        ip4: n.ip4 || 'N/A',
        mac: n.mac || 'N/A',
        type: n.type || 'Ethernet/Wi-Fi',
        speed: n.speed ? `${n.speed} Mbps` : 'N/A',
        isDefault: Boolean(n.default)
      }));

    const uptimeSec = (timeData && timeData.uptime) ? timeData.uptime : os.uptime();

    const result = {
      success: true,
      durationMs: Date.now() - startTime,
      scores: {
        global: diag.globalScore,
        tier: diag.tier,
        tierLabel: diag.tierLabel,
        cpu: cpuScore,
        gpu: gpuScore,
        ram: ramScore,
        storage: storageScore,
        summary: diag.summary
      },
      specs: {
        pcType,
        uptimeSeconds: uptimeSec,
        identity: {
          manufacturer: system.manufacturer || mt('si_assembly_pc'),
          model: system.model || mt('si_standard_pc'),
          serial: system.serial && system.serial !== 'System Serial Number' ? system.serial : mt('si_not_reported'),
          sku: system.sku || 'N/A',
          uptime: formatUptime(uptimeSec),
          hostname: osInfo.hostname || os.hostname(),
          username: os.userInfo().username || mt('si_username_fallback')
        },
        motherboard: {
          manufacturer: baseboard.manufacturer || mt('si_mainboard_generic'),
          model: baseboard.model || mt('generic_standard'),
          version: baseboard.version || '1.0',
          memSlots: baseboard.memSlots || 4
        },
        bios: {
          vendor: bios.vendor || mt('si_bios_system'),
          version: bios.version || mt('generic_standard'),
          date: bios.releaseDate || 'N/A'
        },
        cpu: {
          name: cpuCleanName,
          cores: cpu.physicalCores || Math.floor((cpu.cores || 4) / 2),
          threads: cpu.threads || (cpu.physicalCores ? cpu.physicalCores * 2 : 4),
          speed: `${cpu.speed || 2.5} GHz`,
          speedMax: cpu.speedMax ? `${cpu.speedMax} GHz` : 'N/A',
          socket: cpu.socket || mt('generic_standard'),
          cacheL1: cpu.cache?.l1d ? formatBytes(cpu.cache.l1d) : 'N/A',
          cacheL2: cpu.cache?.l2 ? formatBytes(cpu.cache.l2) : 'N/A',
          cacheL3: cpu.cache?.l3 ? formatBytes(cpu.cache.l3) : 'N/A'
        },
        gpu: {
          primary: primaryGpu,
          all: formattedControllers,
          displays: formattedDisplays
        },
        ram: {
          totalFormatted: `${totalRamGB} GB`,
          type: `${ramType} @ ${ramClock}`,
          slots: mt('si_ram_installed', { count: ramModulesCount }),
          modules: formattedModules
        },
        storage: {
          physicalDisks: formattedDisks,
          partitions: formattedPartitions
        },
        os: {
          name: osInfo.distro ? `${osInfo.distro}`.replace('Microsoft ', '') : normalizeOsInfo().distro,
          build: osInfo.build || mt('generic_standard'),
          arch: osInfo.arch || '64-bit',
          kernel: osInfo.kernel || ''
        },
        battery: batteryInfo,
        network: {
          interfaces: activeNetworks
        }
      }
    };

    cachedHardwareData = result;
    lastHardwareFetch = now;
    return result;
  } catch (err) {
    console.error('[system-info] getFullHardwareInfo error:', err);
    return { success: false, error: err.message };
  }
}

async function getLiveMetrics() {
  try {
    const mem = getMemFast();
    const currentLoad = await si.currentLoad().catch(() => ({ currentLoad: 0 }));
    return {
      success: true,
      cpuLoad: Math.round(currentLoad.currentLoad || 0),
      ramUsage: Math.round((mem.used / mem.total) * 100),
      ramUsedGB: (mem.used / (1024 * 1024 * 1024)).toFixed(1) + ' GB',
      ramTotalGB: Math.round(mem.total / (1024 * 1024 * 1024)) + ' GB'
    };
  } catch (err) {
    console.error('[system-info] getLiveMetrics error:', err);
    return { success: false, error: err.message };
  }
}

async function exportSystemReport() {
  try {
    const info = await getFullHardwareInfo(true);
    const dateStr = new Date().toLocaleString(getLang());
    const desktopPath = path.join(os.homedir(), 'Desktop');
    const reportPath = path.join(desktopPath, 'NovaPulse_PC_Report.txt');

    const s = info.specs;
    const reportContent = `
============================================================
              ${mt('rep_banner')}
============================================================
${mt('rep_row_date')}      : ${dateStr}
${mt('rep_row_device_type')}  : ${s.pcType.label} (${s.pcType.description})
${mt('rep_row_machine')}   : ${s.identity.hostname}
${mt('rep_row_user')}        : ${s.identity.username}
${mt('rep_row_uptime')}   : ${s.identity.uptime}
${mt('rep_row_os')} : ${s.os.name} (Build ${s.os.build}, ${s.os.arch})

--- ${mt('rep_sec_perf')} ---
${mt('rep_row_global')}      : ${info.scores.global} / 100 (${info.scores.tierLabel})
${mt('rep_row_rank')}         : ${mt('card_tier_prefix')} ${info.scores.tier}
${mt('rep_row_summary')}           : ${info.scores.summary}

--- ${mt('rep_sec_mb')} ---
${mt('rep_row_mb_vendor')}    : ${s.motherboard.manufacturer}
${mt('rep_row_mb_model')}  : ${s.motherboard.model} (Version: ${s.motherboard.version})
${mt('rep_row_bios_vendor')}   : ${s.bios.vendor} (Version: ${s.bios.version})
${mt('rep_row_bios_date')}       : ${s.bios.date}

--- ${mt('rep_sec_cpu')} ---
${mt('rep_row_model')}             : ${s.cpu.name}
${mt('rep_row_config')}      : ${mt('cpu_cores_line', { cores: s.cpu.cores, threads: s.cpu.threads })}
${mt('rep_row_freq')}          : ${mt('cpu_freq_line', { base: s.cpu.speed, max: s.cpu.speedMax })}
${mt('rep_row_socket')}             : ${s.cpu.socket}
${mt('rep_row_caches')}             : L1: ${s.cpu.cacheL1} | L2: ${s.cpu.cacheL2} | L3: ${s.cpu.cacheL3}
${mt('rep_row_cpu_score')}          : ${info.scores.cpu} / 100

--- ${mt('rep_sec_gpu')} ---
${mt('rep_row_gpus')}  :
${s.gpu.all.map(g => mt('rep_gpu_line', { name: g.name, vendor: g.vendor, vram: g.vram, driver: g.driverVersion })).join('\n')}
${mt('rep_row_displays')}    :
${s.gpu.displays.map(d => mt('rep_display_line', {
      model: d.model,
      res: d.resolution,
      hz: d.refreshRate,
      main: d.isMain ? mt('rep_display_main_flag') : ''
    })).join('\n')}
${mt('rep_row_gpu_score')}    : ${info.scores.gpu} / 100

--- ${mt('rep_sec_ram')} ---
${mt('rep_row_ram_total')}    : ${s.ram.totalFormatted} (${s.ram.type})
${mt('rep_row_config')}      : ${s.ram.slots}
${mt('rep_row_ram_modules')}  :
${s.ram.modules.map(m => mt('rep_ram_module_line', {
      slot: m.slot,
      size: m.sizeFormatted,
      type: m.type,
      clock: m.clockSpeed,
      mfr: m.manufacturer,
      ff: m.formFactor
    })).join('\n')}
${mt('rep_row_ram_score')}      : ${info.scores.ram} / 100

--- ${mt('rep_sec_storage')} ---
${mt('rep_row_physical')}  :
${s.storage.physicalDisks.map(d => mt('rep_disk_line', {
      name: d.name, size: d.sizeFormatted, type: d.type,
      smart: d.smartStatus, temp: d.temperature
    })).join('\n')}
${mt('rep_row_partitions')} :
${s.storage.partitions.map(p => mt('rep_partition_line', {
      mount: p.mount, fs: p.fs, free: p.freeFormatted,
      total: p.totalFormatted, used: p.usePercent
    })).join('\n')}
${mt('rep_row_storage_score')}     : ${info.scores.storage} / 100

--- ${mt('rep_sec_power')} ---
${mt('rep_row_status')}             : ${s.battery.hasBattery ? mt('rep_battery_portable') : mt('rep_battery_desktop')}
${s.battery.hasBattery ? mt('rep_battery_level', {
      percent: s.battery.percent,
      state: s.battery.isCharging ? mt('bat_charging') : mt('bat_on_battery')
    }) + '\n' + mt('rep_battery_health', { health: s.battery.health }) + '\n' +
    mt('rep_row_cycles') + '             : ' + s.battery.cycleCount : ''}

--- ${mt('rep_sec_net')} ---
${mt('rep_row_active_ifaces')} :
${s.network.interfaces.map(n => mt('rep_iface_line', {
      name: n.name, type: n.type, ip: n.ip4, mac: n.mac,
      gw: n.isDefault ? mt('rep_gateway_flag') : ''
    })).join('\n')}
============================================================
${mt('rep_footer')}
`;

    await fs.writeFile(reportPath, reportContent.trim(), 'utf8');
    return { success: true, filePath: reportPath };
  } catch (err) {
    console.error('[system-info] exportSystemReport error:', err);
    return { success: false, error: err.message };
  }
}

async function getTemperatures() {
  try {
    let cpuTemp = null;
    try {
      const cpuData = await si.cpuTemperature();
      // systeminformation reports -1 when no sensor is exposed; showing it would
      // paint a bogus "-1°C" reading and an empty gauge bar.
      if (cpuData && Number.isFinite(cpuData.main) && cpuData.main > 0) {
        cpuTemp = Math.round(cpuData.main);
      }
    } catch (_e) {
      // Capteurs de température inaccessibles ou non supportés
    }

    return {
      success: true,
      cpu: cpuTemp,
      gpu: null,
      available: cpuTemp !== null,
      alert: cpuTemp !== null && cpuTemp > 85
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

async function getProcesses() {
  try {
    const processes = await si.processes();
    const totalMem = os.totalmem();
    const list = (processes.list || [])
      .map(p => {
        const cpu = p.cpu || 0;
        const memPct = p.mem || 0;
        const memBytes = Math.round(memPct * totalMem / 100);
        return {
          pid: p.pid,
          name: p.name,
          cpu: Number(cpu.toFixed(1)),
          cpuText: cpu.toFixed(1),
          mem: Number(memPct.toFixed(1)),
          memText: memPct.toFixed(1),
          memBytes,
          memFormatted: memBytes > 0 ? formatBytes(memBytes) : '0 Mo'
        };
      })
      .sort((a, b) => (b.mem || 0) - (a.mem || 0) || (b.cpu || 0) - (a.cpu || 0))
      .slice(0, 25);

    return { success: true, processes: list, totalMem };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

// Renvoie le code langue réel du système (ex: 'fr', 'en', 'nl').
// En priorité app.getLocale() d'Electron (locale OS), sinon Intl / variables d'env.
async function getSystemLanguage() {
  const parse = (locale) => (locale || '').toLowerCase().split('-')[0].split('_')[0];
  try {
    try {
      const { app } = require('electron');
      if (app && typeof app.getLocale === 'function') {
        const code = parse(app.getLocale());
        if (code) return code;
      }
    } catch {
      // Hors Electron (tests) : on continue avec les méthodes génériques
    }
    let locale = '';
    try {
      locale = Intl.DateTimeFormat().resolvedOptions().locale || '';
    } catch {
      locale = '';
    }
    if (!locale) {
      locale = (process.env.LANG || process.env.LC_ALL || process.env.LC_MESSAGES || '').toLowerCase();
    }
    return parse(locale) || BASE_LANG;
  } catch {
    return BASE_LANG;
  }
}

module.exports = {
  getFullHardwareInfo,
  normalizeOsInfo,
  getLiveMetrics,
  exportSystemReport,
  getTemperatures,
  getProcesses,
  getSystemFingerprint,
  formatBytes,
  escapeHtml,
  getSystemLanguage
};
