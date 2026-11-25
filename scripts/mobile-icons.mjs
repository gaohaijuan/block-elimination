/**
 * Android launcher icons and splash (docs/MOBILE.md) from the store icon store/icon_512.png (I07_3, user 2026-11-25:
 * a 3×3 of clay blocks whose middle row and column burst, on one flat terracotta colour). Code only scales the
 * picture and pads it with that flat colour; the splash is the Block Spree logo on the page apricot.
 *   node scripts/mobile-icons.mjs
 */
import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const res = path.join(root, 'android/app/src/main/res');
const icon = path.join(root, 'store/icon_512.png');
const logo = path.join(root, 'assets/pages/title_logo_en.png');
// The icon's background is one flat colour (measured at its edges); padding with it leaves no seam.
const ICON_BG = '#D98060', PAGE = '#EBC5AF';
const DENSITY = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

/** `size` square of the icon scaled to `share` of the side on its own background colour. */
async function padded(size, share) {
  const art = await sharp(icon).resize(Math.round(size * share), Math.round(size * share), { kernel: 'lanczos3' }).toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: ICON_BG } }).composite([{ input: art, gravity: 'center' }]).png().toBuffer();
}
const circle = size => Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/></svg>`);

for (const [name, d] of Object.entries(DENSITY)) {
  const dir = path.join(res, `mipmap-${name}`), size = Math.round(48 * d);
  await writeFile(path.join(dir, 'ic_launcher.png'), await sharp(icon).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer());
  // Round launchers crop to a circle: shrink a little so the corner blocks stay whole.
  await writeFile(path.join(dir, 'ic_launcher_round.png'),
    await sharp(await padded(size, .86)).composite([{ input: circle(size), blend: 'dest-in' }]).png().toBuffer());
  // Adaptive icons: 108dp layer of which a circular mask shows the middle 72dp; at 60% the 3×3 (76% of the picture)
  // keeps its corner blocks inside that circle.
  await writeFile(path.join(dir, 'ic_launcher_foreground.png'), await padded(Math.round(108 * d), .6));
  for (const orientation of ['port', 'land']) {
    const [w, h] = orientation === 'port' ? [320 * d, 480 * d] : [480 * d, 320 * d];
    const mark = await sharp(logo).resize({ width: Math.round(Math.min(w, h) * .8), fit: 'inside' }).toBuffer();
    await sharp({ create: { width: Math.round(w), height: Math.round(h), channels: 4, background: PAGE } }).composite([{ input: mark, gravity: 'center' }]).png()
      .toFile(path.join(res, `drawable-${orientation}-${name}`, 'splash.png'));
  }
}
await sharp({ create: { width: 480, height: 480, channels: 4, background: PAGE } })
  .composite([{ input: await sharp(logo).resize({ width: 384, fit: 'inside' }).toBuffer(), gravity: 'center' }]).png().toFile(path.join(res, 'drawable', 'splash.png'));
await writeFile(path.join(res, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${ICON_BG}</color>\n</resources>\n`);
console.log('Android icons and splash written.');
