const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { Service } = require('../electron/service.cjs');
const { writeXapk, hashFile } = require('../electron/packages.cjs');
const { quote } = require('../electron/adb.cjs');
async function main() {
  const [source,target] = process.argv.slice(2);
  if(!source||!target) throw new Error('Usage: node scripts/verify-extra.cjs SOURCE_SERIAL TARGET_SERIAL');
  const root=path.resolve(__dirname,'..'), work=path.join(root,'.build','extra-verification');
  const service=new Service({resources:root,dataDir:path.join(work,'state'),downloads:work,progress:t=>console.log(t.state,t.message)});
  const plainPkg='com.wuziqi.game';
  const plain=await service.exportApp({serial:target,packageName:plainPkg,includeObb:false});assert.ok(plain.file.endsWith('.apk'));
  const parsed=await service.inspect(plain.file);assert.equal(parsed.type,'APK');
  const installed=await service.install({serial:target,token:parsed.token});assert.equal(installed.state,'success');
  // A unique, non-main/patch OBB fixture verifies byte transfer without replacing game assets.
  const fixtureName='motudroid-verification-'+Date.now()+'.obb';
  const fixture=path.join(work,fixtureName), relative=`Android/obb/${plainPkg}/${fixtureName}`, remote='/sdcard/'+relative;
  await fs.writeFile(fixture,Buffer.from('MotuDroid reversible OBB transfer verification\n'));
  const xapk=path.join(work,'obb-fixture.xapk');await fs.rm(xapk,{force:true});
  const checksum=await hashFile(fixture);
  await writeXapk(xapk,[{file:plain.file,relative:'base.apk'},{file:fixture,relative}],{package_name:plainPkg,expansions:[{file:relative,install_location:'EXTERNAL_STORAGE',install_path:relative}],motudroid:{sha256:{[relative]:checksum}}});
  try{
    const pack=await service.inspect(xapk);assert.equal(pack.obbCount,1);
    const result=await service.install({serial:target,token:pack.token});assert.equal(result.state,'success');
    const actual=await service.adb.shell(target,`sha256sum ${quote(remote)}`);assert.equal(actual.split(/\s+/)[0],checksum);
    const out=await service.exportApp({serial:target,packageName:plainPkg,includeObb:true});assert.ok(out.file.endsWith('.xapk'));
    await service.inspect(out.file);assert.equal(service.preview.obbs.length,1);assert.equal(await hashFile(service.preview.obbs[0].file),checksum);
  } finally { await service.adb.shell(target,`rm -f ${quote(remote)}`); }
  const google=(await service.adb.packages(source)).find(v=>v.googlePlay);
  assert.ok(google,'A Google Play app must be available for this verification.');
  const exported=await service.exportApp({serial:source,packageName:google.packageName,includeObb:false});assert.ok(exported.file.endsWith('.xapk'));
  const googlePack=await service.inspect(exported.file);assert.equal(service.preview.manifest.motudroid.installer,'com.android.vending');
  const resultFile=path.join(root,'docs','device-verification.json');const result=JSON.parse(await fs.readFile(resultFile,'utf8'));
  Object.assign(result,{apkSingle:'passed',obbFixtureInstall:true,obbFixtureReexport:true,obbFixtureRemoved:true,googlePlayExport:true,googlePlayPackage:google.packageName,googlePlayApkCount:googlePack.apkCount,obbScope:'temporary synthetic OBB on Android 9; not a real game resource and not tested on Android 16'});
  await fs.writeFile(resultFile,JSON.stringify(result,null,2));
  if(service.preview?.tempDir)await fs.rm(service.preview.tempDir,{recursive:true,force:true});
  console.log('EXTRA VERIFIED',JSON.stringify(result));
}
main().catch(e=>{console.error(e.message,e.detail||'');process.exitCode=1;});
