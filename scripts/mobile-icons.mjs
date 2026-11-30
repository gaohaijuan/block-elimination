/**
 * Store and Android launcher icons, and the splash (docs/MOBILE.md, docs/store/icon.md). The icon is round 9 of the
 * 2026-11-30 redo (user: "就用这张"): a tilted yellow clay star block, its cyan star charged, cracks of light across the
 * whole block, on violet. Masters in store/icon/: the full picture, its foreground (alpha) and its background, as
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
// The block's solid outline reaches 0.49 of the side from the centre; an adaptive icon's mask always shows the circle of
// radius 33/108 of the layer, so the foreground is drawn at 0.62 of the layer (0.49 × 0.62 = 0.30).
const ADAPTIVE = .62, ROUND = .94;

const scaled = (file, size) => sharp(file).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();
/** `size` square, transparent, with the foreground scaled to `share` of the side in the middle. */
async function layer(size, share) {
  const art = await sharp(fg).resize(Math.round(size * share), Math.round(size * share), { kernel: 'lanczos3' }).toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: art, gravity: 'center' }]).png().toBuffer();
}
/**
 * The themed-icon layer: the block's solid clay (no glow, no shadow) in white, with the cyan star and the cyan cracks cut
 * out, so the one-colour icon still shows a cracked star block.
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
  await writeFile(path.join(dir, 'ic_launcher_background.png'), await scaled(bg, big));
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
