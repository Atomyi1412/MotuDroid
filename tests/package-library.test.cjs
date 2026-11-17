const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { fixture, serviceAt, apkBuffer } = require('./fixtures.cjs');

test('library persists multiple packages, revalidates selection, deduplicates and removes records only', () => fixture(async dir => {
  const first = path.join(dir, 'first.apk'), second = path.join(dir, 'second.apk');
  await fs.writeFile(first, await apkBuffer({ pkg: 'com.example.first', version: '1' }));
  await fs.writeFile(second, await apkBuffer({ pkg: 'com.example.second', version: '2' }));
  let service = serviceAt(dir);
  const a = await service.addLibraryPackage(first), b = await service.addLibraryPackage(second);
  assert.equal(b.items.length, 2); assert.equal(b.preview.packageName, 'com.example.second');
  assert.notEqual(a.preview.token, b.preview.token);
  await assert.rejects(service.install({ serial: 'device', token: a.preview.token }), /先选择/);
  service = serviceAt(dir);
  assert.equal((await service.libraryList()).length, 2);
  const selected = await service.selectLibraryPackage(a.selectedId);
  assert.equal(selected.preview.packageName, 'com.example.first');
  assert.equal((await service.addLibraryPackage(first)).items.length, 2);
  const remaining = await service.removeLibraryPackage(a.selectedId);
  assert.equal(remaining.length, 1); assert.ok(await fs.stat(first));
  await assert.rejects(service.install({ serial: 'device', token: selected.preview.token }), /先选择/);
  await fs.unlink(second);
  assert.equal((await service.libraryList())[0].missing, true);
  await assert.rejects(service.selectLibraryPackage(b.selectedId), /移动、删除或无法读取/);
  assert.equal((await service.removeLibraryPackage(b.selectedId)).length, 0);
  assert.deepEqual(await service.libraryList(), []);
}));

test('changed package is reparsed on selection and stale install token is rejected', () => fixture(async dir => {
  const file = path.join(dir, 'changed.apk');
  await fs.writeFile(file, await apkBuffer({ pkg: 'com.example.first', version: '1' }));
  const service = serviceAt(dir), added = await service.addLibraryPackage(file);
  await fs.writeFile(file, await apkBuffer({ pkg: 'com.example.second', version: '2' }));
  const updated = await service.selectLibraryPackage(added.selectedId);
  assert.equal(updated.preview.packageName, 'com.example.second');
  assert.equal(updated.items[0].packageName, 'com.example.second');
  await assert.rejects(service.install({ serial: 'device', token: added.preview.token }), /先选择/);
}));
