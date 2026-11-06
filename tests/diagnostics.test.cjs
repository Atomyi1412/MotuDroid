const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { fixture, serviceAt } = require('./fixtures.cjs');
const { walkZip } = require('../electron/packages.cjs');
const { collectDiagnostics, redactor } = require('../electron/diagnostics.cjs');

test('diagnostics allowlists fields, redacts identities, paths, credentials and addresses, and leaves original records intact', () => fixture(async dir => {
  const service = serviceAt(dir), serial = 'private-device-serial', pkg = 'com.private.app';
  service.devices = async () => [{ serial, aliases: ['alternate-device'], model: '小王的手机', state: 'device', platform: 'android', pairingToken: 'NEVER_EXPORT' }];
  service.deviceInfo = async () => ({ android: '14', sdk: 34, abis: ['arm64-v8a'], account: 'NEVER_EXPORT' });
  service.adb.run = async () => 'Android Debug Bridge version 1.0.41\nInstalled as E:\\tools\\adb.exe';
  service.ios.run = async () => { throw new Error('https://user:pass@example.com/secret?token=value'); };
  service.settings.adbPath = 'C:\\Users\\PrivateUser\\adb.exe';
  service.history = [{ kind: 'install', label: '私有应用', packageName: pkg, serial, time: '2026-11-06T08:00:00Z', state: 'error', message: `${pkg}: failed on 小王的手机`, detail: 'private-device-serial alternate-device\nC:\\Users\\PrivateUser\\secret.apk\n/home/alice/file\ntoken=MY_SECRET password="MY_PASSWORD" Bearer MY_BEARER\n127.0.0.1:5555 private@example.com', file: 'NEVER_EXPORT' }];
  const report = await collectDiagnostics(service, { serial, version: '1.4.0' }), text = JSON.stringify(report);
  for (const forbidden of ['private-device-serial', 'alternate-device', pkg, '小王的手机', '私有应用', 'PrivateUser', 'alice', 'MY_SECRET', 'MY_PASSWORD', 'MY_BEARER', '127.0.0.1', 'private@example.com', 'NEVER_EXPORT', 'user:pass']) assert.ok(!text.includes(forbidden), forbidden);
  assert.equal(report.application.version, '1.4.0'); assert.equal(report.tools.iosTool.ok, false); assert.equal(report.selectedDevice.sdk, 34);
  assert.equal(service.history[0].label, '私有应用'); assert.ok(text.includes('failed')); assert.ok(text.includes('1.0.41'));
}));

test('diagnostics export works with all transports offline, has a readable ZIP, refuses overwrite and records a single task result', () => fixture(async dir => {
  const service = serviceAt(dir); service.devices = async () => { throw new Error('offline'); };
  service.adb.run = service.ios.run = async () => { throw new Error('tool unavailable'); };
  const file = path.join(dir, '诊断包.zip'), item = await service.exportDiagnostics({ file });
  assert.equal(item.state, 'success'); assert.ok(item.size > 0); assert.equal(service.history.length, 1);
  const entries = new Map(); await walkZip(file, async (entry, stream) => { const parts = []; for await (const part of await stream()) parts.push(part); entries.set(entry.fileName, Buffer.concat(parts).toString('utf8')); });
  assert.equal(entries.size, 2); const report = JSON.parse(entries.get('diagnostics.json')); assert.equal(report.devices.length, 0); assert.equal(report.selectedDevice, null); assert.equal(report.discoveryError, 'offline');
  assert.ok(entries.get('说明.txt').includes('不自动上传'));
  const before = await fs.readFile(file); await assert.rejects(service.exportDiagnostics({ file })); assert.deepEqual(await fs.readFile(file), before);
  assert.ok(!(await fs.readdir(dir)).some(v => v.endsWith('.partial'))); assert.equal(service.history.length, 2);
  service.reading = 1; await assert.rejects(service.exportDiagnostics({ file: path.join(dir, 'new.zip') }), /正在读取/);
}));

test('redaction handles URLs, UNC paths, macOS paths and common GitHub tokens', () => {
  const clean = redactor()('\\\\server\\share\\file\n/Users/alice/file.zip\nhttps://example.com/private\nghp_ABC1234 github_pat_12345');
  for (const secret of ['server', 'alice', 'example.com', 'ABC1234', '12345']) assert.ok(!clean.includes(secret));
});
