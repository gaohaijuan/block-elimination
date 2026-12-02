// Yard remake (docs/YARD.md §8.3): turns the art_gen pictures into the runtime yard.
// Every area style was painted by art_gen on the same walled plot (yard2_walled_a_1) changing one area only, so the
// piece is exactly what differs from that plot: this script finds it (colour difference, the biggest changed patch and
// any near it, holes filled, a 2 px soft edge), crops it and writes it with its place on the 1024 x 1536 picture.
// The plots (empty island, three wall sets) are whole pictures; their insides line up with the pieces' plot.
//   node scripts/import-yard2.mjs      (sources: $ART_ROOT/yard2, default /home/dev/block-art/yard2)
// Writes $ART_ROOT/yard2/runtime/*.png (scripts/import-page-art.mjs makes the sprites) and src/config/yard-layout.ts.
import sharp from 'sharp';
import { mkdir, writeFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const art = path.join(process.env.ART_ROOT || '/home/dev/block-art', 'yard2');
const out = path.join(art, 'runtime');
const W = 1024, H = 1536;
/** The plot every piece was painted on. */
const PLOT = 'variants/yard2_walled_a_1.png';
/** Plots: no wall yet, and the wall set's three styles (whole pictures). */
// The empty plot (no wall yet) is wall A's plot with the wall, gate and vines painted out (yard2_empty3_3, 12-03), so the
// pieces painted on A sit on it as they are; the old separate empty island (yard2_empty2_2) was another picture whose beds
// lay elsewhere (owner 12-02: "the edges are off").
const EMPTY = 'variants/yard2_empty3_3.png';
const PLOTS = { empty: EMPTY, wall_a: 'variants/yard2_walled_a_1.png', wall_b: 'variants/yard2_walled_b_2.png', wall_c: 'variants/yard2_walled_c_2.png' };
/** Area styles: the fuller redraw (piece2) when there is one, else the first round (piece). */
const AREAS = { pavilion: ['a', 'b', 'c'], tea: ['a', 'b', 'c'], flower: ['a', 'b', 'c'], water: ['a', 'b', 'c'], rest: ['a', 'b', 'c'], tree: ['a', 'b'] };

const exists = f => access(f).then(() => true, () => false);
const rgb = async (file, blur) => { let s = sharp(file).resize(W, H).removeAlpha(); if (blur) s = s.blur(blur); return s.raw().toBuffer(); };

/** A box blur of a float map (radius r), separable. */
function boxBlur(src, r) {
  const tmp = new Float32Array(W * H), dst = new Float32Array(W * H), n = 2 * r + 1;
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * W + Math.min(W - 1, Math.max(0, x))];
    for (let x = 0; x < W; x++) { tmp[y * W + x] = s / n; s += src[y * W + Math.min(W - 1, x + r + 1)] - src[y * W + Math.max(0, x - r)]; } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(H - 1, Math.max(0, y)) * W + x];
    for (let y = 0; y < H; y++) { dst[y * W + x] = s / n; s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; } }
  return dst;
}
/** Connected patches of a 0/1 mask (4-neighbour): label per pixel, and each patch's size and box. */
function patches(mask) {
  const label = new Int32Array(W * H).fill(-1), list = [], stack = [];
  for (let p = 0; p < W * H; p++) {
    if (!mask[p] || label[p] >= 0) continue;
    const id = list.length, box = { n: 0, x0: W, y0: H, x1: 0, y1: 0 };
    label[p] = id; stack.push(p);
    while (stack.length) {
      const q = stack.pop(), x = q % W, y = (q - x) / W;
      box.n++; box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y);
      for (const nb of [x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1, y > 0 ? q - W : -1, y < H - 1 ? q + W : -1]) if (nb >= 0 && mask[nb] && label[nb] < 0) { label[nb] = id; stack.push(nb); }
    }
    list.push(box);
  }
  return { label, list };
}

