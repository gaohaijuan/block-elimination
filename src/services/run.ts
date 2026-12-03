import { findLevel, type GameState } from '../core/game.ts';

/**
 * The campaign level under way (docs/SYSTEMS.md §2 体力). Its stamina is paid when it starts, so the board is saved
 * after every move and when the app goes to the background: after a cold start the level continues from the same
 * board without paying again. Cleared once the level is won, lost, or replaced by another level.
 */
export type SavedRun = {
  v: 1;
  state: GameState;
  uses: { refresh: number; rotate: number; revive: number };
  grants: { refresh: number; rotate: number };
  /** Settlement key (economy pays a run once), kept so a restored run cannot be paid twice. */
  runId: string;
};

const count = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const finite = (value: unknown) => typeof value === 'number' && Number.isFinite(value);
const cell = (value: any, max: number) => value && count(value.x) && count(value.y) && value.x < max && value.y < max;
const cells = (value: unknown, max: number) => Array.isArray(value) && value.every(item => cell(item, max));

/** A stored run (JSON text or object) when it is a well-formed level still being played; null otherwise. */
export function sanitizeRun(value: unknown): SavedRun | null {
  try {
    const run = typeof value === 'string' ? JSON.parse(value) : value;
    if (!run || typeof run !== 'object' || run.v !== 1 || typeof run.runId !== 'string' || !run.runId) return null;
    const state = run.state, level = state?.level;
    if (!state || state.mode !== 'level' || state.status !== 'playing' || state.tutorial !== false || !level || !findLevel(level.id)) return null;
    if (!Array.isArray(state.board) || state.board.length !== 8 || !state.board.every((row: unknown) => Array.isArray(row) && row.length === 8 && row.every(v => count(v) && v < 16))) return null;
    if (!Array.isArray(state.pieces) || state.pieces.length < 3 || state.pieces.length > 4) return null;
    if (!state.pieces.every((piece: any) => piece === null || (piece && typeof piece.id === 'string' && Array.isArray(piece.cells) && piece.cells.length > 0 && cells(piece.cells, 5)
      && (piece.color === undefined || count(piece.color)) && (piece.timer === undefined || count(piece.timer))))) return null;
    if (!['seed', 'rng', 'score', 'target', 'combo', 'moves', 'lines', 'batch', 'lastLongBatch', 'refreshes'].every(key => finite(state[key]))) return null;
    if (state.extraSlot !== undefined && !count(state.extraSlot)) return null;
    if (!cells(level.gems, 8) || !cells(level.ice, 8) || !count(level.collectedGems) || !count(level.clearedIce) || !Array.isArray(level.clearedColors) || !level.clearedColors.every(count)) return null;
    if (level.bombs !== undefined && !cells(level.bombs, 8)) return null;
    if (level.timers !== undefined && !(cells(level.timers, 8) && level.timers.every((timer: any) => count(timer.left) && timer.left > 0))) return null;
    if (!['detonated', 'brokenCrates', 'bestCombo', 'comboMisses', 'defused', 'fizzled'].every(key => level[key] === undefined || count(level[key]))) return null;
    if (!['timeRemainingMs', 'timeBonus'].every(key => level[key] === undefined || finite(level[key]))) return null;
    if (level.ease !== undefined && !(count(level.ease) && level.ease <= 2)) return null;
    const uses = run.uses ?? {}, grants = run.grants ?? {};
    if (![uses.refresh, uses.rotate, uses.revive, grants.refresh, grants.rotate].every(count)) return null;
    return { v: 1, state, uses: { refresh: uses.refresh, rotate: uses.rotate, revive: uses.revive }, grants: { refresh: grants.refresh, rotate: grants.rotate }, runId: run.runId };
  } catch { return null; }
}
