const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { Service } = require('./service.cjs');
const { migrateLegacyData } = require('./migration.cjs');
const themePalettes = require('../assets/themes.json');
let window, service;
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
  window.on('close', event => { if (service.busy) { event.preventDefault(); dialog.showMessageBox(window, { type: 'info', message: '任务正在进行', detail: '请等待设备操作结束后再退出，以免安装或导出被中断。', buttons: ['继续等待'] }); } });
  window.on('closed', () => { window = null; });
}
function handle(name, fn) {
  ipcMain.handle(name, async (event, args) => {
    if (!window || event.sender !== window.webContents) return { ok: false, error: { message: '无效的窗口请求。' } };
    try { return { ok: true, data: await fn(args) }; } catch (error) { return { ok: false, error: { message: error.message, detail: error.detail || '', task: error.task } }; }
  });
}
function register() {
  handle('devices', () => service.devices());
  handle('device-info', ({ serial }) => service.deviceInfo(serial));
  handle('packages', ({ serial, includeSystem }) => service.packages(serial, includeSystem));
  handle('details', ({ serial, packageName }) => service.details(serial, packageName));
  handle('connect', ({ address }) => service.adb.connect(address));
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
  handle('clear-data', options => service.clearData(options));
  handle('export', args => service.exportApp(args));
  handle('inspect', ({ file }) => service.inspect(file));
  handle('install', args => service.install(args));
  handle('pick-package', async () => { const result = await dialog.showOpenDialog(window, { title: '选择安装包', properties: ['openFile'], filters: [{ name: '应用安装包', extensions: ['apk', 'xapk', 'ipa'] }] }); return result.canceled ? null : result.filePaths[0]; });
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
app.on('before-quit', event => { if (service?.busy) { event.preventDefault(); window?.show(); } });
