// Isolated Electron renderer acceptance: mocked IPC, no real device operations.
const path = require('node:path');
const fs = require('node:fs/promises');
const root = path.resolve(__dirname, '..'), work = path.join(root, '.build', 'management-ui');
if (!process.versions.electron) {
  (async () => {
    await fs.mkdir(work, { recursive: true });
    const env = { ...process.env, TEMP: work, TMP: work, TMPDIR: work }; delete env.ELECTRON_RUN_AS_NODE;
    const child = require('node:child_process').spawn(require('electron'), [__filename], { cwd: root, windowsHide: true, env, stdio: 'inherit' });
    const timeout = setTimeout(() => { child.kill(); process.exitCode = 1; }, 60000);
    child.on('error', error => { clearTimeout(timeout); console.error(error); process.exitCode = 1; });
    child.on('exit', code => { clearTimeout(timeout); process.exitCode = code || 0; });
  })().catch(error => { console.error(error); process.exitCode = 1; });
} else {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const assert = require('node:assert/strict');
  app.setPath('userData', path.join(work, 'state')); app.setPath('crashDumps', path.join(work, 'crashes'));
  let window;
  app.whenReady().then(async () => {
    const preload = path.join(work, 'preload.cjs');
    await fs.writeFile(preload, `const { contextBridge, ipcRenderer } = require('electron'); contextBridge.exposeInMainWorld('dock', { call: (name,args) => ipcRenderer.invoke('fixture-call',name,args), filePath: () => '', onProgress: () => () => {}, onUpdate: () => () => {} });`);
    const serial = 'fixture-device', packageName = 'com.example.fixture', calls = [];
    let ios = false, removed = false, nextActionFails = false, packageItems = [];
    const config = { theme: 'light', platform: process.platform, exportDir: work, adbPath: '', resolvedAdb: 'adb', checkForUpdates: false, skippedVersion: '' };
    const detail = () => ({ packageName, label: '示例应用 <QA>', versionName: '1.2', versionCode: '42', splitCount: 2, paths: ['/data/app/base.apk', '/data/app/config.apk'], suggestedType: 'XAPK', appType: 'User' });
    ipcMain.handle('fixture-call', (_event, name, args) => {
      calls.push({ name, args }); let data;
      switch (name) {
        case 'devices': data = [{ serial, state: 'device', model: '测试设备', platform: ios ? 'ios' : 'android' }]; break;
        case 'device-info': data = { model: '测试设备', android: '14', os: '18.0', sdk: 34, abis: ['arm64-v8a'] }; break;
        case 'settings': data = config; break;
        case 'save-settings': Object.assign(config, args); data = config; break;
        case 'history': data = []; break;
        case 'packages': data = removed ? [] : [detail()]; break;
        case 'details': data = detail(); break;
        case 'app-action':
          if (nextActionFails) { nextActionFails = false; return { ok: false, error: { message: '权限不足（测试）', detail: '' } }; }
          if (args.action === 'uninstall') removed = true;
          data = { id: 'test', kind: 'app-action', state: 'success', message: '操作已完成', label: packageName, serial }; break;
        case 'export-diagnostics': data = { id: 'diagnostics', kind: 'diagnostics', state: 'success', message: '已保存', file: path.join(work, 'diagnostics.zip') }; break;
        case 'update-state': data = { phase: 'idle' }; break;
        case 'library-list': data = packageItems; break;
        case 'pick-package': data = [path.join(work, 'fixture.apks')]; break;
        case 'library-add': { const entry = { id: 'fixture', source: args.file, label: '示例应用', type: 'APKS', versionName: '1.2', packageName, size: 1000 }; packageItems = [entry]; data = { selectedId: entry.id, items: packageItems, preview: { ...detail(), token: 'preview', source: args.file, platform: 'android', type: 'APKS', size: 1000, apkCount: 8, obbCount: 0, variantCount: 2, importNote: '安装时按设备选择一个变体' } }; break; }
        case 'library-remove': packageItems = packageItems.filter(item => item.id !== args.id); data = packageItems; break;
        case 'inspect': data = { ...detail(), token: 'preview', source: 'fixture.apks', platform: 'android', type: 'APKS', size: 1000, apkCount: 8, obbCount: 0, variantCount: 2, importNote: '安装时按设备选择一个变体' }; break;
        default: data = null;
      }
      return { ok: true, data };
    });
    window = new BrowserWindow({ show: false, width: 1360, height: 900, webPreferences: { preload, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
    window.webContents.on('console-message', (_event, level, message) => { if (level === 3) console.error('Renderer:', message); });
    await window.loadFile(path.join(root, 'dist', 'index.html'));
    // Hidden windows can pause compositor transitions; capture stable end states.
    await window.webContents.insertCSS('*,*::before,*::after{transition:none!important;animation:none!important}');
    const js = code => window.webContents.executeJavaScript(code);
    const until = async expression => { for (let i = 0; i < 80; i++) { if (await js(expression)) return; await new Promise(resolve => setTimeout(resolve, 50)); } throw new Error('Timed out: ' + expression); };
    const click = text => js(`(() => { const button = [...document.querySelectorAll('button')].find(v => v.textContent.trim() === ${JSON.stringify(text)}); if (!button || button.disabled) throw new Error('Missing enabled button: ' + ${JSON.stringify(text)}); button.click(); })()`);
    const aria = async label => {
      const selector = `button[aria-label=${JSON.stringify(label)}]`;
      await until(`document.querySelector(${JSON.stringify(selector)}) && !document.querySelector(${JSON.stringify(selector)}).disabled`);
      await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    };
    const shot = async name => { await new Promise(resolve => setTimeout(resolve, 300)); await fs.writeFile(path.join(work, name + '.png'), (await window.webContents.capturePage()).toPNG()); };
    await until("document.querySelector('.app-row') !== null");
    await js("document.querySelector('.app-row').click()"); await until("document.querySelector('.app-actions') !== null");
    await shot('light-app-actions');
    await click('清除数据'); await until("document.querySelector('.action-warning') !== null");
    assert.equal(calls.filter(v => v.name === 'app-action').length, 0);
    assert.ok((await js("document.querySelector('.action-target').textContent")).includes('示例应用 <QA>'));
    await shot('clear-confirmation'); await click('取消');
    assert.equal(calls.filter(v => v.name === 'app-action').length, 0);
    await click('清除数据'); nextActionFails = true; await click('确认清除数据');
    await until("document.querySelector('.dialog-error')?.textContent.includes('权限不足')");
    await click('确认清除数据'); await until("document.querySelector('[role=dialog]') === null");
    assert.equal(calls.filter(v => v.name === 'app-action').length, 2); assert.ok(calls.filter(v => v.name === 'app-action').every(v => v.args.confirmed === true && v.args.serial === serial && v.args.packageName === packageName));
    await aria('切换主题'); await click('黑暗'); await until("document.documentElement.dataset.theme === 'dark'");
    assert.equal(await js("getComputedStyle(document.querySelector('.app-actions .secondary')).backgroundColor"), 'rgb(32, 35, 47)'); await shot('dark-app-actions');
    await aria('切换主题'); await click('绿色'); await until("document.documentElement.dataset.theme === 'green'"); await shot('green-app-actions');
    window.setSize(1060, 760); await shot('compact-app-actions');
    assert.equal(await js("document.querySelector('.app-actions').scrollWidth <= document.querySelector('.app-actions').clientWidth"), true);
    window.setSize(1360, 900);
    await aria('设置'); await click('导出诊断包'); await until("document.querySelector('.diagnostic-scope') !== null"); await shot('diagnostics-scope');
    await click('选择保存位置'); await until("document.querySelector('.diagnostic-result') !== null"); await click('关闭');
    await click('打开安装包'); await until("document.querySelector('.install-package-summary') !== null");
    assert.ok((await js("document.querySelector('.install-panel').textContent")).includes('2 个变体')); await shot('apks-preview');
    assert.equal(await js("document.querySelectorAll('.library-row').length"), 1);
    await js("document.querySelector('.library-remove').click()"); await until("document.querySelector('.library-row') === null");
    assert.equal(await js("document.querySelector('.install-package-summary')"), null);
    await click('应用详情'); await click('卸载'); await click('确认卸载'); await until("document.querySelector('.app-row') === null");
    removed = false; ios = true; await aria('刷新设备列表');
    await until("document.querySelector('.device-toolbar').dataset.platform === 'ios'");
    await aria('刷新应用列表'); await until("document.querySelector('.app-row') !== null"); await js("document.querySelector('.app-row').click()");
    await until("document.querySelector('.app-actions') !== null");
    assert.ok(!(await js("document.querySelector('.app-action-buttons').textContent")).includes('清除数据'));
    assert.equal(await js("document.querySelector('.summary-export') === null"), true);
    await shot('ios-app-actions');
    console.log('Management UI passed: confirmations, cancellation, retry, exact target, list refresh, diagnostics, APKS preview, three themes, iOS restrictions.');
    window.destroy(); app.exit(0);
  }).catch(error => { console.error(error); window?.destroy(); app.exit(1); });
}
