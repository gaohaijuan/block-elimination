// Turns Codex page-art deliveries into small runtime sprites.
// Sources stay outside the repo (default /home/dev/block-art, override with ART_ROOT).
// Each sprite is downscaled so its largest on-screen use is ~3x logical pixels, palette-compressed,
// and listed in src/ui/pages-data.ts with its size and nine-slice insets (runtime pixels).
//   node scripts/import-page-art.mjs
import sharp from 'sharp';
import { mkdir, writeFile, readdir, stat, unlink } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const art = process.env.ART_ROOT || '/home/dev/block-art';
const out = path.join(root, 'assets/pages');
const DENSITY = 3;
const OPAQUE = new Set(['bg', 'bg_game', 'map_tile']);
/** Sprites whose left half is replaced by their right half mirrored (see the price tag below). */
const MIRROR_LEFT = new Set(['yard_slot_tag']);

// B「软陶黏土」slices (user approved the 20 B pages 2026-11-25; tasks block-b-slices-ui / block-b-slices-game).
// [runtime name, source file in the delivery, max logical display width, height]. Nine-slice insets and the
// logical size they were drawn for come from the delivery's slices.json; nine-slice art is scaled so one logical
// pixel is DENSITY image pixels at that size, the rest so its largest use stays sharp.
const U = 'b-slices/ui', G = 'b-slices/game';
const B_UI = [
  ['bg', 'bg_home.png', 390, 844],
  ['hero_home', 'hero_home.png', 380, 260],
  ['chip', 'chip.png'], ['btn_plus', 'btn_plus.png', 28, 28], ['badge_plus', 'btn_plus.png', 24, 24],
  ['icon_heart', 'icon_heart.png', 34, 30], ['icon_coin', 'icon_coin.png', 34, 34],
  ['icon_heart_big', 'icon_heart_big.png', 122, 108], ['icon_coin_pile', 'art_coin_pile.png', 70, 60],
  ['btn_round', 'btn_round.png', 66, 66], ['btn_round_small', 'btn_round_small.png', 52, 52], ['disc_cream', 'disc_cream.png', 56, 56],
  ['icon_checkin', 'icon_daily.png', 42, 42], ['icon_shop', 'icon_shop.png', 42, 42], ['icon_tasks', 'icon_tasks.png', 42, 42],
  ['icon_settings', 'icon_settings.png', 42, 42], ['icon_rank', 'icon_rank.png', 42, 42], ['badge_red_dot', 'badge_red_dot.png', 16, 16],
  // Buttons by meaning: terracotta main action, mint secondary, burnt orange video, cream coins, moss real money.
  ['btn_terracotta', 'btn_terracotta.png'], ['btn_mint', 'btn_mint.png'], ['btn_orange', 'btn_orange.png'],
  ['btn_cream', 'btn_cream.png'], ['btn_moss', 'btn_moss.png'], ['btn_disabled', 'btn_disabled.png'],
  ['btn_back', 'btn_back.png', 46, 46], ['btn_close', 'btn_close.png', 44, 44],
  ['bar_track', 'bar_track.png'], ['bar_fill', 'bar_fill.png'],
  ['panel_dialog', 'panel_dialog.png'], ['plaque_mint', 'plaque_mint.png'], ['plaque_terracotta', 'plaque_terracotta.png'],
  ['plaque_leaf_l', 'plaque_leaf_l.png', 40, 30], ['plaque_leaf_r', 'plaque_leaf_r.png', 40, 30],
  ['ribbon_win', 'ribbon_win.png', 290, 80], ['ribbon_lose', 'ribbon_lose.png', 290, 80],
  ['star_on', 'star_on.png', 72, 72], ['star_off', 'star_off.png', 72, 72], ['fx_star_rays', 'fx_star_rays.png', 290, 290],
  ['icon_star_on', 'icon_star_on.png', 26, 26], ['icon_star_off', 'icon_star_off.png', 26, 26],
  ['plate_score', 'plate_score.png'], ['row_goal', 'row_goal.png'], ['card_reward', 'card_reward.png'],
  ['icon_check', 'icon_check.png', 26, 26], ['icon_check_square', 'icon_check_square.png', 26, 26], ['stamp_check', 'stamp_check.png', 32, 32],
  ['icon_retry', 'icon_retry.png', 32, 32], ['icon_map', 'icon_map.png', 32, 32], ['icon_home', 'icon_home.png', 32, 32],
  ['icon_play', 'icon_play.png', 32, 32], ['icon_pause', 'icon_pause.png', 32, 32], ['icon_video', 'icon_video.png', 38, 30],
  ['arrow_left', 'icon_back.png', 30, 30], ['icon_lock', 'icon_lock.png', 30, 30], ['icon_crown', 'icon_crown.png', 30, 30],
  ['row_setting', 'row_setting.png'], ['toggle_on', 'toggle_on.png', 64, 32], ['toggle_off', 'toggle_off.png', 64, 32],
  ['icon_sound', 'icon_sound.png', 32, 32], ['icon_sound_off', 'icon_sound_off.png', 32, 32], ['icon_vibrate', 'icon_vibrate.png', 32, 32],
  ['icon_language', 'icon_language.png', 32, 32], ['icon_privacy', 'icon_privacy.png', 32, 32], ['icon_restore', 'icon_restore.png', 32, 32],
  ['icon_chevron', 'icon_chevron.png', 30, 30], ['row_lang', 'row_lang.png'], ['row_lang_on', 'row_lang_on.png'], ['check_big', 'check_big.png', 34, 30],
  ['scroll_track', 'scroll_track.png'], ['scroll_thumb', 'scroll_thumb.png'], ['toast', 'toast.png'],
  ['cell_day', 'cell_day.png'], ['cell_day_today', 'cell_day_today.png'], ['cell_day_claimed', 'cell_day_claimed.png'], ['cell_day7', 'cell_day7.png'],
  ['icon_chest', 'icon_chest_open.png', 90, 70], ['icon_chest_locked', 'icon_chest_locked.png', 150, 130],
  ['tasks_scene', 'tasks_scene.png', 390, 300], ['dot_on', 'dot_on.png', 14, 14], ['dot_off', 'dot_off.png', 14, 14],
  ['card_task', 'card_task.png'], ['bar_task_track', 'bar_task_track.png'], ['bar_task_fill', 'bar_task_fill.png'],
  ['icon_task_lines', 'icon_task_lines.png', 52, 52], ['icon_task_win', 'icon_task_win.png', 52, 52], ['icon_task_booster', 'icon_task_booster.png', 52, 52],
  ['tab_on', 'tab_on.png'], ['tab_off', 'tab_off.png'], ['icon_rocket', 'icon_rocket.png', 28, 28], ['icon_coins_tab', 'icon_coins_tab.png', 28, 28],
  ['shop_scene', 'shop_scene.png', 390, 110], ['card_offer', 'card_offer.png'], ['card_row', 'card_row.png'], ['card_pack', 'card_pack.png'],
  ['divider', 'divider.png', 4, 80], ['sticker_yellow', 'sticker_yellow.png', 70, 50], ['tag_bonus', 'tag_bonus.png', 60, 26],
  ['pill_timer', 'pill_timer.png'], ['icon_clock', 'icon_clock.png', 18, 18],
  ['art_free_coins', 'art_free_coins.png', 90, 70], ['art_super_pack', 'art_super_pack.png', 120, 90], ['art_no_ads', 'art_no_ads.png', 110, 80],
  ...[1, 2, 3, 4, 5, 6].map(n => [`art_coins_${n}`, `art_coins_${n}.png`, 120, 70]), ['art_starter_pack', 'art_starter_pack.png', 240, 70],
  // Shop and reward icons for the five tools; the refresh tool is called Swap in English.
  ['icon_hint', 'icon_hint.png', 60, 60], ['icon_rotate', 'icon_rotate.png', 60, 60], ['icon_refresh', 'icon_swap.png', 60, 60],
  ['icon_bomb', 'icon_bomb.png', 60, 60], ['icon_bulldozer', 'icon_bulldozer.png', 70, 60],
];
const B_GAME = [
  ['bg_game', 'bg_game.png', 390, 844], ['board_frame', 'board_frame.png'], ['cell_empty', 'cell_empty.png', 46, 46],
  ...['red', 'yellow', 'green', 'blue', 'purple'].flatMap(c => [[`tile_${c}`, `tile_${c}.png`, 46, 46], [`tile_${c}_star`, `tile_${c}_star.png`, 46, 46]]),
  ['tile_crate', 'tile_crate.png', 46, 46], ['tile_crate_cracked', 'tile_crate_cracked.png', 46, 46], ['tile_steel', 'tile_steel.png', 46, 46], ['tile_timer', 'tile_timer.png', 46, 52], ['tile_stone', 'tile_stone.png', 46, 46],
  ['mark_bomb', 'mark_bomb.png', 36, 40], ['plate_goal', 'plate_goal.png'], ['plate_level', 'plate_level.png'],
  ...['star', 'crate', 'lines', 'bomb', 'combo', 'color'].map(g => [`goal_${g}`, `goal_${g}.png`, 44, 44]),
  ['btn_pause', 'btn_pause.png', 42, 42], ['slot_tray', 'slot_tray.png'], ['slot_extra', 'slot_extra.png', 92, 92], ['slot_tool', 'slot_tool.png', 66, 66],
  ['tool_hint', 'tool_hint.png', 52, 52], ['tool_rotate', 'tool_rotate.png', 52, 52], ['tool_refresh', 'tool_swap.png', 52, 52],
  ['tool_bomb', 'tool_bomb.png', 52, 52], ['tool_bulldozer', 'tool_bulldozer.png', 60, 52], ['badge_count', 'badge_count.png', 24, 24],
  ['plate_score_big', 'plate_score_big.png'], ['crown_small', 'crown_small.png', 30, 22],
  ...[0, 1, 2, 3].flatMap(n => [[`fx_chip_${n}`, `fx_chip_${n}.png`, 24, 24], [`fx_clay_${n}`, `fx_clay_${n}.png`, 20, 20]]),
  ['fx_blast', 'fx_blast.png', 150, 150], ['fx_line_clear', 'fx_line_clear.png', 360, 40], ['tutorial_hand', 'tutorial_hand.png', 40, 48],
  ['card_lesson', 'card_lesson.png'],
  ...['lines', 'gems', 'colors', 'dual', 'crates', 'bombs', 'steel', 'combo', 'mixed'].map(m => [`art_lesson_${m}`, `art_lesson_${m}.png`, 290, 160]),
  // Level map: a seamless tile, path pieces between nodes, nodes and decorations, assembled in code.
  ['map_tile', 'map_tile.png', 390, 480], ['path_lr', 'path_lr.png', 260, 150], ['path_rl', 'path_rl.png', 260, 150], ['map_base', 'map_base.png', 390, 220],
  ...['crates', 'bush', 'flowers', 'tree', 'rock'].map(d => [`deco_${d}`, `deco_${d}.png`, 120, 120]), ['deco_waterfall', 'deco_waterfall.png', 90, 200],
  ['node_done', 'node_done.png', 82, 82], ['node_current', 'node_current.png', 100, 100], ['node_locked', 'node_locked.png', 82, 82],
  ['node_hard', 'node_hard.png', 92, 92], ['node_hard_locked', 'node_hard_locked.png', 92, 92],
  ['node_boss', 'node_boss.png', 110, 110], ['node_boss_locked', 'node_boss_locked.png', 110, 110],
  ['cloud_small', 'cloud_small.png', 120, 50], ['cloud_big', 'cloud_big.png', 170, 70], ['crown', 'icon_crown_big.png', 60, 40],
  ['flag_current', 'flag_current.png', 36, 40], ['tag_hard', 'tag_hard.png', 60, 24], ['tag_boss', 'tag_boss.png', 70, 26],
  ['lock_small', 'lock_small.png', 22, 26], ['sign_chapter', 'sign_chapter.png'],
];
// Big soft pictures and panels ship at 2 image pixels per logical pixel (about 4 MB saved; the clay texture hides it).
const LOW = new Set(['panel_dialog', 'board_frame', 'tasks_scene', 'hero_home', 'map_base', 'card_lesson', 'card_offer', 'shop_scene', 'fx_star_rays',
  'path_lr', 'path_rl', 'icon_chest_locked', 'art_lesson_lines', 'art_lesson_gems', 'art_lesson_colors', 'art_lesson_dual', 'art_lesson_crates',
  'art_lesson_bombs', 'art_lesson_steel', 'art_lesson_combo', 'art_lesson_mixed']);
