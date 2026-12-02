/**
 * Store and Android launcher icons, and the splash (docs/MOBILE.md, docs/store/icon.md). The icon is A of the benchmark
 * redo (owner 2026-12-02): a full-bleed corner of our own board, a purple T piece dropping into the gap of a row that
 * lights up. One full picture (store/icon/icon_1024.png) with no layers; code only scales, extends and masks it. The
 * splash is the Block Spree logo on the page apricot.
 *   node scripts/mobile-icons.mjs
 */
import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const res = path.join(root, 'android/app/src/main/res');
const master = path.join(root, 'store/icon/icon_1024.png');
const logo = path.join(root, 'assets/pages/title_logo_en.png');
const PAGE = '#EBC5AF';
const DENSITY = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
// Adaptive icons: launcher masks show at most the middle 72/108 of the 108 dp layer. The picture fills 76/108 of the
// background layer (2/108 of its board edge cut on each side), the rest its edge pixels drawn out (seen only when a launcher
// moves the layer); the foreground layer is empty.
const ADAPTIVE = 76 / 108;

const scaled = (file, size) => sharp(file).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();
async function adaptiveBackground(size) {
  const inner = Math.round(size * ADAPTIVE), pad = size - inner, a = pad >> 1;
  return sharp(await scaled(master, inner)).extend({ top: a, left: a, bottom: pad - a, right: pad - a, extendWith: 'copy' }).removeAlpha().png().toBuffer();
}
const empty = size => sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
/**
 * The themed-icon layer (Android 13+): the purple T in white, four rounded cells where it sits in the background layer
 * (its box in the 1024 master: x 140–882, y 419–867; the stem under the middle cell).
 */
async function monochrome(size) {
  const inner = size * ADAPTIVE, k = inner / 1024, a = (size - inner) / 2, cell = (882 - 140) / 3, gap = 14;
  const box = (x, y) => `<rect x="${a + (x + gap / 2) * k}" y="${a + (y + gap / 2) * k}" width="${(cell - gap) * k}" height="${(cell - gap) * k}" rx="${cell * .2 * k}" fill="#fff"/>`;
  const cells = [box(140, 419), box(140 + cell, 419), box(140 + 2 * cell, 419), box(140 + cell, 419 + cell)].join('');
  return sharp(Buffer.from(`<svg width="${size}" height="${size}">${cells}</svg>`)).png().toBuffer();
}
const circle = size => Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`);

// Play wants a 32-bit PNG (with an alpha channel, all opaque).
await sharp(master).resize(512, 512, { kernel: 'lanczos3' }).ensureAlpha().png().toFile(path.join(root, 'store/icon_512.png'));
for (const [name, d] of Object.entries(DENSITY)) {
  const dir = path.join(res, `mipmap-${name}`), size = Math.round(48 * d), big = Math.round(108 * d);
  await writeFile(path.join(dir, 'ic_launcher.png'), await scaled(master, size));
  await writeFile(path.join(dir, 'ic_launcher_round.png'), await sharp(await scaled(master, size)).ensureAlpha().composite([{ input: circle(size), blend: 'dest-in' }]).png().toBuffer());
  await writeFile(path.join(dir, 'ic_launcher_background.png'), await adaptiveBackground(big));
  await writeFile(path.join(dir, 'ic_launcher_foreground.png'), await empty(big));
  await writeFile(path.join(dir, 'ic_launcher_monochrome.png'), await monochrome(big));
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
