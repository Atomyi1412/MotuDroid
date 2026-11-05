import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { validateManifest, REPOSITORY } = require('../electron/updater.cjs');
const version = JSON.parse(await fs.readFile('package.json', 'utf8')).version;
const changelog = (await fs.readFile('CHANGELOG.md', 'utf8')).replace(/\r\n/g, '\n');
const section = changelog.split(`## ${version}\n`)[1]?.split('\n## ')[0];
if (!section) throw new Error('Changelog version does not match package');
const notes = section.split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2));
const data = { schema: 1, version, mandatory: false, publishedAtUtc: new Date().toISOString(), releaseNotesUrl: `https://github.com/${REPOSITORY}/releases/tag/v${version}`, releaseNotes: notes, assets: {} };
for (const [target, suffix] of [['win32-x64', 'Windows-x64-Setup.exe'], ['darwin-arm64', 'macOS-arm64.dmg'], ['darwin-x64', 'macOS-x64.dmg']]) {
  const fileName = `MotuDroid-${version}-${suffix}`, buffer = await fs.readFile(path.join('release', fileName));
  data.assets[target] = { target, fileName, url: `https://github.com/${REPOSITORY}/releases/download/v${version}/${fileName}`, sha256: crypto.createHash('sha256').update(buffer).digest('hex'), size: buffer.length };
}
for (const [platform, arch] of [['win32', 'x64'], ['darwin', 'arm64'], ['darwin', 'x64']]) validateManifest(data, platform, arch);
await fs.writeFile('release/latest.json', JSON.stringify(data, null, 2) + '\n');
console.log('Validated update manifest for all three targets:', version);