// Earlier art kept only for the WeChat ranking page, which has no B design yet, and the combo shield and chest glow.
const A = 'pages-a', B = 'pages-b';
const LEGACY = [
  ['title_rank', `${A}/rank/title_rank.png`, 190, 78, null],
  ['seg_off', `${A}/rank/seg_off.png`, 308, 42, [174, 77, 174, 77]],
  ['seg_on', `${A}/rank/seg_on.png`, 154, 34, [246, 108, 246, 108]],
  ['row_top3', `${A}/rank/row_top3.png`, 370, 56, [168, 74, 168, 74]],
  ['row_normal', `${A}/rank/row_normal.png`, 370, 50, [151, 66, 151, 66]],
  ['row_me', `${A}/rank/row_me.png`, 374, 80, [256, 112, 256, 112]],
  ['medal_1', `${A}/rank/medal_1.png`, 46, 46, null],
  ['medal_2', `${A}/rank/medal_2.png`, 46, 46, null],
  ['medal_3', `${A}/rank/medal_3.png`, 46, 46, null],
  ['avatar_default', `${A}/rank/avatar_default.png`, 46, 46, null],
  ['avatar_frame', `${A}/rank/avatar_frame.png`, 54, 54, null],
  ['fx_chest_glow', `${B}/checkin/fx_chest_glow.png`, 126, 88, null],
  ['icon_combo_shield', 'mech/icon_combo_shield.png', 22, 22, null],
];
const slices = dir => {
  const assets = JSON.parse(readFileSync(path.join(art, dir, 'slices.json'), 'utf8')).assets;
  return new Map(Object.entries(assets).map(([file, a]) => [a.file ?? file, { insets: a.nineSliceInsets ?? a.nine_slice, display: a.displaySize ?? a.display }]));
};
const SPRITES = [...LEGACY.map(([name, rel, w, h, insets]) => ({ name, rel, w, h, insets, legacy: true }))];
for (const [dir, list] of [[U, B_UI], [G, B_GAME]]) {
  const info = slices(dir);
  for (const [name, file, w, h] of list) {
    const meta = info.get(file);
    if (!meta) throw new Error(`${dir}/${file} is not in slices.json`);
    // Nine-slice art keeps its designed corner size: the logical size it was measured at sets the scale.
    const [dw, dh] = meta.insets ? meta.display : [w, h];
    SPRITES.push({ name, rel: `${dir}/${file}`, w: dw, h: dh, insets: meta.insets ?? null, density: LOW.has(name) ? 2 : DENSITY });
  }
}
// Languages (docs/I18N.md): B art carries no words; only the legacy ranking title has an English version.
SPRITES.push({ name: 'title_rank_en', rel: 'i18n/en/title_rank.png', w: 190, h: 78, insets: null, legacy: true });

