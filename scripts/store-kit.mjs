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

// The chosen logo (owner 12-02: logo A) off its flat cream backdrop: a flood from the picture's edges takes every pixel
// near the backdrop colour (the badge's terracotta rim stops it, so the cream plate inside stays), with the badge's
// shadow kept as a see-through dark brown; then trimmed. → kit/logo.png
const LOGO = arg('--logo') ?? 'a';
const logoFile = path.join(src, `logo_bb_${LOGO}.png`);
if (existsSync(logoFile)) {
  const { data, info } = await sharp(logoFile).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info, n = w * h;
  const at = i => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
  const edge = [0, w - 1, n - w, n - 1].map(at), bg = [0, 1, 2].map(c => Math.round(edge.reduce((s, p) => s + p[c], 0) / 4));
  const dist = i => { const p = at(i); return Math.hypot(p[0] - bg[0], p[1] - bg[1], p[2] - bg[2]); };
  const NEAR = 16, FAR = 70, seen = new Uint8Array(n), stack = [];
  for (let x = 0; x < w; x++) stack.push(x, n - w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const i = stack.pop(); if (seen[i]) continue;
    const d = dist(i); if (d >= FAR) continue;
    seen[i] = 1;
    // The shadow on the backdrop is a light beige that would glow on a dark plate: it becomes a see-through dark
    // brown, as opaque as the pixel is darker than the backdrop.
    const [r, g, b] = at(i), dark = (bg[0] + bg[1] + bg[2] - r - g - b) / 3;
    data[i * 4] = 70; data[i * 4 + 1] = 38; data[i * 4 + 2] = 22;
    data[i * 4 + 3] = d <= NEAR ? 0 : Math.max(0, Math.min(255, Math.round(dark * 3.2)));
    const x = i % w;
    if (x > 0) stack.push(i - 1); if (x < w - 1) stack.push(i + 1); if (i >= w) stack.push(i - w); if (i < n - w) stack.push(i + w);
  }
  await sharp(data, { raw: { width: w, height: h, channels: 4 } }).trim({ threshold: 1 }).png().toFile(path.join(dst, 'logo.png'));
  const m = await sharp(path.join(dst, 'logo.png')).metadata();
  console.log(`logo ${LOGO}: backdrop ${bg.join(',')}, trimmed to ${m.width}x${m.height}`);
}
