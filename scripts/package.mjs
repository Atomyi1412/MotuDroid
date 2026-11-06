import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { createPackage } from '@electron/asar';
import { downloadArtifact } from '@electron/get';
import AdmZip from 'adm-zip';
import yazl from 'yazl';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [platform = process.platform, arch = process.arch] = process.argv.slice(2);
if (!['win32', 'darwin'].includes(platform) || !['x64', 'arm64'].includes(arch)) throw new Error('Unsupported target');
if (platform === 'darwin' && arch !== 'arm64') throw new Error('Intel Mac (x64) is not supported; use Apple Silicon (arm64).');
const packageInfo = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const runtime = JSON.parse(await fs.readFile(path.join(root, 'node_modules', 'electron', 'package.json'), 'utf8')).version;
const stage = path.join(root, '.build', `package-${platform}-${arch}-${packageInfo.version}`);
const release = path.join(root, 'release'); await fs.mkdir(stage, { recursive: true }); await fs.mkdir(release, { recursive: true });
const buildTemp = path.join(root, '.build', 'downloads'); await fs.mkdir(buildTemp, { recursive: true });
const runtimeCache = path.join(root, '.cache', 'electron');
const runtimeOptions = { cacheRoot: runtimeCache, tempDirectory: buildTemp };
const application = path.join(stage, 'app'); await fs.mkdir(application, { recursive: true });
for (const folder of ['dist', 'electron', 'assets']) await fs.cp(path.join(root, folder), path.join(application, folder), { recursive: true });
for (const file of ['package.json', 'package-lock.json', 'LICENSE']) await fs.copyFile(path.join(root, file), path.join(application, file));
function run(command, args, cwd) { return new Promise((resolve,reject)=>{ const p=spawn(command,args,{cwd,env:{...process.env,npm_config_cache:path.join(root,'.cache','npm'),TEMP:buildTemp,TMP:buildTemp,TMPDIR:buildTemp},stdio:'inherit',shell:false,windowsHide:true});p.on('error',reject);p.on('exit',code=>code===0?resolve():reject(new Error(`${command}: ${code}`))); }); }
const npmCli = process.env.npm_execpath || (process.platform === 'win32' ? path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js') : '');
if (npmCli && fss.existsSync(npmCli)) await run(process.execPath,[npmCli,'ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'],application);
else if (process.platform === 'win32') await run('cmd.exe',['/d','/c','npm.cmd','ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'],application);
else await run('npm',['ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'],application);
const asar = path.join(stage, 'app.asar'); await createPackage(application, asar);
const vendor = path.join(root, 'vendor', platform, 'platform-tools');
if (!fss.existsSync(path.join(vendor, platform === 'win32' ? 'adb.exe' : 'adb'))) throw new Error(`Run npm run tools:${platform === 'win32' ? 'win' : 'mac'} first`);
const iosVendor = path.join(root, 'vendor', platform, 'go-ios');
if (!fss.existsSync(path.join(iosVendor, platform === 'win32' ? 'ios.exe' : 'ios'))) throw new Error(`Run npm run tools:ios:${platform === 'win32' ? 'win' : 'mac'} first`);
async function addDirectory(zip, directory, prefix, macModes = false) {
  for (const entry of await fs.readdir(directory,{withFileTypes:true})) {
    const file=path.join(directory,entry.name), relative=prefix+'/'+entry.name;
    if(entry.isDirectory()) await addDirectory(zip,file,relative,macModes);
    else zip.addFile(file,relative,{mode: macModes && (entry.name==='adb'||entry.name==='ios'||entry.name.endsWith('.command')) ? 0o100755 : 0o100644});
  }
}
async function finishZip(zip, destination) { const stream=fss.createWriteStream(destination); const done=pipeline(zip.outputStream,stream);zip.end();await done; }
const title = `MotuDroid-${packageInfo.version}-${platform === 'win32' ? 'Windows' : 'macOS'}-${arch}`;
console.log('Packaging',title,'with Electron',runtime);
if (platform === 'win32') {
  const folder=path.join(release,title);await fs.mkdir(folder,{recursive:true});
  if (process.platform === 'win32' && arch === process.arch) await fs.cp(path.join(root,'node_modules','electron','dist'),folder,{recursive:true});
  else { const download=await downloadArtifact({version:runtime,platform,arch,artifactName:'electron',...runtimeOptions});new AdmZip(download).extractAllTo(folder,true); }
  await fs.rename(path.join(folder,'electron.exe'),path.join(folder,'MotuDroid.exe'));
  await fs.rm(path.join(folder,'resources','default_app.asar'),{force:true});
  await fs.copyFile(asar,path.join(folder,'resources','app.asar'));
  await fs.cp(vendor,path.join(folder,'resources','vendor',platform,'platform-tools'),{recursive:true});
  await fs.cp(iosVendor,path.join(folder,'resources','vendor',platform,'go-ios'),{recursive:true});
  await fs.copyFile(path.join(root,'README.md'),path.join(folder,'使用说明.txt'));
  await fs.copyFile(path.join(root,'LICENSE'),path.join(folder,'MotuDroid-LICENSE.txt'));
  await fs.cp(path.join(root,'docs'),path.join(folder,'docs'),{recursive:true});
  if (process.platform==='win32') { const {rcedit}=await import('rcedit');await rcedit(path.join(folder,'MotuDroid.exe'),{icon:path.join(root,'assets','icon.ico'),'version-string':{ProductName:'MotuDroid',FileDescription:'MotuDroid Mobile Package Studio',CompanyName:'MotuDroid',OriginalFilename:'MotuDroid.exe'},'file-version':packageInfo.version,'product-version':packageInfo.version}); }
  const zip=new yazl.ZipFile();await addDirectory(zip,folder,title);await finishZip(zip,path.join(release,title+'.zip'));
  console.log('Ready:',folder);
} else {
  const original=await downloadArtifact({version:runtime,platform,arch,artifactName:'electron',...runtimeOptions});
  const source=new AdmZip(original), zip=new yazl.ZipFile();
  for(const entry of source.getEntries()) {
    if(entry.isDirectory || !entry.entryName.startsWith('Electron.app/')) continue;
    const name=entry.entryName.replace(/^Electron\.app\//,'MotuDroid.app/');
    if(name.endsWith('/default_app.asar')) continue;
    let data=entry.getData();
    if(name==='MotuDroid.app/Contents/Info.plist') {
      let plist=data.toString('utf8');
      for(const [key,value] of Object.entries({CFBundleName:'MotuDroid',CFBundleDisplayName:'MotuDroid',CFBundleIdentifier:'com.motudroid.desktop',CFBundleShortVersionString:packageInfo.version,CFBundleVersion:packageInfo.version})) {
        const pattern=new RegExp('(<key>'+key+'</key>\\s*<string>)[^<]*(</string>)');
        if(pattern.test(plist)) plist=plist.replace(pattern,(_m,a,b)=>a+value+b);else plist=plist.replace('</dict>',`<key>${key}</key><string>${value}</string></dict>`);
      }
      data=Buffer.from(plist);
    }
    if(name==='MotuDroid.app/Contents/Resources/electron.icns') data=await fs.readFile(path.join(root,'assets','icon.icns'));
    const mode=((entry.header.attr>>>16)&0xffff)||0o100644;
    zip.addBuffer(data,name,{mode,compress:true});
  }
  zip.addFile(asar,'MotuDroid.app/Contents/Resources/app.asar');
  await addDirectory(zip,vendor,'MotuDroid.app/Contents/Resources/vendor/darwin/platform-tools',true);
  await addDirectory(zip,iosVendor,'MotuDroid.app/Contents/Resources/vendor/darwin/go-ios',true);
  zip.addFile(path.join(root,'README.md'),'使用说明.md');
  zip.addFile(path.join(root,'scripts','mac-first-run.command'),'首次启动.command',{mode:0o100755});
  zip.addFile(path.join(root,'LICENSE'),'MotuDroid-LICENSE.txt');
  await addDirectory(zip,path.join(root,'docs'),'docs');
  await finishZip(zip,path.join(release,title+'.zip'));
}
console.log('Ready:',path.join(release,title+'.zip'));
