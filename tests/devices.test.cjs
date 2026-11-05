const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeDeviceAliases, verifySharedInstance } = require('../electron/devices.cjs');
const { quote } = require('../electron/adb.cjs');
const id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const device = serial => ({ serial, state: 'device', model: 'Same emulator model', emulator: true });

test('confirmed TCP and emulator connections appear once, with native serial preferred', async () => {
  const rows = await mergeDeviceAliases([device('127.0.0.1:5555'),device('emulator-5554')],{bootId:async()=>id,sameDevice:async()=>true});
  assert.equal(rows.length,1); assert.equal(rows[0].serial,'emulator-5554'); assert.deepEqual(rows[0].aliases,['127.0.0.1:5555','emulator-5554']);
});
test('same model multi-instance devices remain separate when boot identities differ', async () => {
  let probed=false;
  const rows=await mergeDeviceAliases([device('emulator-5554'),device('emulator-5556')],{bootId:async serial=>serial.endsWith('4')?id:'bbbbbbbb-cccc-dddd-eeee-ffffffffffff',sameDevice:async()=>{probed=true;return true;}});
  assert.equal(rows.length,2);assert.equal(probed,false);
});
test('cloned boot identities never merge without a shared fresh nonce', async () => {
  const rows=await mergeDeviceAliases([device('emulator-5554'),device('emulator-5556')],{bootId:async()=>id,sameDevice:async()=>false});assert.equal(rows.length,2);
});
test('offline and unauthorized devices are kept separate and never probed', async () => {
  let probes=0;
  const rows=await mergeDeviceAliases([{...device('emulator-5554'),state:'offline'},device('127.0.0.1:5555'),{serial:'USB',state:'unauthorized',emulator:false}],{bootId:async()=>{probes++;return id;},sameDevice:async()=>true});
  assert.equal(rows.length,3);assert.equal(probes,1);
});
test('failed identity reads keep visible connections instead of hiding a device', async () => {
  const rows=await mergeDeviceAliases([device('emulator-5554'),device('emulator-5556')],{bootId:async()=>{throw Error('denied');},sameDevice:async()=>true});assert.equal(rows.length,2);
});
test('shared instance proof uses an exact nonce and cleans up its own file', async () => {
  let nonce,cleaned=false;
  const adb={shell:async(serial,command)=>{if(command.includes('printf %s'))nonce=command.match(/printf %s '([a-f0-9]+)'/)[1];else if(command.startsWith('cat '))return nonce;else if(command.startsWith('rm -f '))cleaned=true;return '';}};
  assert.equal(await verifySharedInstance(adb,'first','second',quote),true);assert.equal(cleaned,true);
});
test('instance proof fails safely and cleans up when the other connection cannot read it', async () => {
  let cleaned=false;const adb={shell:async(_serial,command)=>{if(command.startsWith('cat '))throw Error('not found');if(command.startsWith('rm -f '))cleaned=true;return '';}};
  assert.equal(await verifySharedInstance(adb,'first','second',quote),false);assert.equal(cleaned,true);
});
