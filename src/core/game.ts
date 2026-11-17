import { SIZE, canPlace, countCells, emptyRows, fits, resolve, type Rows } from './board.ts';
import { SHAPE_BY_ID, type Cell, type Shape } from './shapes.ts';
import { dealShapes } from './dealer.ts';
import { Rng } from './rng.ts';

export const COLOR_COUNT = 6;
export const TRAY_SIZE = 3;
/** Placements without a clear before the combo breaks (the 3rd miss breaks it). */
export const COMBO_GRACE = 3;
export const COMBO_CAP = 10;
export const PERFECT_BONUS = 300;

export type Piece = { shape: string; color: number };
export type GameState = {
  v: 1;
  seed: number;
  rng: number;
  rows: Rows;
  /** 64 entries, 0 = empty, 1..COLOR_COUNT = color + 1. */
  colors: number[];
  tray: (Piece | null)[];
  score: number;
  combo: number;
  sinceClear: number;
  moves: number;
  batch: number;
  lines: number;
  revived: boolean;
  over: boolean;
};

export type ClearedCell = Cell & { color: number };
export type MoveResult = {
  placed: Cell[];
  color: number;
  fullRows: number[];
  fullCols: number[];
  cleared: ClearedCell[];
  placePoints: number;
  clearPoints: number;
  perfect: boolean;
  combo: number;
  dealt: boolean;
  over: boolean;
};

export const lineBase = (lines: number) => 10 * lines * (lines + 1);
export const shapeOf = (piece: Piece): Shape => SHAPE_BY_ID.get(piece.shape)!;

function dealInto(state: GameState) {
  const rng = new Rng(state.rng);
  const shapes = dealShapes({ rows: state.rows, batch: state.batch }, rng);
  const colors: number[] = [];
  while (colors.length < TRAY_SIZE) {
    const c = rng.int(COLOR_COUNT);
    if (!colors.includes(c)) colors.push(c);
  }
  state.tray = shapes.map((s, i) => ({ shape: s.id, color: colors[i] }));
  state.batch++;
  state.rng = rng.state;
}

export function newGame(seed: number): GameState {
  const state: GameState = {
    v: 1, seed, rng: seed >>> 0, rows: emptyRows(), colors: Array(SIZE * SIZE).fill(0),
    tray: [null, null, null], score: 0, combo: 0, sinceClear: 0, moves: 0, batch: 0, lines: 0,
    revived: false, over: false,
  };
  dealInto(state);
  return state;
}

export const canPlacePiece = (state: GameState, slot: number, x: number, y: number) => {
  const piece = state.tray[slot];
  return !!piece && !state.over && canPlace(state.rows, shapeOf(piece), x, y);
};

export const pieceFits = (state: GameState, slot: number) => {
  const piece = state.tray[slot];
  return !!piece && fits(state.rows, shapeOf(piece));
};

export const noMoves = (state: GameState) =>
  state.tray.every((piece, slot) => !piece || !pieceFits(state, slot));

/** Rows/columns a placement would complete; used for the drag preview. */
export function previewLines(state: GameState, slot: number, x: number, y: number) {
  const piece = state.tray[slot]!;
  const r = resolve(state.rows, shapeOf(piece), x, y);
  return { rows: r.fullRows, cols: r.fullCols };
}

export function place(state: GameState, slot: number, x: number, y: number): MoveResult | null {
  if (!canPlacePiece(state, slot, x, y)) return null;
  const piece = state.tray[slot]!;
  const shape = shapeOf(piece);
  const placed = shape.cells.map(c => ({ x: x + c.x, y: y + c.y }));
  for (const c of placed) state.colors[c.y * SIZE + c.x] = piece.color + 1;
  const r = resolve(state.rows, shape, x, y);
  const cleared: ClearedCell[] = [];
  for (let cy = 0; cy < SIZE; cy++) for (let cx = 0; cx < SIZE; cx++) {
    if (!r.fullRows.includes(cy) && !r.fullCols.includes(cx)) continue;
    cleared.push({ x: cx, y: cy, color: state.colors[cy * SIZE + cx] - 1 });
    state.colors[cy * SIZE + cx] = 0;
  }
  state.rows = r.rows;
  state.tray[slot] = null;
  state.moves++;

  const lines = r.fullRows.length + r.fullCols.length;
  let clearPoints = 0, perfect = false;
  if (lines) {
    state.combo = Math.min(COMBO_CAP, state.combo + 1);
    state.sinceClear = 0;
    state.lines += lines;
    clearPoints = lineBase(lines) * state.combo;
    perfect = countCells(state.rows) === 0;
    if (perfect) clearPoints += PERFECT_BONUS;
  } else if (++state.sinceClear >= COMBO_GRACE) {
    state.combo = 0;
  }
  state.score += shape.size + clearPoints;

  let dealt = false;
  if (state.tray.every(p => !p)) { dealInto(state); dealt = true; }
  state.over = noMoves(state);
  return {
    placed, color: piece.color, fullRows: r.fullRows, fullCols: r.fullCols, cleared,
    placePoints: shape.size, clearPoints, perfect, combo: lines ? state.combo : 0, dealt, over: state.over,
  };
}

/** One revive per game: empty the densest 3-row band and deal a fresh, friendly tray. */
export function revive(state: GameState): ClearedCell[] | null {
  if (!state.over || state.revived) return null;
  let bestTop = 0, bestCount = -1;
  for (let top = 0; top + 3 <= SIZE; top++) {
    const n = countCells(state.rows.slice(top, top + 3));
    if (n > bestCount) { bestCount = n; bestTop = top; }
  }
  const cleared: ClearedCell[] = [];
  for (let y = bestTop; y < bestTop + 3; y++) {
    for (let x = 0; x < SIZE; x++) {
      const color = state.colors[y * SIZE + x];
      if (color) cleared.push({ x, y, color: color - 1 });
      state.colors[y * SIZE + x] = 0;
    }
    state.rows[y] = 0;
  }
  state.revived = true;
  state.over = false;
  const batch = state.batch;
  state.batch = 0; // Deal with the friendliest weights, then restore the ramp.
  dealInto(state);
  state.batch = batch + 1;
  state.over = noMoves(state);
  return cleared;
}

export function isGameState(value: unknown): value is GameState {
  const s = value as GameState;
  return !!s && s.v === 1 && Array.isArray(s.rows) && s.rows.length === SIZE && Array.isArray(s.colors) &&
    s.colors.length === SIZE * SIZE && Array.isArray(s.tray) && s.tray.length === TRAY_SIZE &&
    s.tray.every(p => p === null || SHAPE_BY_ID.has(p.shape)) && Number.isFinite(s.score);
}
