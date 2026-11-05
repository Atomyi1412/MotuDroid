import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import AdmZip from 'adm-zip';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const platform = process.argv[2] || process.platform;
const targets = {
  win32: { asset: 'win', sha256: '939c6bcaafed183a92afb9f79cc11b1f935fa6389bfc94d3902e3f52c4dff3fe' },
  darwin: { asset: 'mac', sha256: '100f225bfdd039081bcbdaf45029df3e67032673f3e0ca1fa3c050898c230c57' },
};
if (!targets[platform]) throw new Error('Unsupported iOS tools platform');
const { asset, sha256 } = targets[platform], version = 'v1.3.2';
const folder = path.join(root, 'vendor', platform, 'go-ios');
await fs.mkdir(folder, { recursive: true });
const cache = path.join(root, '.cache', 'go-ios');
await fs.mkdir(cache, { recursive: true });
const cached = path.join(cache, `go-ios-${version}-${asset}.zip`);
const url = `https://github.com/danielpaulus/go-ios/releases/download/${version}/go-ios-${asset}.zip`;
let data;
try { data = await fs.readFile(cached); } catch {}
if (!data || crypto.createHash('sha256').update(data).digest('hex') !== sha256) {
  const response = await fetch(url, { signal: AbortSignal.timeout(240000) });
  if (!response.ok) throw new Error(`go-ios download: HTTP ${response.status}`);
  data = Buffer.from(await response.arrayBuffer());
  if (crypto.createHash('sha256').update(data).digest('hex') !== sha256) throw new Error('go-ios checksum mismatch');
  await fs.writeFile(cached, data);
}
const zip = new AdmZip(data);
console.log('Verified go-ios', version, platform, zip.getEntries().map(entry => entry.entryName));
for (const entry of zip.getEntries()) {
  if (entry.isDirectory) continue;
  if (entry.entryName.includes('..') || entry.entryName.startsWith('/') || entry.entryName.includes('\\')) throw new Error('Unsafe go-ios entry');
  const file = path.join(folder, entry.entryName);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, entry.getData());
  if (platform === 'darwin') await fs.chmod(file, 0o755);
}
const license = await fetch(`https://raw.githubusercontent.com/danielpaulus/go-ios/${version}/LICENSE`);
if (!license.ok) throw new Error('Missing go-ios license');
await fs.writeFile(path.join(folder, 'LICENSE.txt'), await license.text());
await fs.writeFile(path.join(folder, 'download-info.json'), JSON.stringify({ version, url, sha256 }, null, 2));
