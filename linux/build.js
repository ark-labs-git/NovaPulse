'use strict';

const path = require('path');
const { spawn } = require('child_process');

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
  linux: {
    target: ['AppImage', 'deb'],
    icon: path.join(__dirname, 'icons'),
    category: 'Utility',
    executableName: 'novapulse-pc',
    synopsis: 'PC diagnostics and maintenance',
    description: 'NovaPulse PC diagnostics, monitoring and maintenance tools.'
  }
};

if (process.argv.includes('--inspect')) {
  console.log(JSON.stringify({
    projectDir,
    outputDir,
    platform: 'linux',
    architectures: ['x64'],
    targets: config.linux.target,
    iconSet: config.linux.icon
  }, null, 2));
  process.exit(0);
}

if (process.platform !== 'linux') {
  // electron-builder requires a Linux host or Docker for Linux packages. Use a
  // separate Linux node_modules volume so Windows/macOS native packages never
  // leak into the container build.
  const dockerArgs = [
    'run', '--rm', '--platform=linux/amd64',
    '--volume', projectDir + ':/project',
    '--volume', 'novapulse-pc-linux-build-node-modules:/project/node_modules',
    '--workdir', '/project',
    'electronuserland/builder:20',
    '/bin/bash', '-lc', 'npm install --no-fund --no-audit && npm run dist:linux'
  ];
  const docker = spawn('docker', dockerArgs, { stdio: 'inherit' });
  docker.on('error', (error) => {
    console.error('[linux-build] Docker is required on Windows/macOS: ' + error.message);
    process.exitCode = 1;
  });
  docker.on('exit', (code, signal) => {
    if (signal) {
      console.error('[linux-build] Docker build stopped by signal ' + signal);
      process.exitCode = 1;
    } else {
      process.exitCode = code === null ? 1 : code;
    }
  });
} else {
  const { Arch, Platform, build } = require('electron-builder');
  build({
    projectDir,
    targets: Platform.LINUX.createTarget(config.linux.target, Arch.x64),
    config,
    publish: 'never'
  }).then((artifacts) => {
    console.log('Linux packages written to ' + outputDir);
    if (artifacts) artifacts.forEach((artifact) => console.log('  ' + artifact));
  }).catch((error) => {
    console.error('[linux-build] ' + error.message);
    process.exitCode = 1;
  });
}
