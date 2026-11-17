import { SHAPES, SHAPES_BY_FAMILY, type Family, type Shape } from './shapes.ts';
import { countCells, placements, resolve, type Rows } from './board.ts';
import type { Rng } from './rng.ts';

/**
 * Deals three pieces. Rules (see docs/GAMEPLAY.md §4):
 *  - difficulty rises with the batch number: big/awkward families get heavier;
 *  - every batch is solvable in some order whenever a solvable sample can be found;
 *  - a "lucky" batch (best clear potential) is chosen more often early and when the board is crowded.
 */
export type DealInput = { rows: Rows; batch: number };

/** [weight at difficulty 0, weight at difficulty 1] per family. */
export const FAMILY_WEIGHTS: Record<Family, [number, number]> = {
  dot: [2, 1], i2: [8, 4], i3: [10, 7], i4: [6, 8], i5: [2, 6],
  l3: [10, 6], o2: [10, 7], l4: [8, 10], t4: [5, 8], s4: [2, 6],
  l5: [3, 7], r6: [3, 6], o3: [1, 4],
};
export const RAMP_BATCHES = 30;
const SAMPLES = 24;
const NODE_CAP = 20000;

export const difficulty = (batch: number) => Math.min(1, Math.max(0, (batch - 2) / RAMP_BATCHES));

function shapeWeight(shape: Shape, d: number, batch: number) {
  if (batch < 2 && (shape.family === 'i5' || shape.family === 'o3' || shape.family === 'r6')) return 0;
  const [a, b] = FAMILY_WEIGHTS[shape.family];
  return (a + (b - a) * d) / SHAPES_BY_FAMILY[shape.family].length;
}

function sampleTriple(rng: Rng, d: number, batch: number, smallOnly: boolean): Shape[] {
  const pool = smallOnly ? SHAPES.filter(s => s.size <= 3) : SHAPES;
  const out: Shape[] = [];
  let big = 0;
  while (out.length < 3) {
    const shape = rng.weighted(pool, s => shapeWeight(s, d, batch));
    if (shape.size >= 6 && big >= 1) continue;
    if (shape.size >= 6) big++;
    out.push(shape);
  }
  return out;
}

/** True when the three shapes can all be placed in at least one order (clears applied between). */
export function solvable(rows: Rows, shapes: Shape[]) {
  let nodes = 0;
  const go = (board: Rows, rest: Shape[]): boolean => {
    if (!rest.length) return true;
    const tried = new Set<string>();
    for (let i = 0; i < rest.length; i++) {
      const shape = rest[i];
      if (tried.has(shape.id)) continue;
      tried.add(shape.id);
      const others = rest.filter((_, j) => j !== i);
      for (const p of placements(board, shape)) {
        if (++nodes > NODE_CAP) return true; // An open board with this many options is effectively solvable.
        if (go(resolve(board, shape, p.x, p.y).rows, others)) return true;
      }
    }
    return false;
  };
  return go(rows, shapes);
}

/** Sum over the pieces of the most lines each could clear right now. */
export function clearPotential(rows: Rows, shapes: Shape[]) {
  let total = 0;
  for (const shape of shapes) {
    let best = 0;
    for (const p of placements(rows, shape)) {
      const r = resolve(rows, shape, p.x, p.y);
      best = Math.max(best, r.fullRows.length + r.fullCols.length);
    }
    total += best;
  }
  return total;
}

export function dealShapes(input: DealInput, rng: Rng): Shape[] {
  const d = difficulty(input.batch);
  const fill = countCells(input.rows) / 64;
  const solved: Shape[][] = [];
  let last: Shape[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    last = sampleTriple(rng, d, input.batch, false);
    if (solvable(input.rows, last)) solved.push(last);
  }
  if (!solved.length) {
    for (let i = 0; i < 12 && !solved.length; i++) {
      const small = sampleTriple(rng, d, input.batch, true);
      if (solvable(input.rows, small)) solved.push(small);
    }
  }
  if (!solved.length) return last;
  const lucky = 0.55 - 0.3 * d + (fill > 0.5 ? 0.25 : 0);
  if (rng.next() < lucky) {
    let best = solved[0], bestScore = -1;
    for (const triple of solved) {
      const score = clearPotential(input.rows, triple) + rng.next() * 0.5;
      if (score > bestScore) { best = triple; bestScore = score; }
    }
    return best;
  }
  return solved[0];
}

