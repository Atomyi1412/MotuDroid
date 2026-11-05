const crypto = require('node:crypto');

async function mergeDeviceAliases(devices, { bootId, sameDevice }) {
  const candidates = devices.filter(v => v.emulator && v.state === 'device');
  const groups = new Map(), merged = new Map();
  // Model names, Android IDs and serial properties may be copied by emulator clones.
  const identities = await Promise.allSettled(candidates.map(v => bootId(v.serial)));
  for (let i = 0; i < candidates.length; i++) {
    const result = identities[i];
    if (result.status !== 'fulfilled' || !/^[a-f0-9-]{36}$/i.test(result.value)) continue;
    const id = result.value.toLowerCase();
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(candidates[i]);
  }
  for (const group of groups.values()) {
    const remaining = [...group];
    while (remaining.length > 1) {
      const first = remaining.shift(), aliases = [first];
      for (let i = remaining.length - 1; i >= 0; i--) {
        let confirmed = false;
        try { confirmed = await sameDevice(first.serial, remaining[i].serial); } catch {}
        if (confirmed) aliases.push(...remaining.splice(i, 1));
      }
      if (aliases.length < 2) continue;
      const preferred = [...aliases].sort((a, b) => Number(/^emulator-\d+$/.test(b.serial)) - Number(/^emulator-\d+$/.test(a.serial)) || a.serial.localeCompare(b.serial))[0];
      const device = { ...preferred, aliases: aliases.map(v => v.serial).sort() };
      for (const alias of aliases) merged.set(alias.serial, device);
    }
  }
  const emitted = new Set(), result = [];
  for (const raw of devices) {
    const device = merged.get(raw.serial) || { ...raw, aliases: [raw.serial] };
    if (!emitted.has(device.serial)) { emitted.add(device.serial); result.push(device); }
  }
  return result;
}

async function verifySharedInstance(adb, first, second, quote) {
  // A fresh nonce confirms shared storage, including when cloned snapshots reuse a boot ID.
  const nonce = crypto.randomBytes(24).toString('hex');
  const file = `/data/local/tmp/motudroid-device-${crypto.randomUUID()}.id`;
  try {
    await adb.shell(first, `umask 077; set -C; printf %s ${quote(nonce)} > ${quote(file)}`, { timeout: 3000 });
    return await adb.shell(second, `cat ${quote(file)}`, { timeout: 3000 }) === nonce;
  } catch { return false; }
  finally { await adb.shell(first, `rm -f ${quote(file)}`, { timeout: 3000 }).catch(() => {}); }
}
module.exports = { mergeDeviceAliases, verifySharedInstance };
