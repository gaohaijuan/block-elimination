// English praise word art (task block-i18n-art, docs/I18N.md) → assets/praise/<name>_en.png, and their sizes,
// content boxes and visual centres into src/ui/praise-data.ts (replacing earlier _en lines).
//   node scripts/import-praise-en.mjs
import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const art = process.env.ART_ROOT || '/home/dev/block-art';
const NAMES = ['praise_1', 'praise_2', 'praise_3', 'praise_4', 'praise_clear', 'praise_tutorial', 'new_record', 'combo_label'];

const lines = [];
for (const name of NAMES) {
  const { data, info } = await sharp(path.join(art, 'i18n/en', `${name}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let x0 = info.width, y0 = info.height, x1 = -1, y1 = -1, sum = 0, sx = 0, sy = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const a = data[(y * info.width + x) * 4 + 3];
    if (a > 16) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    sum += a; sx += a * x; sy += a * y;
  }
  await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png({ palette: true, quality: 92, effort: 10 })
    .toFile(path.join(root, 'assets/praise', `${name}_en.png`));
  lines.push(`  ${name}_en: { w: ${info.width}, h: ${info.height}, box: [${x0}, ${y0}, ${x1 - x0 + 1}, ${y1 - y0 + 1}], center: [${(sx / sum).toFixed(1)}, ${(sy / sum).toFixed(1)}] },`);
}
const file = path.join(root, 'src/ui/praise-data.ts');
const source = (await readFile(file, 'utf8')).split('\n').filter(line => !/^ {2}\w+_en: /.test(line));
const end = source.findIndex(line => line.startsWith('} as const;'));
source.splice(end, 0, ...lines);
await writeFile(file, source.join('\n'));
console.log(`${NAMES.length} English praise sprites imported.`);
