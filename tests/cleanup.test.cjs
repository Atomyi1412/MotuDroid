const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Service } = require('../electron/service.cjs');
async function fixture(fn) {
  const parent = path.resolve(__dirname, '../.build/test-temp'); await fs.mkdir(parent, { recursive: true });
  const dir = await fs.mkdtemp(path.join(parent, 'cleanup-'));
  const service = new Service({ resources: path.resolve(__dirname, '..'), dataDir: dir, downloads: dir });
  try { await fn(service, dir); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
test('cache cleanup removes temporary files and preview, preserves settings, source, exports and history', () => fixture(async (service, dir) => {
  const exported = path.join(dir, 'MotuDroid', 'keep.xapk'), source = path.join(dir, 'keep.ipa');
  await fs.mkdir(path.dirname(exported), { recursive: true }); await fs.writeFile(exported, 'export'); await fs.writeFile(source, 'source');
  await service.saveSettings({ theme: 'green' }); const settings = await fs.readFile(service.settingsFile, 'utf8');
  service.preview = { source, token: 't' }; service.history = [{ id: 'keep' }]; await service.saveHistory();
  await fs.mkdir(path.join(service.tempRoot, 'nested')); await fs.writeFile(path.join(service.tempRoot, 'nested', 'temp'), '12345');
  assert.equal((await service.cleanupInfo()).tempBytes, 5);
  const result = await service.clearData({ cache: true, history: false });
  assert.equal(result.tempBytes, 0); assert.equal(result.previewCleared, true); assert.equal(service.preview, null);
  assert.equal(service.history.length, 1); assert.equal(await fs.readFile(source, 'utf8'), 'source'); assert.equal(await fs.readFile(exported, 'utf8'), 'export'); assert.equal(await fs.readFile(service.settingsFile, 'utf8'), settings);
}));
test('history-only cleanup persists an empty list and retains current preview and temporary files', () => fixture(async service => {
  service.history = [{ id: 'old' }]; service.preview = { token: 'keep' }; await service.saveHistory();
  await fs.writeFile(path.join(service.tempRoot, 'keep'), 'data');
  const result = await service.clearData({ cache: false, history: true });
  assert.equal(result.historyCount, 0); assert.equal(result.previewCleared, false); assert.equal(service.preview.token, 'keep');
  assert.equal(await fs.readFile(path.join(service.tempRoot, 'keep'), 'utf8'), 'data'); assert.deepEqual(JSON.parse(await fs.readFile(service.historyFile, 'utf8')), []);
}));
test('cleanup refuses invalid requests, active operations and an unsafe temporary root', () => fixture(async (service, dir) => {
  for (const options of [null, {}, { cache: 'true', history: false }, { cache: false, history: false }]) await assert.rejects(service.clearData(options), /请选择/);
  service.busy = true; await assert.rejects(service.clearData({ cache: true, history: true }), /正在读取或操作/); service.busy = false;
  service.reading = 1; await assert.rejects(service.clearData({ cache: true, history: false }), /正在读取或操作/); service.reading = 0;
  service.tempRoot = path.join(dir, '..'); await assert.rejects(service.clearData({ cache: true, history: false }), /不安全/); assert.equal(service.busy, false);
}));
test('cleanup never follows a junction or symlink to external data', () => fixture(async (service, dir) => {
  const external = path.join(dir, 'outside'); await fs.mkdir(external); await fs.writeFile(path.join(external, 'keep'), 'data');
  await fs.rm(service.tempRoot, { recursive: true }); await fs.symlink(external, service.tempRoot, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(service.clearData({ cache: true, history: false }), /不安全/);
  assert.equal(await fs.readFile(path.join(external, 'keep'), 'utf8'), 'data');
}));
