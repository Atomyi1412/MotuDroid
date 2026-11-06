const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { Updater, compare, platformKey, validateManifest, request, installArguments, REPOSITORY } = require('../electron/updater.cjs');
const { Service } = require('../electron/service.cjs');
const payload = Buffer.from('verified installer fixture');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
function manifest(overrides = {}) {
  const data = { schema: 1, version: '1.3.2', mandatory: false, publishedAtUtc: '2026-11-05T08:00:00Z', releaseNotesUrl: `https://github.com/${REPOSITORY}/releases/tag/v1.3.2`, releaseNotes: ['更新说明 <b>只作为文本</b>'], assets: {} };
  for (const [target, suffix] of [['win32-x64', 'Windows-x64-Setup.exe'], ['darwin-arm64', 'macOS-arm64.dmg']]) {
    const fileName = `MotuDroid-1.3.2-${suffix}`;
    data.assets[target] = { target, fileName, sha256: sha(payload), size: payload.length, url: `https://github.com/${REPOSITORY}/releases/download/v1.3.2/${fileName}` };
  }
  return Object.assign(data, overrides);
}
async function fixture(fn, overrides = {}) {
  const parent = path.resolve(__dirname, '../.build/test-temp'); await fs.mkdir(parent, { recursive: true });
  const dir = await fs.mkdtemp(path.join(parent, 'updater-'));
  let config = { checkForUpdates: true, skippedVersion: '' }, launches = 0;
  const events = [];
  const updater = new Updater({ currentVersion: '1.2.1', platform: 'win32', arch: 'x64', directory: path.join(dir, 'downloads'), installDirectory: 'E:\\安装 中文 空格\\MotuDroid', settings: () => config, saveSettings: async patch => Object.assign(config, patch), emit: state => events.push(state), launch: async () => { launches++; }, fetchImpl: async url => new Response(String(url).endsWith('latest.json') ? JSON.stringify(manifest()) : payload), retryDelay: 1, ...overrides });
  try { await fn({ updater, dir, config, events, launches: () => launches }); }
  finally { assert.equal(path.dirname(dir), parent); await fs.rm(dir, { recursive: true, force: true }); }
}
const checkDownload = async updater => { assert.equal((await updater.check()).phase, 'available'); return updater.download(); };

