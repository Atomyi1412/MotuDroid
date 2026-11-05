const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Service } = require('../electron/service.cjs');
const { apkInfo, hashFile } = require('../electron/packages.cjs');
async function main() {
  const [source, target, pkg = 'com.chaos.planet.gp'] = process.argv.slice(2);
  if (!source || !target) throw new Error('Usage: node scripts/verify-device.cjs SOURCE_SERIAL TARGET_SERIAL [PACKAGE]');
  const root = path.resolve(__dirname, '..'), work = path.join(root, '.build', 'device-verification');
  const service = new Service({ resources: root, dataDir: path.join(work, 'state'), downloads: work, progress: task => console.log(task.state, task.message) });
  const apps = await service.adb.packages(source); assert.ok(apps.some(v => v.packageName === pkg));
  const details = await service.details(source, pkg); assert.ok(details.splitCount > 1);
  const exported = await service.exportApp({ serial: source, packageName: pkg, includeObb: true }); assert.ok(exported.file.endsWith('.xapk'));
  const original = await service.inspect(exported.file); assert.equal(original.apkCount, details.splitCount);
  const install = await service.install({ serial: target, token: original.token }); assert.equal(install.state, 'success');
  const copied = await service.exportApp({ serial: target, packageName: pkg, includeObb: true });
  const sourceHashes = { ...service.preview.manifest.motudroid.sha256 };
  await service.inspect(copied.file); assert.deepEqual(service.preview.manifest.motudroid.sha256, sourceHashes);
  // Exercise the single-APK install path with an existing non-destructive package.
  const singleApps = await service.adb.packages(target);
  let single;
  for (const candidate of singleApps.filter(v => /ldmnq|leidian|ldstore/.test(v.packageName))) {
    const d = await service.details(target, candidate.packageName);
    if (d.splitCount === 1 && !d.googlePlay) { single = d; break; }
  }
  const checks = { splitApkExport: true, xapkParse: true, xapkInstall: true, reexportHashesIdentical: true, apkSingle: 'not-tested', sourceAndroid: (await service.adb.info(source)).android, targetAndroid: (await service.adb.info(target)).android, packageName: pkg, version: details.versionName, splitCount: details.splitCount };
  if (single) {
    const result = await service.exportApp({ serial: target, packageName: single.packageName, includeObb: false }); assert.ok(result.file.endsWith('.apk'));
    const info = await service.inspect(result.file); assert.equal(info.type, 'APK');
    const installed = await service.install({ serial: target, token: info.token }); assert.equal(installed.state, 'success');
    checks.apkSingle = 'passed';
  }
  await fs.writeFile(path.join(root, 'docs', 'device-verification.json'), JSON.stringify(checks, null, 2));
  if (service.preview?.tempDir) await fs.rm(service.preview.tempDir, {recursive:true,force:true});
  console.log('VERIFIED', JSON.stringify(checks));
}
main().catch(error => { console.error(error.message, error.detail || ''); process.exitCode = 1; });
