const path = require('path');
const fs = require('fs');

// Reuse the packaged app artwork on each system. macOS and Linux expect a PNG
// at runtime; Windows uses the multi-resolution ICO resource.
const packagedIcon = process.resourcesPath && path.join(process.resourcesPath, 'novapulse-icon.png');
const ICON_PATH = packagedIcon && fs.existsSync(packagedIcon)
  ? packagedIcon
  : path.join(__dirname, '../../../assets/icon.png');

module.exports = { ICON_PATH };
