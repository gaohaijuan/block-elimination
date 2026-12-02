// The Play feature graphic, 1024 x 500 (docs/store/benchmark-block-blast.md §5): the poster kit's mint plate, the chosen
// logo on the left, the real game screen tilted on the right in the posters' cream frame, a clay piece breaking out of its left edge between the logo and the screen (never over the board or a button).
// No words besides the logo (one picture for every language).
//   node scripts/store-feature.mjs [--shot .local/store-posters-bb/en/raw-2.png] [--out store/feature_graphic.png]
import sharp from 'sharp';
import path from 'node:path';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const kit = path.join(process.env.ART_ROOT || '/home/dev/block-art', 'brand/bb-redo/kit');
const shotFile = arg('--shot') ?? '.local/store-posters-bb/en/raw-2.png';
const out = arg('--out') ?? 'store/feature_graphic.png';
const W = 1024, H = 500;

// The plate's top (its light rays) at the graphic's width.
const plate = await sharp(path.join(kit, 'bg.png')).resize(W).extract({ left: 0, top: 120, width: W, height: H }).toBuffer();
const logo = await sharp(path.join(kit, 'logo.png')).resize({ height: 350 }).toBuffer();
const logoMeta = await sharp(logo).metadata();

// The screen: 290 wide, rounded, in a 9 px cream frame with a soft shadow, tilted 5 degrees.
const sw = 290, sh = Math.round(sw * 1581 / 1080), ring = 9, rr = 26;
const round = (w, h, r, fill) => Buffer.from(`<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="${fill}"/></svg>`);
const screen = await sharp(shotFile).resize(sw, sh).composite([{ input: round(sw, sh, rr, '#000'), blend: 'dest-in' }]).png().toBuffer();
const framed = await sharp({ create: { width: sw + ring * 2, height: sh + ring * 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: round(sw + ring * 2, sh + ring * 2, rr + ring, '#fff4e6') }, { input: screen, left: ring, top: ring }]).png().toBuffer();
const tilted = await sharp(framed).rotate(5, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
const tm = await sharp(tilted).metadata();
const shadow = await sharp(tilted).ensureAlpha().linear([0, 0, 0, .45], [10, 40, 36, 0]).blur(14).png().toBuffer();
const piece = await sharp(path.join(kit, 'L_red.png')).resize(135).rotate(-14, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();

const sx = 650, sy = 34;
await sharp(plate).composite([
  { input: shadow, left: sx + 6, top: sy + 16 },
  { input: tilted, left: sx, top: sy },
  { input: piece, left: sx - 95, top: 318 },
  { input: logo, left: Math.round(300 - logoMeta.width / 2), top: Math.round((H - logoMeta.height) / 2) },
]).png().toFile(out);
console.log(`${out}: ${W}x${H}, screen ${tm.width}x${tm.height} at ${sx},${sy}`);
