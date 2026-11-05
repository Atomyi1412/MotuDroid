const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { quote, checkPackage } = require('./adb.cjs');

const MARKER = '__MOTUDROID_LABELS__';
function parseLabels(output, requested) {
  const line = output.split(/\r?\n/).find(v => v.startsWith(MARKER));
  if (!line) throw new Error('设备没有返回应用名称。');
  const json = JSON.parse(line.slice(MARKER.length));
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('设备返回的名称格式无效。');
  const result = {};
  for (const name of requested) if (typeof json[name] === 'string' && json[name].trim()) result[name] = json[name].replace(/[\x00-\x1f]/g, ' ').slice(0, 300);
  return result;
}
async function readLabels(adb, serial, packages) {
  if (!packages.length) return {};
  packages.forEach(checkPackage);
  // The DEX is a read-only PackageManager query, not an installed application.
  const bundled = path.join(__dirname, '..', 'assets', 'labels.dex');
  if (!fs.existsSync(bundled)) return {};
  const id = crypto.randomUUID();
  const local = path.join(os.tmpdir(), `motudroid-labels-${id}.dex`);
  const remote = `/data/local/tmp/motudroid-labels-${id}.dex`;
  try {
    // adb is a separate process and cannot read files inside Electron's app.asar.
    await fsp.writeFile(local, fs.readFileSync(bundled), { flag: 'wx' });
    await adb.run(['push', local, remote], { serial, timeout: 15000 });
    await adb.shell(serial, `chmod 444 ${quote(remote)}`);
    const result = {};
    for (let i = 0; i < packages.length; i += 80) {
      const batch = packages.slice(i, i + 80);
      const output = await adb.shell(serial, `CLASSPATH=${quote(remote)} app_process / com.motudroid.MotuDroidLabels ${batch.map(quote).join(' ')}`, { timeout: 25000 });
      Object.assign(result, parseLabels(output, batch));
    }
    return result;
  } finally {
    await adb.shell(serial, `rm -f ${quote(remote)}`, { timeout: 5000 }).catch(() => {});
    await fsp.rm(local, { force: true }).catch(() => {});
  }
}
module.exports = { readLabels, parseLabels };
