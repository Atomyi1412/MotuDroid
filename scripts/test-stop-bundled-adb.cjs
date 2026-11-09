const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const work = path.join(root, '.build', 'adb-stop-test');
const helper = path.join(root, 'packaging', 'stop-bundled-adb.ps1');
function helperRun(target, action) {
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper, action], {
    env: { ...process.env, MOTUDROID_INSTALL_ADB: target }, windowsHide: true, encoding: 'utf8'
  });
}
(async () => {
  const own = path.join(work, 'own', 'adb.exe'), other = path.join(work, 'other', 'adb.exe');
  await fs.mkdir(path.dirname(own), { recursive: true }); await fs.mkdir(path.dirname(other), { recursive: true });
  await fs.copyFile(process.execPath, own); await fs.copyFile(process.execPath, other);
  const start = file => spawn(file, ['-e', 'setInterval(()=>{},1000)', '--', 'fork-server', 'server'], { windowsHide: true, stdio: 'ignore' });
  const one = start(own), two = start(other);
  try {
    let result;
    for (let i = 0; i < 20; i++) { result = helperRun(own, 'detect'); if (result.status === 10) break; await new Promise(resolve => setTimeout(resolve, 150)); }
    assert.equal(result.status, 10, result.stderr); assert.equal(helperRun(other, 'detect').status, 10);
    const stopped = helperRun(own, 'stop'); assert.equal(stopped.status, 0, stopped.stderr);
    assert.equal(helperRun(own, 'detect').status, 0);
    assert.equal(helperRun(other, 'detect').status, 10, 'other ADB server must remain running');
    console.log('ADB cleanup passed: only the selected installation server was stopped.');
  } finally { one.kill(); two.kill(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
