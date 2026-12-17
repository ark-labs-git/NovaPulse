const os = require('os');

// Moteur de conseils RÉELS : chaque recommandation est déduite de données
// mesurées (score, espace disque, RAM, type de disque, S.M.A.R.T., batterie,
// température, fichiers inutiles) ou de signaux santé relevés par la sonde
// PowerShell (pare-feu, Secure Boot, activation, plan d'alimentation, points de
// restauration, Defender, TRIM, Storage Sense, confidentialité, événements...).
// On renvoie des codes + paramètres ; le rendu (texte traduit) est fait côté
// interface via i18n.
//
// Chaque conseil porte une `category` (security, performance, storage, privacy,
// reliability, hardware, maintenance, general) pour les filtres de l'interface.
// Un conseil peut aussi porter un `action` :
//   { run }                 -> modification système appliquée par le processus principal
//   { tab, subtab, run }    -> navigation interne (scan, nettoyage...)
//   { settings }            -> ouvre une page des Paramètres Windows
//   { folder }              -> ouvre un dossier connu
//   { tool }                -> ouvre un outil Windows
// Les actions admin sont marquées `admin: true` pour que l'interface les verrouille
// sur un compte standard.
//
// ctx = { hardware, live, cpuTemp, junkTotalBytes, junkFormatted,
//         skippedFormatted, skippedBytes, elevated, startupCount, health,
//         totalRamGB (optionnel, pour les tests) }

const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;

const fmt = require('./utils').formatBytes;
const { isAdminAction } = require('./health-probe');

const MAX_ADVICE = 24;

function add(advice, code, level, category, params = {}, action = null) {
  const item = { code, level, category, params };
  if (action) {
    if (action.run && isAdminAction(action.run)) action.admin = true;
    item.action = action;
  }
  advice.push(item);
}

/**
 * Turns measured data into a ranked list of concrete recommendations. Pure
 * function: the same context always yields the same advice, which keeps it
 * testable without spawning Windows tools.
 */
