const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const REPOSITORY = 'Atomyi1412/MotuDroid-releases';
const MANIFEST_URL = `https://github.com/${REPOSITORY}/releases/latest/download/latest.json`;
const MAX_DOWNLOAD = 2 * 1024 ** 3;
function version(value) {
  if (typeof value !== 'string' || !/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) throw new Error('更新版本号格式无效。');
  const parts = value.replace(/^v/, '').split('.').map(Number);
  if (parts.some(part => !Number.isSafeInteger(part))) throw new Error('更新版本号超出支持范围。');
  return parts;
}
function compare(a, b) { const left = version(a), right = version(b); for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1; return 0; }
function platformKey(platform, arch) {
  const key = `${platform}-${arch}`;
  if (!['win32-x64', 'darwin-arm64', 'darwin-x64'].includes(key)) throw new Error('当前系统架构尚不支持自动更新。');
  return key;
}
function trustedUrl(value, type = 'asset', releaseVersion) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.port || url.username || url.password || url.search || url.hash) throw new Error('更新地址不在受信任的发行源中。');
  const prefix = `/${REPOSITORY}/releases/`;
  if (!url.pathname.startsWith(prefix)) throw new Error('更新地址不属于 MotuDroid 发行仓库。');
  const expected = type === 'manifest' ? `${prefix}latest/download/latest.json` : type === 'notes' ? `${prefix}tag/v${releaseVersion}` : `${prefix}download/v${releaseVersion}/`;
  if (type === 'asset' ? !url.pathname.startsWith(expected) : url.pathname !== expected) throw new Error('更新地址与版本不一致。');
  return url;
}
function redirectAllowed(url) {
  return url.protocol === 'https:' && !url.username && !url.password && !url.port && (url.hostname === 'github.com' || url.hostname === 'release-assets.githubusercontent.com' || url.hostname === 'objects.githubusercontent.com');
}
async function request(url, { signal, headers = {}, fetchImpl = fetch } = {}) {
  let current = new URL(url);
  for (let i = 0; i < 6; i++) {
    if (!redirectAllowed(current)) throw new Error('更新下载跳转到了不受信任的地址。');
    const response = await fetchImpl(current, { redirect: 'manual', signal, headers: { 'User-Agent': 'MotuDroid-Updater', ...headers } });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location'); await response.body?.cancel();
    if (!location) throw new Error('更新下载的跳转地址缺失。');
    current = new URL(location, current);
  }
  throw new Error('更新下载跳转次数过多。');
}
function validateManifest(data, platform, arch) {
  if (!data || data.schema !== 1 || typeof data.mandatory !== 'boolean') throw new Error('更新清单格式不受支持。');
  version(data.version); if (data.version.startsWith('v')) throw new Error('更新清单版本不应包含前缀。');
  trustedUrl(data.releaseNotesUrl, 'notes', data.version);
  if (typeof data.publishedAtUtc !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(data.publishedAtUtc) || !Number.isFinite(Date.parse(data.publishedAtUtc))) throw new Error('更新发布时间无效。');
  if (!Array.isArray(data.releaseNotes) || data.releaseNotes.length > 24 || data.releaseNotes.some(line => typeof line !== 'string' || line.length > 1000)) throw new Error('更新说明格式无效。');
  const key = platformKey(platform, arch), asset = data.assets?.[key];
  const expected = platform === 'win32' ? `MotuDroid-${data.version}-Windows-x64-Setup.exe` : `MotuDroid-${data.version}-macOS-${arch}.dmg`;
  if (!asset || asset.target !== key || asset.fileName !== expected || !/^[a-f0-9]{64}$/i.test(asset.sha256 || '') || !Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > MAX_DOWNLOAD) throw new Error('更新清单缺少有效的平台安装包。');
  const url = trustedUrl(asset.url, 'asset', data.version);
  if (url.pathname !== `/${REPOSITORY}/releases/download/v${data.version}/${expected}`) throw new Error('更新安装包地址与文件名不一致。');
  return { ...data, asset: { ...asset, sha256: asset.sha256.toLowerCase() } };
}
async function hashFile(file) { const hash = crypto.createHash('sha256'); for await (const data of fs.createReadStream(file)) hash.update(data); return hash.digest('hex'); }
function installArguments(directory) {
  if (!path.win32.isAbsolute(directory) || /["\r\n\x00]/.test(directory)) throw new Error('当前安装目录不适合自动更新，请手动安装新版。');
  return [`/D=${directory}`];
}
function launchInstaller(file, directory) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, installArguments(directory), { detached: true, stdio: 'ignore', shell: false, windowsVerbatimArguments: true });
    child.once('error', reject); child.once('spawn', () => { child.unref(); resolve(); });
  });
}
class Updater {
  constructor({ currentVersion, platform = process.platform, arch = process.arch, directory, settings, saveSettings, isBusy = () => false, emit = () => {}, fetchImpl = fetch, openPath, launch = launchInstaller, installDirectory, packaged = true, idleTimeout = 15000, retryDelay = 1000 }) {
    Object.assign(this, { currentVersion, platform, arch, directory, settings, saveSettings, isBusy, emit, fetchImpl, openPath, launch, installDirectory, packaged, idleTimeout, retryDelay });
    this.state = { phase: 'idle', message: '', downloaded: 0, total: null, percent: null }; this.active = false; this.available = null; this.controller = null;
  }
  snapshot() { return { ...this.state, currentVersion: this.currentVersion }; }
  report(phase, patch = {}) { this.state = { ...this.state, phase, ...patch }; this.emit(this.snapshot()); return this.snapshot(); }
  assertIdle() { if (this.isBusy()) throw new Error('设备或文件任务正在进行，请完成后再更新。'); }
  async removeVerified() { if (this.verifiedFile) { await fsp.rm(this.verifiedFile, { force: true }); this.verifiedFile = null; } }
  async check(manual = false) {
    if (this.active || ['ready', 'handoff'].includes(this.state.phase)) return this.snapshot();
    if (!manual && !this.settings().checkForUpdates) return this.snapshot();
    this.assertIdle(); this.available = null; this.active = true; this.controller = new AbortController();
    const id = crypto.randomUUID(); this.report('checking', { id, message: '正在检查更新…', manual, release: undefined, downloaded: 0, total: null, percent: null });
    try {
      const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(20000)]);
      const response = await request(MANIFEST_URL, { signal, fetchImpl: this.fetchImpl });
      if (!response.ok) throw new Error(`检查更新失败（HTTP ${response.status}），请稍后重试。`);
      const reader = response.body.getReader(); const chunks = []; let size = 0;
      try { while (true) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > 128 * 1024) throw new Error('更新清单超过大小限制。'); chunks.push(Buffer.from(value)); } } finally { await reader.cancel().catch(() => {}); }
      signal.throwIfAborted();
      const release = validateManifest(JSON.parse(Buffer.concat(chunks).toString('utf8')), this.platform, this.arch);
      if (compare(release.version, this.currentVersion) <= 0) return this.report('current', { message: '当前已是最新版本。' });
      if (!manual && !release.mandatory && release.version === this.settings().skippedVersion) return this.report('idle', { message: '' });
      // Recheck after network I/O; never open a prompt over an active device task.
      this.assertIdle(); this.available = release;
      return this.report('available', { message: `发现新版本 v${release.version}`, release });
    } catch (error) {
      return this.report(this.controller.signal.aborted ? 'cancelled' : 'failed', { message: this.controller.signal.aborted ? '已取消检查更新。' : error.message });
    } finally { this.active = false; this.controller = null; }
  }
  async dismiss(action) {
    if (this.active || !['available', 'current', 'failed', 'cancelled', 'ready', 'handoff'].includes(this.state.phase)) return this.snapshot();
    if (action === 'skip' && this.available) { if (this.available.mandatory) throw new Error('此更新不能跳过。'); await this.saveSettings({ skippedVersion: this.available.version }); }
    if (this.state.phase !== 'handoff') await this.removeVerified();
    this.available = null; return this.report('idle', { message: '', release: undefined });
  }
  cancel() { this.controller?.abort(); return this.snapshot(); }
  async download() {
    if (this.active || ['ready', 'handoff'].includes(this.state.phase)) return this.snapshot();
    this.assertIdle();
    const release = this.available;
    if (!release) throw new Error('请先检查并选择可用的新版本。');
    this.active = true; this.controller = new AbortController(); const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(30 * 60 * 1000)]);
    let temporary, fileHandle;
    try {
      await this.removeVerified();
      await fsp.mkdir(this.directory, { recursive: true });
      temporary = path.join(this.directory, `${release.asset.fileName}.${crypto.randomUUID()}.download`);
      fileHandle = await fsp.open(temporary, 'wx');
      let received = 0, total = release.asset.size, retries = 0, restarts = 0, lastProgress = 0;
      this.report('downloading', { message: '正在下载更新…', downloaded: 0, total, percent: 0 });
      while (received < total) {
        signal.throwIfAborted();
        const attempt = new AbortController();
        const attemptSignal = AbortSignal.any([signal, attempt.signal]);
        let timer;
        const arm = () => { clearTimeout(timer); timer = setTimeout(() => attempt.abort(new Error('下载长时间未收到数据。')), this.idleTimeout); };
        let reader;
        try {
          arm();
          const response = await request(release.asset.url, { signal: attemptSignal, fetchImpl: this.fetchImpl, headers: received ? { Range: `bytes=${received}-` } : {} });
          if (!response.ok) throw Object.assign(new Error(`下载失败（HTTP ${response.status}）。`), { fatal: true });
          const range = response.headers.get('content-range');
          if (response.status === 206) {
            const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range || '');
            if (!match || Number(match[1]) !== received || Number(match[3]) !== total || Number(match[2]) < received || Number(match[2]) >= total) throw Object.assign(new Error('服务器返回的断点范围不正确。'), { fatal: true });
          } else if (response.status !== 200) throw Object.assign(new Error('服务器返回了不支持的下载响应。'), { fatal: true });
          else if (received) { if (++restarts > 3) throw Object.assign(new Error('服务器多次拒绝断点续传，请稍后重试。'), { fatal: true }); await fileHandle.truncate(0); received = 0; }
          const length = response.headers.get('content-length');
          if (length !== null && Number(length) !== total - received) throw Object.assign(new Error('下载长度与更新清单不一致。'), { fatal: true });
          reader = response.body.getReader();
          while (true) {
            arm(); const { value, done } = await reader.read(); attemptSignal.throwIfAborted();
            if (done) break;
            if (received + value.length > total) throw Object.assign(new Error('下载内容超过清单声明的大小。'), { fatal: true });
            // Explicit offsets also make a restart safe on servers ignoring Range.
            let written = 0;
            while (written < value.length) { const result = await fileHandle.write(value, written, value.length - written, received + written); if (!result.bytesWritten) throw Object.assign(new Error('无法写入更新文件。'), { fatal: true }); written += result.bytesWritten; }
            received += value.length; retries = 0;
            if (Date.now() - lastProgress > 250 || received === total) { this.report('downloading', { downloaded: received, total, percent: Math.min(99, Math.floor(received / total * 100)) }); lastProgress = Date.now(); }
          }
          if (received !== total) throw new Error('下载提前结束，正在重试。');
        } catch (error) {
          if (signal.aborted || error.fatal || ['ENOSPC', 'EACCES', 'EPERM', 'EIO', 'EROFS', 'EDQUOT'].includes(error.code) || ++retries > 5) throw error;
          this.report('downloading', { message: `连接中断，正在重试 ${retries}/5…`, downloaded: received });
          await require('node:timers/promises').setTimeout(this.retryDelay, undefined, { signal });
        } finally { clearTimeout(timer); await reader?.cancel().catch(() => {}); }
      }
      await fileHandle.sync(); await fileHandle.close(); fileHandle = null; signal.throwIfAborted();
      this.report('verifying', { message: '下载完成，正在校验文件…', percent: 99 });
      if (await hashFile(temporary) !== release.asset.sha256) throw new Error('更新文件校验失败，请重新下载。');
      signal.throwIfAborted(); this.assertIdle();
      const verified = temporary.replace(/\.download$/, '.verified' + path.extname(release.asset.fileName));
      await fsp.rename(temporary, verified); temporary = null; this.verifiedFile = verified;
      return this.report('ready', { message: '文件校验通过，可以开始安装。', percent: 100 });
    } catch (error) { return this.report(this.controller.signal.aborted ? 'cancelled' : 'failed', { message: this.controller.signal.aborted ? '已取消下载更新。' : signal.aborted ? '更新下载超时，请稍后重试。' : error.message }); }
    finally { await fileHandle?.close().catch(() => {}); if (temporary) await fsp.rm(temporary, { force: true }).catch(() => {}); this.active = false; this.controller = null; }
  }
  async install() {
    if (this.active || this.state.phase !== 'ready' || !this.verifiedFile || !this.available) throw new Error('请先下载并校验更新。');
    this.assertIdle(); if (!this.packaged) throw new Error('开发模式不启动安装程序，请使用发行版验证。');
    this.active = true;
    try {
      const stat = await fsp.lstat(this.verifiedFile);
      if (stat.isSymbolicLink() || stat.size !== this.available.asset.size || await hashFile(this.verifiedFile) !== this.available.asset.sha256) throw new Error('更新文件发生变化，请重新下载。');
      this.assertIdle();
      if (this.platform === 'win32') await this.launch(this.verifiedFile, this.installDirectory);
      else { const error = await this.openPath(this.verifiedFile); if (error) throw new Error(error); }
      return this.report('handoff', { message: this.platform === 'win32' ? '已启动更新安装程序，即将关闭 MotuDroid。' : '已打开安装镜像。请退出旧版，将 MotuDroid 拖到“应用程序”完成更新。' });
    } catch (error) { await this.removeVerified().catch(() => {}); return this.report('failed', { message: error.message }); }
    finally { this.active = false; }
  }
  async openNotes() { if (!this.available) throw new Error('没有可查看的更新说明。'); trustedUrl(this.available.releaseNotesUrl, 'notes', this.available.version); return this.available.releaseNotesUrl; }
}
module.exports = { Updater, REPOSITORY, MANIFEST_URL, version, compare, platformKey, trustedUrl, validateManifest, request, installArguments, hashFile };
