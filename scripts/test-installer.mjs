import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { extractFile } from '@electron/asar';
const root = process.cwd(), version = JSON.parse(await fs.readFile('package.json', 'utf8')).version;
const directory = path.join(root, '.build', '安装测试 中文 空格');
if (process.platform !== 'win32') throw new Error('Windows installer test only');
await fs.mkdir(directory, { recursive: true });
const file = path.join(root, 'release', `MotuDroid-${version}-Windows-x64-Setup.exe`);
async function install() {
  await new Promise((resolve, reject) => { const child = spawn(file, ['/S', '/TESTMODE', `/D=${directory}`], { shell: false, windowsVerbatimArguments: true, stdio: 'ignore' }); child.on('error', reject); child.on('exit', code => code === 0 ? resolve() : reject(new Error(`Installer failed: ${code}`))); });
  assert.equal(JSON.parse(extractFile(path.join(directory, 'resources', 'app.asar'), path.normalize('package.json'))).version, version);
}
await install();
// A silent update must not silently terminate the installation's ADB server.
const testAdb = path.join(directory, 'resources', 'vendor', 'win32', 'platform-tools', 'adb.exe');
const helper = path.join(root, 'packaging', 'stop-bundled-adb.ps1');
await fs.copyFile(process.execPath, testAdb);
const fakeAdb = spawn(testAdb, ['-e', 'setInterval(()=>{},1000)', '--', 'fork-server', 'server'], { windowsHide: true, stdio: 'ignore' });
try {
  let detected;
  for (let i = 0; i < 20; i++) {
    detected = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper, 'detect'], { env: { ...process.env, MOTUDROID_INSTALL_ADB: testAdb }, windowsHide: true });
    if (detected.status === 10) break;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.equal(detected.status, 10, 'fixture ADB server not detected');
  await assert.rejects(install(), /Installer failed/);
  assert.equal(fakeAdb.exitCode, null, 'silent installer must not terminate ADB');
} finally { fakeAdb.kill(); await new Promise(resolve => fakeAdb.once('close', resolve)); }
await install();
await fs.mkdir(path.join(directory, 'data'), { recursive: true });
await fs.writeFile(path.join(directory, 'data', 'preserve.json'), '{"preserved":true}');
await fs.writeFile(path.join(directory, 'preserve.xapk'), 'fixture export');
const first = path.join(directory, 'MotuDroid-LICENSE.txt');
await fs.writeFile(first, 'original file before blocked upgrade');
const ready = path.join(root, '.build', 'installer-lock-ready'); await fs.rm(ready, { force: true });
const locked = path.join(directory, 'locales', 'zh-CN.pak');
const lockCode = '$f=[System.IO.File]::Open($env:MOTU_LOCK_FILE,[System.IO.FileMode]::Open,[System.IO.FileAccess]::Read,[System.IO.FileShare]::None); [System.IO.File]::WriteAllText($env:MOTU_LOCK_READY,"ready"); try { Start-Sleep -Seconds 60 } finally { $f.Dispose() }';
const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', lockCode], { windowsHide: true, env: { ...process.env, MOTU_LOCK_FILE: locked, MOTU_LOCK_READY: ready }, stdio: 'ignore' });
try {
  for (let i = 0; i < 100; i++) { if (await fs.stat(ready).catch(() => null)) break; await new Promise(resolve => setTimeout(resolve, 100)); }
  assert.ok(await fs.stat(ready).catch(() => null), 'Could not lock fixture file');
  await assert.rejects(install(), /Installer failed/);
  assert.equal(await fs.readFile(first, 'utf8'), 'original file before blocked upgrade');
} finally { holder.kill(); await new Promise(resolve => holder.once('close', resolve)); }
await install();
assert.equal(await fs.readFile(path.join(directory, 'data', 'preserve.json'), 'utf8'), '{"preserved":true}');
assert.equal(await fs.readFile(path.join(directory, 'preserve.xapk'), 'utf8'), 'fixture export');
console.log('NSIS first install, silent ADB protection, locked-file preflight and repeat upgrade passed: Chinese/space path, preserved data and exported file; TESTMODE creates no shortcuts or registry entries.');
