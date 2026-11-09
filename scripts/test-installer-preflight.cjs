const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const compiler = process.env.NSIS_EXE || 'C:\\Program Files (x86)\\NSIS\\makensis.exe';
const work = path.join(root, '.build', 'installer-preflight');
const target = path.join(work, 'target'), binary = path.join(work, 'preflight.exe');
const marker = path.join(target, 'installation-started.txt');
function run(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { windowsHide: true, ...options });
    child.once('error', reject); child.once('close', code => resolve(code));
  });
}
(async () => {
  await fs.mkdir(path.join(target, 'locales'), { recursive: true });
  const first = path.join(target, 'icudtl.dat'), locked = path.join(target, 'locales', 'zh-CN.pak');
  await fs.writeFile(first, 'old-first'); await fs.writeFile(locked, 'old-locked');
  const compile = spawnSync(compiler, ['/V2', `/DOUTPUT=${binary}`, `/DTEST_ROOT=${work}`, path.join(root, 'packaging', 'tests', 'install-preflight.nsi')], { encoding: 'utf8', windowsHide: true });
  if (compile.status !== 0) throw Error(compile.stdout + compile.stderr);
  await fs.rm(marker, { force: true });
  const ready = path.join(work, 'lock-ready'); await fs.rm(ready, { force: true });
  const code = '$f=[System.IO.File]::Open($env:MOTU_LOCK_FILE,[System.IO.FileMode]::Open,[System.IO.FileAccess]::Read,[System.IO.FileShare]::None); [System.IO.File]::WriteAllText($env:MOTU_LOCK_READY,"ready"); try { Start-Sleep -Seconds 60 } finally { $f.Dispose() }';
  const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', code], { windowsHide: true, env: { ...process.env, MOTU_LOCK_FILE: locked, MOTU_LOCK_READY: ready }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 100; i++) { if (await fs.stat(ready).catch(() => null)) break; await new Promise(resolve => setTimeout(resolve, 100)); }
    assert.ok(await fs.stat(ready).catch(() => null), 'lock holder did not start');
    assert.notEqual(await run(binary, ['/S']), 0, 'locked destination must stop installation');
    assert.equal(await fs.stat(marker).catch(() => null), null, 'no files may be copied before the preflight completes');
    assert.equal(await fs.readFile(first, 'utf8'), 'old-first');
  } finally { holder.kill(); await new Promise(resolve => holder.once('close', resolve)); }
  assert.equal(await fs.readFile(locked, 'utf8'), 'old-locked');
  assert.equal(await run(binary, ['/S']), 0, 'unlocked installation should continue');
  assert.equal(await fs.readFile(marker, 'utf8'), 'started');
  console.log('Preflight passed: locked file stops before writes; releasing it permits installation.');
})().catch(error => { console.error(error); process.exitCode = 1; });
