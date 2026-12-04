/**
 * Authors the 100-level campaign (docs/CAMPAIGN.md) and writes src/core/levels.ts.
 *
 * Each level comes from the PLAN below: which mechanics it uses and its role in the wave (learn … boss).
 * A seeded layout (starter rows, crates, steel, bombs, stars) is built for it, then two bots play it on many
 * supply seeds without tools: the expert (the in-game hint search) and a casual proxy (one-ply, noisy).
 * Targets are scaled until the expert's move count fits the length curve, and supply pressure is moved until
 * the casual win rate fits the curve (see `curve`). One winning expert run is stored as the witness
 * (batches + solution); its score is the three-star line, 70% of it the two-star line.
 *
 *   node scripts/author-campaign.mjs            author all 100 and write src/core/levels.ts
 *   node scripts/author-campaign.mjs --only 3   author one level and print its metrics (no write)
 *   node scripts/author-campaign.mjs --verify   replay every stored witness against the runtime
 *   node scripts/author-campaign.mjs --redo 9,12,36   re-author only these levels (parallel), keep the rest
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
// 252 runs one heavy job at a time, at most 4 workers (大总管 12-01, docs/MOBILE.md 252 内存); HEAVY_PARALLEL overrides.
const HEAVY_PARALLEL = Math.max(1, Number(process.env.HEAVY_PARALLEL ?? 4));
import { LEVELS } from '../src/core/levels.ts';
import { createLevel, findHint, getLevelGoals, placePiece } from '../src/core/game.ts';
import { COLOR_COUNT, COLOR_NAMES } from '../src/core/colors.ts';
import { chooseBlindMove, firstTrayBranches, legalMoves } from './pacing-bench.mjs';
import { casualMove } from '../src/core/bots.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = path.join(root, 'src/core/levels.ts');
const STEEL = 6, CRATE = 7;

// Mechanic codes: L lines · B bombs · C crates · G stars · S steel (obstacle; lines goal when alone) · K colour · X combo ·
// T timed bombs (1.3.0).
// Roles: learn · easy · normal · hard · boss. Rhythm (docs/CAMPAIGN.md): a new mechanic gets six levels on its own, then four
// levels paired with an earlier one (same pair throughout, so it has time to sink in); from 59 the mixes run in six-level
// arcs: one pair for four levels, a three-goal boss on top, then a single-mechanic breather before the next pair.
const RUN = codes => [[codes, 'learn'], [codes, 'easy'], [codes, 'normal'], [codes, 'easy'], [codes, 'normal'], [codes, 'hard']];
const PAIR = codes => [[codes, 'easy'], [codes, 'normal'], [codes, 'normal'], [codes, 'hard']];
const ARC = (pair, boss, breather) => [...PAIR(pair), [boss, 'boss'], [breather, 'easy']];
// 1.5.3 (studio baseline 61 + level-art.md, owner 12-03 "按基准走"): level 1 teaches placing only, level 2 makes the
// player think, level 3 teaches one rescue tool (Swap, when first stuck) on a lines level, so bombs move to level 4 and
// their own run is five levels long (the total stays 230: 101–230 keep their numbers).
const PLAN = [
  ['L', 'learn'], ['L', 'normal'], ['L', 'normal'],
  ['B', 'learn'], ['B', 'easy'], ['B', 'normal'], ['B', 'normal'], ['B', 'hard'],
  ...RUN('C'), ...PAIR('BC'),
  ...RUN('G'), ...PAIR('GB'),
  ...RUN('S'), ...PAIR('SC'),
  ...RUN('K'), ...PAIR('KG'),
  ...RUN('X'), ...PAIR('XB'),
  ...ARC('GC', 'BGC', 'B'), ...ARC('SB', 'SBC', 'G'), ...ARC('KC', 'KCB', 'S'),
  ...ARC('XG', 'XGB', 'K'), ...ARC('GS', 'KGS', 'X'), ...ARC('KB', 'KBC', 'C'),
  ['XC', 'easy'], ['XC', 'normal'], ['XC', 'hard'], ['L', 'easy'], ['BCG', 'hard'], ['BCSG', 'boss'],
  // 101–200 (user 2026-11-22: more levels): sixteen more arcs over every pair, four new ones first (steel + combo,
  // colour + combo, stars + lines, lines + crates), each boss a three-goal mix; levels 1–100 stay as authored.
  ...ARC('XS', 'XSB', 'C'), ...ARC('KX', 'KXG', 'B'), ...ARC('GL', 'GLC', 'S'), ...ARC('LC', 'LCB', 'K'),
  ...ARC('BC', 'BCG', 'X'), ...ARC('GB', 'GBK', 'L'), ...ARC('SC', 'SCX', 'G'), ...ARC('KG', 'KGC', 'B'),
  ...ARC('XB', 'XBC', 'C'), ...ARC('GC', 'GCS', 'K'), ...ARC('SB', 'SBK', 'X'), ...ARC('KC', 'KCX', 'G'),
  ...ARC('XG', 'XGC', 'S'), ...ARC('GS', 'GSK', 'B'), ...ARC('KB', 'KBX', 'C'), ...ARC('XC', 'XCG', 'L'),
  ['LCB', 'hard'], ['KX', 'hard'], ['G', 'easy'], ['BCSG', 'boss'],
  // 201–230 (1.3.0, 大总管 12-01): timed bombs get the new-mechanic rhythm — six on their own, four paired with crates,
  // then three arcs over earlier mechanics and a closing hard level and boss.
  ...RUN('T'), ...PAIR('TC'), ...ARC('TB', 'TBC', 'G'), ...ARC('TG', 'TGK', 'S'), ...ARC('TS', 'TSX', 'C'),
  // The finale mirrors 200: timed bombs, bombs and crates as goals, steel as the obstacle (at most three goals).
  ['TK', 'hard'], ['TBCS', 'boss'],
];
// 1.2.1 plan (大总管 11-30: 101–200 get real hard levels, casual 35–45%, each followed by a relief level): the boss of
// every arc from 111 to 195 becomes a spike and the breather after it a relief level. 105 stays a boss (players have
// just left level 100), 197–200 keep their closing roles.
// 1.3.0 keeps the rhythm: the arc bosses 215, 221 and 227 are spikes with a relief after; 230 closes as a boss.
export const SPIKES = [...Array.from({ length: 15 }, (_, i) => 111 + i * 6), 215, 221, 227];
for (const n of SPIKES) { PLAN[n - 1] = [PLAN[n - 1][0], 'spike']; PLAN[n] = [PLAN[n][0], 'relief']; }
// 1.5.3 (level-art.md wave): in 1–100 every run's and pair's closing hard level is a real hard level (spike) with a
// relief right after it (the next run's learning level is already gentle); in the six-level arcs (59–94) the boss is
// the hard level, the pair's own hard level is a normal one and the breather is the relief. 97 is the last spike, 98 its
// relief, 99 a normal lead-in and 100 the one super-hard level.
for (let n = 1; n <= 100; n++) {
  const [codes, role] = PLAN[n - 1];
  if (n >= 59 && n <= 94) { const at = (n - 59) % 6; PLAN[n - 1] = [codes, at === 3 ? 'normal' : at === 4 ? 'spike' : at === 5 ? 'relief' : role]; continue; }
  if (role === 'hard' && n <= 97) { PLAN[n - 1] = [codes, 'spike']; if (PLAN[n][1] !== 'learn') PLAN[n] = [PLAN[n][0], 'relief']; }
}
PLAN[98] = [PLAN[98][0], 'normal']; PLAN[99] = [PLAN[99][0], 'super'];
const TIER = { learn: 4, easy: 5, normal: 6, hard: 7, boss: 8, spike: 8, relief: 5, super: 8 };

/**
 * The difficulty curve. Difficulty comes from how much there is to do, not from a narrow route: the opening stays
 * open and friendly, and a longer level lets the board fill up so mistakes pile up late.
 *   length  M(n) = (26 + 14·(1 − e^(−n/30))) × role factor   expert-bot moves; 27 at level 1, 35 at 30, 40 at 100
 *   role factor   learn .65 · easy .85 · normal 1 · hard 1.15 · boss 1.3 (a boss tops out around 51 moves, ~3 min)
 *   pressure P(n) = .3 + .5·(n/100)^.8 + role shift (−.2 … +.2)   how fast supply stops rescuing as goals progress
 *   casual  W(n)  = .9 − .25·n/100 + role shift            win rate the casual proxy (one-ply, noisy) should land near
 * The expert bot (the in-game hint search) must still win almost every seed: every level is passable by skill.
 * 0.3.2 calibration (block-playtest-0.3.2, Codex playing by eye): levels up to ~31 expert moves passed first try at
 * difficulty 2/5; hard levels of 36–53 moves failed 7 of 8 tries and scored 4–5/5 for fatigue, so 0.3.3 shortened the
 * curve (was 28 + 22·…, hard 1.2, boss 1.3) and eased the hard/boss casual targets.
 */
