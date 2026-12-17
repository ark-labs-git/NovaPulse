'use strict';

const path = require('path');
const { Arch, Platform, build } = require('electron-builder');

const projectDir = path.resolve(__dirname, '..');
const manifest = require(path.join(projectDir, 'package.json'));
const outputDir = path.join(__dirname, 'dist');
const config = {
  ...manifest.build,
  appId: manifest.build.appId,
  productName: manifest.productName,
  directories: {
    ...manifest.build.directories,
    output: path.relative(projectDir, outputDir)
  },
  mac: {
    target: ['dmg', 'zip'],
    icon: path.join(__dirname, 'icon.icns'),
    category: 'public.app-category.utilities',
    darkModeSupport: true
  }
};

if (process.argv.includes('--inspect')) {
  console.log(JSON.stringify({
    projectDir,
    outputDir,
    platform: 'macos',
    architectures: ['universal'],
    targets: config.mac.target,
    icon: config.mac.icon
  }, null, 2));
  process.exit(0);
}

if (process.platform !== 'darwin') {
  console.error('[macos-build] Run this build on a Mac to produce the universal app bundle.');
  process.exit(1);
}

build({
  projectDir,
  targets: Platform.MAC.createTarget(config.mac.target, Arch.universal),
  config,
  publish: 'never'
}).then((artifacts) => {
  console.log('macOS packages written to ' + outputDir);
  if (artifacts) artifacts.forEach((artifact) => console.log('  ' + artifact));
}).catch((error) => {
  console.error('[macos-build] ' + error.message);
  process.exitCode = 1;
});
