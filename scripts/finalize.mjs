import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import AdmZip from 'adm-zip';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const version=JSON.parse(await fsp.readFile(path.join(root,'package.json'),'utf8')).version;
const release=path.join(root,'release');
const prefix=`MotuDroid-${version}-`;
const source=new AdmZip();
for(const file of ['package.json','package-lock.json','tsconfig.json','vite.config.ts','index.html','README.md','CHANGELOG.md','LICENSE','.gitignore','.gitattributes'])source.addLocalFile(path.join(root,file),'MotuDroid');
for(const folder of ['src','electron','scripts','assets','tests','docs','android-helper','.github','packaging'])source.addLocalFolder(path.join(root,folder),'MotuDroid/'+folder);
source.writeZip(path.join(release,prefix+'source.zip'));
const checksums=[];
for(const name of (await fsp.readdir(release)).filter(v=>v.startsWith(prefix)&&/\.(zip|exe|dmg)$/.test(v))) {
  const file=path.join(release,name),entries=name.endsWith('.zip')?new AdmZip(file).getEntries():[];
  if(name.endsWith('.zip')&&!name.includes('source')) {
    if(!entries.some(v=>v.entryName.endsWith('/app.asar')))throw Error('Missing application archive: '+name);
    if(!entries.some(v=>v.entryName.endsWith('docs/device-verification.json')))throw Error('Missing verification report: '+name);
  }
  if(name.includes('macOS')&&name.endsWith('.zip')) {
    if(entries.filter(v=>((v.header.attr>>>16)&0xf000)===0xa000).length!==14)throw Error('Mac framework links missing');
    const main=entries.find(v=>v.entryName==='MotuDroid.app/Contents/MacOS/Electron');
    const adb=entries.find(v=>v.entryName.endsWith('platform-tools/adb'));
    const ios=entries.find(v=>v.entryName.endsWith('go-ios/ios'));
    const first=entries.find(v=>v.entryName==='首次启动.command');
    if([main,adb,ios,first].some(v=>!v||((v.header.attr>>>16)&0o111)!==0o111))throw Error('Mac executable mode missing');
    const cpu=main.getData().readUInt32LE(4);
    if(cpu!==(name.includes('arm64')?0x0100000c:0x01000007))throw Error('Unexpected Mac architecture');
  }
  const hash=crypto.createHash('sha256');for await(const part of fs.createReadStream(file))hash.update(part);
  checksums.push(`${hash.digest('hex')}  ${name}`);
  console.log(name,(await fsp.stat(file)).size,'bytes');
}
await fsp.writeFile(path.join(release,`MotuDroid-${version}-SHA256SUMS.txt`),checksums.join('\n')+'\n');
