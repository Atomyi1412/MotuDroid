const fs = require('node:fs');
const path = require('node:path');

function migrateLegacyData(appData, dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const copied = [];
  for (const name of ['settings.json', 'history.json']) {
    const target = path.join(dataDir, name);
    if (fs.existsSync(target)) continue;
    for (const legacyName of ['DroidDock', 'droiddock']) {
      try {
        const source = path.join(appData, legacyName, name);
        // Validate before copying; retain the original directory and custom export path.
        const value = JSON.parse(fs.readFileSync(source, 'utf8'));
        if (name === 'history.json' ? !Array.isArray(value) : !value || typeof value !== 'object' || Array.isArray(value)) continue;
        fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
        copied.push(name); break;
      } catch (error) { if (error.code === 'EEXIST') break; }
    }
  }
  return copied;
}
module.exports = { migrateLegacyData };
