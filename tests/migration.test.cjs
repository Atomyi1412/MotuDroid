const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { migrateLegacyData } = require('../electron/migration.cjs');

test('rebrand preserves custom export folder and history without removing original data', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'motudroid-migration-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const legacy = path.join(root, 'DroidDock'), next = path.join(root, 'MotuDroid');
  fs.mkdirSync(legacy);
  const settings = { exportDir: 'E:\\download\\DroidDock', adbPath: 'E:\\tools\\adb.exe' };
  fs.writeFileSync(path.join(legacy, 'settings.json'), JSON.stringify(settings));
  fs.writeFileSync(path.join(legacy, 'history.json'), '[{"kind":"export","file":"old.xapk"}]');
  assert.deepEqual(migrateLegacyData(root, next), ['settings.json', 'history.json']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(next, 'settings.json'))), settings);
  assert.equal(JSON.parse(fs.readFileSync(path.join(next, 'history.json')))[0].file, 'old.xapk');
  assert.ok(fs.existsSync(path.join(legacy, 'settings.json')));
  fs.writeFileSync(path.join(next, 'settings.json'), '{"exportDir":"E:\\\\new"}');
  assert.deepEqual(migrateLegacyData(root, next), []);
  assert.equal(JSON.parse(fs.readFileSync(path.join(next, 'settings.json'))).exportDir, 'E:\\new');
});

test('rebrand ignores corrupt or invalid legacy configuration', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'motudroid-migration-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const legacy = path.join(root, 'DroidDock'), next = path.join(root, 'MotuDroid');
  fs.mkdirSync(legacy);
  fs.writeFileSync(path.join(legacy, 'settings.json'), 'null');
  fs.writeFileSync(path.join(legacy, 'history.json'), '{invalid');
  assert.deepEqual(migrateLegacyData(root, next), []);
  assert.ok(!fs.existsSync(path.join(next, 'settings.json')));
});