async function cut(name, plotBlur) {
  const piece = await rgb(path.join(art, 'pieces', `${name}.png`), 1.2);
  const diff = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) { const i = p * 3; diff[p] = Math.abs(piece[i] - plotBlur[i]) + Math.abs(piece[i + 1] - plotBlur[i + 1]) + Math.abs(piece[i + 2] - plotBlur[i + 2]); }
  const smooth = boxBlur(diff, 4), changed = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) changed[p] = smooth[p] > 45 ? 1 : 0;
  // The piece: the biggest changed patch and the sizeable ones within 120 px of it (a lamp beside a bench); repainting
  // noise elsewhere on the picture is left out.
  const { label, list } = patches(changed), big = list.reduce((a, b) => (b.n > a.n ? b : a));
  const near = b => b.x1 >= big.x0 - 120 && b.x0 <= big.x1 + 120 && b.y1 >= big.y0 - 120 && b.y0 <= big.y1 + 120;
  const keep = new Set(list.map((b, i) => (b === big || (b.n >= big.n * .02 && near(b)) ? i : -1)).filter(i => i >= 0));
  const mask = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) if (keep.has(label[p])) mask[p] = 1;
  // Holes (parts of the piece that happen to match the plot's colour) are filled: everything not reached from the
  // picture's edge through unmasked pixels belongs to the piece.
  const outside = new Uint8Array(W * H), stack = [];
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
  while (stack.length) { const q = stack.pop(); if (outside[q] || mask[q]) continue; outside[q] = 1; const x = q % W;
    if (x > 0) stack.push(q - 1); if (x < W - 1) stack.push(q + 1); if (q >= W) stack.push(q - W); if (q < W * (H - 1)) stack.push(q + W); }
  const solid = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) solid[p] = outside[p] ? 0 : 1;
  // A 2 px soft edge, centred on the patch's border.
  const alpha = boxBlur(solid, 2);
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let p = 0; p < W * H; p++) if (alpha[p] > .02) { const x = p % W, y = (p - x) / W; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const sharpPiece = await rgb(path.join(art, 'pieces', `${name}.png`), 0), w = x1 - x0 + 1, h = y1 - y0 + 1, px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = (y0 + y) * W + x0 + x, o = (y * w + x) * 4;
    px[o] = sharpPiece[p * 3]; px[o + 1] = sharpPiece[p * 3 + 1]; px[o + 2] = sharpPiece[p * 3 + 2]; px[o + 3] = Math.round(Math.min(1, alpha[p]) * 255);
  }
  return { px, box: [x0, y0, w, h] };
}

await mkdir(out, { recursive: true });
const plotBlur = await rgb(path.join(art, PLOT), 1.2);
const layout = {}, sources = {};
for (const [area, styles] of Object.entries(AREAS)) for (const style of styles) {
  const redraw = `yard2_piece2_${area}_${style}`, first = `yard2_piece_${area}_${style}`;
  const name = (await exists(path.join(art, 'pieces', `${redraw}.png`))) ? redraw : first;
  const { px, box } = await cut(name, plotBlur);
  await sharp(px, { raw: { width: box[2], height: box[3], channels: 4 } }).png().toFile(path.join(out, `${area}_${style}.png`));
  layout[`${area}.${style}`] = box; sources[`${area}.${style}`] = name;
  console.log(`${area}.${style} <- ${name} [${box.join(', ')}]`);
}
// The two lower beds were painted behind wall A's gate, so on the empty plot their fronts would show bare soil: those
// styles have a second painting on the empty plot itself (piece4), cut against it and used only there (`_e`).
const emptyBlur = await rgb(path.join(art, EMPTY), 1.2), emptyLayout = {};
for (const [area, styles] of Object.entries(AREAS)) for (const style of styles) {
  const name = `yard2_piece4_${area}_${style}`;
  if (!(await exists(path.join(art, 'pieces', `${name}.png`)))) continue;
  const { px, box } = await cut(name, emptyBlur);
  await sharp(px, { raw: { width: box[2], height: box[3], channels: 4 } }).png().toFile(path.join(out, `${area}_${style}_e.png`));
  emptyLayout[`${area}.${style}`] = box; sources[`${area}.${style}_e`] = name;
  console.log(`${area}.${style} (empty plot) <- ${name} [${box.join(', ')}]`);
}
for (const [plot, file] of Object.entries(PLOTS)) await sharp(path.join(art, file)).resize(W, H).removeAlpha().png().toFile(path.join(out, `plot_${plot}.png`));
await writeFile(path.join(root, 'src/config/yard-layout.ts'), `/**
 * Where each area style stands on the yard picture (${W} x ${H}): [x, y, w, h] of its cut-out. Generated by
 * scripts/import-yard2.mjs from the art_gen pictures (docs/YARD.md §8.3); do not edit by hand.
 */
export const YARD_PICTURE = { w: ${W}, h: ${H} } as const;
export const YARD_BOXES: Record<string, readonly [number, number, number, number]> = {
${Object.entries(layout).map(([id, b]) => `  '${id}': [${b.join(', ')}], // ${sources[id]}`).join('\n')}
};
/** Styles with their own painting for the empty plot (no wall): sprite \`yard_piece_<item>_<style>_e\`. */
export const YARD_BOXES_EMPTY: Record<string, readonly [number, number, number, number]> = {
${Object.entries(emptyLayout).map(([id, b]) => `  '${id}': [${b.join(', ')}], // ${sources[`${id}_e`]}`).join('\n')}
};
`);
