const fs = require('node:fs/promises');
const path = require('node:path');
const yazl = require('yazl');
const { Service } = require('../electron/service.cjs');
async function fixture(action) {
  const root = path.join(__dirname, '..', '.build', 'test-temp'); await fs.mkdir(root, { recursive: true });
  const dir = await fs.mkdtemp(path.join(root, 'features-'));
  try { return await action(dir); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
const serviceAt = dir => new Service({ resources: path.resolve(__dirname, '..'), dataDir: path.join(dir, 'state'), downloads: dir });
function zipBuffer(entries) {
  const zip = new yazl.ZipFile(); return new Promise((resolve, reject) => {
    const chunks = []; zip.outputStream.on('data', part => chunks.push(part)); zip.outputStream.on('error', reject); zip.outputStream.on('end', () => resolve(Buffer.concat(chunks)));
    for (const [name, data] of entries) zip.addBuffer(Buffer.isBuffer(data) ? data : Buffer.from(data), name);
    zip.end();
  });
}
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const cat = (...b) => Buffer.concat(b.flat());
const chunk = (type, header, body) => cat(u16(type), u16(header), u32(body.length + 8), body);
// Real Android binary XML, consumed by the production APK parser; no mocks.
async function apkBuffer({ split = '', pkg = 'com.example.fixture', version = '42', abi = '' } = {}) {
  const attrs = { package: pkg, versionCode: version, versionName: '1.2', ...(split ? { split } : {}) };
  const strings = [...new Set(['manifest', 'uses-sdk', 'minSdkVersion', 'application', 'label', 'Fixture', '23', ...Object.entries(attrs).flat()])];
  const idx = text => strings.indexOf(text), encoded = strings.map(s => cat(Buffer.from([s.length, Buffer.byteLength(s)]), Buffer.from(s), Buffer.from([0])));
  let offset = 0; const offsets = encoded.map(b => { const start = offset; offset += b.length; return u32(start); });
  const pool = chunk(1, 28, cat(u32(strings.length), u32(0), u32(256), u32(28 + strings.length * 4), u32(0), offsets, encoded));
  const start = (name, values) => chunk(0x102, 16, cat(u32(1), u32(-1), u32(-1), u32(idx(name)), u16(20), u16(20), u16(Object.keys(values).length), u16(0), u16(0), u16(0), Object.entries(values).map(([key, value]) => cat(u32(-1), u32(idx(key)), u32(idx(value)), u16(8), Buffer.from([0, 3]), u32(idx(value))))));
  const end = name => chunk(0x103, 16, cat(u32(1), u32(-1), u32(-1), u32(idx(name))));
  const xml = chunk(3, 8, cat(pool, start('manifest', attrs), start('uses-sdk', { minSdkVersion: '23' }), end('uses-sdk'), start('application', { label: 'Fixture' }), end('application'), end('manifest')));
  return zipBuffer([['AndroidManifest.xml', xml], ...(abi ? [[`lib/${abi}/libfixture.so`, 'fixture']] : [])]);
}
function vint(n) { const bytes = []; do { const v = n % 128; n = Math.floor(n / 128); bytes.push(v | (n ? 128 : 0)); } while (n); return Buffer.from(bytes); }
const pb = (key, value) => typeof value === 'number' ? cat(vint(key * 8), vint(value)) : cat(vint(key * 8 + 2), vint(value.length), value);
const sdk = (value, alternatives = []) => cat(pb(1, pb(1, pb(1, value))), alternatives.map(n => pb(2, pb(1, pb(1, n)))));
const abiTarget = (value, alternatives = []) => cat(pb(1, pb(1, value)), alternatives.map(n => pb(2, pb(1, n))));
function tocBuffer(variants, extra = Buffer.alloc(0)) {
  const messages = variants.map(({ number = 0, min = 21, alternatives = [], files, abi, abiAlternatives = [], targetExtra = Buffer.alloc(0) }) => {
    const target = cat(pb(1, sdk(min, alternatives)), abi ? pb(2, abiTarget(abi, abiAlternatives)) : Buffer.alloc(0), targetExtra);
    const metadata = cat(pb(1, Buffer.from('base')), pb(6, 1));
    const descriptions = files.map(f => pb(2, cat(f.target || Buffer.alloc(0), pb(2, Buffer.from(f.path || f)), pb(f.standalone ? 4 : 3, Buffer.alloc(0)))));
    return pb(1, cat(pb(1, target), pb(2, cat(pb(1, metadata), descriptions)), pb(3, number)));
  });
  return cat(messages, pb(4, Buffer.from('com.example.fixture')), extra);
}
module.exports = { fixture, serviceAt, zipBuffer, apkBuffer, tocBuffer, pb, sdk, abiTarget, cat };
