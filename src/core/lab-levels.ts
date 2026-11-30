import type { Cell } from './game.ts';
import type { TimerCell } from './level-types.ts';
import type { LevelDefinition, LevelDifficulty, LevelGoal, LevelMechanic } from './level-types.ts';

/**
 * Lab (test) levels for new mechanics, played from the "新玩法测试" page in test builds only.
 * They sit outside the campaign: no unlocks, stars, coins or leaderboard. See docs/LAB.md.
 *
 * Board legend: '.' empty · '1'–'5' colour blocks · 'S' steel · 'C' crate · 'B' colour block carrying a bomb ·
 * 'T' colour block carrying a timed bomb (counting down from 3, 4, 5 … in reading order) · 'R' stone.
 * Board values must match game.ts: STEEL = 6, CRATE = 7, STONE = 9.
 */
function lab(number: number, mechanic: LevelMechanic, learning: boolean, title: string, description: string,
  difficulty: LevelDifficulty, goals: LevelGoal[], rows: string[]): LevelDefinition {
  const bombs: Cell[] = [], timers: TimerCell[] = [];
  const board = rows.map((row, y) => [...row].map((cell, x) => {
    if (cell === 'S') return 6;
    if (cell === 'R') return 9;
    if (cell === 'T') { timers.push({ x, y, left: 3 + timers.length }); return (x + y) % 5 + 1; }
    if (cell === 'C') return 7;
    if (cell === 'B') { bombs.push({ x, y }); return (x + y) % 5 + 1; }
    return cell === '.' ? 0 : Number(cell);
  }));
  return {
    id: `lab-${String(number).padStart(2, '0')}`, number, mechanic, learning, lab: true,
    title, subtitle: '新玩法测试', description, difficulty, starScores: [0, 400, 700],
    board, gems: [], ice: [], bombs, ...(timers.length || goals.some(goal => goal.kind === 'timers') ? { timers } : {}), goals, batches: [], solution: [],
    timeLimitSeconds: null, maxMoves: 400, flow: { seed: 920000 + number * 7919, openingBatches: learning ? 3 : 2 },
  };
}

export const LAB_LEVELS: readonly LevelDefinition[] = [
  lab(1, 'crates', true, '木箱入门', '木箱占着格子；它所在的行或列消除一次会裂开，再消一次就碎。打碎 6 个木箱。', 4,
    [{ kind: 'crates', target: 6 }], [
      '........',
      '.C....C.',
      '........',
      '...CC...',
      '........',
      '.C....C.',
      '........',
      '........',
    ]),
  lab(2, 'crates', false, '木箱阵', '十二个木箱排成交叉，每一行都被它们占掉两格。打碎 12 个木箱。', 6,
    [{ kind: 'crates', target: 12 }], [
      'C......C',
      '.C1..2C.',
      '..C..C..',
      '...34...',
      '...42...',
      '..C..C..',
      '.C5..1C.',
      'C......C',
    ]),
  lab(3, 'bombs', true, '炸弹入门', '带炸弹的方块被消除时会炸掉周围 3×3。引爆 3 个炸弹。', 4,
    [{ kind: 'bombs', target: 3 }], [
      '........',
      '23B41...',
      '........',
      '........',
      '.....5..',
      '.....B..',
      '.....2..',
      '........',
    ]),
  lab(4, 'bombs', false, '连环爆', '炸弹挨在一起，一个炸开会引爆旁边的。引爆 8 个炸弹。', 6,
    [{ kind: 'bombs', target: 8 }], [
      '........',
      '.B.B....',
      '..1.....',
      '.B.B....',
      '....3B..',
      '.....4..',
      '....B.B.',
      '........',
    ]),
  lab(5, 'mixed', false, '炸开木箱', '爆炸也能打木箱：炸到一次裂开，两次就碎。打碎 10 个木箱。', 6,
    [{ kind: 'crates', target: 10 }], [
      'C.C.....',
      '.B......',
      'C.C..CC.',
      '.....B..',
      '..CC....',
      '..B.....',
      '.....C.C',
      '......B.',
    ]),
  lab(6, 'steel', true, '铁块入门', '铁块永远不会消失，但它能帮你凑满所在的行和列。消除 12 条行或列。', 4,
    [{ kind: 'lines', target: 12 }], [
      'S......S',
      '........',
      '..S..S..',
      '........',
      '........',
      '..S..S..',
      '........',
      'S......S',
    ]),
  lab(7, 'steel', false, '铁心', '棋盘中间是一块铁，四周的路更窄了。消除 22 条行或列。', 7,
    [{ kind: 'lines', target: 22 }], [
      '........',
      '........',
      '...SS...',
      '..SSSS..',
      '..SSSS..',
      '...SS...',
      '........',
      '........',
    ]),
  lab(8, 'combo', true, '连消入门', '连续几步都有消除，连消就会往上涨；中间空一步不断，连空两步才从头算。打出 3 连消。', 4,
    [{ kind: 'combo', target: 3 }], [
      '........',
      '........',
      '........',
      '1234....',
      '....5123',
      '........',
      '........',
      '........',
    ]),
  lab(9, 'combo', false, '连消高手', '先把好几条快满的线摆好，再一口气连着消。打出 5 连消。', 6,
    [{ kind: 'combo', target: 5 }], [
      '........',
      '12.4512.',
      '........',
      '.345.23.',
      '........',
      '1.34.21.',
      '........',
      '........',
    ]),
  lab(10, 'mixed', false, '大混战', '铁块、木箱和炸弹都在场。打碎 8 个木箱，引爆 4 个炸弹。', 7,
    [{ kind: 'crates', target: 8 }, { kind: 'bombs', target: 4 }], [
      'S......S',
      '.C.B..C.',
      '........',
      '.B.CC...',
      '...CC.B.',
      '........',
      '.C..B.C.',
      'S......S',
    ]),
  lab(11, 'timers', true, '定时炸弹', '定时炸弹每放一块倒数 1，倒数完之前消掉它所在的行或列就算拆除；没拆掉，周围的方块会变成石块。拆除 5 个定时炸弹。', 5,
    [{ kind: 'timers', target: 5 }], [
      '........',
      '.T2..R..',
      '.34.....',
      '........',
      '.....5T.',
      '........',
      '..1.....',
      '........',
    ]),
];
