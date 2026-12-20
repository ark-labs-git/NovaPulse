(function (root, factory) {
  const report = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = report;
  else root.NovaPerformanceReport = report;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function validPoint(point) {
    return !!point && Number.isFinite(point.time) && point.time >= 0 &&
      point.time <= 8640000000000000 &&
      Number.isFinite(point.cpu) && point.cpu >= 0 && point.cpu <= 100 &&
      Number.isFinite(point.ram) && point.ram >= 0 && point.ram <= 100;
  }
  function createSession() {
    let count = 0, cpuTotal = 0, ramTotal = 0, cpuPeak = 0, ramPeak = 0;
    return {
      add(point) {
        if (!validPoint(point)) return;
        count++;
        cpuTotal += point.cpu;
        ramTotal += point.ram;
        cpuPeak = Math.max(cpuPeak, point.cpu);
        ramPeak = Math.max(ramPeak, point.ram);
      },
      summary() {
        return count ? {
          count, cpu: Math.round(cpuTotal / count), ram: Math.round(ramTotal / count),
          cpuPeak: Math.round(cpuPeak), ramPeak: Math.round(ramPeak)
        } : null;
      },
      reset() { count = 0; cpuTotal = 0; ramTotal = 0; cpuPeak = 0; ramPeak = 0; }
    };
  }
  function toCsv(points) {
    return ['timestamp_utc,cpu_percent,ram_percent', ...points.filter(validPoint).slice(-10080)
      .map(p => [new Date(p.time).toISOString(), p.cpu, p.ram].join(','))].join('\r\n') + '\r\n';
  }
  return { validPoint, createSession, toCsv };
});
