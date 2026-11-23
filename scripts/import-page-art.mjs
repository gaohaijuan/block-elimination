// Turns Codex page-art deliveries into small runtime sprites.
// Sources stay outside the repo (default /home/dev/block-art, override with ART_ROOT).
// Each sprite is downscaled so its largest on-screen use is ~3x logical pixels, palette-compressed,
// and listed in src/ui/pages-data.ts with its size and nine-slice insets (runtime pixels).
//   node scripts/import-page-art.mjs
import sharp from 'sharp';
import { mkdir, writeFile, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const art = process.env.ART_ROOT || '/home/dev/block-art';
const out = path.join(root, 'assets/pages');
const A = 'pages-a', B = 'pages-b', S = 'pages-b-fix1/shop';
const DENSITY = 3;

// [runtime name, source, max logical display width, height, nine-slice insets in source px | null]
const SPRITES = [
  ['bg', `${A}/home/bg_home.png`, 390, 844, null],
  ['title_logo', `${A}/home/title_logo.png`, 326, 108, null],
  ['title_levels', `${A}/levels/title_levels.png`, 190, 64, null],
  ['title_rank', `${A}/rank/title_rank.png`, 190, 78, null],
  ['title_shop', `${S}/title_shop.png`, 210, 80, null],
  ['title_checkin', 'r2/titles/title_checkin.png', 280, 83, null],
  ['title_stamina', 'r2/titles/title_stamina.png', 280, 83, null],
  ['title_stamina_low', 'r2/titles/title_stamina_low.png', 280, 83, null],
  ['title_settings', 'r2/titles/title_settings.png', 280, 83, null],
  ['title_lesson', 'r2/titles/title_lesson.png', 280, 83, null],
  ['chip', `${A}/home/chip_stamina.png`, 140, 36, [256, 113, 256, 113]],
  ['btn_plus', `${A}/home/btn_plus.png`, 26, 26, null],
  ['icon_heart', `${A}/home/icon_heart.png`, 34, 30, null],
  ['icon_heart_big', `${B}/stamina/icon_heart_big.png`, 122, 104, null],
  ['icon_coin', `${A}/home/icon_coin.png`, 34, 30, null],
  ['icon_coin_pile', `${S}/icon_coin_pile.png`, 70, 60, null],
  // Landscape, no words (task block-home-r3, user chose A 2026-11-23): one picture for every language.
  ['hero_home', 'hero/hero_home_wide.png', 380, 238, null],
  ['btn_round', `${A}/home/btn_round.png`, 66, 66, null],
  ['icon_checkin', `${A}/home/icon_checkin.png`, 42, 42, null],
  ['icon_shop', `${A}/home/icon_shop.png`, 42, 42, null],
  ['icon_rank', `${A}/home/icon_rank.png`, 44, 44, null],
  ['icon_settings', `${A}/home/icon_settings.png`, 44, 44, null],
  ['badge_red_dot', `${A}/home/badge_red_dot.png`, 16, 16, null],
  ['btn_green', `${A}/home/btn_green_big.png`, 320, 84, [312, 138, 312, 138]],
  ['btn_blue', `${A}/home/btn_blue_big.png`, 320, 78, [322, 142, 322, 142]],
  ['btn_gray', 'btn-r2/btn_gray.png', 320, 80, [355, 136, 355, 120]],
  ['btn_gold', 'btn-r2/btn_gold.png', 320, 80, [355, 136, 355, 120]],
  ['btn_back', `${A}/levels/btn_back.png`, 46, 46, null],
  ['btn_close', `${B}/checkin/btn_close.png`, 44, 44, null],
  ['panel_progress', `${A}/levels/panel_progress.png`, 362, 50, [174, 77, 174, 77]],
  ['icon_star_on', `${A}/levels/icon_star_on.png`, 32, 32, null],
  ['icon_star_off', `${A}/levels/icon_star_off.png`, 22, 22, null],
  ['tile_done', `${A}/levels/tile_level_done.png`, 110, 100, [257, 254, 257, 254]],
  ['tile_current', `${A}/levels/tile_level_current.png`, 110, 100, [240, 234, 240, 234]],
  ['tile_locked', `${A}/levels/tile_level_locked.png`, 110, 100, [254, 235, 254, 235]],
  ['tag_current', `${A}/levels/tag_current.png`, 52, 24, [266, 117, 266, 117]],
  ['icon_lock', `${A}/levels/icon_lock.png`, 44, 48, null],
  ['tab_on', `${A}/rank/tab_on.png`, 184, 44, [256, 113, 256, 113]],
  ['tab_off', `${A}/rank/tab_off.png`, 184, 44, [210, 92, 210, 92]],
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
  ['panel_dialog', `${B}/checkin/panel_dialog.png`, 368, 240, [97, 97, 97, 97]],
  ['cell_day', `${B}/checkin/cell_day.png`, 105, 124, [148, 148, 148, 148]],
  ['cell_day_today', `${B}/checkin/cell_day_today.png`, 105, 124, [152, 152, 152, 152]],
  ['cell_day_claimed', `${B}/checkin/cell_day_claimed.png`, 105, 124, [147, 147, 147, 147]],
  ['cell_day7', `${B}/checkin/cell_day7.png`, 330, 87, [121, 121, 121, 121]],
  ['stamp_claimed', `${B}/checkin/stamp_claimed.png`, 72, 24, null],
  ['icon_chest', `${B}/checkin/icon_chest.png`, 90, 70, null],
  ['fx_chest_glow', `${B}/checkin/fx_chest_glow.png`, 126, 88, null],
  ['icon_video', 'video-r2/icon_video.png', 38, 30, null],
  ['icon_hint', `${S}/icon_hint.png`, 62, 58, null],
  ['icon_rotate', 'tools-r3/icon_tool_rotate_A.png', 58, 56, null],
  ['icon_refresh', 'tools-r3/icon_tool_refresh_A.png', 56, 56, null],
  ['icon_bomb', 'mech/mark_bomb.png', 56, 58, null],
  ['icon_bulldozer', `${S}/icon_bulldozer.png`, 70, 50, null],
  ['card_item', `${S}/card_item.png`, 180, 130, [136, 136, 136, 136]],
  ['card_wide', `${S}/card_item_wide.png`, 366, 70, [102, 102, 102, 102]],
  ['card_pack', `${S}/card_pack.png`, 366, 98, [123, 123, 123, 123]],
  ['card_free', `${S}/card_free.png`, 366, 96, [117, 117, 117, 117]],
  ['ribbon_limit', `${S}/ribbon_limit.png`, 84, 32, null],
  ['btn_price', `${S}/btn_price.png`, 120, 36, [266, 140, 266, 140]],
  ['divider', `${S}/divider_vertical.png`, 2, 46, null],
  // Game page (block-game-art-r2)
  ['btn_settings', 'r2/game/btn_settings.png', 44, 44, null],
  ['slot_tool', 'r2/game/slot_tool.png', 66, 66, null],
  ['badge_count', 'r2/game/badge_count.png', 24, 24, null],
  ['badge_plus', 'r2/game/badge_plus.png', 24, 24, null],
  ['tool_hint', 'r2/game/icon_tool_hint.png', 48, 48, null],
  ['tool_rotate', 'tools-r3/icon_tool_rotate_A.png', 48, 48, null],
  ['tool_refresh', 'tools-r3/icon_tool_refresh_A.png', 48, 48, null],
  ['tool_bomb', 'mech/mark_bomb.png', 48, 48, null],
  ['tool_bulldozer', 'r2/game/icon_tool_bulldozer.png', 48, 48, null],
  ['goal_lines', 'r2/game/icon_goal_lines.png', 46, 20, null],
  ['row_toggle', 'r2/pause/row_toggle.png', 278, 58, [108, 108, 108, 108]],
  ['toggle_on', 'r2/pause/toggle_on.png', 76, 36, null],
  ['toggle_off', 'r2/pause/toggle_off.png', 76, 36, null],
  ['icon_sound', 'r2/pause/icon_sound.png', 38, 38, null],
  ['icon_vibrate', 'r2/pause/icon_vibrate.png', 38, 38, null],
  ['icon_play', 'r2/pause/icon_play.png', 30, 30, null],
  ['icon_restart', 'r2/pause/icon_restart.png', 30, 30, null],
  ['icon_home', 'r2/pause/icon_home.png', 30, 30, null],
  ['card_lesson', 'r2/lesson/card_lesson.png', 280, 170, [85, 85, 85, 85]],
  ['art_lesson_lines', 'r2/lesson/art_lesson_lines.png', 270, 170, null],
  ['art_lesson_gems', 'r2/lesson/art_lesson_gems.png', 270, 170, null],
  ['art_lesson_colors', 'r2/lesson/art_lesson_colors.png', 270, 170, null],
  ['art_lesson_dual', 'r2/lesson/art_lesson_dual.png', 270, 170, null],
  // New mechanics (block-mech-art): board tiles, bomb sticker, effects, goal icons, lesson art, 4th slot.
  ['tile_crate', 'mech/tile_crate.png', 48, 48, null],
  ['tile_crate_cracked', 'mech/tile_crate_cracked.png', 48, 48, null],
  ['tile_steel', 'mech/tile_steel.png', 48, 48, null],
  ['mark_bomb', 'mech/mark_bomb.png', 36, 40, null],
  ['fx_blast', 'mech/fx_blast.png', 150, 150, null],
  ['fx_chip_0', 'mech/chip_0.png', 20, 20, null],
  ['fx_chip_1', 'mech/chip_1.png', 20, 20, null],
  ['fx_chip_2', 'mech/chip_2.png', 20, 20, null],
  ['fx_chip_3', 'mech/chip_3.png', 20, 20, null],
  ['goal_crate', 'mech/goal_crate.png', 28, 28, null],
  ['goal_bomb', 'mech/goal_bomb.png', 28, 28, null],
  ['goal_combo', 'mech/goal_combo.png', 28, 28, null],
  ['icon_combo_shield', 'mech/icon_combo_shield.png', 22, 22, null],
  ['art_lesson_crates', 'mech/art_lesson_crates.png', 270, 170, null],
  ['art_lesson_bombs', 'mech/art_lesson_bombs.png', 270, 170, null],
  ['art_lesson_steel', 'mech/art_lesson_steel.png', 270, 170, null],
  ['art_lesson_combo', 'mech/art_lesson_combo.png', 270, 170, null],
  ['slot_extra_frame', 'mech/slot_extra_frame.png', 90, 94, [84, 88, 84, 88]],
  ['tag_extra', 'mech/tag_extra.png', 56, 24, null],
  // Level result popups (block-result-art).
  ['ribbon_win', 'result/ribbon_win.png', 270, 80, null],
  ['ribbon_lose', 'result/ribbon_lose.png', 270, 80, null],
  ['star_on', 'result/star_on.png', 72, 68, null],
  ['star_off', 'result/star_off.png', 72, 68, null],
  ['fx_star_rays', 'result/fx_star_rays.png', 300, 176, null],
  ['plate_score', 'result/plate_score.png', 213, 52, [289, 74, 289, 74]],
  ['card_reward', 'result/card_reward.png', 286, 92, [132, 130, 132, 130]],
  ['row_goal', 'result/row_goal.png', 284, 34, [138, 18, 138, 18]],
  ['arrow_left', 'result/arrow_left.png', 44, 32, null],
  // Tree level map (block-tree-slices, plan A): sky and trunk tile vertically; nodes carry no numbers.
  ['bg_tree_sky', 'tree/bg_tree_sky.png', 390, 844, null],
  ['trunk_segment', 'tree/trunk_segment.png', 48, 90, null],
  ['branch_left', 'tree/branch_left.png', 110, 60, null],
  ['branch_right', 'tree/branch_right.png', 110, 60, null],
  ['tree_base', 'tree/tree_base.png', 260, 90, null],
  ['cloud_boss', 'tree/cloud_boss.png', 240, 70, null],
  ['node_done', 'tree/node_done.png', 86, 66, null],
  ['node_current', 'tree/node_current.png', 86, 66, null],
  ['node_locked', 'tree/node_locked.png', 86, 66, null],
  ['node_hard', 'tree/node_hard.png', 96, 74, null],
  ['node_hard_locked', 'tree/node_hard_locked.png', 96, 74, null],
  ['node_boss', 'tree/node_boss.png', 114, 88, null],
  ['node_boss_locked', 'tree/node_boss_locked.png', 114, 88, null],
  ['crown', 'tree/crown.png', 52, 34, null],
  ['tag_hard', 'tree/tag_hard.png', 58, 25, null],
  ['tag_boss', 'tree/tag_boss.png', 58, 25, null],
  ['leaf_a', 'tree/leaf_a.png', 28, 22, null],
  ['leaf_b', 'tree/leaf_b.png', 28, 22, null],
];
// Languages (docs/I18N.md, task block-i18n-art): every worded sprite has an English version shown at the same size,
// and blank versions (no words) that the other languages write on.
const WORDED = ['title_logo', 'title_levels', 'title_rank', 'title_shop', 'title_checkin', 'title_stamina', 'title_stamina_low', 'title_settings',
  'title_lesson', 'ribbon_win', 'ribbon_lose', 'tag_hard', 'tag_boss', 'tag_extra', 'stamp_claimed'];
const size = name => SPRITES.find(sprite => sprite[0] === name);
// The English logo (Block Spree badge, two staggered lines) shows in a taller box than the Chinese one (game.ts drawHome).
const EN_SIZE = { title_logo: [360, 180] };
for (const name of WORDED) SPRITES.push([`${name}_en`, `i18n/en/${name}.png`, ...(EN_SIZE[name] ?? [size(name)[2], size(name)[3]]), null]);
for (const [name, like] of [['ribbon_blank', 'title_settings'], ['tag_hard_blank', 'tag_hard'], ['tag_boss_blank', 'tag_boss'], ['tag_extra_blank', 'tag_extra'],
  ['stamp_claimed_blank', 'stamp_claimed']]) SPRITES.push([name, `i18n/blank/${name}.png`, size(like)[2], size(like)[3], null]);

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
for (const [name, rel, dw, dh, insets] of SPRITES) {
  const src = path.join(art, rel);
  const meta = await sharp(src).metadata();
  // Nine-slice art stretches horizontally, so only its height (corner size) matters.
  const scale = Math.min(1, insets ? DENSITY * dh / meta.height : Math.max(DENSITY * dw / meta.width, DENSITY * dh / meta.height));
  const w = Math.max(1, Math.round(meta.width * scale)), h = Math.max(1, Math.round(meta.height * scale));
  const opaque = name === 'bg';
  const file = `${name}.${opaque ? 'jpg' : 'png'}`;
  let img = sharp(src).resize(w, h, { kernel: 'lanczos3' });
  if (opaque) img = img.flatten({ background: '#0b1f5c' }).jpeg({ quality: 82, mozjpeg: true });
  else {
    // Tool badges read too bright against the dock; tone them down a step.
    // Darker but not greyer: desaturating the gold plus turned it muddy.
    if (/^badge_(count|plus)$/.test(name)) img = sharp(await img.png().toBuffer()).modulate(name === 'badge_plus' ? { brightness: .84 } : { brightness: .8, saturation: .88 });
    const raw = await img.ensureAlpha().raw().toBuffer();
    defringe(raw, w, h, /^(icon_|medal_|btn_plus|badge_)/.test(name) ? 2 : 0);
    img = sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png({ palette: true, quality: 92, effort: 10 });
  }
  await img.toFile(path.join(out, file));
  keep.add(file);
  total += (await stat(path.join(out, file))).size;
  const ins = insets ? `, insets: [${insets.map(v => Math.round(v * scale)).join(', ')}]` : '';
  lines.push(`  ${name}: { file: '${file}', w: ${w}, h: ${h}${ins} },`);
}
for (const file of await readdir(out)) if (!keep.has(file)) console.warn(`stale file not in table: ${file}`);
await writeFile(path.join(root, 'src/ui/pages-data.ts'), `/**
 * Page art (Codex image_gen: block-pages-a / block-pages-b / block-pages-b-fix1), generated by
 * scripts/import-page-art.mjs. Sizes and nine-slice insets are runtime pixels (about 3x logical).
 */
export const PAGE_SPRITES = {
${lines.join('\n')}
} as const;
export type PageSprite = keyof typeof PAGE_SPRITES;
`);
console.log(`${SPRITES.length} sprites, ${(total / 1024).toFixed(0)} KB`);
