const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { mergeDeviceAliases, verifySharedInstance } = require('./devices.cjs');

class DeviceError extends Error { constructor(message, detail = '') { super(message); this.detail = detail; } }
const quote = value => "'" + String(value).replace(/'/g, "'\\''") + "'";
function checkPackage(value) {
  if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(value)) throw new DeviceError('应用包名无效');
  return value;
}
function friendlyError(raw) {
  const rules = [
    [/INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match/i, '应用签名冲突。请使用与已安装应用签名相同的安装包；工具不会自动卸载应用。'],
    [/INSTALL_FAILED_VERSION_DOWNGRADE/i, '安装包版本较低，Android 拒绝降级。请使用同版或更高版本。'],
    [/INSTALL_FAILED_NO_MATCHING_ABIS/i, '安装包的 CPU 架构与设备不兼容，请换用适合该设备的包。'],
    [/INSTALL_FAILED_INSUFFICIENT_STORAGE|No space left/i, '设备存储空间不足，请释放空间后重试。'],
    [/INSTALL_FAILED_ABORTED[^\n]*User rejected permissions|INSTALL_FAILED_USER_RESTRICTED|INSTALL_CANCELED_BY_USER/i, '手机端未允许安装。请在手机上完成 USB 安装授权与安装确认后重试。'],
    [/INSTALL_FAILED_MISSING_SPLIT/i, '缺少必要的拆分 APK，请重新导出完整 XAPK。'],
    [/INSTALL_FAILED_OLDER_SDK/i, '设备的 Android 版本低于应用的最低要求。'],
    [/device unauthorized|unauthorized/i, '请解锁手机并允许这台电脑进行 USB 调试。'],
    [/device offline/i, '设备已离线，请重新连接。'],
    [/device .*not found|no devices\/emulators found/i, '设备连接已断开，请重新连接并刷新。'],
    [/Permission denied/i, '设备拒绝访问。部分系统会限制 OBB 目录或 USB 安装，请检查设备上的提示。'],
    [/INSTALL_FAILED/i, 'Android 安装失败，请展开操作反馈查看系统返回的具体原因。']
  ];
  return rules.find(([pattern]) => pattern.test(raw))?.[1] || '操作未完成，请查看具体原因。';
}
function parseDevices(output) {
  return output.split(/\r?\n/).filter(line => line.trim() && !line.startsWith('List of') && !line.startsWith('*')).map(line => {
    const [serial, state, ...fields] = line.trim().split(/\s+/);
    const props = Object.fromEntries(fields.filter(v => v.includes(':')).map(v => v.split(':')));
    return { ...props, serial, state, model: (props.model || serial).replace(/_/g, ' '), emulator: /^emulator-|^127\.0\.0\.1:|^localhost:/.test(serial) };
  }).filter(v => v.serial && v.state);
}
function parsePackages(output) {
  return output.split(/\r?\n/).map(line => {
    const match = /^package:(.*?)=([A-Za-z][A-Za-z0-9_.]+)(?:\s|$)/.exec(line);
    if (!match) return null;
    const installer = /installer=([^\s]+)/.exec(line)?.[1];
    return { packageName: match[2], path: match[1], versionCode: /versionCode[:=](\d+)/.exec(line)?.[1] || '', installer: installer === 'null' ? '' : installer || '', googlePlay: installer === 'com.android.vending' };
  }).filter(Boolean).sort((a, b) => a.packageName.localeCompare(b.packageName));
}
class Adb {
  constructor({ resources, customPath = '' } = {}) { this.resources = resources || path.join(__dirname, '..'); this.customPath = customPath; }
  executable() {
    if (this.customPath && fs.existsSync(this.customPath)) return this.customPath;
    const bin = process.platform === 'win32' ? 'adb.exe' : 'adb';
    const candidates = [
      path.join(this.resources, 'vendor', process.platform, 'platform-tools', bin),
      process.env.ANDROID_HOME && path.join(process.env.ANDROID_HOME, 'platform-tools', bin),
      process.env.ANDROID_SDK_ROOT && path.join(process.env.ANDROID_SDK_ROOT, 'platform-tools', bin),
      process.platform === 'darwin' && path.join(os.homedir(), 'Library', 'Android', 'sdk', 'platform-tools', bin),
      process.platform === 'win32' && process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', bin),
      process.platform === 'darwin' && '/opt/homebrew/bin/adb', process.platform === 'darwin' && '/usr/local/bin/adb'
    ];
    return candidates.find(v => v && fs.existsSync(v)) || bin;
  }
  run(args, { serial, timeout = 30000, onOutput } = {}) {
    if (serial && (typeof serial !== 'string' || /[\x00-\x20]/.test(serial))) return Promise.reject(new DeviceError('设备标识无效'));
    return new Promise((resolve, reject) => {
      const child = spawn(this.executable(), [...(serial ? ['-s', serial] : []), ...args], { windowsHide: true, shell: false });
      let stdout = '', stderr = '', ended = false;
      const timer = setTimeout(() => { ended = true; child.kill(); reject(new DeviceError('等待设备超时，请检查手机安装确认和连接状态。', stdout + stderr)); }, timeout);
      child.stdout.on('data', data => { stdout = (stdout + data).slice(-4 * 1024 * 1024); onOutput?.(data.toString()); });
      child.stderr.on('data', data => { stderr = (stderr + data).slice(-1024 * 1024); onOutput?.(data.toString()); });
      child.on('error', error => { clearTimeout(timer); if (!ended) reject(new DeviceError(error.code === 'ENOENT' ? '找不到 ADB。请在设置中选择 adb 可执行文件。' : '无法启动 ADB', error.message)); });
      child.on('close', code => {
        clearTimeout(timer); if (ended) return;
        if (code !== 0 || /(?:^|\n)Failure\s*\[/.test(stdout)) {
          const output = (stdout + stderr).trim();
          reject(new DeviceError(output ? friendlyError(output) : 'ADB 命令未完成，设备没有返回错误说明。', output || `退出代码：${code ?? '进程中断'}\n命令：adb ${serial ? `-s ${serial} ` : ''}${args.join(' ')}`));
        } else resolve(stdout.trim());
      });
    });
  }
  shell(serial, command, options = {}) { return this.run(['shell', command], { ...options, serial }); }
  async rawDevices() { return parseDevices(await this.run(['devices', '-l'])); }
  async devices() {
    const raw = await this.rawDevices();
    const signature = JSON.stringify(raw.map(v => [v.serial, v.state, v.transport_id]).sort());
    if (this.deviceCache?.signature === signature && Date.now() - this.deviceCache.time < 60000) return this.deviceCache.rows;
    if (this.devicePending?.signature === signature) return this.devicePending.promise;
    const pending = { signature };
    pending.promise = mergeDeviceAliases(raw, {
      bootId: serial => this.shell(serial, 'cat /proc/sys/kernel/random/boot_id', { timeout: 3000 }),
      sameDevice: (first, second) => verifySharedInstance(this, first, second, quote)
    }).then(rows => { if (this.devicePending === pending) this.deviceCache = { signature, rows, time: Date.now() }; return rows; })
      .finally(() => { if (this.devicePending === pending) this.devicePending = null; });
    this.devicePending = pending;
    return pending.promise;
  }
  async assertReady(serial) {
    const device = (await this.rawDevices()).find(v => v.serial === serial);
    if (!device) throw new DeviceError('找不到所选设备，请刷新设备列表。');
    if (device.state !== 'device') throw new DeviceError(device.state === 'unauthorized' ? '请在手机上允许 USB 调试，然后刷新设备列表。' : '所选设备未就绪，请检查连接。');
    return device;
  }
  async info(serial) {
    await this.assertReady(serial);
    const data = await this.shell(serial, 'getprop');
    const prop = key => data.match(new RegExp('\\[' + key.replace(/\./g, '\\.') + '\\]: \\[(.*?)\\]'))?.[1] || '';
    return { serial, model: prop('ro.product.model'), manufacturer: prop('ro.product.manufacturer'), android: prop('ro.build.version.release'), sdk: Number(prop('ro.build.version.sdk')), abis: (prop('ro.product.cpu.abilist') || prop('ro.product.cpu.abi')).split(',').filter(Boolean) };
  }
  async currentUser(serial) {
    const details = [];
    for (const command of ['am get-current-user', 'cmd activity get-current-user']) {
      try {
        const output = (await this.shell(serial, command)).trim();
        if (/^\d+$/.test(output) && Number(output) <= 2147483647) return Number(output);
        details.push(`${command}: ${output || '未返回用户编号'}`);
      } catch (error) { details.push(`${command}: ${error.detail || error.message}`); }
    }
    throw new DeviceError('无法确认当前 Android 用户，已停止操作。请重新连接设备后重试。', details.join('\n'));
  }
  async packages(serial, includeSystem = false, userId) {
    await this.assertReady(serial);
    const user = userId ?? await this.currentUser(serial);
    if (!Number.isInteger(user) || user < 0 || user > 2147483647) throw new DeviceError('Android 用户编号无效。');
    let text;
    // Android 9 / LDPlayer may silently return no rows for the alias "current".
    // Resolve the foreground user; never assume owner user 0 or query every user.
    try { text = await this.shell(serial, `pm list packages --user ${user} ${includeSystem ? '' : '-3'} -f -i --show-versioncode`); }
    catch { text = await this.shell(serial, `pm list packages --user ${user} ${includeSystem ? '' : '-3'} -f -i`); }
    return parsePackages(text);
  }
  async paths(serial, pkg) {
    checkPackage(pkg);
    const user = await this.currentUser(serial);
    const output = await this.shell(serial, `pm path --user ${user} ${quote(pkg)}`);
    const paths = output.split(/\r?\n/).filter(v => v.startsWith('package:')).map(v => v.slice(8).trim());
    if (!paths.length) throw new DeviceError('设备上没有找到该应用，请刷新应用列表。');
    if (paths.some(v => !v.startsWith('/') || !v.endsWith('.apk'))) throw new DeviceError('设备返回了无效的安装包路径。');
    return paths;
  }
  async packageInfo(serial, pkg) {
    const output = await this.shell(serial, `dumpsys package ${quote(checkPackage(pkg))}`);
    return { versionName: /versionName=(.*)/.exec(output)?.[1]?.trim() || '', versionCode: /versionCode=(\d+)/.exec(output)?.[1] || '', installer: /installerPackageName=([^\s]+)/.exec(output)?.[1] || '', system: /(?:pkgFlags|flags)=\[[^\]\r\n]*\bSYSTEM\b/.test(output) };
  }
  async connect(address) {
    if (typeof address !== 'string' || !/^(?:[a-zA-Z0-9.-]+|\[[a-fA-F0-9:]+\]):\d{1,5}$/.test(address) || Number(address.split(':').at(-1)) > 65535 || Number(address.split(':').at(-1)) < 1) throw new DeviceError('请输入有效地址，例如 127.0.0.1:5555');
    const output = await this.run(['connect', address], { timeout: 12000 });
    if (!/connected to/.test(output)) throw new DeviceError('连接未成功，请检查模拟器是否开启 ADB。', output);
    return output;
  }
}
module.exports = { Adb, DeviceError, quote, checkPackage, parseDevices, parsePackages, friendlyError };
