const assert = require('assert');
const {
  parseWingetUpgradeTable,
  updateSoftwarePackage,
  parseWindowsCommandLine
} = require('../main/services/tools-manager');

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
  console.log('Test: WinGet software updater');

  await test('parses all upgrade rows from a table with padded columns', () => {
    const output = [
      'Name                         Id                           Version       Available     Source',
      '--------------------------------------------------------------------------------------------',
      'Google Chrome                Google.Chrome                130.0.0       131.0.0       winget',
      'Microsoft PowerToys          Microsoft.PowerToys          0.80.0        0.81.0        winget',
      'Store App                    Contoso.StoreApp             2.0.0         2.1.0         msstore'
    ].join('\n');

    assert.deepStrictEqual(parseWingetUpgradeTable(output), [
      {
        name: 'Google Chrome',
        packageId: 'Google.Chrome',
        source: 'winget',
        currentVersion: '130.0.0',
        recommendedVersion: '131.0.0',
        publisher: '',
        isUpToDate: false
      },
      {
        name: 'Microsoft PowerToys',
        packageId: 'Microsoft.PowerToys',
        source: 'winget',
        currentVersion: '0.80.0',
        recommendedVersion: '0.81.0',
        publisher: '',
        isUpToDate: false
      },
      {
        name: 'Store App',
        packageId: 'Contoso.StoreApp',
        source: 'msstore',
        currentVersion: '2.0.0',
        recommendedVersion: '2.1.0',
        publisher: '',
        isUpToDate: false
      }
    ]);
  });

  await test('recognizes WinGet’s explicit no-updates response', () => {
    assert.deepStrictEqual(parseWingetUpgradeTable('No applicable upgrade found.'), []);
  });

  await test('ignores summaries, separators, invalid IDs and rows without updates', () => {
    const output = [
      'Name                Id                    Version     Available   Source',
      '-----------------------------------------------------------------------',
      'Application         Contoso.App           1.0         1.0         winget',
      ' 2 upgrades available.',
      'Name with spaces    not a package id      1.0         2.0         winget'
    ].join('\n');
    assert.deepStrictEqual(parseWingetUpgradeTable(output), []);
  });

  await test('rejects unknown table layouts instead of claiming there are no updates', () => {
    assert.strictEqual(parseWingetUpgradeTable('output format changed'), null);
  });

  await test('refuses updates for packages that were not in the latest scan', async () => {
    const result = await updateSoftwarePackage('Microsoft.Unknown');
    assert.deepStrictEqual(result, { success: false, error: 'rescan_required' });
  });

  await test('parses quoted Windows uninstall paths without a shell', () => {
    assert.deepStrictEqual(
      parseWindowsCommandLine('"C:\\Program Files\\Example App\\uninstall.exe" /S'),
      ['C:\\Program Files\\Example App\\uninstall.exe', '/S']
    );
    assert.deepStrictEqual(
      parseWindowsCommandLine('"C:\\uninstall.exe" & calc.exe'),
      ['C:\\uninstall.exe', '&', 'calc.exe']
    );
  });
})().catch(() => process.exit(1));
