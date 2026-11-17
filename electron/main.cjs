const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { Service } = require('./service.cjs');
const { migrateLegacyData } = require('./migration.cjs');
const { Updater } = require('./updater.cjs');
const themePalettes = require('../assets/themes.json');
let window, service, updater;
app.setName('MotuDroid');
const dataDir = path.join(app.getPath('appData'), 'MotuDroid');
fs.mkdirSync(dataDir, { recursive: true });
app.setPath('userData', dataDir);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); } });
  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('com.motudroid.desktop');
    migrateLegacyData(app.getPath('appData'), app.getPath('userData'));
    service = new Service({ resources: app.isPackaged ? process.resourcesPath : path.join(__dirname, '..'), dataDir: app.getPath('userData'), downloads: app.getPath('downloads'), progress: value => { if (window && !window.isDestroyed()) window.webContents.send('task-progress', value); } });
    updater = new Updater({ currentVersion: require('../package.json').version, directory: path.join(app.getPath('downloads'), 'MotuDroid-updates'), settings: () => service.settings, saveSettings: patch => service.saveSettings(patch), isBusy: () => service.busy || service.reading > 0, installDirectory: path.dirname(app.getPath('exe')), packaged: app.isPackaged, openPath: file => shell.openPath(file), emit: value => { if (window && !window.isDestroyed()) window.webContents.send('update-state', value); } });
    register(); createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}
