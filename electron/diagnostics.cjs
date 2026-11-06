const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pipeline } = require('node:stream/promises');
const yazl = require('yazl');
const { isIos } = require('./ios.cjs');
const { DeviceError } = require('./adb.cjs');

function redactor(identities = []) {
  const replacements = new Map(); let id = 0;
  for (const value of identities) if (typeof value === 'string' && value.length > 2 && !replacements.has(value)) replacements.set(value, `[标识${++id}]`);
  const ordered = [...replacements].sort((a, b) => b[0].length - a[0].length);
  return value => {
    let text = String(value ?? '').slice(0, 16000);
    for (const [key, replacement] of ordered) text = text.split(key).join(replacement);
    return text
      .replace(/\bBearer\s+[^\s"',;]+/gi, 'Bearer [已隐藏]')
      .replace(/((?:token|password|passwd|secret|authorization|api[_-]?key)\s*["']?\s*[:=]\s*["']?)[^\s"',;}]+/gi, '$1[已隐藏]')
      .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)\b/g, '[令牌]')
      .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[邮箱]')
      .replace(/(?:https?|wss?):\/\/[^\s"'<>]+/gi, '[地址]')
      .replace(/[A-Za-z]:[\\/][^\r\n"'<>|]*/g, '[本机路径]')
      .replace(/\\\\[^\r\n"'<>|]+/g, '[共享路径]')
      .replace(/\/(?:Users|home|var|private|tmp|data|sdcard|storage|Applications|Volumes|opt|usr)\/[^\r\n"'<>|]*/g, '[路径]')
      .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g, '[IP]')
      .replace(/\[[a-fA-F0-9:]+\](?::\d+)?/g, '[IP]');
  };
}
async function collectDiagnostics(service, { serial = '', version, runtime = {} }) {
  const probes = {};
  const capture = async (name, action) => { try { probes[name] = { ok: true, value: await action() }; } catch (error) { probes[name] = { ok: false, error: `${error.message}\n${error.detail || ''}`.trim() }; } };
  await Promise.all([
    capture('adb', () => service.adb.run(['version'], { timeout: 5000 })),
    capture('iosTool', () => service.ios.run(['version'], { timeout: 5000 })),
    capture('devices', () => service.devices()),
    ...(serial ? [capture('selectedDevice', () => service.deviceInfo(serial))] : []),
  ]);
  const devices = probes.devices.ok ? probes.devices.value.slice(0, 64) : [];
  const history = service.history.slice(0, 50);
  const identities = [os.hostname(), os.userInfo().username, serial, ...devices.flatMap(v => [v.serial, v.model, ...(v.aliases || [])]), probes.selectedDevice?.value?.model,
    ...history.flatMap(v => [v.serial, v.label, v.packageName])];
  const redact = redactor(identities);
  // Explicit fields only: no files, raw device properties, pairing, app lists,
  // full settings, logcat, process environments or account data.
  const report = {
    schemaVersion: 1, createdAt: new Date().toISOString(),
    application: { name: 'MotuDroid', version, electron: runtime.electron || '', node: runtime.node || process.versions.node, chrome: runtime.chrome || '' },
    host: { platform: process.platform, arch: process.arch, osVersion: os.release() },
    settings: { theme: service.settings.theme, customAdb: Boolean(service.settings.adbPath), automaticUpdates: service.settings.checkForUpdates !== false },
    tools: Object.fromEntries(['adb', 'iosTool'].map(key => [key, { ok: probes[key].ok, output: redact(probes[key].ok ? probes[key].value : probes[key].error) }])),
    devices: devices.map(v => ({ id: redact(v.serial), platform: v.platform || (isIos(v.serial) ? 'ios' : 'android'), state: v.state, emulator: Boolean(v.emulator), message: redact(v.connectionMessage) })),
    discoveryError: probes.devices.ok ? '' : redact(probes.devices.error),
    selectedDevice: !serial ? null : probes.selectedDevice.ok ? {
      id: redact(serial), platform: isIos(serial) ? 'ios' : 'android', os: probes.selectedDevice.value.os || probes.selectedDevice.value.android,
      sdk: probes.selectedDevice.value.sdk, abis: probes.selectedDevice.value.abis,
    } : { id: redact(serial), error: redact(probes.selectedDevice.error) },
    tasks: history.map(item => ({ kind: item.kind, action: item.action, application: redact(item.label), device: redact(item.serial), time: item.time, durationMs: item.duration, state: item.state,
      message: redact(item.message), detail: redact(item.detail), warning: redact(item.warning) })),
    privacy: '设备标识、设备名称、应用名称及包名已替换；路径、地址与常见凭据已遮盖。只包含诊断元数据与最近任务，不包含安装包、应用数据和系统全量日志。',
  };
  const safe = value => Array.isArray(value) ? value.map(safe) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, val]) => [key, safe(val)])) : typeof value === 'string' ? redact(value) : value;
  return safe(report);
}
async function writeDiagnostics(file, report) {
  if (!path.isAbsolute(file) || path.extname(file).toLowerCase() !== '.zip') throw new DeviceError('请选择 ZIP 格式的诊断包保存位置。');
  const zip = new yazl.ZipFile(), pending = file + '.' + require('node:crypto').randomUUID() + '.partial';
  try {
    const done = pipeline(zip.outputStream, fs.createWriteStream(pending, { flags: 'wx' }));
    zip.addBuffer(Buffer.from(JSON.stringify(report, null, 2)), 'diagnostics.json');
    zip.addBuffer(Buffer.from('MotuDroid 诊断包\n\n查看 diagnostics.json，包含版本、工具状态、设备连接与最近 50 条任务。\n设备标识及常见敏感信息已遮盖，不包含安装包、账号或存档。\n错误文本仍可能带有业务信息，分享前请检查内容。\n文件仅保存在本机，不自动上传。\n'), '说明.txt');
    zip.end(); await done;
    await fsp.copyFile(pending, file, fs.constants.COPYFILE_EXCL);
    return (await fsp.stat(file)).size;
  } finally { await fsp.rm(pending, { force: true }); }
}
module.exports = { collectDiagnostics, writeDiagnostics, redactor };
