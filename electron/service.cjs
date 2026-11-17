const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { Adb, DeviceError, quote, checkPackage } = require('./adb.cjs');
const { apkInfo, inspectPackage, chooseApks, writeXapk, hashFile } = require('./packages.cjs');
const { readLabels } = require('./labels.cjs');
const { Ios, isIos } = require('./ios.cjs');
const { inspectIpa, compareVersions } = require('./ipa.cjs');
const { selectVariant } = require('./apks.cjs');
const { ACTIONS, validateAction, operateApp } = require('./app-actions.cjs');
const { collectDiagnostics, writeDiagnostics } = require('./diagnostics.cjs');
const APP_VERSION = require('../package.json').version;
const themePalettes = require('../assets/themes.json');

const cleanName = value => String(value).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '').slice(0, 100) || 'app';
class Service {
  constructor({ resources, dataDir, downloads, progress = () => {} }) {
    this.dataDir = dataDir; this.tempRoot = path.join(dataDir, 'temp'); this.progress = progress;
    if (path.dirname(path.resolve(this.tempRoot)) !== path.resolve(dataDir)) throw new DeviceError('临时目录配置无效。');
    fs.rmSync(this.tempRoot, { recursive: true, force: true });
    fs.mkdirSync(this.tempRoot, { recursive: true });
    this.settingsFile = path.join(dataDir, 'settings.json');
    this.settings = { exportDir: path.join(downloads, 'MotuDroid'), adbPath: '', theme: 'light', checkForUpdates: true, skippedVersion: '' };
    try { Object.assign(this.settings, JSON.parse(fs.readFileSync(this.settingsFile, 'utf8'))); } catch {}
    if (!Object.hasOwn(themePalettes, this.settings.theme)) this.settings.theme = 'light';
    this.settings.checkForUpdates = this.settings.checkForUpdates !== false;
    if (typeof this.settings.skippedVersion !== 'string') this.settings.skippedVersion = '';
    this.adb = new Adb({ resources, customPath: this.settings.adbPath }); this.ios = new Ios({ resources }); this.preview = null; this.busy = false; this.reading = 0; this.detailsCache = new Map(); this.packageLabels = new Map();
    this.historyFile = path.join(dataDir, 'history.json');
    try { this.history = JSON.parse(fs.readFileSync(this.historyFile, 'utf8')).slice(0, 50); } catch { this.history = []; }
    this.libraryFile = path.join(dataDir, 'package-library.json');
    try { const rows = JSON.parse(fs.readFileSync(this.libraryFile, 'utf8')); this.library = Array.isArray(rows) ? rows.filter(v => v && typeof v.id === 'string' && typeof v.source === 'string' && path.isAbsolute(v.source)).slice(0, 200) : []; } catch { this.library = []; }
  }
  async saveSettings(patch) {
    if (this.busy && Object.keys(patch).some(key => !['theme', 'checkForUpdates'].includes(key))) throw new DeviceError('任务进行中，请在任务结束后修改设置。');
    if (patch.checkForUpdates !== undefined && typeof patch.checkForUpdates !== 'boolean') throw new DeviceError('更新检查设置无效。');
    if (patch.skippedVersion !== undefined && (typeof patch.skippedVersion !== 'string' || (patch.skippedVersion && !/^\d+\.\d+\.\d+$/.test(patch.skippedVersion)))) throw new DeviceError('跳过的更新版本无效。');
    if (patch.theme !== undefined && !Object.hasOwn(themePalettes, patch.theme)) throw new DeviceError('请选择明亮、黑暗或绿色主题。');
    if (patch.exportDir !== undefined) { if (!path.isAbsolute(patch.exportDir)) throw new DeviceError('导出目录必须是绝对路径。'); this.settings.exportDir = patch.exportDir; }
    if (patch.adbPath !== undefined) { if (patch.adbPath && (!path.isAbsolute(patch.adbPath) || !fs.statSync(patch.adbPath).isFile())) throw new DeviceError('请选择有效的 ADB 可执行文件。'); this.settings.adbPath = patch.adbPath; this.adb.customPath = patch.adbPath; }
    if (patch.theme !== undefined) this.settings.theme = patch.theme;
    if (patch.checkForUpdates !== undefined) this.settings.checkForUpdates = patch.checkForUpdates;
    if (patch.skippedVersion !== undefined) this.settings.skippedVersion = patch.skippedVersion;
    this.settingsWrite = (this.settingsWrite || Promise.resolve()).catch(() => {}).then(() => fsp.writeFile(this.settingsFile, JSON.stringify(this.settings, null, 2)));
    await this.settingsWrite; return this.getSettings();
  }
  getSettings() { return { ...this.settings, resolvedAdb: this.adb.executable(), platform: process.platform, iosToolAvailable: fs.existsSync(this.ios.executable()), iosStatus: this.ios.status }; }
  async devices() {
    const [android, ios] = await Promise.allSettled([this.adb.devices(), this.ios.devices()]);
    if (ios.status === 'rejected') this.ios.status = ios.reason.message;
    if (android.status === 'rejected' && (ios.status === 'rejected' || !ios.value.length)) throw android.reason;
    return [...(android.status === 'fulfilled' ? android.value.map(device => ({ ...device, platform: 'android', canExport: true })) : []), ...(ios.status === 'fulfilled' ? ios.value : [])];
  }
  async deviceInfo(serial) { return isIos(serial) ? this.ios.info(serial) : this.adb.info(serial); }
  async cleanupInfo() {
    let tempBytes = 0;
    const measure = async directory => {
      const stat = await fsp.lstat(directory).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      if (!stat || stat.isSymbolicLink()) return;
      if (stat.isDirectory()) for (const name of await fsp.readdir(directory)) await measure(path.join(directory, name));
      else tempBytes += stat.size;
    };
    await measure(this.tempRoot);
    return { tempBytes, historyCount: this.history.length };
  }
  async clearData(options) {
    if (!options || typeof options.cache !== 'boolean' || typeof options.history !== 'boolean' || (!options.cache && !options.history)) throw new DeviceError('请选择需要清理的数据。');
    if (this.busy || this.reading) throw new DeviceError('正在读取或操作设备，请完成后再清理。');
    this.busy = true;
    try {
      if (options.cache) {
        if (path.dirname(path.resolve(this.tempRoot)) !== path.resolve(this.dataDir) || (await fsp.lstat(this.tempRoot)).isSymbolicLink()) throw new DeviceError('临时目录不安全，已停止清理。');
        await fsp.rm(this.tempRoot, { recursive: true, force: true });
        await fsp.mkdir(this.tempRoot, { recursive: true });
        this.preview = null; this.detailsCache.clear(); this.packageLabels.clear();
      }
      if (options.history) { this.history = []; await this.saveHistory(); }
      return { message: '所选数据已清理。', previewCleared: options.cache, ...await this.cleanupInfo() };
    } finally { this.busy = false; }
  }
  async task(kind, label, serial, action) {
    if (this.busy) throw new DeviceError('已有任务进行中，请等待完成。');
    this.busy = true; const id = cryptoToken(), start = Date.now();
    const report = (message, percent = null) => this.progress({ id, kind, label, serial, message, percent, state: 'running', startedAt: start });
    report('准备中');
    try {
      const result = await action(report);
      const item = { id, kind, label, serial, time: new Date().toISOString(), duration: Date.now() - start, state: result.warning ? 'warning' : 'success', ...result };
      this.history.unshift(item); this.history = this.history.slice(0, 50); await this.saveHistory();
      this.progress({ ...item, message: result.message || '已完成', percent: 100 }); return item;
    } catch (error) {
      const item = { id, kind, label, serial, time: new Date().toISOString(), duration: Date.now() - start, state: 'error', message: error.message, detail: error.detail || '' };
      this.history.unshift(item); this.history = this.history.slice(0, 50); await this.saveHistory();
      error.task = { ...item, percent: null };
      this.progress(error.task); throw error;
    } finally { this.busy = false; }
  }
  async saveHistory() { await fsp.writeFile(this.historyFile, JSON.stringify(this.history, null, 2)); }
  async appAction(options) {
    validateAction(options);
    if (this.reading) throw new DeviceError('正在读取应用信息，请稍后操作。');
    return this.task('app-action', `${ACTIONS[options.action]} · ${options.packageName}`, options.serial, report => operateApp(this, options, report));
  }
  async exportDiagnostics({ file, serial = '', runtime = {} }) {
    if (this.reading) throw new DeviceError('正在读取安装包或应用信息，请稍后导出诊断包。');
    return this.task('diagnostics', '诊断包', '', async report => {
      report('收集工具与连接状态', 15);
      const data = await collectDiagnostics(this, { serial, version: APP_VERSION, runtime });
      report('遮盖敏感信息并生成诊断包', 80);
      const size = await writeDiagnostics(file, data);
      return { message: '诊断包已保存，分享前可先检查内容', file, size };
    });
  }
  async packages(serial, includeSystem = false) {
    if (isIos(serial)) return this.ios.packages(serial, includeSystem);
    const apps = await this.adb.packages(serial, includeSystem);
    let labels = {};
    try { labels = await readLabels(this.adb, serial, apps.map(v => v.packageName)); } catch { /* Restricted devices can still export by package name. */ }
    for (const app of apps) {
      app.label = labels[app.packageName] || '';
      if (app.label) this.packageLabels.set(`${serial}:${app.packageName}`, app.label);
    }
    return apps.sort((a, b) => (a.label || a.packageName).localeCompare(b.label || b.packageName, 'zh-CN'));
  }
  async details(serial, pkg) {
    if (this.busy) throw new DeviceError('任务进行中，请稍后读取详情。');
    this.reading++;
    try { return await this.readDetails(serial, pkg); } finally { this.reading--; }
  }
  async readDetails(serial, pkg) {
    if (isIos(serial)) return this.ios.details(serial, pkg);
    checkPackage(pkg); await this.adb.assertReady(serial);
    const [paths, meta] = await Promise.all([this.adb.paths(serial, pkg), this.adb.packageInfo(serial, pkg)]);
    const key = `${serial}:${pkg}:${meta.versionCode}:${paths.join('|')}`;
    if (this.detailsCache.has(key)) { const cached = this.detailsCache.get(key); return { ...cached, label: this.packageLabels.get(`${serial}:${pkg}`) || cached.label }; }
    // No background APK downloads: details are loaded only for the selected app.
    const dir = await fsp.mkdtemp(path.join(this.tempRoot, 'detail-'));
    try {
      const local = path.join(dir, 'base.apk');
      await this.adb.run(['pull', paths.find(v => path.basename(v) === 'base.apk') || paths[0], local], { serial, timeout: 300000 });
      let info;
      try { info = await apkInfo(local, true); } catch { info = { label: '', icon: '' }; }
      const result = { ...info, ...meta, label: this.packageLabels.get(`${serial}:${pkg}`) || info.label, packageName: pkg, splitCount: paths.length, paths, googlePlay: meta.installer === 'com.android.vending', suggestedType: paths.length > 1 || meta.installer === 'com.android.vending' ? 'XAPK' : 'APK' };
      this.detailsCache.set(key, result); return result;
    } finally { await fsp.rm(dir, { recursive: true, force: true }); }
  }
  async exportApp({ serial, packageName, format = 'auto', includeObb = true }) {
    if (isIos(serial)) throw new DeviceError('iOS 不支持直接导出可安装的 IPA。请使用开发者提供的原始 IPA。');
    checkPackage(packageName);
    if (!['auto', 'xapk'].includes(format)) throw new DeviceError('导出格式无效。');
    return this.task('export', packageName, serial, async report => {
      await this.adb.assertReady(serial);
      const [paths, meta] = await Promise.all([this.adb.paths(serial, packageName), this.adb.packageInfo(serial, packageName)]);
      const dir = await fsp.mkdtemp(path.join(this.tempRoot, 'export-')); let pending;
      try {
        const files = [], hashes = {}; let info;
        const usedNames = new Set();
        for (let i = 0; i < paths.length; i++) {
          let relative = path.basename(paths[i]);
          if (usedNames.has(relative)) throw new DeviceError('设备上的 APK 文件名重复，无法安全导出。'); usedNames.add(relative);
          report(`正在读取安装包 ${i + 1}/${paths.length} · ${relative}`, Math.round(i / (paths.length + 3) * 75));
          const local = path.join(dir, relative);
          await this.adb.run(['pull', paths[i], local], { serial, timeout: 600000 });
          const parsed = await apkInfo(local, !info);
          if (!parsed.split) { info = parsed; if (relative !== 'base.apk') { await fsp.rename(local, path.join(dir, 'base.apk')); relative = 'base.apk'; } }
          const item = { file: path.join(dir, relative), relative }; files.push(item); hashes[relative] = await hashFile(item.file);
        }
        if (!info) throw new DeviceError('未能识别主 APK。');
        let nativeLabel = this.packageLabels.get(`${serial}:${packageName}`);
        if (!nativeLabel) { try { nativeLabel = (await readLabels(this.adb, serial, [packageName]))[packageName]; } catch {} }
        if (nativeLabel) info.label = nativeLabel;
        const expansions = []; let obbWarning = '';
        if (includeObb) {
          report('检查 OBB 资源目录', 76);
          const remoteDir = `/sdcard/Android/obb/${packageName}`;
          try {
            const output = await this.adb.shell(serial, `ls -1 ${quote(remoteDir)}`);
            for (const name of output.split(/\r?\n/).filter(v => v.endsWith('.obb'))) {
              if (name.includes('/') || name.includes('\\') || /[\x00-\x1f]/.test(name)) throw new DeviceError('OBB 文件名无效。');
              const relative = `Android/obb/${packageName}/${name}`, local = path.join(dir, relative);
              await fsp.mkdir(path.dirname(local), { recursive: true }); report(`正在读取资源 · ${name}`, 80);
              await this.adb.run(['pull', `${remoteDir}/${name}`, local], { serial, timeout: 1200000 });
              files.push({ file: local, relative }); hashes[relative] = await hashFile(local);
              expansions.push({ file: relative, install_location: 'EXTERNAL_STORAGE', install_path: relative, file_size: (await fsp.stat(local)).size });
            }
          } catch (error) {
            if (!/No such file or directory|does not exist/.test(error.detail || '')) obbWarning = '安装包已导出，但 OBB 资源未完整读取：' + error.message;
          }
        }
        const type = format === 'xapk' || paths.length > 1 || meta.installer === 'com.android.vending' || expansions.length ? 'XAPK' : 'APK';
        await fsp.mkdir(this.settings.exportDir, { recursive: true });
        const stem = `${cleanName(info.label || packageName)}-${cleanName(meta.versionName || info.versionName || 'unknown')}-${packageName}`;
        let destination = path.join(this.settings.exportDir, `${stem}.${type.toLowerCase()}`);
        let index = 1; while (fs.existsSync(destination)) destination = path.join(this.settings.exportDir, `${stem} (${index++}).${type.toLowerCase()}`);
        pending = destination + '.' + Date.now() + '.partial';
        report(type === 'XAPK' ? '正在生成 XAPK 并校验文件' : '正在生成 APK', 90);
        if (type === 'APK') await fsp.copyFile(files[0].file, pending, fs.constants.COPYFILE_EXCL);
        else {
          const total = (await Promise.all(files.map(v => fsp.stat(v.file)))).reduce((n, s) => n + s.size, 0);
          const manifest = { xapk_version: 2, package_name: packageName, name: info.label || packageName, version_code: meta.versionCode || info.versionCode, version_name: meta.versionName || info.versionName, min_sdk_version: String(info.minSdk), total_size: total, split_apks: files.filter(v => v.relative.endsWith('.apk')).map(v => ({ file: v.relative, id: v.relative === 'base.apk' ? 'base' : v.relative.slice(0, -4) })), expansions, motudroid: { version: APP_VERSION, exported_at: new Date().toISOString(), installer: meta.installer, obb_requested: includeObb, obb_complete: includeObb && !obbWarning, note: '仅包含已安装 APK 和可读取 OBB，不包含私有应用数据或未下载的动态资源。', sha256: hashes } };
          await writeXapk(pending, files, manifest);
        }
        // Never overwrite a previous export, even when another process creates the target.
        await fsp.copyFile(pending, destination, fs.constants.COPYFILE_EXCL); await fsp.unlink(pending); pending = null;
        return { message: `已导出 ${type} · ${paths.length} 个 APK${expansions.length ? `、${expansions.length} 个 OBB` : ''}`, warning: obbWarning, file: destination, packageName, versionName: meta.versionName || info.versionName, size: (await fsp.stat(destination)).size };
      } finally { if (pending) await fsp.rm(pending, { force: true }); await fsp.rm(dir, { recursive: true, force: true }); }
    });
  }
  async inspect(file) {
    if (this.busy) throw new DeviceError('任务进行中，请稍后选择安装包。');
    if (this.reading) throw new DeviceError('正在读取应用信息，请稍后选择安装包。');
    this.reading++;
    try {
    if (this.preview?.tempDir) await fsp.rm(this.preview.tempDir, { recursive: true, force: true });
    this.preview = null;
    const parsed = path.extname(file).toLowerCase() === '.ipa' ? await inspectIpa(file) : { ...await inspectPackage(file, this.tempRoot), platform: 'android' };
    this.preview = { ...parsed, token: cryptoToken(), sourceStat: await fsp.stat(file) };
    const { apks, obbs, manifest, variants, tempDir, sourceStat, ...publicInfo } = this.preview;
    return publicInfo;
    } finally { this.reading--; }
  }
  async libraryList() {
    return Promise.all(this.library.map(async item => ({ ...item, missing: !(await fsp.stat(item.source).then(s => s.isFile()).catch(() => false)) })));
  }
  async saveLibrary(rows) {
    const temporary = this.libraryFile + '.' + cryptoToken() + '.tmp';
    try { await fsp.writeFile(temporary, JSON.stringify(rows, null, 2)); await fsp.rename(temporary, this.libraryFile); this.library = rows; }
    finally { await fsp.rm(temporary, { force: true }).catch(() => {}); }
  }
  async addLibraryPackage(file) {
    if (typeof file !== 'string' || !path.isAbsolute(file)) throw new DeviceError('请选择有效的本地安装包。');
    const source = path.resolve(file);
    const preview = await this.inspect(source);
    const same = item => process.platform === 'win32' ? item.source.toLowerCase() === source.toLowerCase() : item.source === source;
    const old = this.library.find(same);
    const entry = { id: old?.id || cryptoToken(), source, label: preview.label || '', packageName: preview.packageName, versionName: preview.versionName || '', type: preview.type, size: preview.size };
    const rows = old ? this.library.map(item => same(item) ? entry : item) : [...this.library, entry];
    if (rows.length > 200) throw new DeviceError('安装包列表已达到 200 个，请先移除不需要的项目。');
    await this.saveLibrary(rows);
    return { preview, items: await this.libraryList(), selectedId: entry.id };
  }
  async selectLibraryPackage(id) {
    const item = this.library.find(value => value.id === id);
    if (!item) throw new DeviceError('安装包不在列表中，请重新添加。');
    try { await fsp.access(item.source, fs.constants.R_OK); } catch { throw new DeviceError('安装包已移动、删除或无法读取，请重新添加。', item.source); }
    return this.addLibraryPackage(item.source);
  }
  async removeLibraryPackage(id) {
    if (this.busy || this.reading) throw new DeviceError('任务进行中，请稍后移除。');
    const item = this.library.find(value => value.id === id);
    if (!item) throw new DeviceError('安装包不在列表中。');
    await this.saveLibrary(this.library.filter(value => value.id !== id));
    if (this.preview?.source === item.source) {
      if (this.preview.tempDir) await fsp.rm(this.preview.tempDir, { recursive: true, force: true });
      this.preview = null;
    }
    return this.libraryList();
  }
  async install({ serial, token }) {
    const pack = this.preview;
    if (!pack || token !== pack.token) throw new DeviceError('请先选择并解析安装包。');
    if ((pack.platform === 'ios') !== isIos(serial)) throw new DeviceError(pack.platform === 'ios' ? 'IPA 只能安装到 iPhone / iPad，请切换目标设备。' : 'APK / XAPK 只能安装到安卓设备，请切换目标设备。');
    return this.task('install', pack.label || pack.packageName, serial, async report => {
      const stat = await fsp.stat(pack.source);
      if (stat.size !== pack.sourceStat.size || stat.mtimeMs !== pack.sourceStat.mtimeMs) throw new DeviceError('安装包已发生变化，请重新选择文件。');
      if (isIos(serial)) return this.installIpa(serial, pack, report);
      const device = await this.adb.info(serial);
      const variantApks = selectVariant(pack, device);
      const { selected } = chooseApks(variantApks, device);
      const skipped = pack.apks.length - selected.length;
      report('检查设备已有版本', 10);
      const existing = await this.adb.packageInfo(serial, pack.packageName);
      if (existing.versionCode && pack.versionCode && BigInt(existing.versionCode) > BigInt(pack.versionCode)) throw new DeviceError(`设备已有更高版本 ${existing.versionName}，已停止降级安装。`);
      report(`正在安装 ${selected.length} 个 APK${skipped ? `，跳过 ${skipped} 个未匹配文件` : ''}。请留意设备上的安装确认。`, 25);
      const output = await this.adb.run(selected.length > 1 ? ['install-multiple', '-r', ...selected.map(v => v.file)] : ['install', '-r', selected[0].file], { serial, timeout: 600000 });
      if (!/Success/.test(output)) throw new DeviceError('设备未返回明确的安装成功结果。', output);
      report('核对已安装版本与拆分包', 80);
      const [verified, paths] = await Promise.all([this.adb.packageInfo(serial, pack.packageName), this.adb.paths(serial, pack.packageName)]);
      if (verified.versionCode !== pack.versionCode) throw new DeviceError('设备返回成功，但回读版本不一致，请检查设备状态。', `预期 ${pack.versionCode}，实际 ${verified.versionCode}`);
      if (paths.length !== selected.length) throw new DeviceError('应用已安装，但拆分包数量与本次安装不一致，请重新核对。', `预期 ${selected.length}，实际 ${paths.length}`);
      let warning = '';
      for (const obb of pack.obbs) {
        try {
          report(`APK 已安装，正在写入资源 · ${path.basename(obb.target)}`, 88);
          await this.adb.shell(serial, `mkdir -p ${quote(path.posix.dirname(obb.target))}`);
          await this.adb.run(['push', obb.file, obb.target], { serial, timeout: 1200000 });
          const size = await this.adb.shell(serial, `stat -c %s ${quote(obb.target)}`);
          if (Number(size) !== obb.size) throw new DeviceError('资源文件大小校验失败。');
        } catch (error) { warning += `APK 已安装，但资源 ${path.basename(obb.target)} 写入失败：${error.message}\n`; }
      }
      const metadata = pack.manifest.motudroid || pack.manifest.droiddock || {};
      if (metadata.obb_requested && metadata.obb_complete === false) warning += '此 XAPK 在导出时未完整读取 OBB，游戏可能需要补充资源。';
      this.detailsCache.clear();
      return { message: `已安装 ${pack.label || pack.packageName} ${verified.versionName}，已核对 ${paths.length} 个 APK`, warning: warning.trim(), packageName: pack.packageName, versionName: verified.versionName, apkCount: paths.length };
    });
  }
  async installIpa(serial, pack, report) {
    const device = await this.ios.info(serial);
    if (pack.minOS && device.os && compareVersions(device.os, pack.minOS) < 0) throw new DeviceError(`此 IPA 需要 iOS ${pack.minOS}，当前设备为 ${device.os}。`);
    if (pack.deviceFamily?.length && device.productType && !pack.deviceFamily.includes(device.productType.startsWith('iPad') ? 2 : 1)) throw new DeviceError('此 IPA 不支持所选设备类型。');
    if (!pack.hasSignature) throw new DeviceError('此 IPA 未包含签名资源，请先使用有效签名的 IPA。');
    report('正在安装 IPA，请保持设备连接并留意屏幕提示', 20);
    await this.ios.install(serial, pack.source);
    report('核对设备上的应用与版本', 85);
    const verified = (await this.ios.packages(serial, true)).find(app => app.packageName === pack.packageName);
    if (!verified || verified.versionCode !== pack.versionCode || (pack.versionName && verified.versionName !== pack.versionName)) throw new DeviceError('安装服务已结束，但应用或版本回读不一致，请检查设备。');
    return { message: `已安装 ${pack.label || pack.packageName} ${verified.versionName || verified.versionCode}，版本回读一致`, platform: 'ios', packageName: pack.packageName, versionName: verified.versionName };
  }
}
const cryptoToken = () => require('node:crypto').randomUUID();
module.exports = { Service, cleanName };
