/**
 * Authors the 100-level campaign (docs/CAMPAIGN.md) and writes src/core/levels.ts.
 *
 * Each level comes from the PLAN below: which mechanics it uses and a difficulty tier (4 easy … 8 hard).
 * A seeded layout (starter rows, crates, steel, bombs, stars) is built for it, then the built-in hint bot
 * (no tools) plays it on many supply seeds. Targets are scaled until the bot's win rate and move count
 * fit the tier, so difficulty rises and falls like a wave. One winning bot run is stored as the
 * witness (batches + solution); its score is the three-star line, 70% of it the two-star line.
 *
 *   node scripts/author-campaign.mjs            author all 100 and write src/core/levels.ts
 *   node scripts/author-campaign.mjs --only 3   author one level and print its metrics (no write)
 *   node scripts/author-campaign.mjs --verify   replay every stored witness against the runtime
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '../src/core/levels.ts';
import { createLevel, findHint, getLevelGoals, placePiece } from '../src/core/game.ts';
import { COLOR_COUNT, COLOR_NAMES } from '../src/core/colors.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = path.join(root, 'src/core/levels.ts');
const STEEL = 6, CRATE = 7;

// Mechanic codes: L lines · B bombs · C crates · G stars · S steel (obstacle; lines goal when alone) · K colour · X combo.
// [codes, difficulty]. Single-mechanic runs of six with a wavy difficulty, then mixes; 59–100 rotate mixes with breathers.
const PLAN = [
  ['L', 4], ['L', 5],
  ['B', 4], ['B', 5], ['B', 4], ['B', 6], ['B', 5], ['B', 7],
  ['C', 4], ['C', 5], ['C', 5], ['C', 6], ['C', 5], ['C', 7],
  ['BC', 5], ['BC', 6], ['BC', 5], ['BC', 7],
  ['G', 4], ['G', 5], ['G', 5], ['G', 6], ['G', 5], ['G', 7],
  ['GB', 5], ['GC', 6], ['GB', 5], ['GC', 7],
  ['S', 4], ['S', 5], ['S', 5], ['S', 6], ['S', 5], ['S', 7],
  ['SC', 5], ['SB', 6], ['SG', 5], ['SBC', 7],
  ['K', 4], ['K', 5], ['K', 5], ['K', 6], ['K', 5], ['K', 7],
  ['KB', 5], ['KC', 6], ['KS', 5], ['KG', 7],
  ['X', 4], ['X', 5], ['X', 5], ['X', 6], ['X', 5], ['X', 7],
  ['XB', 5], ['XS', 6], ['XC', 5], ['XG', 7],
  ['BC', 5], ['GS', 6], ['B', 5], ['KC', 7], ['XS', 6], ['BCS', 8],
  ['G', 5], ['KB', 6], ['CS', 5], ['XB', 7], ['GC', 6], ['BKS', 8],
  ['C', 5], ['GB', 6], ['XK', 5], ['SC', 7], ['BG', 6], ['CGS', 8],
  ['S', 5], ['KX', 6], ['BC', 5], ['GS', 7], ['XC', 6], ['BKC', 8],
  ['K', 5], ['BS', 6], ['GX', 5], ['CK', 7], ['BG', 6], ['SCX', 8],
  ['B', 5], ['GK', 6], ['CS', 5], ['XB', 7], ['KG', 6], ['BCG', 8],
  ['C', 6], ['SB', 7], ['GX', 6], ['KC', 7], ['BS', 6], ['BCSG', 8],
];

const MECHANIC = { L: 'lines', B: 'bombs', C: 'crates', G: 'gems', S: 'steel', K: 'colors', X: 'combo' };
// Full-strength targets for a single-mechanic level of each tier; mixes take a share of these.
const TARGET = {
  lines: { 4: 8, 5: 12, 6: 16, 7: 20, 8: 24 },
  bombs: { 4: 3, 5: 5, 6: 7, 7: 9, 8: 11 },
  crates: { 4: 4, 5: 6, 6: 8, 7: 10, 8: 12 },
  gems: { 4: 6, 5: 9, 6: 12, 7: 15, 8: 18 },
  color: { 4: 24, 5: 34, 6: 44, 7: 54, 8: 64 },
  combo: { 4: 3, 5: 4, 6: 5, 7: 6, 8: 6 },
};
const STEEL_CELLS = { 4: 4, 5: 6, 6: 8, 7: 8, 8: 10 };
// Bot acceptance per tier: minimum win rate over RUNS supply seeds and the mean-move window it should land in.
const RUNS = 16;
const BAND = { 4: { win: 1, moves: [8, 32] }, 5: { win: .94, moves: [16, 44] }, 6: { win: .87, moves: [24, 56] }, 7: { win: .75, moves: [30, 68] }, 8: { win: .62, moves: [36, 80] } };

const NAMES = {
  L: ['初识消除', '交错成行', '整齐划一', '横平竖直'],
  B: ['一点就炸', '炸弹开花', '轰隆隆', '连环引爆', '火花四溅', '爆破专家', '烟花大会', '一触即发'],
  C: ['木箱来了', '敲敲打打', '箱子迷宫', '拆箱达人', '木屑纷飞', '箱阵', '搬空仓库', '木箱成墙', '拆到最后'],
  G: ['摘星星', '星光点点', '满天星', '星星小路', '追星', '星河', '星落棋盘'],
  S: ['铁块入门', '铁壁', '钢铁迷阵', '铁围栏', '铁心', '铁角落', '铁轨', '铁桥'],
  K: ['颜色入门', '红红火火', '一片蓝天', '青青草地', '金色麦田', '紫色梦境', '彩色拼盘', '换个颜色'],
  X: ['连消入门', '一气呵成', '节奏大师', '连连看齐', '不停手', '乘胜追击', '连击风暴', '手感火热'],
  mixed: ['炸开木箱', '木箱里的炸弹', '火药仓库', '爆破拆迁', '星星炸弹', '木箱藏星', '星光爆破', '箱底寻星',
    '铁与木', '铁甲炸弹', '铁林寻星', '三重奏', '彩色炸弹', '彩色木箱', '铁色彩虹', '星色交辉', '连环炸弹', '铁中连击',
    '连拆木箱', '连星', '火力全开', '星铁相伴', '彩箱', '连击炸弹', '星箱', '彩铁炸弹', '彩色连击', '铁箱',
    '星爆', '铁星', '连拆', '彩箱炸弹', '炸铁', '星连', '彩木', '星光炸场', '彩星', '铁箱连击', '彩连', '星箱炸弹',
    '铁雷阵', '终极挑战', '彩虹星', '铁木交错', '星火燎原', '拆弹专家', '万箭齐发', '群星闪耀', '百炼成钢', '决战第一百关'],
};
const LESSON_TEXT = {
  lines: n => `填满整行或整列就能消除，消除 ${n} 条行或列。`,
  bombs: n => `带炸弹的方块被消除时会炸掉周围一圈，引爆 ${n} 个炸弹。`,
  crates: n => `木箱所在的行或列消一次会裂开，再消一次就碎，打碎 ${n} 个木箱。`,
  gems: n => `消掉星星所在的行或列就能收集，收集 ${n} 颗星星。`,
  combo: n => `连着几步都有消除就涨连消，空一步也不断，打出 ${n} 连消。`,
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
  const goalCodes = [...codes].filter(code => code !== 'S' || codes === 'S');
  const share = goalCodes.length === 1 ? 1 : goalCodes.length === 2 ? .62 : .48;
  const n = kind => Math.max(kind === 'combo' ? 2 : 1, Math.round(TARGET[kind][difficulty] * share * scale));
  const primary = Math.floor(rng() * COLOR_COUNT);
  return goalCodes.map(code => {
    if (code === 'L' || code === 'S') return { kind: 'lines', target: n('lines') };
    if (code === 'B') return { kind: 'bombs', target: n('bombs') };
    if (code === 'C') return { kind: 'crates', target: n('crates') };
    if (code === 'G') return { kind: 'gems', target: n('gems') };
    if (code === 'K') return { kind: 'color', color: primary, target: n('color') };
    // Combo targets stay at the tier value: a longer streak is a different game, not a longer one.
    return { kind: 'combo', target: Math.max(2, Math.round(TARGET.combo[difficulty] * (goalCodes.length === 1 ? 1 : .75))) };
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
  if (crates) mirrored(crates.target, CRATE);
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
  // A colour goal starts with some of its colour already on the board.
  const colorGoal = goals.find(goal => goal.kind === 'color');
  if (colorGoal) for (const y of rows) for (let x = 0; x < 8; x++) if (board[y][x] && board[y][x] <= COLOR_COUNT && rng() < .4) board[y][x] = colorGoal.color + 1;
  return { board, bombs, gems };
}

function titleFor(codes, counters) {
  const key = codes.length === 1 ? codes : 'mixed';
  const list = NAMES[key];
  return list[counters[key]++ % list.length];
}
function goalText(goal) {
  return goal.kind === 'lines' ? `消除 ${goal.target} 条行或列` : goal.kind === 'bombs' ? `引爆 ${goal.target} 个炸弹`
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
  const names = { L: '消线', B: '炸弹', C: '木箱', G: '星星', S: '铁块', K: '颜色', X: '连消' };
  return codes.length === 1 ? `${names[codes]}挑战` : [...codes].map(code => names[code]).join('＋');
}

function definition(index, codes, difficulty, scale, seed, title, learning) {
  const rng = random(seed), goals = goalsFor(codes, difficulty, scale, rng);
  const { board, bombs, gems } = layout(codes, difficulty, goals, rng, index + 1);
  const crateCount = board.flat().filter(v => v === CRATE).length;
  for (const goal of goals) if (goal.kind === 'crates') goal.target = Math.min(goal.target, crateCount);
  const id = `level-${String(index + 1).padStart(2, '0')}`;
  return {
    id, number: index + 1, mechanic: codes.length === 1 ? MECHANIC[codes] : 'mixed', learning,
    title, subtitle: subtitleFor(codes), description: describe(codes, goals, learning), difficulty,
    timeLimitSeconds: null, maxMoves: 300, flow: { seed, openingBatches: learning ? 4 : 3 },
    starScores: [0, 10, 20], board, gems, ice: [], ...(bombs.length || goals.some(g => g.kind === 'bombs') ? { bombs } : {}),
    goals, batches: [], solution: [],
  };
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
  for (let run = 0; run < RUNS; run++) {
    const { state } = play(level, level.flow.seed + 7919 * (run + 1));
    results.push({ won: state.status === 'won', moves: state.moves, score: state.score });
  }
  const won = results.filter(r => r.won);
  return { win: won.length / RUNS, moves: won.length ? won.reduce((a, r) => a + r.moves, 0) / won.length : 0 };
}

function author(index, counters) {
  const [codes, difficulty] = PLAN[index];
  const learning = codes.length === 1 && PLAN.findIndex(([c]) => c === codes) === index;
  const title = titleFor(codes, counters), band = BAND[difficulty];
  let scale = 1, best = null;
  for (let attempt = 0; attempt < 14; attempt++) {
    const seed = 810000 + index * 1009 + attempt * 137;
    const level = definition(index, codes, difficulty, scale, seed, title, learning);
    LEVELS.splice(0, LEVELS.length, level);
    const witness = play(level, seed, true);
    const stats = measure(level);
    const tooHard = stats.win < band.win || stats.moves > band.moves[1];
    // A pure combo level is short by nature; only its win rate is checked.
    // Combo targets do not scale, so a combo-only goal list is never "too easy" (raising the scale would change nothing).
    const scalable = level.goals.some(goal => goal.kind !== 'combo');
    const tooEasy = stats.win >= band.win && stats.moves < (scalable ? band.moves[0] : 6);
    const candidate = { level, witness, stats, scale };
    if (process.env.AUTHOR_DEBUG) console.error(index + 1, attempt, scale.toFixed(2), witness.state.status, witness.state.moves, JSON.stringify(stats), level.goals.map(goalText).join('/'));
    if (witness.state.status === 'won' && !tooHard && !tooEasy) return candidate;
    if (witness.state.status === 'won' && !tooHard && (!best || Math.abs(stats.moves - band.moves[0]) < Math.abs(best.stats.moves - band.moves[0]))) best = candidate;
    // Too hard: ease the targets; too easy: raise them (combo targets move slowly, they are already short).
    if (tooHard || witness.state.status !== 'won') scale *= .88;
    else if (tooEasy) scale *= 1.12;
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

const key = cell => cell.y * 8 + cell.x;
function encode(definitions) {
  const lines = [`import type { LevelDefinition } from './level-types.ts';`, `export type { LevelDefinition } from './level-types.ts';`, ``,
    `// Generated by scripts/author-campaign.mjs (plan and tuning in docs/CAMPAIGN.md). Board digits: 1–5 colours, 6 steel, 7 crate.`,
    `const board = (rows: string[]) => rows.map(row => [...row].map(cell => cell === '.' ? 0 : Number(cell)));`,
    `type PieceSpec = [id: string, color: number, star: 0 | 1, coordinates: number[], bomb?: 1];`,
    `function batches(groups: PieceSpec[][]): LevelDefinition['batches'] {`,
    `  return groups.map(group => group.map(([id, color, star, coordinates, bomb]) => ({`,
    `    id, color, ...(star ? { star: true } : {}), ...(bomb ? { bomb: true } : {}),`,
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
    lines.push(`    ]),`, `    gems: ${JSON.stringify(level.gems)}, ice: [],${level.bombs ? ` bombs: ${JSON.stringify(level.bombs)},` : ''}`,
      `    goals: ${JSON.stringify(level.goals)},`, `    batches: batches([`);
    for (const group of level.batches) lines.push(`      ${JSON.stringify(group.map(p => [p.id, p.color ?? 0, p.star ? 1 : 0, p.cells.map(key), ...(p.bomb ? [1] : [])]))},`);
    lines.push(`    ]),`, `    solution: ${JSON.stringify(level.solution)},`, `  },`);
  }
  lines.push(`];`, ``);
  return lines.join('\n');
}

if (process.argv.includes('--verify')) {
  const all = [...LEVELS];
  for (const level of all) {
    LEVELS.splice(0, LEVELS.length, ...all);
    let state = createLevel(level.id);
    for (const move of level.solution) state = placePiece(state, move.index, move.x, move.y)?.state ?? state;
    if (state.status !== 'won' || state.score !== level.starScores[2]) throw Error(`${level.id}: witness no longer wins with three stars`);
  }
  console.log(`${all.length} witnesses replay to three-star wins.`);
} else {
  const only = process.argv.indexOf('--only'), pick = only >= 0 ? Number(process.argv[only + 1]) - 1 : -1;
  const counters = { L: 0, B: 0, C: 0, G: 0, S: 0, K: 0, X: 0, mixed: 0 }, definitions = [], report = [];
  for (let index = 0; index < PLAN.length; index++) {
    if (pick >= 0 && index !== pick) { titleFor(PLAN[index][0], counters); continue; }
    const authored = author(index, counters), level = finalize(authored);
    definitions.push(level);
    const row = { id: level.id, codes: PLAN[index][0], difficulty: level.difficulty, scale: +authored.scale.toFixed(2),
      win: authored.stats.win, moves: +authored.stats.moves.toFixed(1), witnessMoves: level.solution.length,
      goals: level.goals.map(goalText).join(' / '), stars: level.starScores.slice(1) };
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