const ROLE = {
  learn: { length: .65, pressure: -.2, casual: .07, expert: .95 },
  easy: { length: .85, pressure: -.1, casual: .04, expert: .9 },
  normal: { length: 1, pressure: 0, casual: 0, expert: .9 },
  hard: { length: 1.15, pressure: .1, casual: -.08, expert: .85 },
  boss: { length: 1.3, pressure: .2, casual: -.15, expert: .8 },
  // 1.2.1: a real hard level (casual 40%, the plan's 35–45% band) — a little longer than a boss so the board can fill,
  // and still won by the expert three times in four; the relief right after is short and gentle (casual ~78%).
  spike: { length: 1.4, pressure: .3, casual: 0, expert: .75, fixedCasual: .4 },
  relief: { length: .8, pressure: -.15, casual: .13, expert: .9 },
  // 1.5.3: level 100, the one super-hard level of the first hundred (level-art.md: .30–.35).
  super: { length: 1.4, pressure: .3, casual: 0, expert: .7 },
};
/**
 * 1.5.3 casual targets for levels 1–100 (studio level-art.md §3, owner 12-03 "按基准走"): a wave, not a staircase.
 * Level 1 .99 (placing only); 2–3 .75/.72 (think; the first ten are protected, baseline 61); 4–10 from .80 down to .70
 * with the first hard level at 8 (.50); from 11 on normal .66, easy .72, hard (spike) .44, super-hard .33, the relief
 * after a hard level .80; a new mechanic's learning level .80 (never a hard one).
 */
function earlyCasual(n, role) {
  if (n === 1) return .99;
  if (role === 'learn') return .8;
  if (role === 'spike') return n <= 10 ? .5 : .44;
  if (role === 'super') return .33;
  if (role === 'relief') return .8;
  if (n === 2) return .75;
  if (n === 3) return .72;
  if (n <= 10) return .8 - .1 * (n - 4) / 6;
  return role === 'easy' ? .72 : .66;
}
const curve = (n, role) => ({
  moves: (26 + 14 * (1 - Math.exp(-n / 30))) * ROLE[role].length,
  pressure: Math.max(0, Math.min(1, .3 + .5 * (n / 100) ** .8 + ROLE[role].pressure)),
  // Past level 100 the casual target stays where level 100 left it: the late band is already the hardest, and
  // without longer levels (fatigue) a lower target cannot be reached (2026-11-22 audit of 101–200).
  casual: n <= 100 ? earlyCasual(n, role) : ROLE[role].fixedCasual ?? Math.max(.4, Math.min(.97, .9 - .25 * Math.min(n, 100) / 100 + ROLE[role].casual)),
  expert: ROLE[role].expert,
});

