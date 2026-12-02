// Cuts one art_gen picture off its flat key colour (magenta #FF00FF or lime #00FF00): the key becomes transparent, the
// half-keyed edge loses the key's tint, and the result is trimmed and padded to a square.
//   node scripts/key-art.mjs <in.png> <out.png> [magenta|lime]
import sharp from 'sharp';

const [, , input, output, key = 'magenta'] = process.argv;
if (!input || !output) throw new Error('usage: node scripts/key-art.mjs <in.png> <out.png> [magenta|lime]');
const keyness = (r, g, b) => Math.max(0, Math.min(1, ((key === 'magenta' ? Math.min(r, b) - g : g - Math.max(r, b)) - 40) / 120));
const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: w, height: h } = info;
let minX = w, minY = h, maxX = -1, maxY = -1;
for (let i = 0; i < w * h; i++) {
  const o = i * 4, r = data[o], g = data[o + 1], b = data[o + 2];
  let a = Math.round(255 * (1 - keyness(r, g, b)));
  if (key === 'magenta') { const cap = g + 24; if (r > cap && b > cap) { data[o] = Math.min(r, Math.max(cap, (g + b) / 2 | 0)); data[o + 2] = Math.min(b, Math.max(cap, (r + g) / 2 | 0)); } }
  else { const cap = Math.max(r, b) + 24; if (g > cap) data[o + 1] = cap; }
  if (a < 12) a = 0;
  data[o + 3] = a;
  if (a) { const x = i % w, y = (i / w) | 0; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
}
if (maxX < 0) throw new Error('nothing left after keying');
const cw = maxX - minX + 1, ch = maxY - minY + 1, side = Math.max(cw, ch) + 8;
const trimmed = await sharp(data, { raw: { width: w, height: h, channels: 4 } }).extract({ left: minX, top: minY, width: cw, height: ch }).png().toBuffer();
await sharp({ create: { width: side, height: side, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: trimmed, left: (side - cw) >> 1, top: (side - ch) >> 1 }]).png().toFile(output);
console.log(`${output}: ${cw}x${ch} in ${side}x${side}`);
