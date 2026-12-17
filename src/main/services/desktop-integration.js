const path = require('path');

// Reuse the packaged app artwork on each system. macOS and Linux expect a PNG
// at runtime; Windows uses the multi-resolution ICO resource.
const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
const ICON_PATH = path.join(__dirname, '../../../assets', iconFile);

module.exports = { ICON_PATH };
