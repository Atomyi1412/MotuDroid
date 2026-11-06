// Execute the production NSIS resolver using isolated shortcuts and registry keys.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') throw new Error('Windows installer directory checks only');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const parent = path.join(root, '.build', 'installer-location');
await fs.mkdir(parent, { recursive: true });
const work = await fs.mkdtemp(path.join(parent, 'check-'));
const registryKey = 'Software\\MotuDroidInstallerTests\\' + crypto.randomUUID();
const fullKey = 'HKCU\\' + registryKey;
const compiler = process.env.NSIS_EXE || 'C:\\Program Files (x86)\\NSIS\\makensis.exe';
const report = path.join(work, 'selected-directory.txt');
const trace = path.join(work, 'resolver-trace.txt');
const executable = path.join(work, 'directory-test.exe');
const shortcut = path.join(work, 'desktop', 'MotuDroid.lnk');
const commonShortcut = path.join(work, 'common-desktop', 'MotuDroid.lnk');
const defaultDirectory = path.join(process.env.LOCALAPPDATA, 'Programs', 'MotuDroid');

function run(file, args, { allowFailure = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { windowsHide: true, shell: false, windowsVerbatimArguments: file.endsWith('.exe') && file === executable });
    let output = '';
    child.stdout.on('data', value => { output += value; }); child.stderr.on('data', value => { output += value; });
    const timeout = setTimeout(() => { child.kill(); reject(new Error('Timed out: ' + file)); }, 30000);
    child.on('error', error => { clearTimeout(timeout); reject(error); });
    child.on('exit', code => { clearTimeout(timeout); if (code === 0 || allowFailure) resolve(output); else reject(new Error(`${file}: ${code}\n${output}`)); });
  });
}
const samePath = (actual, expected) => assert.equal(path.resolve(actual).toLowerCase(), path.resolve(expected).toLowerCase());
async function clearRegistration() {
  assert.match(fullKey, /^HKCU\\Software\\MotuDroidInstallerTests\\[a-f0-9-]{36}$/);
  await run('reg.exe', ['delete', fullKey, '/f', '/reg:32'], { allowFailure: true });
}
const register = directory => run('reg.exe', ['add', fullKey, '/v', 'InstallDir', '/t', 'REG_SZ', '/d', directory, '/f', '/reg:32']);
async function appDirectory(name) {
  const directory = path.join(work, name);
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, 'MotuDroid.exe'), 'test fixture, never executed');
  return directory;
}
async function createShortcut(file, target) {
  const script = path.join(work, 'create-shortcut.ps1');
  await fs.writeFile(script, 'param([string]$ShortcutPath,[string]$TargetPath)\n$ErrorActionPreference="Stop"\n$shortcutShell=New-Object -ComObject WScript.Shell\n$testShortcut=$shortcutShell.CreateShortcut($ShortcutPath)\n$testShortcut.TargetPath=$TargetPath\n$testShortcut.Save()\n$readback=$shortcutShell.CreateShortcut($ShortcutPath)\nif($readback.TargetPath -ne $TargetPath){throw "Shortcut fixture target mismatch: $($readback.TargetPath)"}\n');
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, file, target]);
}
async function compile(output, realProbe = false) {
  const args = ['/V2', `/DTEST_ROOT=${work}`, `/DTEST_REGKEY=${registryKey}`, `/DOUTPUT=${output}`, `/DREPORT=${report}`, `/DMOTUDROID_INSTALL_LOCATION_TRACE=${trace}`];
  if (realProbe) args.push('/DREAL_DIRECTORY_PROBE');
  args.push(path.join(root, 'packaging', 'tests', 'install-location.nsi'));
  await run(compiler, args);
}
async function probe(args = []) {
  await fs.rm(report, { force: true });
  await run(executable, ['/S', ...args]);
  return (await fs.readFile(report, 'utf16le')).replace(/^\uFEFF/, '');
}
try {
  for (const directory of ['desktop', 'common-desktop', 'payload']) await fs.mkdir(path.join(work, directory), { recursive: true });
  await fs.writeFile(path.join(work, 'payload', 'MotuDroid.exe'), 'updated test payload, never executed');
  await compile(executable);
  samePath(await probe(), defaultDirectory);
  console.log('Passed: clean-machine default, with no installation or C-drive writes.');

  const oldDirectory = await appDirectory('旧版 中文 空格');
  const commonDirectory = await appDirectory('公共桌面旧版');
  await createShortcut(shortcut, path.join(oldDirectory, 'MotuDroid.exe'));
  samePath(await probe(), oldDirectory);
  await createShortcut(commonShortcut, path.join(commonDirectory, 'MotuDroid.exe'));
  samePath(await probe(), oldDirectory);
  console.log('Passed: legacy desktop shortcut recovers a custom path before the common desktop.');

  await createShortcut(shortcut, path.join(work, '已经删除的旧版', 'MotuDroid.exe'));
  samePath(await probe(), commonDirectory);
  console.log('Passed: stale desktop shortcut falls back to a valid common-desktop target.');

  const registeredDirectory = await appDirectory('注册记录 旧版');
  await register(registeredDirectory); samePath(await probe(), registeredDirectory);
  await register(path.join(work, '失效注册目录')); samePath(await probe(), commonDirectory);
  await register('relative-folder'); samePath(await probe(), commonDirectory);
  console.log('Passed: a valid saved directory wins; missing and relative saved paths are ignored.');

  const firstDirectory = path.join(work, '首次安装 中文 空格');
  samePath(await probe(['/INSTALL', `/D=${firstDirectory}`]), firstDirectory);
  assert.equal(await fs.readFile(path.join(firstDirectory, 'MotuDroid.exe'), 'utf8'), 'updated test payload, never executed');
  samePath(await probe(), firstDirectory);
  await fs.writeFile(path.join(firstDirectory, 'preserve.xapk'), 'exported package');
  await fs.mkdir(path.join(firstDirectory, 'data')); await fs.writeFile(path.join(firstDirectory, 'data', 'settings.json'), '{"preserved":true}');
  samePath(await probe(['/INSTALL']), firstDirectory);
  assert.equal(await fs.readFile(path.join(firstDirectory, 'preserve.xapk'), 'utf8'), 'exported package');
  assert.equal(await fs.readFile(path.join(firstDirectory, 'data', 'settings.json'), 'utf8'), '{"preserved":true}');
  console.log('Passed: installation remembers the chosen path; the next install reuses it and preserves user files.');

  const override = path.join(work, '更新器指定 新目录');
  samePath(await probe([`/D=${override}`]), override);
  samePath(await probe([`/D=${defaultDirectory}`]), defaultDirectory);
  samePath(await probe(['/INSTALL', `/D=${override}`]), override);
  samePath(await probe(), override);
  console.log('Passed: explicit /D (including spaces, Chinese and the standard default) wins and can move the remembered directory.');

  await clearRegistration();
  await fs.rm(shortcut); await fs.rm(commonShortcut);
  await fs.writeFile(path.join(oldDirectory, 'Other.exe'), 'unrelated application');
  await createShortcut(shortcut, path.join(oldDirectory, 'Other.exe'));
  samePath(await probe(), defaultDirectory);
  console.log('Passed: unrelated shortcut targets are ignored.');

  if (process.argv.includes('--probe-current')) {
    const currentProbe = path.join(work, 'current-directory-probe.exe');
    await compile(currentProbe, true);
    // This compiled probe always quits in .onInit; it cannot install or register.
    await run(currentProbe, ['/S']);
    const detected = (await fs.readFile(report, 'utf16le')).replace(/^\uFEFF/, '');
    console.log('Current machine detected directory:', detected);
  }
  await fs.writeFile(path.join(work, 'passed.txt'), 'Production NSIS directory resolver checks passed.\n');
  console.log('Evidence:', work);
} catch (error) {
  console.error('Native resolver trace:', await fs.readFile(trace, 'utf16le').catch(() => 'unavailable'));
  throw error;
} finally { await clearRegistration(); }