// Decorate-the-yard (docs/YARD.md §8.3). Names start with `yard_` (src/ui/packs.ts: loaded when the yard opens, not at
// start-up). The page parts (the "+" plaque and its tag, the drawer and style cards, the owned badge) are the first
// delivery's (Codex block-yard-slices, accepted 2026-11-29); the yard itself is the remake's art_gen pictures, cut by
// scripts/import-yard2.mjs into yard2/runtime: four plots (whole pictures, opaque) and the area styles (cut-outs).
// The camera comes up to 1.8 times the whole-yard fit (390 logical px across 1024), so they keep their full size.
const Y1 = 'yard/slices1', Y2R = 'yard2/runtime', YARD_K = 390 / 1024 * 1.8;
const YARD_UI = [
  ['yard_slot_plus', `${Y1}/slot_plus.png`, 42, 42], ['yard_slot_tag', `${Y1}/slot_tag.png`, 88, 44],
  ['yard_badge_owned', `${Y1}/badge_owned.png`, 28, 28],
];
// Nine-slice: [name, source, logical height the corners are drawn for]; insets from the delivery's slices.json.
const YARD_NINE = [['yard_drawer', `${Y1}/drawer_panel.png`, 181, 2], ['yard_card', `${Y1}/style_card.png`, 110], ['yard_card_on', `${Y1}/style_card_on.png`, 110]];
const yardSlices = JSON.parse(readFileSync(path.join(art, Y1, 'slices.json'), 'utf8')).assets;
for (const [name, rel, w, h] of YARD_UI) SPRITES.push({ name, rel, w, h, insets: null, density: DENSITY });
for (const [name, rel, h, density = DENSITY] of YARD_NINE) {
  SPRITES.push({ name, rel, w: 0, h, insets: yardSlices[path.basename(rel, '.png')].nine_slice_insets_ltrb_px, density });
}
for (const plot of ['empty', 'wall_a', 'wall_b', 'wall_c']) {
  OPAQUE.add(`yard_plot_${plot}`);
  SPRITES.push({ name: `yard_plot_${plot}`, rel: `${Y2R}/plot_${plot}.png`, w: 1024 * YARD_K, h: 1536 * YARD_K, insets: null, density: DENSITY });
}
for (const file of readdirSync(path.join(art, Y2R)).filter(f => /^[a-z]+_[abc](_e)?\.png$/.test(f)).sort()) {
  const { width, height } = await sharp(path.join(art, Y2R, file)).metadata();
  SPRITES.push({ name: `yard_piece_${file.slice(0, -4)}`, rel: `${Y2R}/${file}`, w: width * YARD_K, h: height * YARD_K, insets: null, density: DENSITY });
}
// The brand logo in every language: logo A of the benchmark redo (owner 12-02 "next package uses the new logo";
// one colour per letter, the bomb as the o, five blocks on top), cut off its cream backdrop by scripts/store-kit.mjs
// into brand/bb-redo/kit/logo.png. It replaces the 11-25 L2 badge (b-slices title_logo.png). Drawn at most 180 tall.
SPRITES.push({ name: 'title_logo_en', rel: 'brand/bb-redo/kit/logo.png', w: 256, h: 180, insets: null, density: DENSITY });
// The home page's yard button icon (1.4.6, owner 12-02): art_gen on magenta, cut by scripts/key-art.mjs into
// yard-icon/icon_yard.png. Not `yard_`-named, so it loads with the home page instead of waiting for the yard's pack.
SPRITES.push({ name: 'icon_yard', rel: 'yard-icon/icon_yard.png', w: 52, h: 52, insets: null, density: DENSITY });
// Runtime files made outside this script, kept as they are: [name, file].
const KEEP = [['icon_cloud_save', 'icon_cloud_save.png']];

