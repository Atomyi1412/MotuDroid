const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { DeviceError } = require('./adb.cjs');

const isIos = serial => typeof serial === 'string' && serial.startsWith('ios:');
function udid(serial) {
  if (!isIos(serial) || !/^[a-fA-F0-9-]{16,64}$/.test(serial.slice(4))) throw new DeviceError('iOS 设备标识无效。');
  return serial.slice(4);
}
function parseJson(output) {
  try { return JSON.parse(output.trim()); } catch {}
  // go-ios can emit JSON logs before its final JSON payload.
  const lines = output.split(/\r?\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try { const parsed = JSON.parse(lines[i]); if (!parsed.level) return parsed; } catch {}
  }
  throw new DeviceError('无法读取 iOS 工具返回的数据。', output.slice(-4000));
}
function iosError(raw) {
  if (/InvalidHostID|InvalidPairRecord|PairingDialog|UserDeniedPairing|not paired|trust|pair record|pairing/i.test(raw)) return '请解锁 iPhone / iPad，在设备上点击“信任此电脑”后重试。';
  if (/usbmux|27015|connection refused|actively refused/i.test(raw)) return process.platform === 'win32' ? '无法连接 Apple 设备服务，请安装或修复 Apple Devices（或 iTunes）及其 USB 驱动后重试。' : '无法连接 Apple 设备服务，请检查数据线，并在访达中确认设备可见。';
  if (/ApplicationVerificationFailed|0xe8008015|0xe8008016|provision|signature|signed|0xe8008029|integrity/i.test(raw)) return 'IPA 签名或描述文件未通过设备校验。请使用签名有效、包含目标设备授权且未过期的 IPA。';
  if (/DeveloperMode|developer mode|ImageMount|dev image|InvalidService|zipconduit|tunnel|RSD/i.test(raw)) return '设备安装服务尚未就绪。请检查开发者模式及匹配的开发者镜像；新系统可能需要先在 Xcode 中准备设备。';
  if (/locked|PasswordProtected|DeviceLocked/i.test(raw)) return '请解锁 iPhone / iPad 后重试。';
  if (/not found|no device|NoDevice|disconnected/i.test(raw)) return 'iOS 设备已断开，请重新连接后刷新。';
  return 'iOS 设备操作失败，请展开系统返回查看原因。';
}
function appInfo(raw) {
  const size = Number(raw.StaticDiskUsage);
  return { platform: 'ios', packageName: String(raw.CFBundleIdentifier || ''), label: String(raw.CFBundleDisplayName || raw.CFBundleName || ''), versionName: String(raw.CFBundleShortVersionString || ''), versionCode: String(raw.CFBundleVersion || ''), installer: raw.ApplicationType === 'System' ? '系统应用' : 'iOS 应用', googlePlay: false, minOS: String(raw.MinimumOSVersion || ''), appType: String(raw.ApplicationType || 'User'), size: Number.isFinite(size) && size > 0 ? size : null, path: String(raw.Path || ''), canExport: false };
}
class Ios {
  constructor({ resources, platform = process.platform, arch = process.arch }) { this.resources = resources; this.platform = platform; this.arch = arch; this.status = ''; }
  executable() {
    const folder = path.join(this.resources, 'vendor', this.platform, 'go-ios');
    const name = this.platform === 'win32' ? 'ios.exe' : 'ios';
    return path.join(folder, name);
  }
  async run(args, { serial, timeout = 30000 } = {}) {
    const executable = this.executable();
    if (!fs.existsSync(executable)) throw new DeviceError('缺少内置 iOS 连接工具，请使用完整发行包。');
    const command = [...args, ...(serial ? [`--udid=${udid(serial)}`] : [])];
    return new Promise((resolve, reject) => {
      const child = spawn(executable, command, { shell: false, windowsHide: true });
      let out = '', err = '', settled = false;
      const fail = error => { if (settled) return; settled = true; clearTimeout(timer); reject(error); };
      const timer = setTimeout(() => { child.kill(); fail(new DeviceError('iOS 操作超时，请检查设备连接与屏幕提示。')); }, timeout);
      const collect = (chunk, stderr) => {
        if (stderr) err += chunk.toString(); else out += chunk.toString();
        if (Buffer.byteLength(out) + Buffer.byteLength(err) > 32 * 1024 ** 2) { child.kill(); fail(new DeviceError('iOS 返回的数据超过支持范围。')); }
      };
      child.stdout.on('data', chunk => collect(chunk, false)); child.stderr.on('data', chunk => collect(chunk, true));
      child.on('error', error => fail(new DeviceError('无法启动 iOS 连接工具。', error.message)));
      child.on('close', code => {
        if (settled) return;
        if (code !== 0 || /"level"\s*:\s*"(?:error|fatal)"/i.test(out + err)) return fail(new DeviceError(iosError(out + '\n' + err), (out + '\n' + err).slice(-12000)));
        settled = true; clearTimeout(timer); resolve(out);
      });
    });
  }
  async info(serial) {
    const raw = parseJson(await this.run(['info', 'lockdown'], { serial, timeout: 15000 }));
    const data = raw.Value || raw;
    return { platform: 'ios', model: data.DeviceName || data.ProductType || 'iPhone / iPad', productType: data.ProductType || '', manufacturer: 'Apple', os: data.ProductVersion || '', android: '', sdk: 0, abis: data.CPUArchitecture ? [data.CPUArchitecture] : [], canExport: false };
  }
  async devices() {
    const data = parseJson(await this.run(['list', '--details'], { timeout: 8000 }));
    if (!Array.isArray(data.deviceList)) throw new DeviceError('iOS 设备列表格式无效。');
    const connections = new Map();
    for (const value of data.deviceList) {
      // Detailed go-ios output includes transport; tolerate the older string list.
      const id = typeof value === 'string' ? value : value?.Udid;
      if (typeof id !== 'string') throw new DeviceError('iOS 设备列表格式无效。');
      udid(`ios:${id}`);
      const connectionType = typeof value?.ConnectionType === 'string' ? value.ConnectionType : '';
      if (!connections.has(id) || connectionType === 'USB') connections.set(id, connectionType);
    }
    const rows = await Promise.all([...connections].map(async ([id, connectionType]) => {
      const serial = `ios:${id}`;
      const device = { serial, platform: 'ios', emulator: false, canExport: false, connectionType };
      try { const info = await this.info(serial); return { ...device, state: 'device', model: info.model }; }
      catch (error) { return { ...device, state: 'unauthorized', model: 'iPhone / iPad', connectionMessage: error.message }; }
    }));
    this.status = ''; return rows;
  }
  async packages(serial, includeSystem = false) {
    const data = parseJson(await this.run(['apps', ...(includeSystem ? ['--all'] : [])], { serial, timeout: 45000 }));
    if (!Array.isArray(data)) throw new DeviceError('iOS 应用列表格式无效。');
    return data.map(appInfo).filter(app => app.packageName).sort((a, b) => (a.label || a.packageName).localeCompare(b.label || b.packageName, 'zh-CN'));
  }
  async details(serial, packageName) {
    const app = (await this.packages(serial, true)).find(app => app.packageName === packageName);
    if (!app) throw new DeviceError('设备中未找到此 iOS 应用，请刷新列表。');
    return { ...app, splitCount: 0, suggestedType: '', paths: app.path ? [app.path] : [] };
  }
  async install(serial, source) { return this.run(['install', `--path=${source}`], { serial, timeout: 600000 }); }
}
module.exports = { Ios, isIos, udid, parseJson, iosError, appInfo };