const MECHANIC = { L: 'lines', B: 'bombs', C: 'crates', G: 'gems', S: 'steel', K: 'colors', X: 'combo', T: 'timers' };
// Starting targets for a single-mechanic level of each tier (the author scales them to the curve); mixes take a share.
const TARGET = {
  lines: { 4: 8, 5: 12, 6: 16, 7: 20, 8: 24 },
  bombs: { 4: 3, 5: 5, 6: 7, 7: 9, 8: 11 },
  crates: { 4: 4, 5: 6, 6: 8, 7: 10, 8: 12 },
  gems: { 4: 6, 5: 9, 6: 12, 7: 15, 8: 18 },
  color: { 4: 24, 5: 34, 6: 44, 7: 54, 8: 64 },
  combo: { 4: 3, 5: 4, 6: 5, 7: 6, 8: 6 },
  timers: { 4: 3, 5: 5, 6: 6, 7: 7, 8: 8 },
};
// Timed bombs (1.3.0): placements a dealt one counts down from, by tier (src/core/game.ts TIMER_START is 6), and how many
// tick on the board at the start (the supply keeps two in play while the goal is open).
const TIMER_START_BY_TIER = { 4: 7, 5: 6, 6: 6, 7: 5, 8: 5 };
const MAX_CRATES = 10;
const STEEL_CELLS = { 4: 4, 5: 6, 6: 8, 7: 8, 8: 10 };
// Seeds per measurement: the expert is the slow 2-ply hint search, the casual proxy is cheap.
// The casual rate decides acceptance, so it gets enough games to trust: with 32 the author kept whichever candidate
// happened to measure hard, and fresh seeds (scripts/audit-campaign.mjs) found the late levels ~10 points easier.
const EXPERT_RUNS = 24, CASUAL_RUNS = 160;
// Accepted casual rate is within this of the curve, so a fresh 200-game audit lands within ±.1.
const CASUAL_BAND = .05;
// Supply pressure ceiling (src/core/game.ts flowSupplyProfile): the curve starts levels at ≤ 1, the author may go higher.
const MAX_PRESSURE = 1.5;
// Spikes (1.2.1) may go to 2: past 1.5 the supply gets stingier (src/core/game.ts flowSupplyProfile).
const SPIKE_MAX_PRESSURE = 2;
const SALT = Number(process.env.AUTHOR_SALT ?? 0);

const NAMES = {
  L: ['初识消除', '交错成行', '整齐划一', '横平竖直', '一行到底', '纵横交错', '满盘清空'],
  B: ['一点就炸', '炸弹开花', '轰隆隆', '连环引爆', '火花四溅', '爆破专家', '烟花大会', '一触即发', '引线', '火药桶', '爆米花', '惊天一响'],
  C: ['木箱来了', '敲敲打打', '箱子迷宫', '拆箱达人', '木屑纷飞', '箱阵', '搬空仓库', '木箱成墙', '拆到最后', '开箱有礼', '木箱山', '敲开它'],
  G: ['摘星星', '星光点点', '满天星', '星星小路', '追星', '星河', '星落棋盘', '流星雨', '星星口袋', '数星星', '星光大道'],
  S: ['铁块入门', '铁壁', '钢铁迷阵', '铁围栏', '铁心', '铁角落', '铁轨', '铁桥', '铁砧', '铁锁链', '铁打的阵'],
  K: ['颜色入门', '红红火火', '一片蓝天', '青青草地', '金色麦田', '紫色梦境', '彩色拼盘', '换个颜色', '调色盘', '彩虹糖', '一色到底'],
  T: ['定时炸弹', '滴答滴答', '分秒必争', '倒计时', '争分夺秒', '最后一秒', '时间到', '秒针'],
  X: ['连消入门', '一气呵成', '节奏大师', '连连看齐', '不停手', '乘胜追击', '连击风暴', '手感火热', '停不下来', '连珠炮', '一路连胜'],
  mixed: ['炸开木箱', '木箱里的炸弹', '火药仓库', '爆破拆迁', '星星炸弹', '木箱藏星', '星光爆破', '箱底寻星',
    '铁与木', '铁甲炸弹', '铁林寻星', '三重奏', '彩色炸弹', '彩色木箱', '铁色彩虹', '星色交辉', '连环炸弹', '铁中连击',
    '连拆木箱', '连星', '火力全开', '星铁相伴', '彩箱', '连击炸弹', '星箱', '彩铁炸弹', '彩色连击', '铁箱',
    '星爆', '铁星', '连拆', '彩箱炸弹', '炸铁', '星连', '彩木', '星光炸场', '彩星', '铁箱连击', '彩连', '星箱炸弹',
    '铁雷阵', '终极挑战', '彩虹星', '铁木交错', '星火燎原', '拆弹专家', '万箭齐发', '群星闪耀', '百炼成钢', '决战第一百关',
    // 101–200
    '铁中连环', '铁轨连击', '铁甲连消', '连击铁阵', '铁炸连环', '彩色节拍', '彩连不断', '一色连击', '彩虹连环', '彩星连击',
    '星行', '星光成行', '行行有星', '星行天下', '星行木箱', '行箱', '木箱成行', '拆箱成行', '行箱交错', '行箱炸弹',
    '箱底炸弹', '木箱爆竹', '炸箱寻星', '箱里乾坤', '爆破木箱', '星炸', '星光引线', '炸出星河', '星爆满天', '彩色星爆',
    '铁封木箱', '铁箱迷宫', '铁中拆箱', '铁箱快拆', '铁箱连拆', '彩星满天', '星色纷飞', '色彩星河', '彩星成双', '彩星木箱',
    '连环爆破', '连炸', '一路炸过', '连击火药', '炸行连击', '星箱寻宝', '箱中藏星', '星箱满仓', '拆箱摘星', '星箱铁壁',
    '铁中引线', '铁甲爆破', '铁炸', '铁炸连连', '彩铁爆破', '彩箱连环', '彩色拆迁', '颜色木箱', '彩箱满仓', '彩箱连击',
    '连星成串', '星连星', '连击摘星', '一路追星', '星行连击', '星铁', '铁林星光', '星铁交辉', '铁星满天', '彩铁星光',
    '彩炸', '彩色火药', '颜色爆破', '彩弹满天', '彩弹连击', '连拆不停', '连击开箱', '连环拆箱', '一路拆到底', '连箱摘星',
    '行箱爆破', '彩色连发', '星光收尾', '铁壁连环', '彩光四射', '炸星连连', '箱行天下', '决战第二百关',
    // 201–230
    '拆弹木箱', '定时木箱', '箱中倒数', '拆箱倒计时', '定时炸场', '双弹齐发', '倒数引爆', '火药钟', '拆弹满仓', '定时摘星',
    '星光倒数', '摘星计时', '星钟', '彩星倒数', '铁钟', '铁中拆弹', '倒数铁阵', '铁壁时钟', '连击拆弹', '彩色倒数',
    '终极倒计时'],
};
const LESSON_TEXT = {
  lines: n => `填满整行或整列就能消除，消除 ${n} 条行或列。`,
  bombs: n => `带炸弹的方块被消除时会炸掉周围一圈，引爆 ${n} 个炸弹。`,
  crates: n => `木箱所在的行或列消一次会裂开，再消一次就碎，打碎 ${n} 个木箱。`,
  gems: n => `消掉星星所在的行或列就能收集，收集 ${n} 颗星星。`,
  combo: n => `连着几步都有消除就涨连消，空一步也不断，打出 ${n} 连消。`,
  timers: n => `定时炸弹每放一块倒数 1，倒数完之前消掉它所在的行或列就算拆除；没拆掉，周围的方块会变成石块。拆除 ${n} 个定时炸弹。`,
};