// The Codex cut-outs carry a thin dark rim (keyed off dark backgrounds, plus the sticker-style edge)
// that reads as a black outline on screen. Recolour dark pixels within `rim` px of the transparent
// area from the nearest pixel just inside the rim (alpha kept). Light glows are left alone.
function defringe(px, w, h, rim) {
  const lum = i => .3 * px[i] + .59 * px[i + 1] + .11 * px[i + 2];
  const n4 = p => { const x = p % w; return [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < w * (h - 1) ? p + w : -1]; };
  const dist = new Uint8Array(w * h).fill(255), queue = [];
  for (let p = 0; p < w * h; p++) if (px[p * 4 + 3] < 128) { dist[p] = 0; queue.push(p); }
  for (let q = 0; q < queue.length; q++) {
    const p = queue[q]; if (dist[p] > rim) continue;
    for (const n of n4(p)) if (n >= 0 && dist[n] === 255) { dist[n] = dist[p] + 1; queue.push(n); }
  }
  const src = new Int32Array(w * h).fill(-1), seeds = [];
  for (let p = 0; p < w * h; p++) if (dist[p] === rim + 1) { src[p] = p; seeds.push(p); }
  for (let q = 0; q < seeds.length; q++) {
    const p = seeds[q];
    for (const n of n4(p)) if (n >= 0 && src[n] < 0 && dist[n] <= rim && px[n * 4 + 3] > 0) { src[n] = src[p]; seeds.push(n); }
  }
  for (let p = 0; p < w * h; p++) {
    if (src[p] < 0 || dist[p] > rim) continue;
    const i = p * 4, s = src[p] * 4;
    if (lum(i) < lum(s) * .8) { px[i] = px[s]; px[i + 1] = px[s + 1]; px[i + 2] = px[s + 2]; }
  }
}

