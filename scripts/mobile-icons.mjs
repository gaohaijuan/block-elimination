/**
 * Store and Android launcher icons, and the splash (docs/MOBILE.md, docs/store/icon.md). The icon is M1 of the
 * 2026-11-30 new-standard redo (user: "M1"): a big glossy yellow star block cracking from the star's edge outward, a few
 * chunks breaking off its upper right, the cyan star itself whole (it is what the player collects), on violet. Masters in store/icon/: the full picture, its foreground (alpha) and its background, as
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
// The block's solid body reaches 0.52 of the side from the centre (99% of it; the farthest chip tip 0.55); an adaptive
// icon's mask always shows the circle of radius 33/108 of the layer, so the foreground is drawn at 0.58 of the layer
// (0.52 × 0.58 = 0.30). Round launchers are a circle of radius 0.5: 0.55 × 0.88 keeps the chip tips inside.
const ADAPTIVE = .58, ROUND = .88;

const scaled = (file, size) => sharp(file).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();
/** `size` square, transparent, with the foreground scaled to `share` of the side in the middle. */
async function layer(size, share) {
  const art = await sharp(fg).resize(Math.round(size * share), Math.round(size * share), { kernel: 'lanczos3' }).toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: art, gravity: 'center' }]).png().toBuffer();
}
/**
 * The themed-icon layer: the block's solid body (no glow) in white, with the cyan star cut out, so the one-colour icon
 * still shows the star block.
 */
async function monochrome(front, size) {
  const { data } = await sharp(front).raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const [r, g, b, a] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];
    const cyan = r < 150 && g - r > 70 && b - r > 70;
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 255;
    out[i * 4 + 3] = a >= 220 && !cyan ? 255 : 0;
  }
  return sharp(out, { raw: { width: size, height: size, channels: 4 } }).png().toBuffer();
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
