import type { Metrics, Rect } from '../platform/types.ts';

export type Layout = {
  W: number;
  H: number;
  /** Header row is vertically centred on the capsule; `right` is the last x we may use. */
  hudY: number;
  hudRight: number;
  pause: Rect;
  best: { x: number; y: number };
  score: { x: number; y: number; size: number };
  board: Rect;
  inner: Rect;
  cell: number;
  tray: Rect;
  slots: Rect[];
  trayCell: number;
  capsule: Rect | null;
};

export const SIDE_GUTTER = 14;
const CAPSULE_GAP = 8;

export function computeLayout(m: Metrics): Layout {
  const { width: W, height: H } = m;
  const capsule = m.capsule;
  const rowH = capsule ? capsule.h : 32;
  const rowTop = capsule ? capsule.y : m.safeTop + 8;
  const hudY = rowTop + rowH / 2;
  const hudRight = capsule ? capsule.x - CAPSULE_GAP : W - SIDE_GUTTER;
  const btn = Math.max(34, rowH + 4);
  const pause = { x: SIDE_GUTTER, y: hudY - btn / 2, w: btn, h: btn };

  const scoreSize = Math.round(Math.min(48, W * 0.12));
  const scoreY = rowTop + rowH + 12 + scoreSize * 0.55;
  const boardTopMin = scoreY + scoreSize * 0.55 + 18;
  const bottom = H - m.safeBottom - 12;
  // board side = 8.5 cells (0.25 cell frame each side); tray needs ~3.4 cells below a 0.5-cell gap.
  const byWidth = (W - SIDE_GUTTER * 2) / 8.5;
  const byHeight = (bottom - boardTopMin) / (8.5 + 0.5 + 3.4);
  const cell = Math.floor(Math.min(byWidth, byHeight, 64));
  const side = cell * 8.5;
  const spare = bottom - boardTopMin - (side + cell * 3.9);
  const boardY = boardTopMin + Math.max(0, spare * 0.45);
  const board = { x: (W - side) / 2, y: boardY, w: side, h: side };
  const inner = { x: board.x + cell * 0.25, y: board.y + cell * 0.25, w: cell * 8, h: cell * 8 };
  const trayTop = board.y + side + cell * 0.5;
  const tray = { x: SIDE_GUTTER, y: trayTop, w: W - SIDE_GUTTER * 2, h: Math.min(cell * 3.4, bottom - trayTop) };
  const slotW = tray.w / 3;
  const slots = [0, 1, 2].map(i => ({ x: tray.x + slotW * i, y: tray.y, w: slotW, h: tray.h }));
  const trayCell = Math.min(cell * 0.66, (slotW - 14) / 5, (tray.h - 10) / 5);
  return {
    W, H, hudY, hudRight, pause, best: { x: pause.x + pause.w + 10, y: hudY },
    score: { x: W / 2, y: scoreY, size: scoreSize }, board, inner, cell, tray, slots, trayCell, capsule,
  };
}
