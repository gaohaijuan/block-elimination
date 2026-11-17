/**
 * Shape catalog. Endless mode has no rotation, so every orientation is its own entry.
 * Families group orientations so the dealer can weight "kinds" of pieces, not orientations.
 */
export type Cell = { x: number; y: number };
export type Shape = {
  id: string;
  family: Family;
  cells: Cell[];
  w: number;
  h: number;
  size: number;
  /** Row bitmasks, bit x = column x, row 0 at the top. */
  rows: number[];
};
export type Family =
  | 'dot' | 'i2' | 'i3' | 'i4' | 'i5' | 'l3' | 'o2' | 'l4' | 't4' | 's4' | 'l5' | 'r6' | 'o3';

const SOURCES: Record<Family, string[]> = {
  dot: ['#'],
  i2: ['##'],
  i3: ['###'],
  i4: ['####'],
  i5: ['#####'],
  l3: ['##', '#.'],
  o2: ['##', '##'],
  l4: ['#..', '###'],
  t4: ['###', '.#.'],
  s4: ['.##', '##.'],
  l5: ['###', '#..', '#..'],
  r6: ['###', '###'],
  o3: ['###', '###', '###'],
};
/** L4 and S4 are chiral; their mirror images are separate orientations. */
const MIRRORED: Family[] = ['l4', 's4'];

function parse(lines: string[]): Cell[] {
  const cells: Cell[] = [];
  lines.forEach((line, y) => [...line].forEach((ch, x) => { if (ch === '#') cells.push({ x, y }); }));
  return cells;
}
function normalize(cells: Cell[]): Cell[] {
  const minX = Math.min(...cells.map(c => c.x)), minY = Math.min(...cells.map(c => c.y));
  return cells.map(c => ({ x: c.x - minX, y: c.y - minY })).sort((a, b) => a.y - b.y || a.x - b.x);
}
const rotate = (cells: Cell[]) => normalize(cells.map(c => ({ x: -c.y, y: c.x })));
const mirror = (cells: Cell[]) => normalize(cells.map(c => ({ x: -c.x, y: c.y })));
const key = (cells: Cell[]) => cells.map(c => `${c.x},${c.y}`).join(';');

function makeShape(family: Family, index: number, cells: Cell[]): Shape {
  const w = Math.max(...cells.map(c => c.x)) + 1, h = Math.max(...cells.map(c => c.y)) + 1;
  const rows = Array.from({ length: h }, () => 0);
  for (const c of cells) rows[c.y] |= 1 << c.x;
  return { id: `${family}${index}`, family, cells, w, h, size: cells.length, rows };
}

export const SHAPES: Shape[] = [];
export const SHAPES_BY_FAMILY = {} as Record<Family, Shape[]>;
for (const family of Object.keys(SOURCES) as Family[]) {
  const seen = new Set<string>();
  const list: Shape[] = [];
  const bases = [normalize(parse(SOURCES[family]))];
  if (MIRRORED.includes(family)) bases.push(mirror(bases[0]));
  for (const base of bases) {
    let cells = base;
    for (let turn = 0; turn < 4; turn++, cells = rotate(cells)) {
      const k = key(cells);
      if (seen.has(k)) continue;
      seen.add(k);
      list.push(makeShape(family, list.length, cells));
    }
  }
  SHAPES_BY_FAMILY[family] = list;
  SHAPES.push(...list);
}
export const SHAPE_BY_ID = new Map(SHAPES.map(s => [s.id, s]));
