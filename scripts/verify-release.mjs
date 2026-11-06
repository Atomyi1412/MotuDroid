import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { extractFile } from '@electron/asar';
import AdmZip from 'adm-zip';
const root = process.cwd(), version = JSON.parse(await fs.readFile('package.json', 'utf8')).version;
const release = path.join(root, 'release'), prefix = `MotuDroid-${version}-`;
const files = (await fs.readdir(release)).filter(name => name.startsWith(prefix) && name.endsWith('.zip'));
const complete = process.argv.includes('--complete');
if (complete) assert.equal(files.length, 3, 'Two platform archives and one source archive required');
else assert.ok(files.some(name => !name.includes('source')), 'No platform archive');
const temporary = path.join(root, '.build', 'verify'); await fs.mkdir(temporary, { recursive: true });
for (const file of files) {
  const zip = new AdmZip(path.join(release, file));
  if (file.includes('source')) {
    for (const name of ['src/main.tsx', 'src/CleanupDialog.tsx', 'electron/ios.cjs', 'electron/ipa.cjs', 'electron/updater.cjs', 'src/UpdateDialog.tsx', 'CHANGELOG.md', '.github/workflows/build.yml', 'tests/cleanup.test.cjs', 'tests/ios.test.cjs']) assert.ok(zip.getEntry('MotuDroid/' + name), name);
    continue;
  }
  const mac = file.includes('macOS'), entries = zip.getEntries();
  const resource = mac ? 'MotuDroid.app/Contents/Resources/' : `${prefix}Windows-x64/resources/`;
  const asar = path.join(temporary, file + '.asar');
  await fs.writeFile(asar, zip.getEntry(resource + 'app.asar').getData());
  try {
    const read = name => extractFile(asar, path.normalize(name));
    assert.equal(JSON.parse(read('package.json')).version, version);
    for (const name of ['electron/ios.cjs', 'electron/ipa.cjs', 'electron/updater.cjs', 'electron/app-actions.cjs', 'electron/apks.cjs', 'electron/diagnostics.cjs', 'assets/themes.json']) assert.ok(read(name).length, name);
    assert.ok(read('electron/updater.cjs').toString().includes('Atomyi1412/MotuDroid-releases'));
    const html = read('dist/index.html').toString();
    const assets = [...html.matchAll(/(?:src|href)="\.\/([^\"]+)"/g)].map(match => 'dist/' + match[1]);
    for (const name of assets) assert.ok(read(name).length, name);
    const bundle = read(assets.find(name => name.endsWith('.js'))).toString();
    for (const text of ['清理数据', '确认清理', 'IPA', 'Bundle ID', 'summary-directory-button', '请切换到 iPhone / iPad', '启动时检查更新', '跳过此版本', 'update-download', '强行停止', '卸载应用', '导出诊断包', 'APKS', 'APKM']) assert.ok(bundle.includes(text), text);
    assert.deepEqual(JSON.parse(read('assets/themes.json')), JSON.parse(await fs.readFile('assets/themes.json', 'utf8')));
  } finally { await fs.rm(asar); }
  const ios = zip.getEntry(resource + `vendor/${mac ? 'darwin/go-ios/ios' : 'win32/go-ios/ios.exe'}`);
  assert.ok(ios, 'Missing iOS CLI'); assert.ok(zip.getEntry(resource + `vendor/${mac ? 'darwin' : 'win32'}/go-ios/LICENSE.txt`));
  if (mac) {
    assert.equal(entries.filter(entry => ((entry.header.attr >>> 16) & 0xf000) === 0xa000).length, 14);
    const executable = zip.getEntry('MotuDroid.app/Contents/MacOS/Electron'), adb = zip.getEntry(resource + 'vendor/darwin/platform-tools/adb'), first = zip.getEntry('首次启动.command');
    for (const entry of [executable, adb, ios, first]) assert.equal((entry.header.attr >>> 16) & 0o111, 0o111, entry.entryName);
    assert.equal(executable.getData().readUInt32LE(4), 0x0100000c);
    const universal = ios.getData(); assert.equal(universal.readUInt32BE(0), 0xcafebabe);
    const cpus = Array.from({ length: universal.readUInt32BE(4) }, (_, i) => universal.readUInt32BE(8 + i * 20));
    assert.ok(cpus.includes(0x0100000c) && cpus.includes(0x01000007), 'iOS CLI must include Intel and Apple Silicon');
    assert.ok(zip.getEntry('MotuDroid.app/Contents/Info.plist').getData().toString().includes(`<string>${version}</string>`));
  } else {
    const executable = zip.getEntry(`${prefix}Windows-x64/MotuDroid.exe`).getData();
    assert.equal(executable.toString('ascii', 0, 2), 'MZ'); assert.equal(executable.readUInt16LE(executable.readUInt32LE(0x3c) + 4), 0x8664);
  }
  console.log('Verified', file);
}
if (complete) {
  const lines = (await fs.readFile(path.join(release, prefix + 'SHA256SUMS.txt'), 'utf8')).trim().split('\n');
  assert.equal(lines.length, 5);
  for (const line of lines) { const [hash, file] = line.split('  '); assert.equal(crypto.createHash('sha256').update(await fs.readFile(path.join(release, file))).digest('hex'), hash, file); }
  console.log('Verified complete release checksums');
  const { createRequire } = await import('node:module');
  const { validateManifest } = createRequire(import.meta.url)('../electron/updater.cjs');
  const manifest = JSON.parse(await fs.readFile(path.join(release, 'latest.json'), 'utf8'));
  assert.equal(manifest.version, version);
  for (const [platform, arch] of [['win32','x64'],['darwin','arm64']]) {
    const {asset} = validateManifest(manifest, platform, arch);
    const data = await fs.readFile(path.join(release, asset.fileName));
    assert.equal(data.length, asset.size); assert.equal(crypto.createHash('sha256').update(data).digest('hex'), asset.sha256);
  }
}