await mkdir(out, { recursive: true });
const keep = new Set();
const lines = [];
let total = 0;
for (const { name, rel, w: dw, h: dh, insets, legacy, density = DENSITY } of SPRITES) {
  const src = path.join(art, rel);
  const meta = await sharp(src).metadata();
  // Nine-slice art stretches, so only its height (corner size) matters.
  const scale = Math.min(1, insets ? density * dh / meta.height : Math.max(density * dw / meta.width, density * dh / meta.height));
  const w = Math.max(1, Math.round(meta.width * scale)), h = Math.max(1, Math.round(meta.height * scale));
  const opaque = OPAQUE.has(name);
  const file = `${name}.${opaque ? 'jpg' : 'png'}`;
  let img = sharp(src).resize(w, h, { kernel: 'lanczos3' });
  if (opaque) img = img.flatten({ background: '#ebc5af' }).jpeg({ quality: 84, mozjpeg: true });
  else {
    const raw = await img.ensureAlpha().raw().toBuffer();
    // Only the earlier cut-outs carry the dark rim; the B slices are clean.
    if (legacy) defringe(raw, w, h, /^(icon_|medal_)/.test(name) ? 2 : 0);
    // The price tag's left half carries a baked coin that long prices ran into (owner 12-02): its right half,
    // mirrored, makes a plain plank (the two cords sit almost symmetric); the page draws the coin with the number.
    if (MIRROR_LEFT.has(name)) for (let y = 0; y < h; y++) for (let x = 0; x < w >> 1; x++) raw.copy(raw, (y * w + x) * 4, (y * w + w - 1 - x) * 4, (y * w + w - x) * 4);
    img = sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png({ palette: true, quality: 92, effort: 10 });
  }
  await img.toFile(path.join(out, file));
  keep.add(file);
  total += (await stat(path.join(out, file))).size;
  const ins = insets ? `, insets: [${insets.map(v => Math.round(v * scale)).join(', ')}]` : '';
  lines.push(`  ${name}: { file: '${file}', w: ${w}, h: ${h}${ins}${density === DENSITY ? '' : `, d: ${density}`} },`);
}
for (const [name, file] of KEEP) {
  const meta = await sharp(path.join(out, file)).metadata();
  keep.add(file); total += (await stat(path.join(out, file))).size;
  lines.push(`  ${name}: { file: '${file}', w: ${meta.width}, h: ${meta.height} },`);
}
for (const file of await readdir(out)) if (!keep.has(file)) { await unlink(path.join(out, file)); console.log(`removed ${file}`); }
await writeFile(path.join(root, 'src/ui/pages-data.ts'), `/**
 * Page art (Codex image_gen: B soft-clay slices, block-b-slices-ui / block-b-slices-game), generated by
 * scripts/import-page-art.mjs. Sizes and nine-slice insets are runtime pixels: 3 per logical pixel, or d.
 */
export const PAGE_SPRITES = {
${lines.join('\n')}
} as const;
export type PageSprite = keyof typeof PAGE_SPRITES;
`);
console.log(`${SPRITES.length} sprites, ${(total / 1024).toFixed(0)} KB`);