test('version comparison is numeric, rejects malformed versions and unsupported architectures', () => {
  assert.equal(compare('1.10.0', 'v1.9.9'), 1); assert.equal(compare('1.2.1', '1.2.1'), 0); assert.equal(compare('1.0.9', '1.1.0'), -1);
  for (const version of ['1.2', '01.2.3', '-1.2.3', '1.2.3-beta', '1.2.9007199254740992']) assert.throws(() => compare(version, '1.0.0'));
  assert.throws(() => platformKey('win32', 'arm64')); assert.throws(() => platformKey('darwin', 'x64')); assert.throws(() => platformKey('linux', 'x64'));
});
test('manifest validates all platforms and rejects untrusted or mismatched metadata', () => {
  for (const [platform, arch] of [['win32','x64'],['darwin','arm64']]) assert.ok(validateManifest(manifest(), platform, arch).asset);
  const mutations = [d => d.schema = 2, d => d.version = 'v1.3.2', d => d.mandatory = 'false', d => d.publishedAtUtc = '2026-11-05', d => d.releaseNotes = ['x'.repeat(1001)], d => d.releaseNotes = Array(25).fill('x'), d => d.releaseNotesUrl += '?x=1', d => delete d.assets['win32-x64'], ...[
    ['sha256', 'bad'], ['size', 0], ['size', 2 ** 32], ['target','darwin-x64'], ['fileName','../app.exe'],
    ['url', 'https://evil.example/app.exe'], ['url', `https://github.com/${REPOSITORY}/releases/download/v1.2.1/app.exe`],
    ['url', `https://user@github.com/${REPOSITORY}/releases/download/v1.3.2/app.exe`]
  ].map(([key, value]) => d => d.assets['win32-x64'][key] = value)];
  for (const mutate of mutations) { const data = manifest(); mutate(data); assert.throws(() => validateManifest(data, 'win32', 'x64')); }
});
test('redirects allow GitHub asset CDN but reject external destinations before requesting them', async () => {
  const seen = [];
  const response = await request('https://github.com/test', { fetchImpl: async url => { seen.push(url.hostname); return seen.length === 1 ? new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/file?signature=fixture' } }) : new Response('ok'); } });
  assert.equal(await response.text(), 'ok'); assert.equal(seen.length, 2);
  let count = 0;
  await assert.rejects(request('https://github.com/test', { fetchImpl: async () => { count++; return new Response(null, { status: 302, headers: { location: 'https://evil.example/file' } }); } }), /不受信任/);
  assert.equal(count, 1);
});
test('startup switch and skipped version persist, while manual checks override both', () => fixture(async ({updater, config}) => {
  config.checkForUpdates = false; assert.equal((await updater.check()).phase, 'idle');
  assert.equal((await updater.check(true)).phase, 'available'); await updater.dismiss('skip'); assert.equal(config.skippedVersion, '1.3.2');
  config.checkForUpdates = true; assert.equal((await updater.check()).phase, 'idle'); assert.equal((await updater.check(true)).phase, 'available');
  await updater.dismiss('later'); config.skippedVersion = '1.2.9'; assert.equal((await updater.check()).phase, 'available');
}));
test('mandatory release cannot be skipped and same or older versions never prompt', async () => {
  await fixture(async ({updater, config}) => { config.skippedVersion = '1.3.2'; assert.equal((await updater.check()).phase, 'available'); await assert.rejects(updater.dismiss('skip'), /不能跳过/); }, { fetchImpl: async () => new Response(JSON.stringify(manifest({ mandatory: true }))) });
  for (const currentVersion of ['1.3.2','1.4.0']) await fixture(async ({updater}) => assert.equal((await updater.check(true)).phase, 'current'), {currentVersion});
});
test('device work is protected both before and after asynchronous checking', () => fixture(async ({updater}) => {
  let busy = true; updater.isBusy = () => busy; await assert.rejects(updater.check(), /正在进行/);
  busy = false; updater.fetchImpl = async () => { busy = true; return new Response(JSON.stringify(manifest())); };
  assert.equal((await updater.check()).phase, 'failed'); assert.equal(updater.available, null);
}));
test('concurrent checks share one request and cancellation rejects a late result', () => fixture(async ({updater}) => {
  let finish, calls = 0; updater.fetchImpl = () => { calls++; return new Promise(resolve => finish = resolve); };
  const first = updater.check(true); assert.equal((await updater.check(true)).phase, 'checking'); assert.equal(calls, 1);
  updater.cancel(); finish(new Response(JSON.stringify(manifest())));
  assert.equal((await first).phase, 'cancelled'); assert.equal(updater.available, null);
}));
test('a failed new check cannot reuse stale release metadata', () => fixture(async ({updater}) => {
  await updater.check(); updater.fetchImpl = async () => new Response('failure', {status: 503});
  assert.equal((await updater.check(true)).phase, 'failed'); assert.equal(updater.available, null); await assert.rejects(updater.download(), /请先检查/);
}));
test('download without HTTP length uses manifest size, reaches 100 only after hash and installs with original directory', () => fixture(async ({updater, events, launches}) => {
  assert.equal((await checkDownload(updater)).phase, 'ready'); assert.equal(updater.state.total, payload.length);
  assert.equal(await fs.readFile(updater.verifiedFile, 'utf8'), payload.toString());
  assert.ok(events.filter(e => e.phase === 'downloading').every(e => e.percent < 100));
  assert.equal((await updater.check()).phase, 'ready');
  updater.launch = async (file, directory) => { assert.equal(directory, 'E:\\安装 中文 空格\\MotuDroid'); assert.equal(file, updater.verifiedFile); };
  assert.equal((await updater.install()).phase, 'handoff'); assert.equal(launches(), 0);
}));
test('interrupted response resumes at precise byte offset and validates content range', () => fixture(async ({updater}) => {
  let calls = 0;
  updater.fetchImpl = async (url, options) => {
    if (String(url).endsWith('latest.json')) return new Response(JSON.stringify(manifest()));
    if (++calls === 1) return new Response(payload.subarray(0, 7));
    assert.equal(options.headers.Range, 'bytes=7-');
    return new Response(payload.subarray(7), {status:206, headers:{'content-range':`bytes 7-${payload.length-1}/${payload.length}`, 'content-length':String(payload.length-7)}});
  };
  assert.equal((await checkDownload(updater)).phase, 'ready'); assert.equal(calls, 2);
}));
test('server ignoring Range restarts safely and repeated ignored resumes are bounded', async () => {
  for (const repeated of [false,true]) await fixture(async ({updater}) => {
    let count=0; updater.fetchImpl = async url => String(url).endsWith('latest.json') ? new Response(JSON.stringify(manifest())) : new Response(++count === 1 || repeated ? payload.subarray(0,7) : payload);
    assert.equal((await checkDownload(updater)).phase, repeated ? 'failed' : 'ready'); assert.ok(count <= 5);
    if (!repeated) assert.equal(sha(await fs.readFile(updater.verifiedFile)), sha(payload));
  });
});
test('wrong range, wrong size, oversized body, HTTP errors and hash failure never install and remove partial files', async () => {
  for (const response of [() => new Response(payload, {status:206, headers:{'content-range':`bytes 1-${payload.length}/${payload.length+1}`}}), () => new Response(payload, {headers:{'content-length':'1'}}), () => new Response(Buffer.concat([payload,payload])), () => new Response('bad', {status:403}), () => new Response(Buffer.alloc(payload.length))]) await fixture(async ({updater, launches}) => {
    updater.fetchImpl = async url => String(url).endsWith('latest.json') ? new Response(JSON.stringify(manifest())) : response();
    assert.equal((await checkDownload(updater)).phase, 'failed'); assert.deepEqual(await fs.readdir(updater.directory), []); assert.equal(launches(), 0);
    await assert.rejects(updater.install(), /请先下载/);
  });
});
test('empty responses stop after five retries without leaving a partial installer', () => fixture(async ({updater}) => {
  let count = 0; updater.fetchImpl = async url => String(url).endsWith('latest.json') ? new Response(JSON.stringify(manifest())) : (count++, new Response(''));
  assert.equal((await checkDownload(updater)).phase, 'failed'); assert.equal(count, 6); assert.deepEqual(await fs.readdir(updater.directory), []);
}));
test('idle timeout is retried and cancellation during headers aborts without installing', () => fixture(async ({updater, launches}) => {
  let attempts=0;
  updater.fetchImpl = async (url, {signal}) => String(url).endsWith('latest.json') ? new Response(JSON.stringify(manifest())) : (attempts++, new Promise((resolve,reject) => signal.addEventListener('abort', () => reject(signal.reason), {once:true})));
  assert.equal((await checkDownload(updater)).phase, 'failed'); assert.equal(attempts, 6); assert.equal(launches(), 0);
  await updater.check(); const downloading = updater.download();
  while (attempts < 7) await new Promise(resolve => setTimeout(resolve, 1));
  updater.cancel(); assert.equal((await downloading).phase, 'cancelled'); assert.deepEqual(await fs.readdir(updater.directory), []);
}, { idleTimeout: 10 }));
test('filesystem failure and cancellation after receiving data clean up only the current download', async () => {
  await fixture(async ({updater, dir}) => {
    updater.directory = path.join(dir,'not-a-directory'); await fs.writeFile(updater.directory,'keep');
    assert.equal((await checkDownload(updater)).phase,'failed'); assert.equal(await fs.readFile(updater.directory,'utf8'),'keep');
  });
  await fixture(async ({updater, events}) => {
    updater.emit = state => { events.push(state); if (state.phase === 'downloading' && state.downloaded > 0) updater.cancel(); };
    assert.equal((await checkDownload(updater)).phase,'cancelled'); assert.deepEqual(await fs.readdir(updater.directory),[]);
  });
});
test('download finish and installer handoff recheck device activity and file integrity', async () => {
  await fixture(async ({updater, launches}) => {
    updater.emit = state => { if (state.phase === 'verifying') updater.isBusy = () => true; };
    assert.equal((await checkDownload(updater)).phase, 'failed'); assert.equal(launches(), 0); assert.deepEqual(await fs.readdir(updater.directory),[]);
  });
  for (const change of ['tamper','busy','development']) await fixture(async ({updater, launches}) => {
    await checkDownload(updater);
    if (change === 'tamper') await fs.writeFile(updater.verifiedFile, Buffer.alloc(payload.length));
    if (change === 'busy') updater.isBusy = () => true;
    if (change === 'development') updater.packaged = false;
    if (change === 'tamper') assert.equal((await updater.install()).phase, 'failed'); else await assert.rejects(updater.install());
    assert.equal(launches(), 0);
  });
});
test('later removes verified cache and allows a fresh check; Mac handoff reports system errors', async () => {
  await fixture(async ({updater}) => { await checkDownload(updater); await updater.dismiss('later'); assert.deepEqual(await fs.readdir(updater.directory),[]); assert.equal((await updater.check()).phase,'available'); });
  for (const error of ['', '打不开镜像']) await fixture(async ({updater}) => {
    await checkDownload(updater); assert.equal((await updater.install()).phase, error ? 'failed' : 'handoff');
  }, { platform:'darwin', arch:'arm64', openPath:async () => error });
});
test('NSIS directory parameter stays last and unquoted, including spaces and Chinese', () => {
  assert.deepEqual(installArguments('E:\\工具 空格\\MotuDroid'), ['/D=E:\\工具 空格\\MotuDroid']);
  for (const directory of ['relative', 'E:\\bad"path', 'E:\\bad\npath']) assert.throws(() => installArguments(directory));
});
test('update preferences are persistent, validated and retain unrelated settings', () => fixture(async ({dir}) => {
  const options = {resources:path.resolve(__dirname,'..'), dataDir:dir, downloads:dir}; const service = new Service(options);
  assert.equal(service.getSettings().checkForUpdates,true); await service.saveSettings({theme:'green', checkForUpdates:false, skippedVersion:'1.3.2'});
  const restored = new Service(options); assert.equal(restored.settings.theme,'green'); assert.equal(restored.settings.checkForUpdates,false); assert.equal(restored.settings.skippedVersion,'1.3.2');
  await assert.rejects(restored.saveSettings({checkForUpdates:'false'})); await assert.rejects(restored.saveSettings({skippedVersion:'bad'}));
  restored.busy=true; await restored.saveSettings({checkForUpdates:true}); assert.equal(restored.settings.checkForUpdates,true);
}));