function buildAdvice(ctx = {}) {
  const advice = [];
  const hw = ctx.hardware && ctx.hardware.specs ? ctx.hardware : null;
  const scores = ctx.hardware && ctx.hardware.scores ? ctx.hardware.scores : null;
  const live = ctx.live || {};
  const health = ctx.health && ctx.health.available ? ctx.health : null;

  if (!hw) {
    return [{ code: 'adv_no_data', level: 'info', category: 'general', params: {} }];
  }

  const disks = (hw.storage && hw.storage.physicalDisks) || [];
  const hasHDD = disks.some((d) => String(d.type || '').toUpperCase() === 'HDD');
  const hasSSD = disks.some((d) => String(d.type || '').toUpperCase() === 'SSD');
  const totalRamGB = typeof ctx.totalRamGB === 'number'
    ? ctx.totalRamGB
    : Math.round(os.totalmem() / GB);

  // ---------------------------------------------------------------
  // 1. Sécurité : c'est ce qu'il faut réparer en premier.
  // ---------------------------------------------------------------
  if (health) {
    if (health.restorePoints === 0) {
      add(advice, 'adv_no_restore_points', 'warn', 'security', {}, {
        run: 'enable-restore-points'
      });
    }

    if (health.defenderPresent === false) {
      add(advice, 'adv_no_defender', 'warn', 'security');
    } else if (health.defenderPresent === true) {
      if (health.defenderRealtime === false) {
        add(advice, 'adv_defender_realtime_off', 'warn', 'security', {}, {
          settings: 'windows-security'
        });
      }
      if (typeof health.defenderSigAgeDays === 'number' && health.defenderSigAgeDays > 7) {
        add(advice, 'adv_defender_sig_stale', 'warn', 'security',
          { days: health.defenderSigAgeDays }, { run: 'update-defender-signatures' });
      }
    }

    if (health.firewallEnabled === false) {
      add(advice, 'adv_firewall_off', 'warn', 'security', {}, {
        run: 'enable-firewall'
      });
    }

    if (health.secureBootSupported === true && health.secureBootEnabled === false) {
      add(advice, 'adv_secureboot_off', 'warn', 'security');
    }

    if (health.uacEnabled === false) {
      add(advice, 'adv_uac_off', 'warn', 'security', {}, {
        tool: 'uac-settings'
      });
    }

    if (health.windowsActivated === false) {
      add(advice, 'adv_windows_unactivated', 'warn', 'security', {}, {
        settings: 'activation'
      });
    }

    if (health.pendingReboot === true) {
      add(advice, 'adv_pending_reboot', 'info', 'maintenance');
    }

    if (typeof health.eventErrors7d === 'number' && health.eventErrors7d >= 40) {
      add(advice, 'adv_event_errors', 'info', 'reliability',
        { count: health.eventErrors7d }, { tool: 'event-viewer' });
    }

    if (typeof health.deviceProblems === 'number' && health.deviceProblems > 0) {
      add(advice, 'adv_device_problems', 'warn', 'reliability',
        { count: health.deviceProblems }, { tool: 'device-manager' });
    }
  }

  // ---------------------------------------------------------------
  // 2. Score global
  // ---------------------------------------------------------------
  if (scores && typeof scores.global === 'number') {
    const s = scores.global;
    if (s >= 80) add(advice, 'adv_score_high', 'good', 'general', { score: s });
    else if (s >= 50) add(advice, 'adv_score_mid', 'info', 'general', { score: s });
    else {
      add(advice, 'adv_score_low', 'warn', 'general', { score: s }, {
        tab: 'tab-clean',
        run: 'scan'
      });
    }
  }

  // ---------------------------------------------------------------
  // 3. Espace disque par partition
  // ---------------------------------------------------------------
  const parts = (hw.storage && hw.storage.partitions) || [];
  for (const p of parts) {
    const freePct = Math.max(0, 100 - Math.round(p.usePercent || 0));
    if (freePct < 8) {
      add(advice, 'adv_disk_critical', 'warn', 'storage',
        { mount: p.mount, freePct }, { tab: 'tab-clean', run: 'scan' });
    } else if (freePct < 15) {
      add(advice, 'adv_disk_low', 'warn', 'storage',
        { mount: p.mount, freePct }, { tab: 'tab-clean', run: 'scan' });
    }
  }

  // ---------------------------------------------------------------
  // 4. Disques : HDD vs SSD, santé S.M.A.R.T., TRIM
  // ---------------------------------------------------------------
  for (const d of disks) {
    const type = String(d.type || '').toUpperCase();
    if (type === 'HDD') {
      add(advice, 'adv_hdd_to_ssd', 'warn', 'hardware', { name: d.name });
    }
    if (d.smartCode === 'warning') {
      add(advice, 'adv_smart_warn', 'warn', 'hardware', { name: d.name });
    } else if (d.smartCode === 'critical') {
      add(advice, 'adv_smart_crit', 'warn', 'hardware', { name: d.name });
    }
  }

  if (health && hasSSD && health.trimKnown === true && health.trimEnabled === false) {
    add(advice, 'adv_trim_off', 'warn', 'performance', {}, {
      run: 'enable-trim'
    });
  }

  if (hasHDD) {
    add(advice, 'adv_hdd_defrag', 'info', 'performance', {}, {
      tool: 'defrag'
    });
  }

  // ---------------------------------------------------------------
  // 5. Mémoire RAM : capacité totale + slots libres + usage instantané
  // ---------------------------------------------------------------
  if (totalRamGB > 0 && totalRamGB < 8) {
    add(advice, 'adv_ram_low', 'warn', 'hardware', { ram: totalRamGB }, {
      tab: 'tab-hardware'
    });
  }
  const modules = (hw.ram && hw.ram.modules) || [];
  const slots = (hw.motherboard && hw.motherboard.memSlots) || 0;
  if (slots > 0 && modules.length > 0 && modules.length < slots) {
    add(advice, 'adv_ram_expand', 'info', 'hardware',
      { installed: modules.length, slots }, { tab: 'tab-hardware' });
  }
  if (typeof live.ramUsage === 'number' && live.ramUsage >= 88) {
    add(advice, 'adv_ram_usage', 'info', 'performance', { pct: live.ramUsage }, {
      tool: 'task-manager'
    });
  }

  // 5b. Fichier d'échange laissé en manuel : Windows ne l'adapte plus à la charge.
  if (health && health.pageFileAuto === false) {
    const ratio = health.commitLimitGB ? health.commitUsedGB / health.commitLimitGB : 0;
    add(advice, 'adv_pagefile_manual',
      typeof ratio === 'number' && ratio > 0.75 ? 'warn' : 'info',
      'performance', {}, { run: 'enable-pagefile-auto' });
  }

  // ---------------------------------------------------------------
  // 6. Température CPU
  // ---------------------------------------------------------------
  if (typeof ctx.cpuTemp === 'number' && ctx.cpuTemp >= 85) {
    add(advice, 'adv_temp_high', 'warn', 'hardware', { temp: ctx.cpuTemp });
  }

  // ---------------------------------------------------------------
  // 7. Plan d'alimentation : la cause n°1 de CPU à 100% en permanence
  // ---------------------------------------------------------------
  if (health && health.powerPlan === 'high') {
    add(advice, 'adv_power_high_perf', 'warn', 'performance', {}, {
      run: 'set-power-balanced'
    });
  } else if (health && health.powerPlan === 'saver' && typeof live.cpuLoad === 'number' && live.cpuLoad >= 80) {
    add(advice, 'adv_power_saver_slow', 'info', 'performance');
  }

  // ---------------------------------------------------------------
  // 8. Fichiers à supprimer / à vider
  // ---------------------------------------------------------------
  const removable = [
    ['winUpdateCacheBytes', 'adv_winupdate_cache'],
    ['deliveryOptBytes', 'adv_delivery_opt'],
    ['logsBytes', 'adv_logs_big'],
    ['dumpBytes', 'adv_dumps']
  ];
  if (health) {
    for (const [field, code] of removable) {
      const bytes = health[field];
      if (typeof bytes === 'number' && bytes > 300 * MB) {
        add(advice, code, 'info', 'storage', { size: fmt(bytes) }, {
          tab: 'tab-clean',
          run: 'scan'
        });
      }
    }

    if (typeof health.recycleBinBytes === 'number' && health.recycleBinBytes > 500 * MB) {
      add(advice, 'adv_recycle_bin', 'info', 'storage',
        { size: fmt(health.recycleBinBytes) }, { tab: 'tab-clean', run: 'clean' });
    }

    if (typeof health.hibernationBytes === 'number' && health.hibernationBytes > 6 * GB) {
      add(advice, 'adv_hibernation_file', 'info', 'storage',
        { size: fmt(health.hibernationBytes) }, { run: 'disable-hibernation' });
    }

    if (typeof health.tempUserBytes === 'number' && health.tempUserBytes > 500 * MB) {
      add(advice, 'adv_temp_files', 'info', 'storage',
        { size: fmt(health.tempUserBytes) }, { tab: 'tab-clean', run: 'scan' });
    }

    if (typeof health.windowsOldBytes === 'number' && health.windowsOldBytes > 2 * GB) {
      add(advice, 'adv_windows_old', 'info', 'storage',
        { size: fmt(health.windowsOldBytes) }, { tool: 'disk-cleanup' });
    }

    const werBytes = (health.werUserBytes || 0) + (health.werMachineBytes || 0);
    if (werBytes > 200 * MB) {
      add(advice, 'adv_wer_reports', 'info', 'storage',
        { size: fmt(werBytes) }, { tab: 'tab-clean', run: 'scan' });
    }

    if (typeof health.downloadsBytes === 'number' && health.downloadsBytes > 5 * GB) {
      add(advice, 'adv_downloads', 'info', 'storage',
        { size: fmt(health.downloadsBytes) }, { folder: 'downloads' });
    }

    if (typeof health.shadowStorageMB === 'number' && health.shadowStorageMB > 20 * 1024) {
      add(advice, 'adv_restore_space', 'info', 'storage',
        { size: fmt(health.shadowStorageMB * MB) }, { tool: 'system-restore' });
    }

    if (health.storageSenseEnabled === false) {
      add(advice, 'adv_storage_sense_off', 'info', 'storage', {}, {
        run: 'enable-storage-sense'
      });
    }

    // 8b. Confidentialité : l'identifiant publicitaire Windows sert le ciblage.
    if (health.adTrackingEnabled === true) {
      add(advice, 'adv_ad_tracking', 'info', 'privacy', {}, {
        run: 'disable-ad-tracking'
      });
    }
  }

  if (typeof ctx.junkTotalBytes === 'number' && ctx.junkTotalBytes > 500 * MB) {
    add(advice, 'adv_junk', 'info', 'storage',
      { size: ctx.junkFormatted || fmt(ctx.junkTotalBytes) }, { tab: 'tab-clean', run: 'scan' });
  }
  if (ctx.skippedFormatted && ctx.skippedBytes > 50 * MB) {
    add(advice, ctx.elevated ? 'adv_skipped_locked' : 'adv_skipped_admin', 'info', 'storage',
      { size: ctx.skippedFormatted, skipped: ctx.skippedFormatted },
      { tab: 'tab-clean', run: 'scan' });
  }

  // ---------------------------------------------------------------
  // 9. Programmes au démarrage
  // ---------------------------------------------------------------
  const startupCount =
    typeof ctx.startupCount === 'number' ? ctx.startupCount : health && health.startupCount;
  if (typeof startupCount === 'number' && startupCount > 12) {
    add(advice, 'adv_startup', 'info', 'performance', { count: startupCount }, {
      tab: 'tab-tools',
      subtab: 'tool-startup'
    });
  }

  // ---------------------------------------------------------------
  // 10. Charge CPU élevée
  // ---------------------------------------------------------------
  if (typeof live.cpuLoad === 'number' && live.cpuLoad >= 90) {
    add(advice, 'adv_cpu_load', 'info', 'performance', { pct: live.cpuLoad }, {
      tool: 'task-manager'
    });
  }

  // ---------------------------------------------------------------
  // 11. Entretien général et matériel
  // ---------------------------------------------------------------
  if (health) {
    if (typeof health.uptimeDays === 'number' && health.uptimeDays >= 14) {
      add(advice, 'adv_uptime', 'info', 'maintenance', { days: health.uptimeDays });
    }

    if (health.sysMainState === 'stopped' || health.sysMainStartType === 'disabled') {
      add(advice, 'adv_sysmain_disabled', 'info', 'performance', {}, {
        run: 'enable-sysmain'
      });
    }

    // Les effets visuels "meilleure apparence" coûtent cher sur 8 Go ou moins.
    if (health.visualFxSetting === 1 && totalRamGB > 0 && totalRamGB <= 8) {
      add(advice, 'adv_visual_appearance', 'info', 'performance', {}, {
        run: 'set-visual-performance'
      });
    }

    if (health.batteryPresent === true && typeof health.batteryHealthPct === 'number' &&
        health.batteryHealthPct < 70) {
      add(advice, 'adv_battery_worn', 'info', 'hardware', { health: health.batteryHealthPct });
    }
  }

  // Ordre : avertissements d'abord, puis infos, puis points positifs ; à niveau
  // égal, sécurité et fiabilité avant le confort.
  const levelOrder = { warn: 0, info: 1, good: 2 };
  const categoryOrder = {
    security: 0, reliability: 1, privacy: 2, performance: 3,
    storage: 4, hardware: 5, maintenance: 6, general: 7
  };
  advice.sort((a, b) =>
    ((levelOrder[a.level] ?? 3) - (levelOrder[b.level] ?? 3)) ||
    ((categoryOrder[a.category] ?? 9) - (categoryOrder[b.category] ?? 9)));

  if (advice.length === 0) {
    add(advice, 'adv_all_good', 'good', 'general');
  }

  return advice.slice(0, MAX_ADVICE);
}

module.exports = { buildAdvice };
