const assert = require('assert');
const path = require('path');
const { matchRunningGame, summarizeSession } = require('../main/services/gaming');
const { normalizeHost, summarizeNetworkSamples } = require('../main/services/network-gaming');

function check(name, fn) {
  try {
    fn();
    console.log('  OK  ' + name);
  } catch (error) {
    console.error('  FAIL ' + name + ': ' + error.message);
    throw error;
  }
}

console.log('Test: gaming mode and network quality');

check('matches a game by its full executable path', () => {
  const gamePath = path.resolve('C:/Games/Example/example.exe');
  const game = { path: gamePath, name: 'Example' };
  assert.strictEqual(matchRunningGame([game], [{ name: 'example.exe', command: gamePath }]), game);
});

check('does not confuse games that share an executable name', () => {
  const games = [
    { path: path.resolve('C:/Games/One/game.exe'), name: 'One' },
    { path: path.resolve('D:/Games/Two/game.exe'), name: 'Two' }
  ];
  assert.strictEqual(matchRunningGame(games, [{ name: 'game.exe', command: 'game.exe' }]), null);
});

check('summarizes session duration and resource peaks without inventing temperatures', () => {
  const result = summarizeSession({
    gamePath: 'C:/Games/One/game.exe', gameName: 'One', startedAt: 1000,
    samples: 2, sumCpu: 61, peakCpu: 50, sumRam: 91, peakRam: 47,
    sumTemp: 0, tempSamples: 0, peakTemp: null
  }, 61000);
  assert.strictEqual(result.durationMs, 60000);
  assert.strictEqual(result.averageCpuPct, 30.5);
  assert.strictEqual(result.peakRamPct, 47);
  assert.strictEqual(result.averageCpuTempC, null);
  assert.strictEqual(result.peakCpuTempC, null);
});

check('accepts a DNS name and refuses shell syntax in network targets', () => {
  assert.strictEqual(normalizeHost('1.1.1.1'), '1.1.1.1');
  assert.strictEqual(normalizeHost('game.example.net'), 'game.example.net');
  assert.strictEqual(normalizeHost('2001:4860:4860::8888'), '2001:4860:4860::8888');
  assert.strictEqual(normalizeHost('game.example.net; calc.exe'), '');
  assert.strictEqual(normalizeHost('bad..host'), '');
});

check('calculates packet loss, latency and jitter from measured replies', () => {
  const result = summarizeNetworkSamples('1.1.1.1', [2, 3, 7, 10], 5);
  assert.strictEqual(result.received, 4);
  assert.strictEqual(result.lossPct, 20);
  assert.strictEqual(result.minMs, 2);
  assert.strictEqual(result.averageMs, 5.5);
  assert.strictEqual(result.maxMs, 10);
  assert.strictEqual(result.jitterMs, 2.7);
});

check('network summary cannot report negative packet loss', () => {
  const result = summarizeNetworkSamples('localhost', [1, 2, 3], 2);
  assert.strictEqual(result.sent, 2);
  assert.strictEqual(result.received, 2);
  assert.strictEqual(result.lost, 0);
  assert.strictEqual(result.lossPct, 0);
});

check('network summary ignores absent samples instead of counting them as zero latency', () => {
  const result = summarizeNetworkSamples('localhost', [2, null, 3], 3);
  assert.strictEqual(result.received, 2);
  assert.strictEqual(result.lost, 1);
  assert.strictEqual(result.averageMs, 2.5);
});

console.log('All gaming checks passed.');