function createWindow() {
  const palette = themePalettes[service.settings.theme] || themePalettes.light;
  const chrome = process.platform === 'win32'
    ? { titleBarStyle: 'hidden', titleBarOverlay: { color: palette.chrome, symbolColor: palette.secondary, height: 48 } }
    : { titleBarStyle: 'hiddenInset' };
  window = new BrowserWindow({
    width: 1360, height: 860, minWidth: 1060, minHeight: 680,
    backgroundColor: palette.canvas, title: 'MotuDroid · 安装包工作台',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'), autoHideMenuBar: true,
    ...chrome,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, devTools: !app.isPackaged }
  });
  if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'MotuDroid', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit' }] }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  else Menu.setApplicationMenu(null);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  if (process.env.MOTUDROID_DEV_URL && !app.isPackaged) window.loadURL(process.env.MOTUDROID_DEV_URL);
  else window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  window.on('close', event => {
    if (service.busy || ['downloading', 'verifying'].includes(updater.state.phase)) {
      event.preventDefault();
      dialog.showMessageBox(window, { type: 'info', message: '任务正在进行', detail: service.busy ? '请等待设备操作结束后再退出，以免安装或导出被中断。' : '请先在更新窗口取消下载，或等待更新完成后再退出。', buttons: ['继续等待'] });
    }
  });
  window.on('closed', () => { window = null; });
}
function handle(name, fn) {
  ipcMain.handle(name, async (event, args) => {
    if (!window || event.sender !== window.webContents) return { ok: false, error: { message: '无效的窗口请求。' } };
    try { return { ok: true, data: await fn(args) }; } catch (error) { return { ok: false, error: { message: error.message, detail: error.detail || '', task: error.task } }; }
  });
}
function register() {
  const guard = action => args => { if (['downloading', 'verifying', 'ready', 'handoff'].includes(updater.state.phase)) throw new Error('正在准备软件更新，请先完成或取消更新。'); return action(args); };
  handle('devices', () => service.devices());
  handle('device-info', ({ serial }) => service.deviceInfo(serial));
  handle('packages', ({ serial, includeSystem }) => service.packages(serial, includeSystem));
  handle('details', guard(({ serial, packageName }) => service.details(serial, packageName)));
  handle('connect', guard(({ address }) => service.adb.connect(address)));
  handle('settings', () => service.getSettings());
  handle('save-settings', async patch => {
    const settings = await service.saveSettings(patch);
    const palette = themePalettes[settings.theme] || themePalettes.light;
    if (window && !window.isDestroyed()) {
      window.setBackgroundColor(palette.canvas);
      if (process.platform === 'win32') window.setTitleBarOverlay({ color: palette.chrome, symbolColor: palette.secondary, height: 48 });
    }
    return settings;
  });
  handle('history', () => service.history);
  handle('cleanup-info', () => service.cleanupInfo());
  handle('clear-data', guard(options => service.clearData(options)));
  handle('export', guard(args => service.exportApp(args)));
  handle('inspect', guard(({ file }) => service.inspect(file)));
  handle('library-list', () => service.libraryList());
  handle('library-add', guard(({ file }) => service.addLibraryPackage(file)));
  handle('library-select', guard(({ id }) => service.selectLibraryPackage(id)));
  handle('library-remove', guard(({ id }) => service.removeLibraryPackage(id)));
  handle('install', guard(args => service.install(args)));
  handle('app-action', guard(args => service.appAction(args)));
  handle('export-diagnostics', guard(async ({ serial = '' } = {}) => {
    if (service.busy || service.reading) throw new Error('请等待当前任务结束后导出诊断包。');
    const name = `MotuDroid-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`;
    fs.mkdirSync(service.settings.exportDir, { recursive: true });
    const result = await dialog.showSaveDialog(window, { title: '保存诊断包', defaultPath: path.join(service.settings.exportDir, name), filters: [{ name: '诊断包', extensions: ['zip'] }] });
    if (result.canceled || !result.filePath) return null;
    if (fs.existsSync(result.filePath)) throw new Error('此位置已有同名文件，请选择新文件名。');
    if (['downloading', 'verifying', 'ready', 'handoff'].includes(updater.state.phase)) throw new Error('请先完成或取消软件更新。');
    return service.exportDiagnostics({ file: result.filePath, serial, runtime: process.versions });
  }));
  handle('update-state', () => updater.snapshot());
  handle('update-check', ({ manual = false } = {}) => updater.check(manual === true));
  handle('update-dismiss', ({ action } = {}) => updater.dismiss(action));
  handle('update-cancel', () => updater.cancel());
  handle('update-download', () => updater.download());
  handle('update-notes', async () => { await shell.openExternal(await updater.openNotes()); });
  handle('update-install', async () => { const result = await updater.install(); if (result.phase === 'handoff' && process.platform === 'win32') setTimeout(() => app.quit(), 350); return result; });
  handle('pick-package', async () => { const result = await dialog.showOpenDialog(window, { title: '选择安装包', properties: ['openFile', 'multiSelections'], filters: [{ name: '应用安装包', extensions: ['apk', 'xapk', 'apks', 'apkm', 'ipa'] }] }); return result.canceled ? [] : result.filePaths; });
  handle('pick-directory', async () => { const result = await dialog.showOpenDialog(window, { title: '选择导出目录', defaultPath: service.settings.exportDir, properties: ['openDirectory', 'createDirectory'] }); return result.canceled ? null : result.filePaths[0]; });
  handle('pick-adb', async () => { const result = await dialog.showOpenDialog(window, { title: '选择 ADB 可执行文件', properties: ['openFile'], ...(process.platform === 'win32' ? { filters: [{ name: 'ADB', extensions: ['exe'] }] } : {}) }); return result.canceled ? null : result.filePaths[0]; });
  handle('reveal', async ({ file }) => {
    const allowed = service.history.some(v => v.file === file) || file === service.settings.exportDir;
    if (!allowed || !path.isAbsolute(file)) throw new Error('只能打开当前导出目录或导出的文件。');
    if (file === service.settings.exportDir) { fs.mkdirSync(file, { recursive: true }); const error = await shell.openPath(file); if (error) throw new Error(error); }
    else { if (!fs.existsSync(file)) throw new Error('文件已被移动或删除。'); shell.showItemInFolder(file); }
  });
}
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', event => { if (service?.busy || ['downloading', 'verifying'].includes(updater?.state.phase)) { event.preventDefault(); window?.show(); } });