const copy = value => structuredClone(value);
function random(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let n = Math.imul(seed ^ seed >>> 15, seed | 1);
    n ^= n + Math.imul(n ^ n >>> 7, n | 61);
    return ((n ^ n >>> 14) >>> 0) / 4294967296;
  };
}

/** Goals for a plan entry at a target scale (1 = the tier's full strength). */
function goalsFor(codes, difficulty, scale, rng) {
  // Steel is an obstacle with a lines goal of its own; in a pair it keeps that lines goal (so a pair still has two
  // goals that grow with the level), in a three-way boss it is only the obstacle.
  const goalCodes = [...codes].filter(code => code !== 'S' || codes.length <= 2);
  const share = goalCodes.length === 1 ? 1 : goalCodes.length === 2 ? .62 : .48;
  const n = kind => Math.max(kind === 'combo' ? 2 : 1, Math.round(TARGET[kind][difficulty] * share * scale));
  const primary = Math.floor(rng() * COLOR_COUNT);
  return goalCodes.map(code => {
    if (code === 'L' || code === 'S') return { kind: 'lines', target: n('lines') };
    if (code === 'B') return { kind: 'bombs', target: n('bombs') };
    if (code === 'C') return { kind: 'crates', target: n('crates') };
    if (code === 'G') return { kind: 'gems', target: n('gems') };
    if (code === 'T') return { kind: 'timers', target: n('timers') };
    if (code === 'K') return { kind: 'color', color: primary, target: n('color') };
    // Combo targets stay at the tier value: a longer streak is a different game, not a longer one. Only a lone combo
    // goal that is still too easy at full pressure (the author keeps scaling) gets one more.
    const bonus = goalCodes.length === 1 && scale >= 1.5 ? 1 : 0;
    return { kind: 'combo', target: Math.min(8, Math.max(2, Math.round(TARGET.combo[difficulty] * (goalCodes.length === 1 ? 1 : .75))) + bonus) };
  });
}

