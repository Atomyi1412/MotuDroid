import fs from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const platform = process.argv[2] || process.platform;
if (!['win32', 'darwin'].includes(platform)) throw new Error('Only Windows and macOS are packaged.');
const folder = path.join(root, 'vendor', platform);
await fs.mkdir(folder, { recursive: true });
const url = `https://dl.google.com/android/repository/platform-tools-latest-${platform === 'win32' ? 'windows' : 'darwin'}.zip`;
console.log(`Downloading official Android platform-tools (${platform})…`);
const response = await fetch(url, { signal: AbortSignal.timeout(180000) });
if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
const data = Buffer.from(await response.arrayBuffer());
const zip = new AdmZip(data);
for (const entry of zip.getEntries()) {
  if (entry.isDirectory) continue;
  if (!entry.entryName.startsWith('platform-tools/') || entry.entryName.includes('..')) throw new Error('Unexpected archive entry');
  const target = path.join(folder, entry.entryName);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, entry.getData());
  if (platform === 'darwin') await fs.chmod(target, ((entry.header.attr >>> 16) & 0o777) || 0o755);
}
await fs.writeFile(path.join(folder, 'download-info.json'), JSON.stringify({ url, fetchedAt: new Date().toISOString(), sha256: (await import('node:crypto')).createHash('sha256').update(data).digest('hex') }, null, 2));
console.log('ADB ready:', folder);
