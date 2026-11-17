import type { Shape } from './shapes.ts';

export const SIZE = 8;
export const FULL = (1 << SIZE) - 1;

/** Occupancy as 8 row bitmasks (bit x = column x). Colors live separately in GameState. */
export type Rows = number[];

export const emptyRows = (): Rows => Array.from({ length: SIZE }, () => 0);

export function canPlace(rows: Rows, shape: Shape, x: number, y: number) {
  if (x < 0 || y < 0 || x + shape.w > SIZE || y + shape.h > SIZE) return false;
  for (let r = 0; r < shape.h; r++) if (rows[y + r] & (shape.rows[r] << x)) return false;
  return true;
}

export function fits(rows: Rows, shape: Shape) {
  for (let y = 0; y + shape.h <= SIZE; y++)
    for (let x = 0; x + shape.w <= SIZE; x++) if (canPlace(rows, shape, x, y)) return true;
  return false;
}

export function placements(rows: Rows, shape: Shape) {
  const out: { x: number; y: number }[] = [];
  for (let y = 0; y + shape.h <= SIZE; y++)
    for (let x = 0; x + shape.w <= SIZE; x++) if (canPlace(rows, shape, x, y)) out.push({ x, y });
  return out;
}

export type Resolution = {
  rows: Rows;
  /** Indices of full rows / columns that get cleared. */
  fullRows: number[];
  fullCols: number[];
};

/** Place a shape (assumed legal) and clear every completed row and column at once. */
export function resolve(source: Rows, shape: Shape, x: number, y: number): Resolution {
  const rows = source.slice();
  for (let r = 0; r < shape.h; r++) rows[y + r] |= shape.rows[r] << x;
  const fullRows: number[] = [], fullCols: number[] = [];
  let colAnd = FULL;
  for (let i = 0; i < SIZE; i++) {
    if (rows[i] === FULL) fullRows.push(i);
    colAnd &= rows[i];
  }
  for (let i = 0; i < SIZE; i++) if (colAnd & (1 << i)) fullCols.push(i);
  if (fullRows.length || fullCols.length) {
    const colMask = FULL & ~colAnd;
    for (let i = 0; i < SIZE; i++) rows[i] = fullRows.includes(i) ? 0 : rows[i] & colMask;
  }
  return { rows, fullRows, fullCols };
}

export function countCells(rows: Rows) {
  let n = 0;
  for (const row of rows) for (let v = row; v; v &= v - 1) n++;
  return n;
}

/** Empty cells with no empty orthogonal neighbour; a rough "how ugly is this board" signal. */
export function holes(rows: Rows) {
  let n = 0;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    if (rows[y] & (1 << x)) continue;
    const left = x === 0 || rows[y] & (1 << (x - 1));
    const right = x === SIZE - 1 || rows[y] & (1 << (x + 1));
    const up = y === 0 || rows[y - 1] & (1 << x);
    const down = y === SIZE - 1 || rows[y + 1] & (1 << x);
    if (left && right && up && down) n++;
  }
  return n;
}