/** Seeded layout: two starter rows with gaps, then crates, steel, bombs and stars placed with mirror symmetry. */
function layout(codes, difficulty, goals, rng, number) {
  const board = Array.from({ length: 8 }, () => Array(8).fill(0));
  const color = () => 1 + Math.floor(rng() * COLOR_COUNT);
  const free = (x, y) => x >= 0 && y >= 0 && x < 8 && y < 8 && !board[y][x];
  // Two starter rows give an early clear (a third made combo levels trivial).
  const starters = 2;
  const rows = [];
  while (rows.length < starters) { const y = 1 + Math.floor(rng() * 6); if (!rows.some(r => Math.abs(r - y) < 2)) rows.push(y); }
  for (const y of rows) {
    const gap = Math.floor(rng() * 7), width = difficulty >= 7 && rng() < .5 ? 1 : 2;
    for (let x = 0; x < 8; x++) if (x < gap || x >= gap + width) board[y][x] = color();
  }
  const mirrored = (count, value) => {
    let placed = 0, guard = 0;
    while (placed < count && guard++ < 400) {
      const x = Math.floor(rng() * 4), y = Math.floor(rng() * 8);
      if (rows.includes(y) && rng() < .7) continue;
      for (const px of [x, 7 - x]) if (placed < count && free(px, y)) { board[y][px] = value; placed++; }
    }
  };
  const crates = goals.find(goal => goal.kind === 'crates');
  // Crates never start more than MAX_CRATES strong: a crowded opening is exactly the hard start the curve avoids.
  // Steel shares the board with them, so steel levels hold fewer crates.
  if (crates) mirrored(Math.min(codes.includes('S') ? 8 : MAX_CRATES, crates.target), CRATE);
  else if (codes.includes('C')) mirrored(2, CRATE);
  if (codes.includes('S')) {
    // Steel never fills more than three cells of one line, so every row and column can still be cleared.
    let placed = 0, guard = 0;
    const want = STEEL_CELLS[difficulty] - (codes.length > 1 ? 2 : 0);
    while (placed < want && guard++ < 400) {
      const x = Math.floor(rng() * 4), y = Math.floor(rng() * 8);
      const ok = px => free(px, y) && board[y].filter(v => v === STEEL).length < 2 && board.filter(row => row[px] === STEEL).length < 3;
      if (ok(x) && ok(7 - x)) { board[y][x] = STEEL; board[y][7 - x] = STEEL; placed += 2; }
    }
  }
  const bombs = [];
  const bombGoal = goals.find(goal => goal.kind === 'bombs');
  if (bombGoal) {
    // Opening bombs sit in or next to the starter rows so the first clears set some off; later tiers add a chain pair.
    const want = Math.min(bombGoal.target, difficulty <= 4 ? 3 : difficulty >= 7 ? 4 : 3);
    let guard = 0;
    while (bombs.length < want && guard++ < 400) {
      const y = rows[bombs.length % rows.length] + (bombs.length >= rows.length ? (rng() < .5 ? -1 : 1) : 0), x = Math.floor(rng() * 8);
      if (y < 0 || y > 7 || bombs.some(b => Math.abs(b.x - x) + Math.abs(b.y - y) < 2)) continue;
      if (!board[y][x]) board[y][x] = color();
      if (board[y][x] > COLOR_COUNT) continue;
      bombs.push({ x, y });
    }
  }
  const gems = [];
  if (goals.some(goal => goal.kind === 'gems')) {
    for (const y of rows) {
      const cells = board[y].map((v, x) => ({ v, x })).filter(c => c.v && c.v <= COLOR_COUNT && !bombs.some(b => b.x === c.x && b.y === y));
      if (cells.length) { const c = cells[Math.floor(rng() * cells.length)]; gems.push({ x: c.x, y }); }
    }
  }
  // Timed bombs start on starter-row blocks (one in a lesson, two otherwise), counting down from the level's start.
  const timers = [];
  if (goals.some(goal => goal.kind === 'timers')) {
    const want = difficulty <= 4 ? 1 : 2, start = TIMER_START_BY_TIER[difficulty];
    for (const y of rows) {
      if (timers.length >= want) break;
      const cells = board[y].map((v, x) => ({ v, x })).filter(c => c.v && c.v <= COLOR_COUNT && !bombs.some(b => b.x === c.x && b.y === y) && !gems.some(g => g.x === c.x && g.y === y));
      if (cells.length) { const c = cells[Math.floor(rng() * cells.length)]; timers.push({ x: c.x, y, left: start }); }
    }
  }
  // A colour goal starts with some of its colour already on the board.
  const colorGoal = goals.find(goal => goal.kind === 'color');
  if (colorGoal) for (const y of rows) for (let x = 0; x < 8; x++) if (board[y][x] && board[y][x] <= COLOR_COUNT && rng() < .4) board[y][x] = colorGoal.color + 1;
  return { board, bombs, gems, timers };
}

function titleFor(codes, counters) {
  const key = codes.length === 1 ? codes : 'mixed';
  const list = NAMES[key];
  return list[counters[key]++ % list.length];
}
function goalText(goal) {
  return goal.kind === 'lines' ? `消除 ${goal.target} 条行或列` : goal.kind === 'bombs' ? `引爆 ${goal.target} 个炸弹`
    : goal.kind === 'timers' ? `拆除 ${goal.target} 个定时炸弹`
    : goal.kind === 'crates' ? `打碎 ${goal.target} 个木箱` : goal.kind === 'gems' ? `收集 ${goal.target} 颗星星`
    : goal.kind === 'combo' ? `打出 ${goal.target} 连消` : `消除 ${goal.target} 块${COLOR_NAMES[goal.color]}方块`;
}
function describe(codes, goals, learning) {
  const mechanic = MECHANIC[codes];
  if (learning && LESSON_TEXT[mechanic]) return LESSON_TEXT[mechanic](goals[0].target);
  if (codes === 'S') return `铁块不会消失，但能帮你凑满所在的行和列。${goalText(goals[0])}。`;
  const steel = codes.length > 1 && codes.includes('S') ? '铁块挡路，' : '';
  return `${steel}${goals.map(goalText).join('，')}${goals.length > 1 ? '，全部目标都要完成' : ''}。`;
}
function subtitleFor(codes) {
  const names = { L: '消线', B: '炸弹', C: '木箱', G: '星星', S: '铁块', K: '颜色', X: '连消', T: '定时炸弹' };
  return codes.length === 1 ? `${names[codes]}挑战` : [...codes].map(code => names[code]).join('＋');
}

