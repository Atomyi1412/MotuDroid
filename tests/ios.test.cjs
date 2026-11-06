const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const AdmZip = require('adm-zip');
const plist = require('plist');
const { Ios, udid, parseJson, appInfo, iosError } = require('../electron/ios.cjs');
const { inspectIpa, parsePlist, compareVersions } = require('../electron/ipa.cjs');
const { Service } = require('../electron/service.cjs');
const serial = 'ios:00008110-000A12345678901E';
async function fixture(fn) {
  const parent = path.resolve(__dirname, '../.build/test-temp'); await fs.mkdir(parent, { recursive: true });
  const dir = await fs.mkdtemp(path.join(parent, 'ios-'));
  try { await fn(dir); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
const metadata = { CFBundleIdentifier: 'com.example.ios', CFBundleName: 'Example', CFBundleDisplayName: '测试应用', CFBundleExecutable: 'Example', CFBundleVersion: '42', CFBundleShortVersionString: '1.2.3', MinimumOSVersion: '15.0', UIDeviceFamily: [1, 2], CFBundleSupportedPlatforms: ['iPhoneOS'] };
async function ipa(dir, change = {}, entries = []) {
  const zip = new AdmZip();
  zip.addFile('Payload/Example.app/Info.plist', Buffer.from(plist.build({ ...metadata, ...change })));
  zip.addFile('Payload/Example.app/Example', Buffer.from('mock executable, not a real signed app'));
  zip.addFile('Payload/Example.app/_CodeSignature/CodeResources', Buffer.from('fixture signature marker'));
  for (const [file, data] of entries) zip.addFile(file, Buffer.from(data));
  const file = path.join(dir, '测试安装包.ipa'); zip.writeZip(file); return file;
}
function serviceAt(dir) { return new Service({ resources: path.resolve(__dirname, '..'), dataDir: dir, downloads: dir }); }

test('IPA metadata parses XML without extracting executable files', () => fixture(async dir => {
  const file = await ipa(dir), info = await inspectIpa(file);
  assert.equal(info.packageName, metadata.CFBundleIdentifier); assert.equal(info.label, '测试应用');
  assert.equal(info.platform, 'ios'); assert.equal(info.type, 'IPA'); assert.equal(info.versionCode, '42');
  assert.equal(info.hasSignature, true); assert.equal(info.hasProfile, false); assert.equal(info.minOS, '15.0');
  assert.deepEqual(await fs.readdir(dir), ['测试安装包.ipa']);
}));
test('binary Info.plist and invalid plist handling', () => {
  const data = Buffer.from('YnBsaXN0MDDVAQIDBAUGBwgJCl8QE0NGQnVuZGxlRGlzcGxheU5hbWVfEBJDRkJ1bmRsZUV4ZWN1dGFibGVfEBJDRkJ1bmRsZUlkZW50aWZpZXJfEBpDRkJ1bmRsZVNob3J0VmVyc2lvblN0cmluZ18QD0NGQnVuZGxlVmVyc2lvbmVOjI/bUjZuBVNVVkJpbmFyeV8QEmNvbS5leGFtcGxlLmJpbmFyeVUxLjIuM1I0MggTKT5TcIKNlKmvAAAAAAAAAQEAAAAAAAAACwAAAAAAAAAAAAAAAAAAALI=', 'base64');
  assert.equal(parsePlist(data).CFBundleIdentifier, 'com.example.binary');
  assert.equal(parsePlist(data).CFBundleDisplayName, '二进制清单');
  assert.throws(() => parsePlist(Buffer.from('garbage')), /Info.plist/);
});
test('IPA rejects simulator payloads, invalid identity, missing build and ambiguous main apps', () => fixture(async dir => {
  for (const change of [{ CFBundleSupportedPlatforms: ['iPhoneSimulator'] }, { CFBundleIdentifier: '../bad' }, { CFBundleVersion: '' }, { CFBundleExecutable: '../Example' }]) await assert.rejects(inspectIpa(await ipa(dir, change)));
  await assert.rejects(inspectIpa(await ipa(dir, {}, [['Payload/Other.app/Info.plist', plist.build(metadata)]])), /唯一/);
}));
test('iOS device IDs and JSON output remain bound to the selected device', async () => {
  assert.equal(udid(serial), serial.slice(4));
  for (const value of ['ios:--all', 'android:abc', 'ios:aaa;echo bad']) assert.throws(() => udid(value));
  assert.deepEqual(parseJson('{"level":"WARN","msg":"test"}\n{"deviceList":[]}\n'), { deviceList: [] });
  const ios = new Ios({ resources: '.', platform: 'win32' });
  ios.run = async (args, options = {}) => {
    if (args[0] === 'list') return JSON.stringify({ deviceList: [serial.slice(4), serial.slice(4)] });
    assert.equal(options.serial, serial); assert.deepEqual(args, ['info', 'lockdown']);
    return JSON.stringify({ DeviceName: '测试 iPhone', ProductVersion: '18.0', ProductType: 'iPhone16,1', CPUArchitecture: 'arm64e' });
  };
  const devices = await ios.devices(); assert.equal(devices.length, 1); assert.equal(devices[0].platform, 'ios'); assert.equal(devices[0].canExport, false); assert.equal(devices[0].model, '测试 iPhone');
});
test('untrusted iOS devices stay visible with an authorization message', async () => {
  const ios = new Ios({ resources: '.' });
  ios.run = async args => { if (args[0] === 'list') return JSON.stringify({ deviceList: [serial.slice(4)] }); throw new Error('请信任此电脑'); };
  const [device] = await ios.devices(); assert.equal(device.state, 'unauthorized'); assert.equal(device.connectionMessage, '请信任此电脑');
});

test('detailed iOS discovery preserves real transport and merges duplicate USB/network entries', async () => {
  const ios = new Ios({ resources: '.' });
  let infoCalls = 0;
  ios.run = async args => {
    if (args[0] === 'list') {
      assert.deepEqual(args, ['list', '--details']);
      return JSON.stringify({ deviceList: [
        { Udid: serial.slice(4), ConnectionType: 'Network' },
        { Udid: serial.slice(4), ConnectionType: 'USB' },
        { Udid: serial.slice(4), ConnectionType: 'Network' },
        { Udid: '00008110-000A12345678902E', ConnectionType: 'Network' },
      ] });
    }
    infoCalls++;
    return JSON.stringify({ DeviceName: 'iPad', ProductVersion: '27.0' });
  };
  const devices = await ios.devices();
  assert.equal(infoCalls, 2); assert.equal(devices.length, 2);
  assert.equal(devices[0].connectionType, 'USB'); assert.equal(devices[1].connectionType, 'Network');
  assert.ok(devices.every(device => device.state === 'device'));
});

test('unknown iOS transport remains unknown and malformed detailed IDs are rejected', async () => {
  const ios = new Ios({ resources: '.' });
  let entries = [serial.slice(4)], denied = false;
  ios.run = async args => {
    if (args[0] === 'list') return JSON.stringify({ deviceList: entries });
    if (denied) throw new Error('请信任此电脑');
    return JSON.stringify({ DeviceName: 'iPad' });
  };
  assert.equal((await ios.devices())[0].connectionType, '');
  entries = [{ Udid: serial.slice(4), ConnectionType: 'Network' }]; denied = true;
  const [device] = await ios.devices();
  assert.equal(device.state, 'unauthorized'); assert.equal(device.connectionType, 'Network');
  for (const entry of [null, {}, { Udid: '--all' }]) {
    entries = [entry]; await assert.rejects(ios.devices(), /标识无效|列表格式无效/);
  }
});
test('iOS app information never presents an export capability or invented size', () => {
  const info = appInfo({ CFBundleIdentifier: 'com.example.ios', CFBundleShortVersionString: '1.2', CFBundleVersion: '42', CFBundleDisplayName: '应用' });
  assert.equal(info.canExport, false); assert.equal(info.size, null); assert.equal(info.googlePlay, false); assert.equal(info.label, '应用');
  assert.equal(appInfo({ StaticDiskUsage: 1234 }).size, 1234);
});
test('Android and iOS discovery tolerate one unavailable transport', () => fixture(async dir => {
  const service = serviceAt(dir);
  service.adb.devices = async () => { throw new Error('ADB unavailable'); };
  service.ios.devices = async () => [{ serial, state: 'device', platform: 'ios' }];
  assert.equal((await service.devices())[0].serial, serial);
  service.adb.devices = async () => [{ serial: 'android', state: 'device' }];
  service.ios.devices = async () => { throw new Error('Apple service unavailable'); };
  assert.equal((await service.devices())[0].platform, 'android'); assert.equal(service.ios.status, 'Apple service unavailable');
}));
test('iOS exports and cross-platform installation are blocked before any device write', () => fixture(async dir => {
  const service = serviceAt(dir); let writes = 0;
  service.ios.install = service.adb.run = async () => { writes++; };
  await assert.rejects(service.exportApp({ serial, packageName: 'com.example.ios' }), /不支持直接导出/);
  service.preview = { token: 't', platform: 'ios' };
  await assert.rejects(service.install({ serial: 'android', token: 't' }), /IPA 只能/);
  service.preview.platform = 'android'; await assert.rejects(service.install({ serial, token: 't' }), /只能安装到安卓/);
  assert.equal(writes, 0); assert.equal(service.history.length, 0);
}));
test('IPA installation requires matching readback, records one result and uses the exact selected device', () => fixture(async dir => {
  const service = serviceAt(dir), file = await ipa(dir), preview = await service.inspect(file);
  let writes = 0;
  service.ios.info = async value => { assert.equal(value, serial); return { os: '18.0', productType: 'iPhone16,1' }; };
  service.ios.install = async (value, source) => { assert.equal(value, serial); assert.equal(source, file); writes++; };
  service.ios.packages = async () => [{ packageName: metadata.CFBundleIdentifier, versionCode: '42', versionName: '1.2.3' }];
  const result = await service.install({ serial, token: preview.token });
  assert.equal(writes, 1); assert.equal(result.state, 'success'); assert.equal(service.history.length, 1);
  service.ios.packages = async () => [{ packageName: metadata.CFBundleIdentifier, versionCode: '41' }];
  await assert.rejects(service.install({ serial, token: preview.token }), /回读不一致/);
  assert.equal(service.history[0].state, 'error'); assert.equal(service.busy, false);
}));
test('IPA source mutation, minimum OS, signature and device family fail before sending an IPA', () => fixture(async dir => {
  const service = serviceAt(dir), file = await ipa(dir), preview = await service.inspect(file); let writes = 0;
  service.ios.info = async () => ({ os: '14.9', productType: 'iPhone16,1' });
  service.ios.install = async () => { writes++; };
  await assert.rejects(service.install({ serial, token: preview.token }), /需要 iOS/);
  service.ios.info = async () => ({ os: '18.0', productType: 'iPhone16,1' });
  service.preview.deviceFamily = [2]; await assert.rejects(service.install({ serial, token: preview.token }), /设备类型/);
  service.preview.deviceFamily = [1]; service.preview.hasSignature = false;
  await assert.rejects(service.install({ serial, token: preview.token }), /签名/);
  service.preview.hasSignature = true; await fs.appendFile(file, 'changed');
  await assert.rejects(service.install({ serial, token: preview.token }), /发生变化/); assert.equal(writes, 0);
}));
test('iOS errors explain trust, signing and installation service requirements', () => {
  assert.match(iosError('InvalidHostID'), /信任/); assert.match(iosError('ApplicationVerificationFailed'), /签名/);
  assert.match(iosError('DeveloperMode'), /开发者模式/); assert.match(iosError('DeviceLocked'), /解锁/);
  assert.equal(compareVersions('18.10', '18.2'), 1); assert.equal(compareVersions('17.0', '17'), 0);
});
