// Production renderer interaction checks. All device IPC is mocked.
const path = require('node:path');
const fs = require('node:fs/promises');
const root = path.resolve(__dirname, '..'), work = path.join(root, '.build', 'device-toolbar-ui');
if (!process.versions.electron) {
  (async () => {
    await fs.mkdir(work, { recursive: true });
    const env = { ...process.env, TEMP: work, TMP: work, TMPDIR: work }; delete env.ELECTRON_RUN_AS_NODE;
    const child = require('node:child_process').spawn(require('electron'), [__filename], { cwd: root, windowsHide: true, env, stdio: 'inherit' });
    const timeout = setTimeout(() => { child.kill(); process.exitCode = 1; }, 60000);
    child.on('error', error => { clearTimeout(timeout); console.error(error); process.exitCode = 1; });
    child.on('exit', (code, signal) => { clearTimeout(timeout); if (signal || code !== 0) process.exitCode = code || 1; });
  })().catch(error => { console.error(error); process.exitCode = 1; });
} else {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const assert = require('node:assert/strict');
  app.setPath('userData', path.join(work, 'state')); app.setPath('crashDumps', path.join(work, 'crashes'));
  let window;
  app.whenReady().then(async () => {
    const ipad = 'ios:00008110-000A12345678901E', android = 'android-usb-12345678', network = '192.168.10.25:5555', emulator = 'emulator-5554', unauthorized = 'ios:00008110-000A12345678902E';
    const longName = '测试设备 <QA> 名称非常长用于确认设备栏不会挤压状态和操作按钮';
    let devices = [
      { serial: ipad, model: 'dy 的 iPad', state: 'device', platform: 'ios', connectionType: 'USB' },
      { serial: android, model: longName, state: 'device', platform: 'android', usb: '1-2' },
      { serial: network, model: longName, state: 'device', platform: 'android' },
      { serial: emulator, model: '雷电模拟器', state: 'device', platform: 'android', emulator: true },
      { serial: unauthorized, model: 'iPhone / iPad', state: 'unauthorized', platform: 'ios', connectionType: 'USB', connectionMessage: '请解锁设备并信任此电脑 <QA>' },
    ];
    const config = { theme: 'green', platform: process.platform, exportDir: work, checkForUpdates: false, skippedVersion: '' };
    const calls = [], pendingInfo = [];
    let delayInfo = false, finishInspection;
    const info = serial => serial.startsWith('ios:')
      ? { model: 'iPad', manufacturer: 'Apple', os: '27.0', productType: 'iPad14,1', abis: ['arm64e'] }
      : { model: 'Android', manufacturer: 'Test', android: '15', sdk: 35, abis: ['arm64-v8a', 'armeabi-v7a'] };
    ipcMain.handle('fixture-call', async (_event, name, args) => {
      calls.push({ name, args }); let data;
      switch (name) {
        case 'devices': data = devices; break;
        case 'device-info':
          if (delayInfo && args.serial === android) data = await new Promise(resolve => pendingInfo.push(() => resolve(info(args.serial))));
          else data = info(args.serial);
          break;
        case 'settings': data = config; break;
        case 'save-settings': Object.assign(config, args); data = config; break;
        case 'history': case 'packages': case 'library-list': data = []; break;
        case 'update-state': data = { phase: 'idle' }; break;
        case 'pick-package': data = [path.join(work, 'fixture.apk')]; break;
        case 'library-add': data = await new Promise(resolve => { finishInspection = preview => resolve({ selectedId: 'fixture', items: [{ id: 'fixture', source: args.file, label: 'Fixture', type: 'APK' }], preview }); }); break;
        default: throw new Error('Unexpected IPC: ' + name);
      }
      return { ok: true, data };
    });
    const preload = path.join(work, 'preload.cjs');
    await fs.writeFile(preload, `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('dock',{call:(name,args)=>ipcRenderer.invoke('fixture-call',name,args),filePath:()=>'',onProgress:callback=>{const fn=(_e,value)=>callback(value);ipcRenderer.on('fixture-progress',fn);return()=>ipcRenderer.removeListener('fixture-progress',fn)},onUpdate:()=>()=>{}});`);
    window = new BrowserWindow({ show: false, width: 1360, height: 860, webPreferences: { preload, sandbox: true, contextIsolation: true, backgroundThrottling: false } });
    const errors = [];
    window.webContents.on('console-message', (_event, level, message) => { if (level === 3) errors.push(message); });
    await window.loadFile(path.join(root, 'dist', 'index.html'));
    await window.webContents.insertCSS('*,*::before,*::after{transition:none!important;animation:none!important}');
    const js = code => window.webContents.executeJavaScript(code);
    const until = async expression => { for (let i = 0; i < 100; i++) { if (await js(expression)) return; await new Promise(resolve => setTimeout(resolve, 40)); } throw new Error('Timed out: ' + expression); };
    const button = label => js(`(() => {const b=document.querySelector('button[aria-label=${JSON.stringify(label)}]');if(!b||b.disabled)throw Error('Missing enabled button: '+${JSON.stringify(label)});b.click()})()`);
    const details = () => js("document.querySelector('.device-detail-toggle').click()");
    const select = value => js(`(() => {const s=document.querySelector('select[aria-label="选择设备"]');s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    const shot = async name => { await new Promise(resolve => setTimeout(resolve, 120)); await fs.writeFile(path.join(work, name + '.png'), (await window.webContents.capturePage()).toPNG()); };
    const fits = async () => {
      const dimensions = await js(`(() => {const bar=document.querySelector('.toolbar'),file=document.querySelector('.toolbar-files'),tools=document.querySelector('.device-tools'),feedback=document.querySelector('.toolbar-feedback'),popover=document.querySelector('.device-details-popover');const r=popover?.getBoundingClientRect();return{overflow:bar.scrollWidth>bar.clientWidth,controlsOverlap:tools.getBoundingClientRect().right>(feedback||file).getBoundingClientRect().left,popoverFits:!r||(r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight)}})()`);
      assert.deepEqual(dimensions, { overflow: false, controlsOverlap: false, popoverFits: true });
    };
    await until("document.querySelector('.device-meta')?.textContent.includes('27.0')");
    assert.equal(await js("document.querySelector('.device-title-line strong').textContent"), 'dy 的 iPad');
    assert.ok((await js("document.querySelector('.device-meta').textContent")).includes('USB'));
    assert.ok(!(await js("document.querySelector('.device-toolbar').textContent")).includes(ipad.slice(4)));
    await shot('green-toolbar'); await fits();
    await details(); await until("document.querySelector('.device-details-popover') !== null");
    assert.equal(await js("document.querySelector('.device-full-serial code').textContent"), ipad.slice(4));
    assert.ok((await js("document.querySelector('.device-details-popover').textContent")).includes('arm64e'));
    await fits(); await shot('green-device-details');
    await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await until("document.querySelector('.device-details-popover') === null");
    assert.equal(await js("document.activeElement.className"), 'device-detail-toggle');
    await details(); await until("document.querySelector('.device-details-popover') !== null");
    await js("document.querySelector('.workspace-tabs').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
    await until("document.querySelector('.device-details-popover') === null");
    for (const [label, theme] of [['明亮', 'light'], ['黑暗', 'dark'], ['绿色', 'green']]) {
      await button('切换主题');
      await js(`Array.from(document.querySelectorAll('.theme-menu button')).find(b=>b.textContent.trim()===${JSON.stringify(label)}).click()`);
      await until(`document.documentElement.dataset.theme === ${JSON.stringify(theme)}`);
      await fits(); await shot(theme + '-toolbar');
    }
    await select(android); await until("document.querySelector('.device-meta').textContent.includes('Android 15')");
    assert.ok((await js("document.querySelector('.device-meta').textContent")).includes('USB'));
    assert.equal(await js("document.querySelector('.device-title-line strong').textContent"), longName);
    const options = await js("Array.from(document.querySelector('.device-picker-select').options).map(o=>o.textContent)");
    assert.ok(options.find(value => value.includes('12345678'))); assert.ok(options.find(value => value.includes('.25:5555')));
    assert.ok(!options.some(value => value.includes(ipad.slice(4))));
    await details(); await until("document.querySelector('.device-details-popover') !== null");
    assert.equal(await js("document.querySelector('.device-full-serial code').textContent"), android);
    await select(network); await until("document.querySelector('.device-meta').textContent.includes('网络')");
    assert.equal(await js("document.querySelector('.device-details-popover') === null"), true);
    await select(emulator); await until("document.querySelector('.device-meta').textContent.includes('模拟器')");
    await shot('emulator-toolbar');
    await select(unauthorized); await until("document.querySelector('.device-state')?.textContent === '等待授权'");
    assert.ok(!(await js("document.querySelector('.device-meta').textContent")).includes('Android'));
    await details(); await until("document.querySelector('.device-connection-hint') !== null");
    assert.equal(await js("document.querySelector('.device-connection-hint').textContent"), '请解锁设备并信任此电脑 <QA>');
    assert.ok(!(await js("document.querySelector('.device-details-popover').textContent")).includes('arm64-v8a'));
    await shot('authorization-details');
    devices.find(value => value.serial === unauthorized).state = 'offline';
    await button('刷新设备列表'); await until("document.querySelector('.device-state')?.textContent === '已离线'");
    assert.equal(await js("document.querySelector('.device-details-popover') === null"), true);
    await select(ipad); await until("document.querySelector('.device-meta').textContent.includes('27.0')");
    delayInfo = true; await select(android);
    await until("document.querySelector('.device-meta').textContent.includes('Android')");
    for (let i = 0; i < 100 && !pendingInfo.length; i++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(pendingInfo.length, 'Expected a real pending request before switching devices');
    await select(ipad); await until("document.querySelector('.device-meta').textContent.includes('27.0')");
    for (const resolve of pendingInfo) resolve(); delayInfo = false;
    await js("new Promise(resolve => setTimeout(resolve,80))");
    await until("document.querySelector('.device-meta').textContent.includes('27.0')");
    await details(); await until("document.querySelector('.device-full-serial') !== null");
    assert.equal(await js("document.querySelector('.device-full-serial code').textContent"), ipad.slice(4));
    await button('关闭设备详情');
    devices.find(value => value.serial === ipad).connectionType = '';
    await button('刷新设备列表'); await until("!document.querySelector('.device-meta').textContent.includes('USB')");
    await button('手动连接设备'); await until("document.querySelector('[role=dialog]') !== null"); await button('关闭设置窗口');
    await js("document.querySelector('.toolbar-files button').click()");
    await until("document.querySelector('.device-picker-select').disabled");
    assert.ok(await js("document.querySelector('button[aria-label=\"刷新设备列表\"]').disabled && document.querySelector('button[aria-label=\"手动连接设备\"]').disabled"));
    assert.ok(!await js("document.querySelector('.device-detail-toggle').disabled"));
    finishInspection({ token: 'fixture', source: 'fixture.apk', type: 'APK', platform: 'android', packageName: 'com.example.fixture', abis: [], apkCount: 1, obbCount: 0 });
    await until("!document.querySelector('.device-picker-select').disabled");
    await select(android); await until("document.querySelector('.device-meta').textContent.includes('Android 15')");
    window.webContents.send('fixture-progress', { id: 'fixture-feedback', kind: 'install', state: 'error', message: '安装失败：这是一条用于验证设备工具栏与反馈区同时显示时布局的较长提示', percent: null });
    await until("document.querySelector('.toolbar-feedback') !== null");
    window.setSize(1060, 760); await fits(); await details(); await until("document.querySelector('.device-details-popover') !== null"); await fits(); await shot('compact-long-device-feedback');
    await button('关闭设备详情');
    devices = [];
    await button('刷新设备列表'); await until("document.querySelector('.device-title-line strong').textContent === '未连接设备'");
    assert.ok(await js("document.querySelector('.device-picker-select').disabled && document.querySelector('.device-detail-toggle').disabled"));
    assert.ok(!await js("document.querySelector('button[aria-label=\"手动连接设备\"]').disabled"));
    await fits(); await shot('empty-toolbar');
    assert.equal(errors.length, 0, errors.join('\n'));
    assert.ok(calls.every(call => ['devices', 'device-info', 'settings', 'save-settings', 'history', 'packages', 'library-list', 'library-add', 'update-state', 'pick-package'].includes(call.name)));
    console.log('Device toolbar UI passed: exact device switching, full IDs, details dismissal/focus, three themes, USB/network/emulator, authorization/offline/empty states, stale data, task locking and compact layout with feedback.');
    window.destroy(); app.exit(0);
  }).catch(error => { console.error(error); window?.destroy(); app.exit(1); });
}
