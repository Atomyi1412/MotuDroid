const fsp = require('node:fs/promises');
const path = require('node:path');
const plist = require('plist');
const bplist = require('bplist-parser');
const { walkZip } = require('./packages.cjs');
const { DeviceError } = require('./adb.cjs');
async function buffer(stream, limit) {
  const chunks = []; let size = 0;
  for await (const chunk of stream) { size += chunk.length; if (size > limit) { stream.destroy(); throw new DeviceError('IPA 元数据超过大小限制。'); } chunks.push(chunk); }
  return Buffer.concat(chunks);
}
function parsePlist(data) {
  try {
    const result = data.subarray(0, 8).toString() === 'bplist00' ? bplist.parseBuffer(data)[0] : plist.parse(data.toString('utf8'));
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Invalid plist');
    return result;
  } catch (error) { throw new DeviceError('无法读取 IPA 的 Info.plist，文件可能损坏。', error.message); }
}
async function inspectIpa(file) {
  const stat = await fsp.stat(file);
  if (!stat.isFile() || path.extname(file).toLowerCase() !== '.ipa') throw new DeviceError('请选择有效的 IPA 文件。');
  let info, root = '', signed = false, profile = false;
  const seen = new Set();
  await walkZip(file, async (entry, stream) => {
    if (seen.has(entry.fileName)) throw new DeviceError('IPA 包含重复文件。');
    seen.add(entry.fileName);
    if (/^Payload\/[^/]+\.app\/Info\.plist$/.test(entry.fileName)) {
      if (info) throw new DeviceError('IPA 必须包含唯一的主应用。');
      info = parsePlist(await buffer(await stream(), 4 * 1024 ** 2));
      root = entry.fileName.slice(0, -'Info.plist'.length);
    }
  });
  if (!info || typeof info.CFBundleIdentifier !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,254}$/.test(info.CFBundleIdentifier) || typeof info.CFBundleExecutable !== 'string' || !info.CFBundleExecutable || /[\\/\x00-\x1f]/.test(info.CFBundleExecutable) || !String(info.CFBundleVersion || '').trim()) throw new DeviceError('IPA 缺少有效的应用标识、构建号或可执行文件信息。');
  if (!seen.has(root + info.CFBundleExecutable)) throw new DeviceError('IPA 缺少主应用可执行文件。');
  signed = seen.has(root + '_CodeSignature/CodeResources'); profile = seen.has(root + 'embedded.mobileprovision');
  if (Array.isArray(info.CFBundleSupportedPlatforms) && !info.CFBundleSupportedPlatforms.includes('iPhoneOS')) throw new DeviceError('这是模拟器或其他平台的包，请选择面向 iPhone / iPad 的 IPA。');
  return { source: file, size: stat.size, platform: 'ios', type: 'IPA', packageName: info.CFBundleIdentifier, versionName: String(info.CFBundleShortVersionString || ''), versionCode: String(info.CFBundleVersion || ''), label: String(info.CFBundleDisplayName || info.CFBundleName || info.CFBundleIdentifier), icon: '', minOS: String(info.MinimumOSVersion || ''), deviceFamily: Array.isArray(info.UIDeviceFamily) ? info.UIDeviceFamily : [], signature: signed ? '包含签名文件（有效性由设备验证）' : '未找到签名资源文件', hasSignature: signed, hasProfile: profile, apkCount: 0, obbCount: 0, abis: [], apks: [], obbs: [], manifest: {} };
}
function compareVersions(left, right) {
  const a = String(left).split('.').map(Number), b = String(right).split('.').map(Number);
  if ([...a, ...b].some(n => !Number.isFinite(n))) return 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) { const diff = (a[i] || 0) - (b[i] || 0); if (diff) return Math.sign(diff); }
  return 0;
}
module.exports = { inspectIpa, parsePlist, compareVersions };
