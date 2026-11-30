/**
 * Bots shared by the level author (scripts/author-campaign.mjs, author-variants.mjs) and the in-game difficulty tuner.
 * The expert is the in-game hint search (`findHint`); the casual player below looks one placement ahead, values clears,
 * goal progress and tidy space, and misjudges with Gaussian noise — someone playing by eye (docs/CAMPAIGN.md).
 */
import { createLevel, findHint, findLevel, getLevelGoals, placePiece, type GameState, type Hint } from './game.ts';

export const CASUAL_NOISE = 12;

function casualValue(before: GameState, after: GameState): number {
  const b = after.board;
  let occupied = 0, trapped = 0, rough = 0;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    if (b[y][x]) { occupied++; continue; }
    const walls = Number(x === 0 || !!b[y][x - 1]) + Number(x === 7 || !!b[y][x + 1]) + Number(y === 0 || !!b[y - 1][x]) + Number(y === 7 || !!b[y + 1][x]);
    if (walls === 4) trapped++; else if (walls === 3) rough++;
  }
  const goals = getLevelGoals(after), previous = getLevelGoals(before);
  const gain = goals.reduce((sum, goal, i) => sum + Math.min(goal.target, goal.current) - Math.min(goal.target, previous[i].current), 0);
  // A casual player notices a timed bomb only when it is about to go off (1 left).
  const panic = (after.level?.timers ?? []).filter(timer => timer.left <= 1).length;
  return (after.lines - before.lines) * 60 + gain * 40 - occupied * 3 - trapped * 28 - rough * 6 - panic * 30;
}

/** One casual move; `random` returns [0, 1). Null when no piece fits. */
export function casualMove(state: GameState, random: () => number): Hint | null {
  const noise = () => Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random()) * CASUAL_NOISE;
  let best: Hint | null = null, bestValue = -Infinity;
  state.pieces.forEach((piece, index) => {
    if (!piece) return;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const result = placePiece(state, index, x, y);
      if (!result) continue;
      const value = result.state.status === 'won' ? Infinity : result.state.status === 'lost' ? -1e6 : casualValue(state, result.state) + noise();
      if (value > bestValue) { bestValue = value; best = { index, x, y }; }
    }
  });
  return best;
}

// ---------- Difficulty check (scripts/audit-campaign.mjs and the in-game tuner run the same games) ----------
export type BotKind = 'expert' | 'casual';
/** Games per check: the audit plays them all; the tuner's live check plays the first few of the same list. */
export const CHECK_RUNS: Record<BotKind, number> = { expert: 40, casual: 200 };
// Check seeds sit far past the author's tuning seeds (expert 7919·1…12, casual 104729·1…160), so no check reuses one.
const SEED_STEP: Record<BotKind, number> = { expert: 7919, casual: 104729 };
const SEED_BASE = 1000;
const MOVE_LIMIT: Record<BotKind, number> = { expert: 160, casual: 200 };

/** Seeded [0, 1) generator (the author scripts use the same one). */
export function seededRandom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let n = Math.imul(seed ^ seed >>> 15, seed | 1);
    n ^= n + Math.imul(n ^ n >>> 7, n | 61);
    return ((n ^ n >>> 14) >>> 0) / 4294967296;
  };
}

/** Mean goal completion, 0–1. */
export function goalProgress(state: GameState): number {
  const goals = getLevelGoals(state);
  return goals.reduce((sum, goal) => sum + Math.min(1, goal.current / Math.max(1, goal.target)), 0) / Math.max(1, goals.length);
}

export type CheckGame = { kind: BotKind; state: GameState; random: () => number };
/** Check game `run` of a level: its own supply seed, otherwise the level as defined (`levelSeed` = the level's flow seed). */
export function startCheckGame(id: string, levelSeed: number, kind: BotKind, run: number): CheckGame {
  const seed = levelSeed + SEED_STEP[kind] * (SEED_BASE + run), flow = findLevel(id)?.flow;
  // The first batch and the supply stream are drawn inside createLevel, so the seed must be in place while it runs.
  if (!flow) return { kind, state: createLevel(id), random: seededRandom(seed) };
  const original = flow.seed;
  flow.seed = seed;
  try { return { kind, state: createLevel(id), random: seededRandom(seed) }; } finally { flow.seed = original; }
}
/** Plays one move; false when the game is over. */
export function stepCheckGame(game: CheckGame): boolean {
  if (game.state.status !== 'playing' || game.state.moves >= MOVE_LIMIT[game.kind]) return false;
  const move = game.kind === 'expert' ? findHint(game.state) : casualMove(game.state, game.random);
  const result = move && placePiece(game.state, move.index, move.x, move.y);
  if (!result) return false;
  game.state = result.state;
  return true;
}

export type CheckResult = {
  expert: number; moves: number; casual: number; casualMoves: number;
  /** Casual losses: mean goal progress reached and the share lost in the opening (see `result`). */
  lossProgress: number; earlyLoss: number; games: Record<BotKind, number>;
};
/** Accumulates finished check games into the published numbers. */
export class CheckTally {
  private wins = { expert: 0, casual: 0 }; private moves = { expert: 0, casual: 0 }; private games = { expert: 0, casual: 0 };
  private losses: { progress: number; moves: number }[] = [];
  add(game: CheckGame) {
    const { kind, state } = game;
    this.games[kind]++;
    if (state.status === 'won') { this.wins[kind]++; this.moves[kind] += state.moves; }
    else if (kind === 'casual') this.losses.push({ progress: goalProgress(state), moves: state.moves });
  }
  result(): CheckResult {
    const rate = (kind: BotKind) => +(this.wins[kind] / Math.max(1, this.games[kind])).toFixed(3);
    const mean = (kind: BotKind) => +(this.moves[kind] / Math.max(1, this.wins[kind])).toFixed(1);
    const lost = Math.max(1, this.losses.length), opening = .35 * (mean('expert') || mean('casual'));
    return {
      expert: rate('expert'), moves: mean('expert'), casual: rate('casual'), casualMoves: mean('casual'),
      lossProgress: +(this.losses.reduce((a, b) => a + b.progress, 0) / lost).toFixed(2),
      // Early = under 35% of the goals AND within the first 35% of a clear (by the expert's moves): goals counted in
      // a few big steps (two or three crates) sit at 0% for a long while without the loss being an opening one.
      earlyLoss: +(this.losses.filter(l => l.progress < .35 && l.moves < opening).length / lost).toFixed(2), games: { ...this.games },
    };
  }
}
/** Runs a whole check synchronously (scripts). `from` shifts to another set of check games (an independent re-check). */
export function checkLevel(id: string, levelSeed: number, runs: Record<BotKind, number> = CHECK_RUNS, from = 0): CheckResult {
  const tally = new CheckTally();
  for (const kind of ['expert', 'casual'] as const) for (let run = from; run < from + runs[kind]; run++) {
    const game = startCheckGame(id, levelSeed, kind, run);
    while (stepCheckGame(game)) { /* play out */ }
    tally.add(game);
  }
  return tally.result();
}
