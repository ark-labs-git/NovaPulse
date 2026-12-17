const fs = require('fs').promises;
const path = require('path');
const os = require('os');
const { shell } = require('electron');

async function saveScoreCardImage(base64Data) {
  try {
    const cleanBase64 = base64Data.replace(/^data:image\/png;base64,/, '');
    const desktopPath = path.join(os.homedir(), 'Desktop');
    let targetFile = path.join(desktopPath, 'NovaPulse_Benchmark_Card.png');

    let counter = 1;
    while (await fileExists(targetFile)) {
      targetFile = path.join(desktopPath, `NovaPulse_Benchmark_Card_(${counter}).png`);
      counter++;
    }

    await fs.writeFile(targetFile, cleanBase64, 'base64');
    shell.showItemInFolder(targetFile);
    return { success: true, filePath: targetFile };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

module.exports = { saveScoreCardImage };
