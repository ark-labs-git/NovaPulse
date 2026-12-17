const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scanDuplicateFiles, deleteDuplicateFiles } = require('../main/services/tools-manager');

const tempDirs = [];
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'novapulse-dupes-'));
  tempDirs.push(dir);
  return dir;
}

function cleanup() {
  for (const dir of tempDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

async function test(name, fn) {
  try {
    await fn();
    console.log('  OK  ' + name);
  } catch (error) {
    console.error('  FAIL ' + name + ': ' + error.message);
    throw error;
  }
}

(async () => {
  try {
    console.log('Test: duplicate finder');

    await test('detects small identical files at arbitrary depth and ignores same-size different content', async () => {
      const root = makeTempDir();
      const deep = path.join(root, 'a', 'b', 'c', 'd', 'e');
      fs.mkdirSync(deep, { recursive: true });
      const content = 'small exact duplicate';
      fs.writeFileSync(path.join(deep, 'copy-one.txt'), content);
      fs.writeFileSync(path.join(root, 'copy-two.txt'), content);
      fs.writeFileSync(path.join(root, 'different-one.txt'), 'same length content');
      fs.writeFileSync(path.join(root, 'different-two.txt'), 'same length Content');

      const result = await scanDuplicateFiles([root]);
      assert.strictEqual(result.success, true);
      assert.strictEqual(result.totalGroups, 1);
      assert.strictEqual(result.groups[0].count, 2);
      assert.ok(result.scannedFolders >= 6, 'expected nested directories to be scanned');
      assert.strictEqual(result.scannedFiles, 4);
    });

    await test('overlapping selected folders do not count a file twice', async () => {
      const root = makeTempDir();
      const child = path.join(root, 'child');
      fs.mkdirSync(child);
      fs.writeFileSync(path.join(root, 'one.txt'), 'same');
      fs.writeFileSync(path.join(child, 'two.txt'), 'same');

      const result = await scanDuplicateFiles([root, child]);
      assert.strictEqual(result.success, true);
      assert.strictEqual(result.scannedFiles, 2);
      assert.strictEqual(result.groups[0].count, 2);
    });

    await test('reports inaccessible roots instead of a false empty result', async () => {
      const root = makeTempDir();
      const result = await scanDuplicateFiles([path.join(root, 'missing')]);
      assert.strictEqual(result.success, false);
      assert.strictEqual(result.error, 'dupes_scan_unavailable');
    });

    await test('rejects paths that were not in the latest scan', async () => {
      const root = makeTempDir();
      const outside = path.join(root, 'outside.txt');
      const scanned = path.join(root, 'scanned');
      fs.mkdirSync(scanned);
      fs.writeFileSync(path.join(scanned, 'one.txt'), 'pair');
      fs.writeFileSync(path.join(scanned, 'two.txt'), 'pair');
      fs.writeFileSync(outside, 'do not touch');
      await scanDuplicateFiles([scanned]);

      const result = await deleteDuplicateFiles([outside]);
      assert.strictEqual(result.success, false);
      assert.strictEqual(fs.existsSync(outside), true);
    });

    await test('refuses to delete every verified copy', async () => {
      const root = makeTempDir();
      const one = path.join(root, 'one.txt');
      const two = path.join(root, 'two.txt');
      fs.writeFileSync(one, 'pair');
      fs.writeFileSync(two, 'pair');
      const scan = await scanDuplicateFiles([root]);

      const result = await deleteDuplicateFiles(scan.groups[0].files.map(file => file.path));
      assert.strictEqual(result.success, true);
      assert.strictEqual(result.deletedCount, 0);
      assert.strictEqual(result.skippedCount, 2);
      assert.strictEqual(fs.existsSync(one), true);
      assert.strictEqual(fs.existsSync(two), true);
    });

    await test('keeps a file that changed after scanning', async () => {
      const root = makeTempDir();
      const one = path.join(root, 'one.txt');
      const two = path.join(root, 'two.txt');
      fs.writeFileSync(one, 'pair');
      fs.writeFileSync(two, 'pair');
      await scanDuplicateFiles([root]);
      fs.writeFileSync(two, 'new!');

      const result = await deleteDuplicateFiles([two]);
      assert.strictEqual(result.deletedCount, 0);
      assert.strictEqual(result.skippedCount, 1);
      assert.strictEqual(fs.existsSync(one), true);
      assert.strictEqual(fs.existsSync(two), true);
    });

    await test('deletes only the selected copy while retaining one verified original', async () => {
      const root = makeTempDir();
      const one = path.join(root, 'one.txt');
      const two = path.join(root, 'two.txt');
      fs.writeFileSync(one, 'pair');
      fs.writeFileSync(two, 'pair');
      await scanDuplicateFiles([root]);

      const result = await deleteDuplicateFiles([two]);
      assert.strictEqual(result.success, true);
      assert.strictEqual(result.deletedCount, 1);
      assert.strictEqual(result.skippedCount, 0);
      assert.strictEqual(fs.existsSync(one), true);
      assert.strictEqual(fs.existsSync(two), false);
    });

    console.log('  All duplicate finder checks passed.');
  } finally {
    cleanup();
  }
})().catch(() => process.exit(1));