function definition(index, codes, difficulty, scale, seed, title, learning, pressure) {
  const rng = random(seed), goals = goalsFor(codes, difficulty, scale, rng);
  const { board, bombs, gems, timers } = layout(codes, difficulty, goals, rng, index + 1);
  const crateCount = board.flat().filter(v => v === CRATE).length;
  for (const goal of goals) if (goal.kind === 'crates') goal.target = Math.min(goal.target, crateCount);
  const id = `level-${String(index + 1).padStart(2, '0')}`;
  return {
    id, number: index + 1, mechanic: codes.length === 1 ? MECHANIC[codes] : 'mixed', learning,
    title, subtitle: subtitleFor(codes), description: describe(codes, goals, learning), difficulty,
    timeLimitSeconds: null, maxMoves: 300, flow: { seed, openingBatches: learning ? 4 : 3, pressure: +pressure.toFixed(2) },
    starScores: [0, 10, 20], board, gems, ice: [], ...(bombs.length || goals.some(g => g.kind === 'bombs') ? { bombs } : {}),
    ...(goals.some(g => g.kind === 'timers') ? { timers, timerStart: TIMER_START_BY_TIER[difficulty] } : {}),
    goals, batches: [], solution: [],
  };
}

/**
 * An off-route first move must not lose within six moves (tests/pacing.test.ts): the first, middle and last legal
 * placements, then the hint bot (blind tray-beam player on classic levels).
 */
function openingsSurvive(level, opening) {
  const lab = !!level.bombs || !!level.timers || level.goals.some(goal => ['crates', 'bombs', 'combo', 'timers'].includes(goal.kind)) ||
    level.board.some(row => row.some(value => value > COLOR_COUNT));
  const moves = legalMoves(opening);
  for (const first of [moves[0], moves[Math.floor(moves.length / 2)], moves.at(-1)]) {
    let state = placePiece(opening, first.index, first.x, first.y).state;
    while (state.status === 'playing' && state.moves < 6) {
      const move = lab ? findHint(state) : chooseBlindMove(state, level, 19, 'tray-beam');
      if (!move) return false;
      state = placePiece(state, move.index, move.x, move.y).state;
    }
    if (state.status === 'lost' || (state.batch < 2 && state.status !== 'won')) return false;
  }
  return true;
}

/** Plays the level with the hint bot from its own seed; returns the final state and the move list. */
function play(level, seed, record = false) {
  const original = level.flow.seed;
  level.flow.seed = seed;
  let state = createLevel(level.id);
  const batches = [], solution = [];
  while (state.status === 'playing' && state.moves < 160) {
    if (record && !batches[state.batch]) batches[state.batch] = copy(state.pieces.slice(0, 3));
    const t0 = Date.now();
    const hint = findHint(state);
    if (!hint) break;
    const t1 = Date.now();
    const result = placePiece(state, hint.index, hint.x, hint.y);
    if (process.env.AUTHOR_DEBUG && Date.now() - t0 > 500) console.error(`slow move ${state.moves}: hint ${t1 - t0}ms place ${Date.now() - t1}ms`);
    if (!result) break;
    solution.push({ ...hint });
    state = result.state;
  }
  level.flow.seed = original;
  return { state, batches, solution };
}

function measure(level) {
  const results = [];
  for (let run = 0; run < EXPERT_RUNS; run++) {
    const { state } = play(level, level.flow.seed + 7919 * (run + 1));
    results.push({ won: state.status === 'won', moves: state.moves });
  }
  const won = results.filter(r => r.won);
  return { win: won.length / EXPERT_RUNS, moves: won.length ? won.reduce((a, r) => a + r.moves, 0) / won.length : 0 };
}

/** Casual proxy (src/core/bots.ts): one-ply, noisy — a player who plays by eye; far weaker than the expert. */
function casual(level, seed) {
  const original = level.flow.seed, rng = random(seed);
  level.flow.seed = seed;
  let state = createLevel(level.id);
  while (state.status === 'playing' && state.moves < 200) {
    const move = casualMove(state, rng);
    if (!move) break;
    state = placePiece(state, move.index, move.x, move.y).state;
  }
  level.flow.seed = original;
  return state;
}
function measureCasual(level, first = 1) {
  let wins = 0, moves = 0;
  for (let run = 0; run < CASUAL_RUNS; run++) {
    const state = casual(level, level.flow.seed + 104729 * (run + first));
    if (state.status === 'won') { wins++; moves += state.moves; }
  }
  return { win: wins / CASUAL_RUNS, moves: wins ? moves / wins : 0 };
}

