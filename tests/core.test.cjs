const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { parseDevices, parsePackages, quote, checkPackage, friendlyError } = require('../electron/adb.cjs');
const { safeEntry, chooseApks, obbTarget, writeXapk, walkZip } = require('../electron/packages.cjs');
test('parse devices keeps authorization state and serial binding', () => {
  const rows = parseDevices('List of devices attached\nABC unauthorized usb:1-1\nemulator-5554 device product:test model:Test_Device transport_id:2\n');
  assert.equal(rows[0].state, 'unauthorized'); assert.equal(rows[1].emulator, true); assert.equal(rows[1].serial, 'emulator-5554');
});
test('package list parses real Android output without mistaking installer for app', () => {
  const rows = parsePackages('package:/data/app/~~a==/com.game-XYZ==/base.apk=com.game.demo versionCode:116  installer=com.android.packageinstaller\npackage:/data/app/a/base.apk=com.google.game versionCode:31  installer=com.android.vending');
  assert.equal(rows[0].packageName, 'com.game.demo'); assert.equal(rows[0].installer, 'com.android.packageinstaller'); assert.equal(rows[0].versionCode, '116'); assert.equal(rows[1].googlePlay, true);
});
test('shell input rejects package injection and quotes paths', () => {
  assert.throws(() => checkPackage('com.game; rm -rf /')); assert.equal(checkPackage('com.game_demo.app1'), 'com.game_demo.app1'); assert.equal(quote("a'b"), "'a'\\''b'");
});
test('zip path traversal and absolute paths are rejected', () => {
  for (const entry of ['../evil.apk','/tmp/evil.apk','C:/evil.apk','a\\b.apk','a/../evil.apk','a/./b.apk']) assert.throws(() => safeEntry(entry));
  assert.equal(safeEntry('Android/obb/com.game/main.1.com.game.obb'), 'Android/obb/com.game/main.1.com.game.obb');
});
const apk = (split = '', abis = [], pkg = 'com.game', version = '1') => ({ file: '/tmp/' + (split || 'base') + '.apk', relative: (split || 'base') + '.apk', info: { packageName: pkg, versionCode: version, split, abis, minSdk: 23 } });
test('multi-ABI XAPK selects one supported architecture while retaining language splits', () => {
  const result = chooseApks([apk(), apk('config.arm64_v8a',['arm64-v8a']), apk('config.x86',['x86']), apk('config.zh')], { sdk: 33, abis: ['arm64-v8a','armeabi-v7a'] });
  assert.equal(result.selected.length, 3); assert.equal(result.skipped, 1); assert.ok(!result.selected.some(v => v.info.abis.includes('x86')));
});
test('mixed packages, mixed versions and missing base APK are rejected', () => {
  const device = { sdk: 33, abis: ['arm64-v8a'] };
  assert.throws(() => chooseApks([apk(),apk('config.zh',[],'com.other')],device));
  assert.throws(() => chooseApks([apk(),apk('config.zh',[],'com.game','2')],device));
  assert.throws(() => chooseApks([apk('config.zh')],device));
});
test('Android SDK and ABI incompatibility stop before installation', () => {
  assert.throws(() => chooseApks([apk()],{sdk:22,abis:['arm64-v8a']}));
  assert.throws(() => chooseApks([apk(),apk('config.arm64_v8a',['arm64-v8a'])],{sdk:33,abis:['x86']}));
});
test('OBB destination is restricted to this package directory', () => {
  assert.equal(obbTarget('main.obb',{expansions:[{file:'main.obb',install_path:'Android/obb/com.game/main.obb'}]},'com.game'),'/sdcard/Android/obb/com.game/main.obb');
  assert.throws(() => obbTarget('main.obb',{expansions:[{file:'main.obb',install_path:'Android/obb/com.other/main.obb'}]},'com.game'));
  assert.throws(() => obbTarget('main.obb',{expansions:[{file:'main.obb',install_path:'../../evil.obb'}]},'com.game'));
});
test('streamed XAPK round trip preserves bytes and includes manifest', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'motudroid-test-'));
  try {
    const source=path.join(dir,'base.apk'), output=path.join(dir,'game.xapk'); const expected=Buffer.from('test-package-data'); await fs.writeFile(source,expected);
    await writeXapk(output,[{file:source,relative:'base.apk'}],{package_name:'com.game'});
    const found=[]; await walkZip(output,async(entry,stream)=>{ const parts=[];for await(const part of await stream())parts.push(part); found.push([entry.fileName,Buffer.concat(parts)]); });
    assert.deepEqual(found.find(v=>v[0]==='base.apk')[1],expected);assert.equal(JSON.parse(found.find(v=>v[0]==='manifest.json')[1]).package_name,'com.game');
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
});
test('Android errors provide actionable guidance without uninstalling', () => {
  assert.match(friendlyError('INSTALL_FAILED_UPDATE_INCOMPATIBLE'),/签名/); assert.match(friendlyError('INSTALL_FAILED_VERSION_DOWNGRADE'),/降级/); assert.match(friendlyError('INSTALL_FAILED_USER_RESTRICTED'),/确认/);
});
