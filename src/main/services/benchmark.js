const crypto = require('crypto');
const os = require('os');
const fs = require('fs').promises;
const path = require('path');
const { mt } = require('../i18n');

function runSingleThreadPrimeTest(iterations = 400000) {
  const start = process.hrtime.bigint();
  let count = 0;
  for (let i = 2; i < iterations; i++) {
    let isPrime = true;
    for (let j = 2; j * j <= i; j++) {
      if (i % j === 0) {
        isPrime = false;
        break;
      }
    }
    if (isPrime) count++;
  }
  const end = process.hrtime.bigint();
  const durationMs = Number(end - start) / 1000000;
  return { durationMs, primesFound: count };
}

function runCryptoHashTest(count = 50000) {
  const start = process.hrtime.bigint();
  let hash = 'seed';
  for (let i = 0; i < count; i++) {
    hash = crypto.createHash('sha256').update(hash + i).digest('hex');
  }
  const end = process.hrtime.bigint();
  const durationMs = Number(end - start) / 1000000;
  return { durationMs, hashesPerSecond: Math.round((count / durationMs) * 1000) };
}

function runMemoryThroughputTest(sizeMb = 64) {
  const start = process.hrtime.bigint();
  const totalElements = (sizeMb * 1024 * 1024) / 4;
  const buffer = new Float32Array(totalElements);

  for (let i = 0; i < totalElements; i++) {
    buffer[i] = i * 1.5;
  }

  let sum = 0;
  for (let i = 0; i < totalElements; i += 4) {
    sum += buffer[i];
  }

  const end = process.hrtime.bigint();
  const durationMs = Number(end - start) / 1000000;
  const throughputMBps = Math.round((sizeMb * 2 / (durationMs / 1000)));

  return { durationMs, throughputMBps, sum: Math.round(sum) };
}

async function runDiskWriteTest(fileSizeMb = 16) {
  const tmpDir = path.join(os.tmpdir(), 'novapulse-bench');
  const filePath = path.join(tmpDir, `bench-${Date.now()}.tmp`);

  try {
    await fs.mkdir(tmpDir, { recursive: true });

    const size = fileSizeMb * 1024 * 1024;
    const buffer = crypto.randomBytes(size);

    const start = process.hrtime.bigint();
    await fs.writeFile(filePath, buffer);
    const end = process.hrtime.bigint();

    const durationMs = Number(end - start) / 1000000;
    const throughputMBps = Math.round((fileSizeMb / (durationMs / 1000)) * 10) / 10;

    await fs.unlink(filePath).catch(() => {});

    return { durationMs, throughputMBps };
  } catch (err) {
    return { durationMs: 0, throughputMBps: 0, error: err.message };
  }
}

async function runDiskReadTest(fileSizeMb = 16) {
  const tmpDir = path.join(os.tmpdir(), 'novapulse-bench');
  const filePath = path.join(tmpDir, `bench-read-${Date.now()}.tmp`);

  try {
    await fs.mkdir(tmpDir, { recursive: true });

    const size = fileSizeMb * 1024 * 1024;
    const buffer = crypto.randomBytes(size);
    await fs.writeFile(filePath, buffer);

    const start = process.hrtime.bigint();
    await fs.readFile(filePath);
    const end = process.hrtime.bigint();

    const durationMs = Number(end - start) / 1000000;
    const throughputMBps = Math.round((fileSizeMb / (durationMs / 1000)) * 10) / 10;

    await fs.unlink(filePath).catch(() => {});

    return { durationMs, throughputMBps };
  } catch (err) {
    return { durationMs: 0, throughputMBps: 0, error: err.message };
  }
}

async function executeLiveBenchmark() {
  const startTime = Date.now();

  const primeResult = runSingleThreadPrimeTest();
  const hashResult = runCryptoHashTest();
  const memoryResult = runMemoryThroughputTest();
  const diskWriteResult = await runDiskWriteTest();
  const diskReadResult = await runDiskReadTest();

  const totalTimeMs = Date.now() - startTime;

  const cpuScore = Math.round(Math.max(10, Math.min(100, (1500 / (primeResult.durationMs + 100)) * 25 + (1200 / (hashResult.durationMs + 80)) * 25)));
  const memScore = Math.round(Math.max(10, Math.min(100, (memoryResult.throughputMBps / 120))));

  const diskWriteScore = Math.min(100, Math.max(10, Math.round((diskWriteResult.throughputMBps / 250) * 100)));
  const diskReadScore = Math.min(100, Math.max(10, Math.round((diskReadResult.throughputMBps / 300) * 100)));
  const diskScore = Math.round((diskWriteScore + diskReadScore) / 2);

  const totalBenchmarkScore = Math.round(cpuScore * 0.5 + memScore * 0.25 + diskScore * 0.25);

  let rating = mt('bench_verdict_good');
  if (totalBenchmarkScore >= 85) rating = mt('bench_verdict_outstanding');
  else if (totalBenchmarkScore >= 70) rating = mt('bench_verdict_excellent');
  else if (totalBenchmarkScore >= 50) rating = mt('bench_verdict_balanced');
  else rating = mt('bench_verdict_moderate');

  return {
    success: true,
    totalBenchmarkScore,
    rating,
    details: {
      totalTimeMs,
      singleThreadDurationMs: Math.round(primeResult.durationMs),
      cryptoThroughput: `${hashResult.hashesPerSecond.toLocaleString()} op/s`,
      memoryBandwidth: `${memoryResult.throughputMBps.toLocaleString()} Mo/s`,
      diskWriteSpeed: `${diskWriteResult.throughputMBps.toLocaleString()} Mo/s`,
      diskReadSpeed: `${diskReadResult.throughputMBps.toLocaleString()} Mo/s`,
      cpuScore,
      memScore,
      diskScore
    }
  };
}

module.exports = {
  executeLiveBenchmark
};
