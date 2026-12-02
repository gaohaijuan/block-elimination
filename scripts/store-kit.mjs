// Cuts the store-poster kit out of the art_gen round (docs/store/benchmark-block-blast.md §5):
//   $ART_ROOT/brand/bb-redo/out/<name>.png  →  $ART_ROOT/brand/bb-redo/kit/<short>.png
// The pieces and the burst are drawn on a flat key colour (magenta #FF00FF, the purple piece on lime #00FF00): that
// colour becomes transparent, the edge pixels have the key's tint taken out, and the result is trimmed to its content
// and padded to a square. The plate is resized to 1080 x 1920 (cover).
// Usage: node scripts/store-kit.mjs [--root <art root>]
import sharp from 'sharp';
import path from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const root = path.join(arg('--root') ?? process.env.ART_ROOT ?? '/home/dev/block-art', 'brand/bb-redo');
const src = path.join(root, 'out'), dst = path.join(root, 'kit');
mkdirSync(dst, { recursive: true });

const KEYED = {
  L_red: ['poster_piece_L_red', 'magenta'], T_purple: ['poster_piece_T_purple', 'lime'], I_blue: ['poster_piece_I_blue', 'magenta'],
  S_green: ['poster_piece_S_green', 'magenta'], O_yellow: ['poster_piece_O_yellow', 'magenta'], burst: ['poster_burst', 'magenta'],
};

/** How strongly a pixel is the key colour, 0 (not at all) to 1 (pure key). */
function keyness(r, g, b, key) {
  // magenta: red and blue high, green low; lime: green high, red and blue low.
  const d = key === 'magenta' ? Math.min(r, b) - g : g - Math.max(r, b);
  return Math.max(0, Math.min(1, (d - 40) / 120));
}

async function cut(name, file, key) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4, r = data[o], g = data[o + 1], b = data[o + 2], k = keyness(r, g, b, key);
    let a = Math.round(255 * (1 - k));
    // Take the key's tint out of the half-keyed edge (despill).
    if (key === 'magenta') { const cap = g + 24; if (r > cap && b > cap) { data[o] = Math.min(r, Math.max(cap, (g + b) / 2 | 0)); data[o + 2] = Math.min(b, Math.max(cap, (r + g) / 2 | 0)); } }
    else { const cap = Math.max(r, b) + 24; if (g > cap) data[o + 1] = cap; }
    if (a < 12) a = 0;
    data[o + 3] = a;
    if (a) { const x = i % w, y = (i / w) | 0; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  if (maxX < 0) throw new Error(`${name}: nothing left after keying`);
  const cw = maxX - minX + 1, ch = maxY - minY + 1, side = Math.max(cw, ch) + 16;
  const trimmed = await sharp(data, { raw: { width: w, height: h, channels: 4 } }).extract({ left: minX, top: minY, width: cw, height: ch }).png().toBuffer();
  await sharp({ create: { width: side, height: side, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: trimmed, left: (side - cw) >> 1, top: (side - ch) >> 1 }]).png().toFile(path.join(dst, `${name}.png`));
  // Edge check: no pixel left that still reads as the key colour.
  const { data: out } = await sharp(path.join(dst, `${name}.png`)).raw().toBuffer({ resolveWithObject: true });
  let left = 0; for (let o = 0; o < out.length; o += 4) if (out[o + 3] > 40 && keyness(out[o], out[o + 1], out[o + 2], key) > 0.3) left++;
  console.log(`${name}: ${cw}x${ch} → ${side}² square, key-coloured pixels left ${left}`);
}

for (const [name, [file, key]] of Object.entries(KEYED)) {
  const f = path.join(src, `${file}.png`);
  if (existsSync(f)) await cut(name, f, key); else console.log(`${name}: ${file}.png not in yet`);
}
const bg = path.join(src, 'poster_bg_mint.png');
if (existsSync(bg)) { await sharp(bg).resize(1080, 1920, { fit: 'cover' }).png().toFile(path.join(dst, 'bg.png')); console.log('bg: 1080x1920'); }
else console.log('bg: poster_bg_mint.png not in yet');