function author(index, counters, fixedTitle) {
  const [codes, role] = PLAN[index], difficulty = TIER[role], target = curve(index + 1, role);
  const learning = role === 'learn';
  const title = fixedTitle ?? titleFor(codes, counters);
  // Start the targets near the length curve (the tier tables were written for ~30-move levels).
  let scale = target.moves / 30 / ROLE[role].length * (role === 'learn' ? .8 : 1), pressure = target.pressure, best = null;
  // Fallback when no attempt fits every band: casual miss in bands plus length miss in 12% steps.
  const cost = candidate => Math.abs(candidate.casual.win - target.casual) / CASUAL_BAND + Math.max(0, Math.abs(candidate.stats.moves / target.moves - 1) - .12) / .12;
  for (let attempt = 0; attempt < 16; attempt++) {
    // AUTHOR_SALT tries another family of layouts (for --redo of a level the audit still flags).
    const seed = 810000 + index * 1009 + attempt * 137 + SALT * 100003;
    const level = definition(index, codes, difficulty, scale, seed, title, learning, pressure);
    LEVELS.splice(0, LEVELS.length, level);
    // The opening must stay open (tests/pacing.test.ts): plenty of ways to place the whole first tray. Otherwise try another seed.
    const opening = createLevel(level.id), branches = firstTrayBranches(opening);
    const cells = opening.board.flat();
    if (branches.fullTrayFirstMoves < 14 || branches.distinctOrigins < 8 || cells.filter(Boolean).length > 32 ||
      cells.filter(v => v >= 1 && v <= COLOR_COUNT).length > 22 || !openingsSurvive(level, opening)) continue;
    const witness = play(level, seed, true);
    const stats = measure(level);
    // Combo targets do not scale (a longer streak is a different game, not a longer one), so their length is not tuned.
    // Crate goals stop growing at the crates on the board, so a level whose only growing goal is capped cannot get
    // longer — but it can get shorter (fewer crates on the board).
    const crateCount = level.board.flat().filter(v => v === CRATE).length;
    const growable = level.goals.some(goal => goal.kind !== 'combo' && !(goal.kind === 'crates' && goal.target >= crateCount));
    const shrinkable = level.goals.some(goal => goal.kind !== 'combo');
    const ratio = stats.moves / target.moves;
    const fair = witness.state.status === 'won' && stats.win >= target.expert;
    // ±10% here so the audit's fresh seeds land within ±15%.
    const short = growable && ratio < .9, long = shrinkable && ratio > (role === 'spike' ? 1.2 : 1.1);
    const casualStats = fair ? measureCasual(level) : null;
    const candidate = { level, witness, stats, casual: casualStats, scale, pressure, target };
    if (process.env.AUTHOR_DEBUG) console.error(index + 1, attempt, scale.toFixed(2), pressure.toFixed(2), JSON.stringify(stats), JSON.stringify(casualStats), level.goals.map(goalText).join('/'));
    if (!fair) { scale *= .88; continue; }
    if (!best || cost(candidate) < cost(best)) best = candidate;
    if (short) { scale *= Math.min(1.35, Math.max(1.05, 1 / ratio)); continue; }
    if (long) { scale *= Math.max(.75, Math.min(.95, 1 / ratio)); continue; }
    // Spikes (1.2.1) must land inside 35–45% on fresh seeds too, so they are accepted within ±3 of 40.
    // 1–100 (1.5.3, level-art.md): ±4 here so a fresh audit lands inside level-art's ±8.
    const band = index < 100 ? .04 : role === 'spike' ? .03 : CASUAL_BAND;
    let miss = casualStats.win - target.casual;
    if (Math.abs(miss) <= band) {
      // Confirm on a second set of seeds: picking whichever attempt happened to measure in band on one fixed set
      // left shipped levels easier than measured. Both sets together are the estimate; both must be in band.
      const confirm = measureCasual(level, 1 + CASUAL_RUNS);
      candidate.casual = { win: (casualStats.win + confirm.win) / 2, moves: (casualStats.moves + confirm.moves) / 2 };
      if (best === candidate || cost(candidate) < cost(best)) best = candidate;
      miss = candidate.casual.win - target.casual;
      // Each set on its own must be in band: a candidate that is only in band on average was usually lucky once.
      if (Math.abs(confirm.win - target.casual) <= band) return candidate;
    }
    // Too easy for the casual player: let the board fill up sooner (more pressure), or ask for a bit more.
    // Pressure above 1 (to MAX_PRESSURE) squeezes earlier in the level; only then do the goals grow.
    const cap = role === 'spike' || role === 'super' ? SPIKE_MAX_PRESSURE : MAX_PRESSURE;
    if (miss > 0) { if (pressure < cap) pressure = Math.min(cap, pressure + (miss > .12 ? .2 : .1)); else scale *= 1.08; }
    else if (pressure > 0) pressure = Math.max(0, pressure - (miss < -.12 ? .2 : .1));
    else scale *= .92;
  }
  if (best) return best;
  throw Error(`Cannot author ${index + 1} ${codes}`);
}

function finalize({ level, witness }) {
  level.batches = witness.batches;
  level.solution = witness.solution;
  const score = witness.state.score;
  level.starScores = [0, Math.max(10, Math.round(score * .7 / 10) * 10), score];
  level.maxMoves = Math.max(300, Math.ceil(witness.state.moves * 1.6 / 3) * 3);
  // The runtime must reproduce the witness exactly from the stored seed.
  LEVELS.splice(0, LEVELS.length, level);
  let state = createLevel(level.id);
  for (const move of level.solution) state = placePiece(state, move.index, move.x, move.y).state;
  if (state.status !== 'won' || state.score !== score) throw Error(`${level.id}: witness does not replay`);
  return level;
}

function reportRow(index, authored, level) {
  return { id: level.id, codes: PLAN[index][0], role: PLAN[index][1], scale: +authored.scale.toFixed(2),
    pressure: level.flow.pressure, targetMoves: +authored.target.moves.toFixed(1), win: authored.stats.win, moves: +authored.stats.moves.toFixed(1),
    targetCasual: +authored.target.casual.toFixed(2), casualWin: authored.casual?.win, casualMoves: +(authored.casual?.moves ?? 0).toFixed(1), witnessMoves: level.solution.length,
    goals: level.goals.map(goalText).join(' / '), stars: level.starScores.slice(1) };
}

