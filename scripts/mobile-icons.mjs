/**
 * Placeholder launcher icons and splash for the Android debug app (docs/MOBILE.md): the Block Spree logo on the
 * home screen's blue. The store icon proper is its own art task; this only keeps debug builds recognisable.
 *   node scripts/mobile-icons.mjs
 */
import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const res = path.join(root, 'android/app/src/main/res');
const logo = path.join(root, 'assets/pages/title_logo_en.png');
const BLUE = '#1747c0';
const DENSITY = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

/** `size` square, logo scaled to `share` of the side, on blue (or transparent for the adaptive foreground). */
async function square(size, share, background) {
  const mark = await sharp(logo).resize({ width: Math.round(size * share), height: Math.round(size * share), fit: 'inside' }).toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background } }).composite([{ input: mark, gravity: 'center' }]).png().toBuffer();
}

for (const [name, d] of Object.entries(DENSITY)) {
  const dir = path.join(res, `mipmap-${name}`), legacy = await square(48 * d, .86, BLUE);
  await writeFile(path.join(dir, 'ic_launcher.png'), legacy);
  await writeFile(path.join(dir, 'ic_launcher_round.png'), legacy);
  // Adaptive icons: 108dp foreground, the logo inside the 66dp safe zone.
  await writeFile(path.join(dir, 'ic_launcher_foreground.png'), await square(108 * d, .6, { r: 0, g: 0, b: 0, alpha: 0 }));
  for (const orientation of ['port', 'land']) {
    const [w, h] = orientation === 'port' ? [320 * d, 480 * d] : [480 * d, 320 * d];
    const mark = await sharp(logo).resize({ width: Math.round(Math.min(w, h) * .8), fit: 'inside' }).toBuffer();
    await sharp({ create: { width: Math.round(w), height: Math.round(h), channels: 4, background: BLUE } }).composite([{ input: mark, gravity: 'center' }]).png()
      .toFile(path.join(res, `drawable-${orientation}-${name}`, 'splash.png'));
  }
}
await sharp({ create: { width: 480, height: 480, channels: 4, background: BLUE } })
  .composite([{ input: await sharp(logo).resize({ width: 384, fit: 'inside' }).toBuffer(), gravity: 'center' }]).png().toFile(path.join(res, 'drawable', 'splash.png'));
await writeFile(path.join(res, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BLUE.toUpperCase()}</color>\n</resources>\n`);
console.log('Android icons and splash written.');
