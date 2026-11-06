const { DeviceError, checkPackage, quote } = require('./adb.cjs');
const { isIos, udid } = require('./ios.cjs');

const ACTIONS = Object.freeze({ launch: '启动', stop: '停止', uninstall: '卸载', clear: '清除应用数据' });
function validateAction({ serial, packageName, action, confirmed } = {}) {
  if (typeof serial !== 'string' || !serial.trim() || /[\x00-\x20]/.test(serial)) throw new DeviceError('请选择有效的设备。');
  if (isIos(serial)) {
    udid(serial);
    if (typeof packageName !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,254}$/.test(packageName)) throw new DeviceError('iOS 应用标识无效。');
  } else checkPackage(packageName);
  if (!Object.hasOwn(ACTIONS, action)) throw new DeviceError('不支持的应用操作。');
  if (['uninstall', 'clear'].includes(action) && confirmed !== true) throw new DeviceError('请先确认应用与设备，以及删除数据的后果。');
  if (isIos(serial) && action === 'clear') throw new DeviceError('iOS 不支持单独清除应用数据。');
}
function checkOutput(output) {
  if (/^\s*(?:Error(?:\s|:)|Failure(?:\s|\[)|Failed\b|Exception\b)|java\.lang\.\w*Exception|Permission Denial|permission denied|not allowed|unable to (?:start|resolve)/im.test(output)) throw new DeviceError('设备未完成应用操作，请查看系统返回。', output);
}
async function operateApp(service, options, report) {
  const { serial, packageName, action } = options;
  report('核对目标应用与设备', 10);
  if (isIos(serial)) {
    const app = (await service.ios.packages(serial, true)).find(app => app.packageName === packageName);
    if (!app) throw new DeviceError('应用已不存在，请刷新列表。');
    if (action === 'uninstall' && app.appType !== 'User') throw new DeviceError('为避免误操作，不支持卸载系统应用。');
    report(`正在${ACTIONS[action]}应用`, 40);
    await service.ios.run([{ launch: 'launch', stop: 'kill', uninstall: 'uninstall' }[action], packageName], { serial, timeout: 60000 });
    if (action === 'uninstall' && (await service.ios.packages(serial, true)).some(app => app.packageName === packageName)) throw new DeviceError('卸载服务已结束，但回读仍有此应用，请刷新后检查。');
  } else {
    await service.adb.assertReady(serial);
    const user = await service.adb.currentUser(serial);
    const installed = await service.adb.packages(serial, true, user);
    if (!installed.some(app => app.packageName === packageName)) throw new DeviceError('应用已不存在，请刷新列表。');
    if (['uninstall', 'clear'].includes(action)) {
      const userApps = await service.adb.packages(serial, false, user);
      if (!userApps.some(app => app.packageName === packageName)) throw new DeviceError('为避免误操作，不支持卸载或清除系统应用数据。');
    }
    const pkg = quote(packageName);
    report(`正在${ACTIONS[action]}应用`, 40);
    if (action === 'launch') {
      const output = await service.adb.shell(serial, `cmd package resolve-activity --brief --user ${user} -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${pkg}`);
      const component = output.split(/\r?\n/).map(v => v.trim()).find(v => /^[a-zA-Z0-9_.]+\/[a-zA-Z0-9_.$]+$/.test(v) && v.split('/')[0] === packageName);
      if (!component) throw new DeviceError('此应用没有可启动的桌面入口，或已被系统停用。', output);
      const result = await service.adb.shell(serial, `am start --user ${user} -W -n ${quote(component)}`, { timeout: 45000 });
      checkOutput(result);
      if (!/Status:\s*ok|Activity not started, intent has been delivered|brought to the front/i.test(result)) throw new DeviceError('系统未返回明确的启动结果。', result);
    } else {
      const command = { stop: `am force-stop --user ${user} ${pkg}`, clear: `pm clear --user ${user} ${pkg}`, uninstall: `pm uninstall --user ${user} ${pkg}` }[action];
      const output = await service.adb.shell(serial, command, { timeout: 60000 });
      checkOutput(output);
      if (action !== 'stop' && !/^Success\s*$/m.test(output)) throw new DeviceError('系统未返回明确的操作成功结果。', output);
      if (action === 'uninstall' && (await service.adb.packages(serial, true, user)).some(app => app.packageName === packageName)) throw new DeviceError('系统返回成功，但回读仍有此应用，请检查当前用户。');
    }
  }
  service.detailsCache.clear(); service.packageLabels.delete(`${serial}:${packageName}`);
  return { message: `${ACTIONS[action]}指令已完成${action === 'uninstall' ? '，已核对应用列表' : ''}`, packageName, action, platform: isIos(serial) ? 'ios' : 'android' };
}
module.exports = { ACTIONS, validateAction, operateApp };
