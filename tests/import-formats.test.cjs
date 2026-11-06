const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { fixture, serviceAt, zipBuffer, apkBuffer, tocBuffer, pb, abiTarget, cat } = require('./fixtures.cjs');
const { inspectPackage, chooseApks } = require('../electron/packages.cjs');
const { parseToc, selectVariant } = require('../electron/apks.cjs');
const device = { sdk: 33, abis: ['arm64-v8a', 'armeabi-v7a'] };
async function archive(dir, name, entries) { const file = path.join(dir, name); await fs.writeFile(file, await zipBuffer(entries)); return file; }

test('APKM imports real binary APK manifests and installs only the compatible ABI on the selected device', () => fixture(async dir => {
  const service = serviceAt(dir), file = await archive(dir, 'example.apkm', [
    ['info.json', JSON.stringify({ pname: 'com.example.fixture' })], ['base.apk', await apkBuffer()],
    ['split_config.arm64_v8a.apk', await apkBuffer({ split: 'config.arm64_v8a', abi: 'arm64-v8a' })],
    ['split_config.x86.apk', await apkBuffer({ split: 'config.x86', abi: 'x86' })],
    ['split_config.zh.apk', await apkBuffer({ split: 'config.zh' })],
  ]);
  const preview = await service.inspect(file); assert.equal(preview.type, 'APKM'); assert.equal(preview.apkCount, 4); assert.equal(preview.packageName, 'com.example.fixture');
  assert.equal(preview.versionCode, '42'); assert.equal(preview.label, 'Fixture'); assert.equal(preview.minSdk, 23); assert.equal(preview.apks, undefined);
  service.adb.info = async serial => { assert.equal(serial, 'target'); return device; };
  service.adb.packageInfo = async () => ({ versionCode: '42', versionName: '1.2' });
  service.adb.paths = async () => ['base.apk', 'arm.apk', 'zh.apk'];
  service.adb.run = async (args, options) => { assert.equal(options.serial, 'target'); assert.deepEqual(args.slice(0, 2), ['install-multiple', '-r']); assert.equal(args.length, 5); assert.ok(!args.some(v => /x86/.test(v))); return 'Success'; };
  assert.equal((await service.install({ serial: 'target', token: preview.token })).state, 'success');
}));

test('bundletool APKS selects one SDK variant and one ABI using toc.pb, never mixing standalone and split variants', () => fixture(async dir => {
  const files = [
    ['standalones/old.apk', await apkBuffer()], ['splits/old-base.apk', await apkBuffer()], ['splits/new-base.apk', await apkBuffer()],
    ['splits/new-arm.apk', await apkBuffer({ split: 'config.arm64_v8a', abi: 'arm64-v8a' })], ['splits/new-x86.apk', await apkBuffer({ split: 'config.x86', abi: 'x86' })],
  ];
  const toc = tocBuffer([
    { number: 0, min: 1, alternatives: [21, 30], files: [{ path: files[0][0], standalone: true }] },
    { number: 1, min: 21, alternatives: [1, 30], files: [files[1][0]] },
    { number: 2, min: 30, alternatives: [1, 21], files: [files[2][0], { path: files[3][0], target: pb(1, pb(1, abiTarget(3, [4]))) }, { path: files[4][0], target: pb(1, pb(1, abiTarget(4, [3]))) }] },
  ]);
  const file = await archive(dir, 'all.apks', [['toc.pb', toc], ...files]);
  const pack = await inspectPackage(file, dir); assert.equal(pack.variantCount, 3);
  const result = chooseApks(selectVariant(pack, device), device); assert.deepEqual(result.selected.map(v => v.relative), ['splits/new-base.apk', 'splits/new-arm.apk']);
  assert.deepEqual(selectVariant(pack, { ...device, sdk: 25 }).map(v => v.relative), ['splits/old-base.apk']);
  assert.equal(selectVariant(pack, { ...device, sdk: 19 })[0].relative, 'standalones/old.apk');
  const service = serviceAt(dir), preview = await service.inspect(file);
  assert.equal(preview.variants, undefined); assert.equal(preview.variantCount, 3);
  service.adb.info = async () => device;
  service.adb.packageInfo = async () => ({ versionCode: '42', versionName: '1.2' });
  service.adb.paths = async () => ['base.apk', 'config.arm64.apk'];
  service.adb.run = async (args, options) => {
    assert.equal(options.serial, 'target'); assert.equal(args.length, 4);
    assert.ok(args[2].endsWith('new-base.apk')); assert.ok(args[3].endsWith('new-arm.apk')); return 'Success';
  };
  assert.equal((await service.install({ serial: 'target', token: preview.token })).state, 'success');
}));

test('APKS variant ABI alternatives and unsupported targeting fail safely, including PAD', () => {
  const toc = parseToc(tocBuffer([{ abi: 3, abiAlternatives: [4], files: ['base.apk'] }]));
  const pack = { variants: toc.variants, apks: [{ relative: 'base.apk' }] };
  assert.throws(() => selectVariant(pack, { sdk: 33, abis: ['x86'] }), /没有匹配/);
  const unsupported = parseToc(tocBuffer([{ files: ['base.apk'], targetExtra: pb(5, Buffer.alloc(0)) }]));
  assert.throws(() => selectVariant({ ...pack, variants: unsupported.variants }, device), /定向条件/);
  assert.throws(() => parseToc(tocBuffer([], pb(3, Buffer.alloc(0)))), /Asset Delivery/);
  assert.throws(() => parseToc(Buffer.from([10, 100, 1])), /toc.pb/);
  assert.throws(() => parseToc(Buffer.alloc(20, 128)), /toc.pb/);
});

test('archive imports reject mixed identities, duplicate files, duplicate split IDs, missing toc files and ambiguous bases, cleaning staging', () => fixture(async dir => {
  const base = await apkBuffer(), other = await apkBuffer({ split: 'config.zh', pkg: 'com.other.app' });
  const cases = [
    ['mixed.apkm', [['base.apk', base], ['other.apk', other]], /包名或版本/],
    ['duplicate.apkm', [['base.apk', base], ['BASE.apk', base]], /重复文件/],
    ['ambiguous.apks', [['base.apk', base], ['other.apk', base]], /唯一/],
    ['missing.apks', [['toc.pb', tocBuffer([{ files: ['missing.apk'] }])], ['base.apk', base]], /缺失/],
    ['bad.apks', [['toc.pb', Buffer.from('invalid')], ['base.apk', base]], /toc.pb/],
  ];
  for (const [name, entries, error] of cases) {
    await assert.rejects(inspectPackage(await archive(dir, name, entries), dir), error);
    assert.ok(!(await fs.readdir(dir)).some(v => v.startsWith('import-')));
  }
  const split = await apkBuffer({ split: 'config.zh' });
  const pack = await inspectPackage(await archive(dir, 'duplicates.apkm', [['base.apk', base], ['a.apk', split], ['b.apk', split]]), dir);
  assert.throws(() => chooseApks(pack.apks, device), /重复的拆分包/);
}));
