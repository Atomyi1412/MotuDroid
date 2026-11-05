const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const yauzl = require('yauzl');
const yazl = require('yazl');
const ApkReader = require('@devicefarmer/adbkit-apkreader');
const { resolveResource } = require('./resources.cjs');
const { DeviceError, checkPackage } = require('./adb.cjs');

const ABI_NAMES = ['arm64-v8a', 'armeabi-v7a', 'armeabi', 'x86_64', 'x86'];
const MAX_SIZE = 24 * 1024 ** 3;
function safeEntry(name) {
  if (!name || name.includes('\\') || name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.split('/').some(part => part === '..' || part === '.') || /[\x00-\x1f]/.test(name)) throw new DeviceError('压缩包包含不安全的文件路径。', name);
  return name;
}
function openZip(file) { return new Promise((resolve, reject) => yauzl.open(file, { lazyEntries: true, autoClose: true }, (e, zip) => e ? reject(e) : resolve(zip))); }
function entryStream(zip, entry) { return new Promise((resolve, reject) => zip.openReadStream(entry, (e, stream) => e ? reject(e) : resolve(stream))); }
async function walkZip(file, visit) {
  const zip = await openZip(file); let count = 0, bytes = 0;
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = error => { if (!settled) { settled = true; zip.close(); reject(error); } };
    zip.on('error', fail);
    zip.on('end', () => { if (!settled) { settled = true; resolve(); } });
    zip.on('entry', async entry => {
      try {
        safeEntry(entry.fileName); count++; bytes += entry.uncompressedSize;
        if (count > 200000 || bytes > MAX_SIZE) throw new DeviceError('压缩包超过支持的文件数或 24 GB 解压大小上限。');
        if (((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000) throw new DeviceError('安装包中不能包含符号链接。');
        await visit(entry, () => entryStream(zip, entry));
        zip.readEntry();
      } catch (error) { fail(error); }
    });
    zip.readEntry();
  });
}
async function streamBuffer(stream, limit = 32 * 1024 * 1024) {
  const parts = []; let size = 0;
  for await (const part of stream) { size += part.length; if (size > limit) { stream.destroy(); throw new DeviceError('安装包元数据过大。'); } parts.push(part); }
  return Buffer.concat(parts);
}
async function apkInfo(file, rich = false) {
  const reader = await ApkReader.open(file);
  let manifest;
  try { manifest = await reader.readManifest(); } catch (e) { throw new DeviceError('无法读取 APK 清单，文件可能损坏或格式不受支持。', e.message); }
  checkPackage(manifest.package);
  const info = { packageName: manifest.package, versionName: String(manifest.versionName || ''), versionCode: String(manifest.versionCode || ''), minSdk: Number(manifest.usesSdk?.minSdkVersion) || 0, split: manifest.split || '', label: '', icon: '', abis: [] };
  const abis = new Set(); let resources, iconPath = '', icon;
  await walkZip(file, async (entry, stream) => {
    const abi = /^lib\/([^/]+)\//.exec(entry.fileName)?.[1]; if (abi) abis.add(abi);
    if (rich && entry.fileName === 'resources.arsc' && entry.uncompressedSize < 64 * 1024 ** 2) resources = await streamBuffer(await stream(), 64 * 1024 ** 2);
  });
  info.abis = [...abis];
  if (rich) {
    info.label = resolveResource(resources || Buffer.alloc(0), manifest.application?.label);
    iconPath = resolveResource(resources || Buffer.alloc(0), manifest.application?.icon);
    if (iconPath && /\.(png|webp|jpe?g)$/i.test(iconPath)) {
      await walkZip(file, async (entry, stream) => { if (entry.fileName === iconPath && entry.uncompressedSize <= 1024 * 1024) icon = await streamBuffer(await stream(), 1024 * 1024); });
      if (icon) info.icon = `data:image/${/\.webp$/i.test(iconPath) ? 'webp' : /\.jpe?g$/i.test(iconPath) ? 'jpeg' : 'png'};base64,${icon.toString('base64')}`;
    }
  }
  return info;
}
async function hashFile(file) {
  const hash = crypto.createHash('sha256'); for await (const chunk of fs.createReadStream(file)) hash.update(chunk); return hash.digest('hex');
}
function abiHint(info, fileName) {
  if (info.abis.length === 1) return info.abis[0];
  const normalized = path.basename(fileName).replace(/-/g, '_');
  return [...ABI_NAMES].sort((a, b) => b.length - a.length).find(abi => normalized.includes(abi.replace(/-/g, '_'))) || '';
}
function chooseApks(apks, device) {
  const bases = apks.filter(v => !v.info.split);
  if (bases.length !== 1) throw new DeviceError('安装包必须包含且只包含一个主 APK。');
  const base = bases[0];
  for (const apk of apks) {
    if (apk.info.packageName !== base.info.packageName || apk.info.versionCode !== base.info.versionCode) throw new DeviceError('XAPK 内的 APK 包名或版本不一致，已停止安装。');
  }
  if (base.info.minSdk > device.sdk) throw new DeviceError(`此应用需要 Android API ${base.info.minSdk}，所选设备是 API ${device.sdk}。`);
  if (base.info.abis.length && !base.info.abis.some(v => device.abis.includes(v))) throw new DeviceError(`主 APK 架构不兼容：${base.info.abis.join('、')}。设备支持 ${device.abis.join('、')}。`);
  const configs = apks.filter(v => v.info.split && /^(?:config\.|.*\.config\.)/.test(v.info.split) && abiHint(v.info, v.relative));
  const best = device.abis.find(abi => configs.some(v => abiHint(v.info, v.relative) === abi));
  if (configs.length && !best) throw new DeviceError(`XAPK 中没有适合此设备的架构包。设备支持 ${device.abis.join('、')}。`);
  const selected = apks.filter(v => !configs.includes(v) || abiHint(v.info, v.relative) === best);
  return { selected, skipped: apks.length - selected.length, base };
}
function obbTarget(entryName, manifest, pkg) {
  let destination;
  const expansion = Array.isArray(manifest.expansions) ? manifest.expansions.find(v => v.file === entryName) : undefined;
  if (expansion) {
    if (expansion.install_location && expansion.install_location !== 'EXTERNAL_STORAGE') throw new DeviceError('不支持此 XAPK 资源的安装位置。');
    destination = expansion.install_path;
  } else if (entryName.startsWith('Android/obb/')) destination = entryName;
  if (!destination) throw new DeviceError('无法确定 OBB 资源的目标目录，请使用包含有效 expansions 清单的 XAPK。', entryName);
  safeEntry(destination);
  if (!destination.startsWith(`Android/obb/${pkg}/`) || !destination.endsWith('.obb') || destination.slice(`Android/obb/${pkg}/`.length).includes('/')) throw new DeviceError('OBB 资源目标路径与应用包名不匹配。', destination);
  return '/sdcard/' + destination;
}
async function inspectPackage(file, tempRoot, progress = () => {}) {
  if (!path.isAbsolute(file)) throw new DeviceError('请选择有效的本地文件。');
  const stat = await fsp.stat(file); if (!stat.isFile()) throw new DeviceError('所选路径不是文件。');
  if (path.extname(file).toLowerCase() === '.apk') {
    const info = await apkInfo(file, true);
    return { source: file, size: stat.size, ...info, type: 'APK', apkCount: 1, obbCount: 0, apks: [{ file, relative: path.basename(file), info }], obbs: [], manifest: {} };
  }
  if (path.extname(file).toLowerCase() !== '.xapk') throw new DeviceError('请选择 APK 或 XAPK 文件。');
  const dir = await fsp.mkdtemp(path.join(tempRoot, 'import-')); const apks = [], obbs = []; let manifest = {}, manifestFound = false;
  try {
    await walkZip(file, async (entry, stream) => {
      if (entry.fileName.endsWith('/')) return;
      if (entry.fileName === 'manifest.json') {
        if (manifestFound) throw new DeviceError('XAPK 包含重复的 manifest.json。');
        manifestFound = true;
        try { manifest = JSON.parse((await streamBuffer(await stream(), 2 * 1024 * 1024)).toString('utf8')); } catch { throw new DeviceError('XAPK 的 manifest.json 不是有效 JSON。'); }
        if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new DeviceError('XAPK 的 manifest.json 必须是有效清单对象。');
        return;
      }
      if (!/\.(apk|obb)$/i.test(entry.fileName)) return;
      const dest = path.join(dir, entry.fileName); if (fs.existsSync(dest)) throw new DeviceError('XAPK 包含重复文件。', entry.fileName);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await pipeline(await stream(), fs.createWriteStream(dest, { flags: 'wx' }));
      if (/\.apk$/i.test(entry.fileName)) apks.push({ file: dest, relative: entry.fileName }); else obbs.push({ file: dest, relative: entry.fileName, size: entry.uncompressedSize });
      progress(`已解包 ${apks.length} 个 APK、${obbs.length} 个 OBB`);
    });
    if (!apks.length) throw new DeviceError('XAPK 中没有找到 APK。');
    if (apks.length > 256) throw new DeviceError('XAPK 包含过多拆分 APK。');
    const metadata = manifest.motudroid || manifest.droiddock || {};
    for (const apk of apks) { apk.info = await apkInfo(apk.file); if (metadata.sha256?.[apk.relative] && await hashFile(apk.file) !== metadata.sha256[apk.relative]) throw new DeviceError('APK 校验失败，文件可能已损坏。', apk.relative); }
    const bases = apks.filter(v => !v.info.split); if (bases.length !== 1) throw new DeviceError('XAPK 未包含唯一的主 APK。');
    const info = await apkInfo(bases[0].file, true);
    // Validate identity before any installation or external storage writes.
    for (const apk of apks) if (apk.info.packageName !== info.packageName || apk.info.versionCode !== info.versionCode) throw new DeviceError('XAPK 内各 APK 的包名或版本不一致。');
    if (manifest.package_name && manifest.package_name !== info.packageName) throw new DeviceError('XAPK 清单包名与实际 APK 不一致。');
    if (Array.isArray(manifest.split_apks)) for (const split of manifest.split_apks) if (!apks.some(v => v.relative === split.file)) throw new DeviceError('XAPK 清单声明的拆分文件缺失。', String(split.file));
    if (Array.isArray(manifest.expansions)) for (const expansion of manifest.expansions) if (!obbs.some(v => v.relative === expansion.file)) throw new DeviceError('XAPK 清单声明的 OBB 文件缺失。', String(expansion.file));
    for (const obb of obbs) { obb.target = obbTarget(obb.relative, manifest, info.packageName); if (metadata.sha256?.[obb.relative] && await hashFile(obb.file) !== metadata.sha256[obb.relative]) throw new DeviceError('OBB 校验失败，文件可能已损坏。', obb.relative); }
    return { source: file, size: stat.size, ...info, label: typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name.slice(0, 300) : info.label || '', type: 'XAPK', apkCount: apks.length, obbCount: obbs.length, apks, obbs, manifest, tempDir: dir };
  } catch (e) { await fsp.rm(dir, { recursive: true, force: true }); throw e; }
}
async function writeXapk(destination, files, manifest) {
  const zip = new yazl.ZipFile();
  const output = fs.createWriteStream(destination, { flags: 'wx' });
  const finished = pipeline(zip.outputStream, output);
  for (const item of files) zip.addFile(item.file, safeEntry(item.relative), { compress: !/\.(apk|obb)$/i.test(item.relative) });
  zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2)), 'manifest.json'); zip.end();
  await finished;
}
module.exports = { safeEntry, apkInfo, inspectPackage, chooseApks, writeXapk, hashFile, obbTarget, walkZip };
