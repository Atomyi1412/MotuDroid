const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture, serviceAt } = require('./fixtures.cjs');
const pkg = 'com.example.fixture', serial = 'test-target';
const request = (action, confirmed = false) => ({ serial, packageName: pkg, action, confirmed });
function mockAndroid(service) {
  service.adb.assertReady = async value => assert.equal(value, serial);
  service.adb.currentUser = async value => { assert.equal(value, serial); return 10; };
  service.adb.packages = async (value, _all, user) => { assert.equal(value, serial); assert.equal(user, 10); return [{ packageName: pkg }]; };
}
test('destructive actions require confirmation and never operate with an invalid action, serial or package', () => fixture(async dir => {
  const service = serviceAt(dir); let writes = 0; service.adb.shell = async () => { writes++; };
  for (const action of ['clear', 'uninstall']) await assert.rejects(service.appAction(request(action)), /先确认/);
  for (const patch of [{ packageName: 'com.x;echo bad' }, { serial: '' }, { serial: 'a\nb' }, { action: '__proto__' }, { action: 'disable' }]) await assert.rejects(service.appAction({ ...request('launch'), ...patch }));
  service.busy = true; await assert.rejects(service.appAction(request('launch')), /已有任务/); service.busy = false;
  service.reading = 1; await assert.rejects(service.appAction(request('launch')), /正在读取/);
  assert.equal(writes, 0); assert.equal(service.history.length, 0);
}));

test('system apps are protected and already removed apps cannot receive operations', () => fixture(async dir => {
  const service = serviceAt(dir); mockAndroid(service); let writes = 0; service.adb.shell = async () => { writes++; };
  service.adb.packages = async (_serial, all) => all ? [{ packageName: pkg }] : [];
  for (const action of ['clear', 'uninstall']) await assert.rejects(service.appAction(request(action, true)), /系统应用/);
  service.adb.packages = async () => [];
  await assert.rejects(service.appAction(request('stop')), /不存在/); assert.equal(writes, 0);
}));

test('launch resolves the exact package entry, then starts it with the current Android user', () => fixture(async dir => {
  const service = serviceAt(dir); mockAndroid(service); const commands = [];
  service.adb.shell = async (value, command) => {
    assert.equal(value, serial); commands.push(command);
    return command.startsWith('cmd package') ? `${pkg}/.MainActivity` : 'Status: ok\nActivity: com.example.fixture/.MainActivity\nComplete';
  };
  assert.equal((await service.appAction(request('launch'))).state, 'success');
  assert.match(commands[0], /resolve-activity.*--user 10/); assert.match(commands[1], /am start --user 10 -W -n 'com.example.fixture\/.MainActivity'/);
  commands.length = 0; service.adb.shell = async (_value, command) => { commands.push(command); return 'com.other.app/.MainActivity'; };
  await assert.rejects(service.appAction(request('launch')), /桌面入口/); assert.equal(commands.length, 1);
}));

test('an application named error does not turn a successful Android launch into a failure', () => fixture(async dir => {
  const service = serviceAt(dir), packageName = 'com.error.app';
  service.adb.assertReady = async () => {};
  service.adb.currentUser = async () => 10;
  service.adb.packages = async () => [{ packageName }];
  service.adb.shell = async (_serial, command) => command.startsWith('cmd package') ? `${packageName}/.Main` : `Starting: Intent { cmp=${packageName}/.Main }\nStatus: ok`;
  assert.equal((await service.appAction({ ...request('launch'), packageName })).state, 'success');
}));

test('stop and clear bind the selected device; zero-exit permission errors produce one failure task', () => fixture(async dir => {
  const service = serviceAt(dir); mockAndroid(service); const progress = []; service.progress = value => progress.push(value);
  service.adb.shell = async (value, command) => { assert.equal(value, serial); assert.equal(command, `am force-stop --user 10 '${pkg}'`); return ''; };
  assert.equal((await service.appAction(request('stop'))).state, 'success');
  service.adb.shell = async (_value, command) => { assert.equal(command, `pm clear --user 10 '${pkg}'`); return 'Success'; };
  assert.equal((await service.appAction(request('clear', true))).state, 'success');
  service.adb.shell = async () => 'Error: java.lang.SecurityException: permission denied';
  const before = service.history.length;
  await assert.rejects(service.appAction(request('clear', true)), error => { assert.equal(error.task.id, service.history[0].id); return true; });
  assert.equal(service.history.length, before + 1); assert.equal(progress.filter(v => v.state === 'error').length, 1); assert.equal(service.busy, false);
}));

test('uninstall is verified by the current installed-app list and never silently falls back to a different command', () => fixture(async dir => {
  const service = serviceAt(dir); mockAndroid(service); let removed = false, commands = 0;
  service.adb.packages = async () => removed ? [] : [{ packageName: pkg }];
  service.adb.shell = async (value, command) => { assert.equal(value, serial); assert.equal(command, `pm uninstall --user 10 '${pkg}'`); removed = true; commands++; return 'Success'; };
  assert.equal((await service.appAction(request('uninstall', true))).state, 'success'); assert.equal(commands, 1);
  removed = false; service.adb.shell = async () => 'Success';
  await assert.rejects(service.appAction(request('uninstall', true)), /回读仍有/);
}));

test('iOS supports selected-device launch, kill and verified uninstall, but rejects data clearing and system removal', () => fixture(async dir => {
  const service = serviceAt(dir), serial = 'ios:00008110-000000000000001E'; let removed = false; const commands = [];
  service.ios.packages = async value => { assert.equal(value, serial); return removed ? [] : [{ packageName: pkg, appType: 'User' }]; };
  service.ios.run = async (args, options) => { assert.equal(options.serial, serial); assert.equal(args[1], pkg); commands.push(args[0]); if (args[0] === 'uninstall') removed = true; return ''; };
  for (const action of ['launch', 'stop', 'uninstall']) assert.equal((await service.appAction({ ...request(action, true), serial })).state, 'success');
  assert.deepEqual(commands, ['launch', 'kill', 'uninstall']);
  await assert.rejects(service.appAction({ ...request('clear', true), serial }), /不支持单独清除/);
  service.ios.packages = async () => [{ packageName: pkg, appType: 'System' }];
  await assert.rejects(service.appAction({ ...request('uninstall', true), serial }), /系统应用/);
  assert.equal(commands.length, 3);
}));
