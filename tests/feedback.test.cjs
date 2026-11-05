const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Service } = require('../electron/service.cjs');
const { DeviceError, friendlyError } = require('../electron/adb.cjs');

const feedback = import('../src/feedback.mjs');
const systemError = 'adb: failed to finalize session\nFailure [INSTALL_FAILED_ABORTED: User rejected permissions]';

test('one rejected installation keeps the same task across progress, IPC error and history', async () => {
  const root = path.join(__dirname, '..', '.build', 'test-temp');
  await fs.mkdir(root, { recursive: true });
  const dataDir = await fs.mkdtemp(path.join(root, 'feedback-'));
  const events = [];
  const service = new Service({ resources: path.resolve(__dirname, '..'), dataDir, downloads: dataDir, progress: event => events.push(event) });
  const error = new DeviceError(friendlyError(systemError), systemError);
  try {
    const source = path.join(dataDir, 'test.apk');
    await fs.writeFile(source, 'fixture');
    service.preview = {
      token: 'fixture-token', source, sourceStat: await fs.stat(source),
      label: '测试安装包', packageName: 'com.example.game', versionCode: '100',
      apks: [{ file: source, relative: 'base.apk', info: { packageName: 'com.example.game', versionCode: '100', minSdk: 23, abis: [] } }],
    };
    service.adb.info = async () => ({ sdk: 36, abis: ['arm64-v8a'] });
    service.adb.packageInfo = async () => ({ versionCode: '99' });
    let attempts = 0;
    service.adb.run = async (args, options) => {
      attempts++;
      assert.equal(args[0], 'install');
      assert.equal(options.serial, 'test-device');
      throw error;
    };
    await assert.rejects(service.install({ serial: 'test-device', token: 'fixture-token' }), error);
    assert.equal(attempts, 1);
    assert.equal(service.busy, false);
    assert.equal(service.history.length, 1);
    assert.equal(events.filter(event => event.state === 'error').length, 1);
    assert.ok(events.every(event => event.id === error.task.id));
    assert.equal(error.task.id, service.history[0].id);
    assert.equal(error.task.detail, systemError);
    assert.match(error.task.message, /授权与安装确认/);
    assert.equal(JSON.parse(await fs.readFile(service.historyFile, 'utf8')).length, 1);

    // Exercise both possible delivery orders of the same IPC payloads.
    const { feedbackFromError, mergeFeedback } = await feedback;
    const ipcError = Object.assign(new Error(error.message), { task: JSON.parse(JSON.stringify(error.task)) });
    const progress = events.at(-1), returned = feedbackFromError(ipcError);
    for (const deliveries of [[progress, returned], [returned, progress]]) {
      const visible = deliveries.reduce(mergeFeedback, null);
      assert.equal(visible.id, error.task.id);
      assert.equal(visible.state, 'error');
      assert.equal(visible.detail, systemError);
    }
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});

test('late progress cannot replace a completed result, and a later task can replace it', async () => {
  const { mergeFeedback } = await feedback;
  for (const state of ['error', 'success', 'warning']) {
    const finished = { id: 'first', state, message: '已结束', detail: '结果详情' };
    assert.deepEqual(mergeFeedback(finished, { id: 'first', state: 'running', message: '准备中' }), finished);
    const later = { id: 'next', state: 'running', message: '新任务' };
    assert.deepEqual(mergeFeedback(finished, later), later);
  }
});

test('validation errors without a task also produce a readable single notice', async () => {
  const { feedbackFromError } = await feedback;
  const notice = feedbackFromError(Object.assign(new Error('安装包已被移动'), { detail: 'ENOENT' }));
  assert.equal(notice.kind, 'notice');
  assert.equal(notice.state, 'error');
  assert.equal(notice.message, '安装包已被移动');
  assert.equal(notice.detail, 'ENOENT');
  assert.equal(notice.percent, null);
  assert.notEqual(notice.id, feedbackFromError(new Error('下一次错误')).id);
});