const key = cell => cell.y * 8 + cell.x;
function encode(definitions) {
  const lines = [`import type { LevelDefinition } from './level-types.ts';`, `export type { LevelDefinition } from './level-types.ts';`, ``,
    `// Generated by scripts/author-campaign.mjs (plan and tuning in docs/CAMPAIGN.md). Board digits: 1–5 colours, 6 steel, 7 crate.`,
    `const board = (rows: string[]) => rows.map(row => [...row].map(cell => cell === '.' ? 0 : Number(cell)));`,
    `type PieceSpec = [id: string, color: number, star: 0 | 1, coordinates: number[], bomb?: 0 | 1, timer?: number];`,
    `function batches(groups: PieceSpec[][]): LevelDefinition['batches'] {`,
    `  return groups.map(group => group.map(([id, color, star, coordinates, bomb, timer]) => ({`,
    `    id, color, ...(star ? { star: true } : {}), ...(bomb ? { bomb: true } : {}), ...(timer ? { timer } : {}),`,
    `    cells: coordinates.map(value => ({ x: value % 8, y: Math.floor(value / 8) })),`,
    `  })));`, `}`, ``,
    `/** Seeded campaign supply follows the current board and goal progress.`,
    ` * Batches and solution are a recorded no-tool bot win (the three-star score); runtime hints never read them. */`,
    `export const LEVELS: readonly LevelDefinition[] = [`];
  for (const level of definitions) {
    lines.push(`  {`, `    id: '${level.id}', number: ${level.number}, mechanic: '${level.mechanic}', learning: ${level.learning},`,
      `    title: '${level.title}', subtitle: '${level.subtitle}', difficulty: ${level.difficulty},`,
      `    description: '${level.description}', timeLimitSeconds: null, maxMoves: ${level.maxMoves},`,
      `    flow: ${JSON.stringify(level.flow)}, starScores: ${JSON.stringify(level.starScores)},`, `    board: board([`);
    for (const row of level.board) lines.push(`      '${row.map(c => c || '.').join('')}',`);
    lines.push(`    ]),`, `    gems: ${JSON.stringify(level.gems)}, ice: [],${level.bombs ? ` bombs: ${JSON.stringify(level.bombs)},` : ''}${level.timers ? ` timers: ${JSON.stringify(level.timers)}, timerStart: ${level.timerStart},` : ''}`,
      `    goals: ${JSON.stringify(level.goals)},`, `    batches: batches([`);
    for (const group of level.batches) lines.push(`      ${JSON.stringify(group.map(p => [p.id, p.color ?? 0, p.star ? 1 : 0, p.cells.map(key), ...(p.bomb || p.timer ? [p.bomb ? 1 : 0] : []), ...(p.timer ? [p.timer] : [])]))},`);
    lines.push(`    ]),`, `    solution: ${JSON.stringify(level.solution)},`, `  },`);
  }
  lines.push(`];`, ``);
  return lines.join('\n');
}

// Shared with scripts/author-variants.mjs (the difficulty tuner's alternatives).
export { random, play, measure, measureCasual, describe, goalText, curve, PLAN, CRATE, EXPERT_RUNS, CASUAL_RUNS };

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (!isMain) { /* imported */ } else if (process.argv.includes('--verify')) {
  const all = [...LEVELS];
  for (const level of all) {
    LEVELS.splice(0, LEVELS.length, ...all);
    let state = createLevel(level.id);
    for (const move of level.solution) state = placePiece(state, move.index, move.x, move.y)?.state ?? state;
    if (state.status !== 'won' || state.score !== level.starScores[2]) throw Error(`${level.id}: witness no longer wins with three stars`);
  }
  console.log(`${all.length} witnesses replay to three-star wins.`);
} else if (process.argv.includes('--redo-worker')) {
  // One level for --redo: keeps the shipped title, prints the finished definition and report row as one JSON line.
  const index = Number(process.argv[process.argv.indexOf('--redo-worker') + 1]) - 1;
  // A level not authored yet takes the next name of its kind, counted through the plan as a full run would.
  let title = LEVELS[index]?.title;
  if (!title) { const counters = { L: 0, B: 0, C: 0, G: 0, S: 0, K: 0, X: 0, T: 0, mixed: 0 }; for (let i = 0; i <= index; i++) title = titleFor(PLAN[i][0], counters); }
  const authored = author(index, null, title), level = finalize(authored);
  process.stdout.write(JSON.stringify({ level, row: reportRow(index, authored, level) }) + '\n');
} else if (process.argv.includes('--redo')) {
  // Re-author only the listed levels (e.g. the ones scripts/audit-campaign.mjs flags), in parallel; the rest stay as shipped.
  const list = process.argv[process.argv.indexOf('--redo') + 1].split(',').map(Number), all = [...LEVELS];
  const reportPath = path.join(root, '.local/campaign-report.json'), report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  const queue = [...list];
  const worker = async () => {
    while (queue.length) {
      const n = queue.shift();
      const out = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--redo-worker', String(n)], { stdio: ['ignore', 'pipe', 'inherit'] });
        let text = '';
        child.stdout.on('data', chunk => { text += chunk; });
        child.on('exit', code => code ? reject(Error(`level ${n} exited ${code}`)) : resolve(JSON.parse(text)));
      });
      all[n - 1] = out.level; report[n - 1] = out.row;
      console.log(JSON.stringify(out.row));
    }
  };
  await Promise.all(Array.from({ length: Math.min(list.length, Math.max(1, Math.min(HEAVY_PARALLEL, availableParallelism() - 2))) }, worker));
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(output, encode(all));
  console.log(`Re-authored ${list.length} levels.`);
} else {
  const only = process.argv.indexOf('--only'), pick = only >= 0 ? Number(process.argv[only + 1]) - 1 : -1;
  const counters = { L: 0, B: 0, C: 0, G: 0, S: 0, K: 0, X: 0, T: 0, mixed: 0 }, definitions = [], report = [];
  for (let index = 0; index < PLAN.length; index++) {
    if (pick >= 0 && index !== pick) { titleFor(PLAN[index][0], counters); continue; }
    const authored = author(index, counters), level = finalize(authored);
    definitions.push(level);
    const row = reportRow(index, authored, level);
    report.push(row);
    console.log(JSON.stringify(row));
  }
  if (pick < 0) {
    fs.mkdirSync(path.join(root, '.local'), { recursive: true });
    fs.writeFileSync(path.join(root, '.local/campaign-report.json'), JSON.stringify(report, null, 2) + '\n');
    fs.writeFileSync(output, encode(definitions));
    console.log(`Wrote ${definitions.length} levels.`);
  }
}
