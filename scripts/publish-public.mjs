import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const version = JSON.parse(await fs.readFile('package.json', 'utf8')).version;
const repository = 'Atomyi1412/MotuDroid-releases', tag = `v${version}`;
const allowed = [`MotuDroid-${version}-Windows-x64.zip`, `MotuDroid-${version}-Windows-x64-Setup.exe`, ...['arm64','x64'].flatMap(arch => ['zip','dmg'].map(ext => `MotuDroid-${version}-macOS-${arch}.${ext}`))];
const manifest = JSON.parse(await fs.readFile('release/latest.json', 'utf8'));
if (manifest.version !== version) throw new Error('Public manifest version mismatch');
for (const file of allowed) await fs.access(path.join('release', file));
const checksums = (await fs.readFile(`release/MotuDroid-${version}-SHA256SUMS.txt`, 'utf8')).trim().split('\n').filter(line => allowed.includes(line.split('  ')[1]));
if (checksums.length !== 6) throw new Error('Missing public checksums');
const stage = path.resolve('.build', 'public-release'); await fs.mkdir(stage, { recursive: true });
const publicSums = path.join(stage, `MotuDroid-${version}-SHA256SUMS.txt`); await fs.writeFile(publicSums, checksums.join('\n')+'\n');
const gh = args => execFileSync('gh', [...args, '--repo', repository], { stdio: 'inherit' });
// Publish only this explicit allowlist. Source archives and private CI logs never enter it.
gh(['release', 'create', tag, '--draft', '--title', `MotuDroid ${version}`, '--notes-file', 'docs/release-notes.md']);
gh(['release', 'upload', tag, ...allowed.map(file => path.join('release', file)), 'release/latest.json', publicSums]);
gh(['release', 'edit', tag, '--draft=false', '--latest']);
console.log('Published public binaries and update manifest:', repository, tag);
