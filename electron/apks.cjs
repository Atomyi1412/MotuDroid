// Bounded reader for bundletool 1.18.2 commands.proto / targeting.proto.
// https://github.com/google/bundletool/tree/1.18.2/src/main/proto
// Only SDK / ABI targeting is selected automatically. Other variant dimensions
// fail closed; APK density / language splits are retained as in XAPK imports.
const { DeviceError } = require('./adb.cjs');
const bad = () => new DeviceError('APKS 的 toc.pb 无效或结构不受支持，请重新生成安装包。');
function fields(buffer = Buffer.alloc(0)) {
  if (!Buffer.isBuffer(buffer)) throw bad();
  const result = new Map(); let offset = 0, count = 0;
  const number = () => { let n = 0, multiplier = 1; for (let i = 0; i < 10; i++) { if (offset >= buffer.length) throw bad(); const b = buffer[offset++]; n += (b & 127) * multiplier; if (!Number.isSafeInteger(n)) throw bad(); if (!(b & 128)) return n; multiplier *= 128; } throw bad(); };
  while (offset < buffer.length) {
    if (++count > 100000) throw bad();
    const tag = number(), key = Math.floor(tag / 8), wire = tag % 8;
    if (!key) throw bad(); let value;
    if (wire === 0) value = number();
    else if (wire === 2) { const size = number(); if (size > buffer.length - offset) throw bad(); value = buffer.subarray(offset, offset + size); offset += size; }
    else if (wire === 1 || wire === 5) { offset += wire === 1 ? 8 : 4; if (offset > buffer.length) throw bad(); continue; }
    else throw bad();
    if (!result.has(key)) result.set(key, []); result.get(key).push(value);
  }
  return result;
}
const many = (message, key) => message.get(key) || [];
const one = (message, key) => { const values = many(message, key); if (values.length > 1) throw bad(); return values[0]; };
const nested = (message, key) => fields(one(message, key));
const text = value => { if (!Buffer.isBuffer(value)) throw bad(); return value.toString('utf8'); };
const ABI = { 1: 'armeabi', 2: 'armeabi-v7a', 3: 'arm64-v8a', 4: 'x86', 5: 'x86_64', 6: 'mips', 7: 'mips64', 8: 'riscv64' };
function targeting(buffer, variant = false) {
  const raw = fields(buffer), sdkKey = variant ? 1 : 5, abiKey = variant ? 2 : 1;
  const supported = variant ? [1, 2] : [1, 3, 4, 5];
  const unsupported = [...raw.keys()].some(key => !supported.includes(key));
  const values = (key, parse) => {
    const target = nested(raw, key);
    return { values: many(target, 1).map(v => parse(fields(v))), alternatives: many(target, 2).map(v => parse(fields(v))) };
  };
  return {
    unsupported,
    sdk: values(sdkKey, v => { const min = one(nested(v, 1), 1) ?? 0; if (typeof min !== 'number') throw bad(); return min; }),
    abi: values(abiKey, v => { const abi = ABI[one(v, 1)]; if (!abi) throw bad(); return abi; }),
  };
}
function parseToc(buffer) {
  const root = fields(buffer);
  if (many(root, 3).length || many(root, 6).length) throw new DeviceError('此 APKS 含 Play Asset Delivery 资源包，暂不支持完整安装。请使用开发者提供的设备专用 APK / XAPK。');
  const variants = many(root, 1).map(value => {
    const raw = fields(value), target = targeting(one(raw, 1), true), files = []; let omitted = 0;
    for (const set of many(raw, 2)) {
      const module = fields(set), metadata = nested(module, 1);
      if (one(metadata, 3)) continue; // Instant applications are not installable apps.
      if (one(metadata, 6) === 2 || one(metadata, 2)) { omitted++; continue; }
      if (one(metadata, 5)?.length || [2, 3].includes(one(metadata, 7)) || many(metadata, 8).length) target.unsupported = true;
      for (const description of many(module, 2)) {
        const apk = fields(description);
        if ((!apk.has(3) && !apk.has(4)) || [5, 6, 7, 8, 9].some(key => apk.has(key))) throw new DeviceError('此 APKS 包含非普通应用 APK，暂不支持安装。');
        const apkTarget = targeting(one(apk, 1));
        if (apk.has(4) && (nested(apk, 1).has(3) || nested(apk, 1).has(4))) apkTarget.unsupported = true;
        files.push({ relative: text(one(apk, 2)), targeting: apkTarget });
      }
    }
    return { number: one(raw, 3) ?? 0, targeting: target, files, omitted };
  }).filter(variant => variant.files.length);
  if (!variants.length || variants.length > 128) throw bad();
  return { packageName: root.has(4) ? text(one(root, 4)) : '', variants };
}
function matches(target, device) {
  const { sdk, abi } = target;
  if (sdk.values.length > 1) throw bad();
  const min = sdk.values[0] ?? 0;
  const max = Math.min(...sdk.alternatives.filter(v => v > min), Infinity);
  if (device.sdk < min || device.sdk >= max) return false;
  if (!abi.values.length && !abi.alternatives.length) return true;
  const best = device.abis.find(value => [...abi.values, ...abi.alternatives].includes(value));
  return abi.values.length ? abi.values.includes(best) : !best;
}
function selectVariant(pack, device) {
  if (!pack.variants) return pack.apks;
  const matchesList = pack.variants.filter(v => matches(v.targeting, device)).sort((a, b) => b.number - a.number);
  if (!matchesList.length) throw new DeviceError('APKS 中没有匹配当前 Android 版本与架构的变体。');
  if (matchesList.length > 1 && matchesList[0].number === matchesList[1].number) throw new DeviceError('APKS 变体优先级重复，无法安全选择。');
  const variant = matchesList[0], selected = variant.files.filter(v => matches(v.targeting, device));
  if (variant.targeting.unsupported || selected.some(v => v.targeting.unsupported)) throw new DeviceError('匹配的 APKS 变体含暂不支持的设备定向条件，请用 bundletool 按目标设备提取 APK 后导入。');
  const lookup = new Map(pack.apks.map(apk => [apk.relative, apk]));
  return selected.map(file => { const apk = lookup.get(file.relative); if (!apk) throw bad(); return apk; });
}
module.exports = { parseToc, selectVariant };
