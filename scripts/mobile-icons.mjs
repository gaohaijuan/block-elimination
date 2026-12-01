/**
 * Store and Android launcher icons, and the splash (docs/MOBILE.md, docs/store/icon.md). The icon is S2 (user
 * 2026-12-01, back from X1 "looks strange"): one tilted soft-clay yellow block with a raised star on its face, floating in a
 * warm yellow glow on violet. Masters in store/icon/: the full picture, its foreground (alpha) and its background, as
 * Codex delivered them; code only scales, layers and masks them. The splash is the Block Spree logo on the page apricot.
 *   node scripts/mobile-icons.mjs
 */
import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const res = path.join(root, 'android/app/src/main/res');
const master = path.join(root, 'store/icon/icon_1024.png');
const fg = path.join(root, 'store/icon/icon_fg_1024.png');
const bg = path.join(root, 'store/icon/icon_bg_1024.png');
const logo = path.join(root, 'assets/pages/title_logo_en.png');
const PAGE = '#EBC5AF';
const DENSITY = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
// The block's solid body reaches 0.387 of the side from the centre (its far corners); an adaptive icon's mask always
// shows the circle of radius 33/108 of the layer, so the foreground is drawn at 0.78 of the layer (0.387 × 0.78 = 0.30).
// Round launchers are a circle of radius 0.5: the block fits whole at full size.
const ADAPTIVE = .78, ROUND = 1;
// The raised star on the block's face (its five tips in the 1024 master), cut out of the one-colour themed layer.
const STAR_TIPS = [[545, 262], [690, 455], [545, 665], [285, 560], [295, 350]], STAR_CENTRE = [487, 462];

const scaled = (file, size) => sharp(file).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();
/** `size` square, transparent, with the foreground scaled to `share` of the side in the middle. */
async function layer(size, share) {
  const art = await sharp(fg).resize(Math.round(size * share), Math.round(size * share), { kernel: 'lanczos3' }).toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: art, gravity: 'center' }]).png().toBuffer();
}
/**
 * The themed-icon layer: the block's solid body in white with the star cut out (the star is the same yellow as the block,
 * so it is cut by its shape), so the one-colour icon still shows the star block.
 */
async function monochrome(front, size) {
  const { data } = await sharp(front).raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 255; out[i * 4 + 3] = data[i * 4 + 3] >= 220 ? 255 : 0; }
  // The star in layer coordinates: master point p → centre + (p − 512) × ADAPTIVE × size / 1024; inner corners at 45%.
  const at = ([x, y]) => [size / 2 + (x - 512) * ADAPTIVE * size / 1024, size / 2 + (y - 512) * ADAPTIVE * size / 1024];
  const c = at(STAR_CENTRE), pts = [];
  STAR_TIPS.forEach((tip, i) => {
    const next = STAR_TIPS[(i + 1) % 5], t = at(tip), n = at(next), mid = [(t[0] + n[0]) / 2, (t[1] + n[1]) / 2];
    pts.push(t, [c[0] + (mid[0] - c[0]) * .62, c[1] + (mid[1] - c[1]) * .62]);
  });
  const star = Buffer.from(`<svg width="${size}" height="${size}"><polygon points="${pts.map(p => p.join(',')).join(' ')}" stroke="#000" stroke-width="${size * .02}" stroke-linejoin="round"/></svg>`);
  return sharp(out, { raw: { width: size, height: size, channels: 4 } }).composite([{ input: star, blend: 'dest-out' }]).png().toBuffer();
}
/**
 * The adaptive background. The master background has the block's light burst painted behind it at full size; the adaptive
 * foreground is drawn at ADAPTIVE of the layer, so the burst is shrunk by the same share and faded out into the master's
 * edge violet, keeping the glow hugging the block instead of washing the whole layer pale.
 */
async function adaptiveBackground(size) {
  const { data } = await sharp(bg).resize(1024, 1024).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const sum = [0, 0, 0]; let n = 0;
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) {
    if (x >= 20 && y >= 20 && x < 1004 && y < 1004) continue;
    for (let c = 0; c < 3; c++) sum[c] += data[(y * 1024 + x) * 3 + c];
    n++;
  }
  const [r, g, b] = sum.map(v => Math.round(v / n)), inner = Math.round(size * ADAPTIVE);
  const fade = Buffer.from(`<svg width="${inner}" height="${inner}"><defs><radialGradient id="f"><stop offset="70%" stop-color="#fff"/><stop offset="100%" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect width="${inner}" height="${inner}" fill="url(#f)"/></svg>`);
  const burst = await sharp(bg).resize(inner, inner, { kernel: 'lanczos3' }).ensureAlpha()
    .composite([{ input: await sharp(fade).png().toBuffer(), blend: 'dest-in' }]).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: { r, g, b, alpha: 1 } } })
    .composite([{ input: burst, gravity: 'center' }]).flatten({ background: { r, g, b } }).png().toBuffer();
}
const circle = size => Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`);

// Play wants a 32-bit PNG (with an alpha channel, all opaque).
await sharp(master).resize(512, 512, { kernel: 'lanczos3' }).ensureAlpha().png().toFile(path.join(root, 'store/icon_512.png'));
for (const [name, d] of Object.entries(DENSITY)) {
  const dir = path.join(res, `mipmap-${name}`), size = Math.round(48 * d), big = Math.round(108 * d);
  await writeFile(path.join(dir, 'ic_launcher.png'), await scaled(master, size));
  // Round launchers crop to a circle: the block a little smaller on the full background, then the circle.
  await writeFile(path.join(dir, 'ic_launcher_round.png'), await sharp(await scaled(bg, size))
    .composite([{ input: await layer(size, ROUND) }, { input: circle(size), blend: 'dest-in' }]).png().toBuffer());
  // Adaptive icons (Android 8+): background picture, foreground inside the safe circle, and a one-colour layer for
  // themed icons (Android 13+) cut from the foreground's solid shape.
  await writeFile(path.join(dir, 'ic_launcher_background.png'), await adaptiveBackground(big));
  const front = await layer(big, ADAPTIVE);
  await writeFile(path.join(dir, 'ic_launcher_foreground.png'), front);
  await writeFile(path.join(dir, 'ic_launcher_monochrome.png'), await monochrome(front, big));
  for (const orientation of ['port', 'land']) {
    const [w, h] = orientation === 'port' ? [320 * d, 480 * d] : [480 * d, 320 * d];
    const mark = await sharp(logo).resize({ width: Math.round(Math.min(w, h) * .8), fit: 'inside' }).toBuffer();
    await sharp({ create: { width: Math.round(w), height: Math.round(h), channels: 4, background: PAGE } }).composite([{ input: mark, gravity: 'center' }]).png()
      .toFile(path.join(res, `drawable-${orientation}-${name}`, 'splash.png'));
  }
}
await sharp({ create: { width: 480, height: 480, channels: 4, background: PAGE } })
  .composite([{ input: await sharp(logo).resize({ width: 384, fit: 'inside' }).toBuffer(), gravity: 'center' }]).png().toFile(path.join(res, 'drawable', 'splash.png'));
console.log('Android icons and splash written.');
