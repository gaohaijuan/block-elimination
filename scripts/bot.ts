import { SIZE, countCells, holes, placements, resolve } from '../src/core/board.ts';
import { newGame, place, shapeOf, type GameState } from '../src/core/game.ts';

/** Greedy one-ply player: prefers clears, then a compact board with few holes. */
export function bestMove(state: GameState) {
  let best: { slot: number; x: number; y: number; score: number } | null = null;
  state.tray.forEach((piece, slot) => {
    if (!piece) return;
    const shape = shapeOf(piece);
    for (const p of placements(state.rows, shape)) {
      const r = resolve(state.rows, shape, p.x, p.y);
      let edge = 0;
      for (let y = 0; y < SIZE; y++) edge += Math.abs(r.rows[y] - (r.rows[y - 1] ?? 0)) ? 1 : 0;
      const score = (r.fullRows.length + r.fullCols.length) * 10 - countCells(r.rows) * 0.6 - holes(r.rows) * 4 - edge * 0.2;
      if (!best || score > best.score) best = { slot, ...p, score };
    }
  });
  return best as { slot: number; x: number; y: number; score: number } | null;
}

export function playOut(seed: number, maxMoves = 2000) {
  const state = newGame(seed);
  while (!state.over && state.moves < maxMoves) {
    const move = bestMove(state);
    if (!move) break;
    place(state, move.slot, move.x, move.y);
  }
  return { moves: state.moves, score: state.score, lines: state.lines };
}

if (process.argv[1]?.endsWith('bot.ts')) {
  const n = Number(process.argv[2] || 40);
  const rows: ReturnType<typeof playOut>[] = [];
  for (let seed = 1; seed <= n; seed++) rows.push(playOut(seed));
  rows.sort((a, b) => a.moves - b.moves);
  const q = (k: number) => rows[Math.floor((rows.length - 1) * k)];
  console.log(`games=${n}`, ['p10', 'p50', 'p90'].map((label, i) => `${label} moves=${q([.1, .5, .9][i]).moves} score=${q([.1, .5, .9][i]).score}`).join(' | '));
}
