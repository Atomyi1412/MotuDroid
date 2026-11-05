// Resolve string resources without Java, aapt, or a device-side helper APK.
function stringPool(data, at) {
  const count = data.readUInt32LE(at + 8), flags = data.readUInt32LE(at + 16), start = data.readUInt32LE(at + 20), header = data.readUInt16LE(at + 2);
  const readLength = (offset, utf8) => {
    const n = utf8 ? data[offset] : data.readUInt16LE(offset);
    const high = utf8 ? 0x80 : 0x8000;
    if (!(n & high)) return [n, offset + (utf8 ? 1 : 2)];
    return [((n & ~high) * (utf8 ? 256 : 65536)) + (utf8 ? data[offset + 1] : data.readUInt16LE(offset + 2)), offset + (utf8 ? 2 : 4)];
  };
  return index => {
    if (index >= count) return '';
    let offset = at + start + data.readUInt32LE(at + header + index * 4);
    if (flags & 0x100) { offset = readLength(offset, true)[1]; const [len, begin] = readLength(offset, true); return data.toString('utf8', begin, begin + len); }
    const [len, begin] = readLength(offset, false); return data.toString('utf16le', begin, begin + len * 2);
  };
}
function resolveResource(data, id) {
  if (typeof id !== 'string' || !id.startsWith('resourceId:')) return typeof id === 'string' ? id : '';
  try {
    const wanted = Number(id.slice(11)), packageId = wanted >>> 24, typeId = (wanted >>> 16) & 255, entryId = wanted & 65535;
    let strings, answer = '';
    const end = Math.min(data.length, data.readUInt32LE(4));
    for (let at = data.readUInt16LE(2); at + 8 <= end;) {
      const kind = data.readUInt16LE(at), size = data.readUInt32LE(at + 4); if (size < 8 || at + size > end) break;
      if (kind === 1) strings = stringPool(data, at);
      if (kind === 0x200 && data.readUInt32LE(at + 8) === packageId) {
        const header = data.readUInt16LE(at + 2), typeOffset = header >= 288 ? data.readUInt32LE(at + 284) : 0;
        for (let child = at + header; child + 8 <= at + size;) {
          const cs = data.readUInt32LE(child + 4); if (cs < 8 || child + cs > at + size) break;
          if (data.readUInt16LE(child) === 0x201 && data[child + 8] + typeOffset === typeId) {
            const flags = data[child + 9], count = data.readUInt32LE(child + 12), hs = data.readUInt16LE(child + 2), start = data.readUInt32LE(child + 16);
            let offset = 0xffffffff;
            if (flags & 1) { for (let i = 0; i < count; i++) if (data.readUInt16LE(child + hs + i * 4) === entryId) offset = data.readUInt16LE(child + hs + i * 4 + 2) * 4; }
            else if (entryId < count) { offset = flags & 2 ? data.readUInt16LE(child + hs + entryId * 2) : data.readUInt32LE(child + hs + entryId * 4); if (flags & 2) offset = offset === 65535 ? 0xffffffff : offset * 4; }
            if (offset !== 0xffffffff) {
              const entry = child + start + offset, es = data.readUInt16LE(entry), ef = data.readUInt16LE(entry + 2);
              if (!(ef & 1) && data[entry + es + 3] === 3 && strings) {
                const value = strings(data.readUInt32LE(entry + es + 4));
                if (value) { answer ||= value; const lang = data.toString('ascii', child + 28, child + 30); if (lang === 'zh') return value; }
              }
            }
          }
          child += cs;
        }
      }
      at += size;
    }
    return answer;
  } catch { return ''; }
}
module.exports = { resolveResource };
