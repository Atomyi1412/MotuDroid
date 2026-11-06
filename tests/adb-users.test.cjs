const test = require('node:test');
const assert = require('node:assert/strict');
const { Adb, DeviceError } = require('../electron/adb.cjs');

const serial = 'emulator-5554', pkg = 'com.chaos.planet.gp';
const row = `package:/data/app/game/base.apk=${pkg} versionCode:116 installer=null`;

for (const user of [0, 10]) {
  test(`LDPlayer queries and split verification use actual foreground user ${user}`, async () => {
    const adb = new Adb(), commands = [];
    adb.assertReady = async value => assert.equal(value, serial);
    adb.shell = async (value, command) => {
      assert.equal(value, serial); commands.push(command);
      if (command === 'am get-current-user') return String(user);
      // Reproduce Android 9: "current" lists nothing and pm path fails silently.
      if (command.includes('--user current')) {
        if (command.startsWith('pm path')) throw new DeviceError('No output');
        return '';
      }
      if (command.startsWith(`pm list packages --user ${user} `)) return row;
      if (command === `pm path --user ${user} '${pkg}'`) return 'package:/data/app/game/base.apk\npackage:/data/app/game/split_config.zh.apk';
      throw Error(`Unexpected command: ${command}`);
    };
    const apps = await adb.packages(serial);
    assert.equal(apps.length, 1); assert.equal(apps[0].packageName, pkg); assert.equal(apps[0].versionCode, '116');
    assert.deepEqual(await adb.paths(serial, pkg), ['/data/app/game/base.apk', '/data/app/game/split_config.zh.apk']);
    assert.ok(commands.every(command => !command.includes('--user current')));
  });
}

test('unsupported version-code option retries within the same user', async () => {
  const adb = new Adb(), commands = [];
  adb.assertReady = async () => {};
  adb.shell = async (_serial, command) => {
    commands.push(command);
    if (command === 'am get-current-user') return '10';
    if (command.includes('--show-versioncode')) throw new DeviceError('Unsupported option');
    assert.match(command, /pm list packages --user 10 -3 -f -i$/); return row;
  };
  assert.equal((await adb.packages(serial)).length, 1);
  assert.equal(commands.length, 3);
});

test('an unavailable am command falls back to cmd activity for the current user', async () => {
  const adb = new Adb();
  adb.shell = async (_serial, command) => {
    if (command === 'am get-current-user') throw new DeviceError('Unsupported command');
    assert.equal(command, 'cmd activity get-current-user'); return '12\r\n';
  };
  assert.equal(await adb.currentUser(serial), 12);
});

test('unknown or invalid users never silently query the owner or all users', async () => {
  for (const output of ['', 'current', '-1', '2147483648', '0\n10', '0; echo bad']) {
    const adb = new Adb(), commands = [];
    adb.assertReady = async () => {};
    adb.shell = async (_serial, command) => { commands.push(command); return output; };
    await assert.rejects(adb.packages(serial), /无法确认当前 Android 用户/);
    assert.ok(commands.every(command => !command.startsWith('pm ')));
  }
});

test('a valid empty third-party list stays empty without querying other users', async () => {
  const adb = new Adb(), commands = [];
  adb.assertReady = async () => {};
  adb.shell = async (_serial, command) => {
    commands.push(command);
    if (command === 'am get-current-user') return '10';
    assert.match(command, /--user 10 -3 /); return '';
  };
  assert.deepEqual(await adb.packages(serial), []);
  assert.equal(commands.length, 2);
});

test('an ADB failure without output retains its exit code and command', async () => {
  const adb = new Adb({ customPath: process.execPath });
  await assert.rejects(adb.run(['-e', 'process.exit(7)']), error => {
    assert.match(error.message, /没有返回错误说明/);
    assert.match(error.detail, /退出代码：7/); assert.match(error.detail, /process.exit\(7\)/);
    return true;
  });
});
