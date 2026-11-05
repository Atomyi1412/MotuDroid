const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLabels, readLabels } = require('../electron/labels.cjs');

test('localized labels accept only requested packages and remove controls', () => {
  const labels = parseLabels('runtime note\n__MOTUDROID_LABELS__{"com.game":"乱斗星球","com.other":"should not appear","com.chat":"微\\n信"}', ['com.game', 'com.chat']);
  assert.deepEqual(labels, { 'com.game': '乱斗星球', 'com.chat': '微 信' });
});
test('missing or malformed helper output fails explicitly', () => {
  assert.throws(() => parseLabels('permission denied',['com.game']));
  assert.throws(() => parseLabels('__MOTUDROID_LABELS__null',['com.game']));
});
test('helper binds every operation to the chosen device and always removes its file', async () => {
  const calls = [];
  const adb = {
    run: async (args, options) => { calls.push({ args, serial: options.serial }); return ''; },
    shell: async (serial, command) => { calls.push({ command, serial }); if(command.includes('app_process')) return '__MOTUDROID_LABELS__{"com.game":"乱斗星球"}'; return ''; }
  };
  assert.deepEqual(await readLabels(adb,'target-serial',['com.game']),{'com.game':'乱斗星球'});
  assert.ok(calls.every(v=>v.serial==='target-serial'));
  assert.match(calls.at(-1).command,/^rm -f '\/data\/local\/tmp\/motudroid-labels-[a-f0-9-]+\.dex'$/);
});
test('helper cleanup also runs when device query fails', async () => {
  let cleaned = false;
  const adb = {run:async()=>'',shell:async (_serial,command)=>{if(command.includes('app_process')) throw new Error('restricted');if(command.startsWith('rm -f '))cleaned=true;return '';}};
  await assert.rejects(readLabels(adb,'serial',['com.game']),/restricted/);
  assert.equal(cleaned,true);
});
