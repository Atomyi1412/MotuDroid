import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
const root = process.cwd(), version = JSON.parse(await fs.readFile('package.json', 'utf8')).version;
const [platform = process.platform, arch = process.arch] = process.argv.slice(2);
if (platform === 'darwin' && arch !== 'arm64') throw new Error('Intel Mac (x64) is not supported; use Apple Silicon (arm64).');
async function run(command, args) {
  await new Promise((resolve, reject) => { const child = spawn(command, args, { stdio: 'inherit', shell: false }); child.on('error', reject); child.on('exit', code => code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`))); });
}
if (platform === 'win32' && process.platform === 'win32') {
  const source = path.join(root, 'release', `MotuDroid-${version}-Windows-x64`);
  const output = path.join(root, 'release', `MotuDroid-${version}-Windows-x64-Setup.exe`);
  const probeFile = path.join(root, '.build', `installer-files-${version}.nsh`);
  const probes = [];
  async function scan(directory, relative = '') {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const file = path.join(relative, entry.name);
      if (entry.isDirectory()) await scan(path.join(directory, entry.name), file);
      else if (entry.isFile()) {
        if (/["\r\n]/.test(file)) throw new Error(`Unsupported installer file name: ${file}`);
        probes.push(`!insertmacro CheckInstallFile "${file.replace(/\$/g, '$$$$')}"`);
      } else throw new Error(`Unsupported installer entry: ${file}`);
    }
  }
  await scan(source); await fs.mkdir(path.dirname(probeFile), { recursive: true });
  await fs.writeFile(probeFile, probes.join('\n') + '\n');
  const compiler = process.env.NSIS_EXE || 'C:\\Program Files (x86)\\NSIS\\makensis.exe';
  await run(compiler, [`/DVERSION=${version}`, `/DSOURCE=${source}`, `/DOUTPUT=${output}`, `/DICON=${path.join(root, 'assets', 'icon.ico')}`, `/DPROBE_FILE=${probeFile}`, path.join(root, 'packaging', 'windows.nsi')]);
} else if (platform === 'darwin' && process.platform === 'darwin') {
  const stage = path.join(root, '.build', `dmg-${arch}-${version}`); await fs.mkdir(stage, { recursive: true });
  await run('/usr/bin/ditto', ['-x', '-k', path.join(root, 'release', `MotuDroid-${version}-macOS-${arch}.zip`), stage]);
  const app = path.join(stage, 'MotuDroid.app');
  for (const file of ['Contents/Resources/vendor/darwin/platform-tools/adb', 'Contents/Resources/vendor/darwin/go-ios/ios']) await run('/usr/bin/codesign', ['--force', '--sign', '-', path.join(app, file)]);
  await run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', app]);
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  await fs.symlink('/Applications', path.join(stage, 'Applications'));
  // The DMG application is already ad-hoc signed. The ZIP retains its first-run script.
  await fs.rm(path.join(stage, '首次启动.command'));
  await run('/usr/bin/hdiutil', ['create', '-volname', `MotuDroid ${version}`, '-srcfolder', stage, '-ov', '-format', 'UDZO', path.join(root, 'release', `MotuDroid-${version}-macOS-${arch}.dmg`)]);
} else throw new Error('Installers must be built on their native platform');
