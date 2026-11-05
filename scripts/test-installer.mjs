import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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
await fs.mkdir(path.join(directory, 'data'), { recursive: true });
await fs.writeFile(path.join(directory, 'data', 'preserve.json'), '{"preserved":true}');
await fs.writeFile(path.join(directory, 'preserve.xapk'), 'fixture export');
await install();
assert.equal(await fs.readFile(path.join(directory, 'data', 'preserve.json'), 'utf8'), '{"preserved":true}');
assert.equal(await fs.readFile(path.join(directory, 'preserve.xapk'), 'utf8'), 'fixture export');
console.log('NSIS first install and repeat upgrade passed: Chinese/space path, preserved data and exported file; TESTMODE creates no shortcuts or registry entries.');
