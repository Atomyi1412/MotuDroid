import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artwork = await fs.readFile(path.join(root, 'assets', 'brand-icon.png'));
const source = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><title>MotuDroid</title><image width="1024" height="1024" href="data:image/png;base64,${artwork.toString('base64')}"/></svg>`;
await fs.writeFile(path.join(root, 'assets', 'logo.svg'), source);
const pngs = new Map();
for (const size of [16, 32, 48, 64, 128, 256, 512, 1024]) {
  pngs.set(size, new Resvg(source, { fitTo: { mode: 'width', value: size } }).render().asPng());
}
await fs.writeFile(path.join(root, 'assets', 'icon.png'), pngs.get(1024));
const sizes = [16, 32, 48, 64, 128, 256];
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
  const pos = 6 + i * 16, png = pngs.get(size);
  header[pos] = header[pos + 1] = size === 256 ? 0 : size;
  header.writeUInt16LE(1, pos + 4); header.writeUInt16LE(32, pos + 6);
  header.writeUInt32LE(png.length, pos + 8); header.writeUInt32LE(offset, pos + 12);
  offset += png.length;
});
await fs.writeFile(path.join(root, 'assets', 'icon.ico'), Buffer.concat([header, ...sizes.map(size => pngs.get(size))]));
const chunks = [[128, 'ic07'], [256, 'ic08'], [512, 'ic09'], [1024, 'ic10']].map(([size, type]) => {
  const png = pngs.get(size), entry = Buffer.alloc(8);
  entry.write(type); entry.writeUInt32BE(png.length + 8, 4);
  return Buffer.concat([entry, png]);
});
const icns = Buffer.alloc(8); icns.write('icns'); icns.writeUInt32BE(8 + chunks.reduce((n, v) => n + v.length, 0), 4);
await fs.writeFile(path.join(root, 'assets', 'icon.icns'), Buffer.concat([icns, ...chunks]));
const wordmark = await fs.readFile(path.join(root, 'assets', 'wordmark.svg'));
await fs.writeFile(path.join(root, 'assets', 'wordmark.png'), new Resvg(wordmark, { fitTo: { mode: 'width', value: 1116 } }).render().asPng());
console.log('Created MotuDroid PNG, multi-size ICO, ICNS and SVG wrapper from provided artwork.');
