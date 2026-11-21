/**
 * Difficulty tuner page for any Canvas 2D game (docs/TUNER.md). The game builds a TunerView, passes a theme that
 * draws text, cards and buttons in its own art (or `codeTheme` for plain shapes) and turns the returned hits into
 * actions. Layout is in a 390-wide logical space between `top` and `bottom`. `drawTunerGrid` is the all-levels check
 * overview: one coloured cell per level (met / too easy / too hard against the game's difficulty curve).
 */
export type Rect = { x: number; y: number; w: number; h: number };
export type TunerTone = 'primary' | 'secondary' | 'accent' | 'active';
export type TunerRow = { title: string; detail: string; active: boolean; shipped: boolean };
export type TunerAction = { id: string; label: string; tone: TunerTone };
export type TunerView = {
  title: string;
  presets: string[];
  preset: number;
  levelLabel: string;
  rows: TunerRow[];
  /** What the selected version means, e.g. 「第 20 关换成…的版本」. */
  message: string;
  /** Optional second line under the message: targets, or a live check's progress and result. */
  note?: string;
  /** Rows of buttons; each row splits the width evenly. */
  actions: TunerAction[][];
  footer: string;
  top: number;
  bottom: number;
};
export type TunerTheme = {
  text(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign): void;
  card(ctx: CanvasRenderingContext2D, r: Rect): void;
  button(ctx: CanvasRenderingContext2D, r: Rect, tone: TunerTone, label: string, size: number): void;
  colors: { text: string; detail: string; highlight: string; muted: string };
};
export type TunerHit = { id: string; rect: Rect };

const W = 390, PAD = 14;

/** Draws the page (the back button and page background are the game's) and returns its tap targets. */
export function drawTuner(ctx: CanvasRenderingContext2D, view: TunerView, theme: TunerTheme): TunerHit[] {
  const hits: TunerHit[] = [], { colors } = theme;
  const actionRows = view.actions.length, rows = view.rows.length;
  // Fixed bands, then the version rows share what is left (44–60 each).
  const noteH = view.note ? 20 : 0;
  const fixed = 50 + 2 * 58 + 28 + noteH + actionRows * 52 + 26;
  const rowH = Math.max(44, Math.min(60, (view.bottom - view.top - fixed) / Math.max(1, rows)));
  let y = view.top;
  theme.text(ctx, view.title, W / 2, y + 22, 26, colors.text, 'center');
  y += 50;

  // Global preset: label + segmented buttons.
  let band = { x: PAD, y, w: W - PAD * 2, h: 50 };
  theme.card(ctx, band);
  theme.text(ctx, '整体', band.x + 16, band.y + band.h / 2, 18, colors.text, 'left');
  const segW = (band.w - 82) / view.presets.length;
  view.presets.forEach((label, i) => {
    const r = { x: band.x + 74 + i * segW, y: band.y + 6, w: segW - 6, h: band.h - 12 };
    theme.button(ctx, r, i === view.preset ? 'active' : 'secondary', label, 17);
    hits.push({ id: `preset:${i}`, rect: r });
  });
  y += 58;

  // Level picker.
  band = { x: PAD, y, w: W - PAD * 2, h: 50 };
  theme.card(ctx, band);
  theme.text(ctx, view.levelLabel, band.x + 16, band.y + band.h / 2, 20, colors.text, 'left');
  const prev = { x: band.x + band.w - 196, y: band.y + 6, w: 92, h: band.h - 12 }, next = { ...prev, x: prev.x + 98 };
  theme.button(ctx, prev, 'secondary', '上一关', 16); hits.push({ id: 'prev', rect: prev });
  theme.button(ctx, next, 'secondary', '下一关', 16); hits.push({ id: 'next', rect: next });
  y += 58;

  // Versions, easiest first.
  view.rows.forEach((row, i) => {
    const r = { x: PAD, y: y + i * rowH, w: W - PAD * 2, h: rowH - 6 };
    theme.card(ctx, r);
    const color = row.active ? colors.highlight : colors.text;
    theme.text(ctx, row.title + (row.shipped ? '（包里）' : ''), r.x + 14, r.y + r.h * .34, rowH >= 52 ? 17 : 15, color, 'left');
    theme.text(ctx, row.detail, r.x + 14, r.y + r.h * .74, rowH >= 52 ? 12 : 11, colors.detail, 'left');
    const b = { x: r.x + r.w - 96, y: r.y + (r.h - 36) / 2, w: 86, h: 36 };
    theme.button(ctx, b, row.active ? 'active' : 'secondary', row.active ? '在用' : '用这档', 15);
    hits.push({ id: `pick:${i}`, rect: { x: r.x, y: r.y, w: r.w, h: r.h } });
  });
  y += rows * rowH + 4;

  theme.text(ctx, view.message, W / 2, y + 12, 14, colors.text, 'center');
  y += 28;
  if (view.note) { theme.text(ctx, view.note, W / 2, y + 4, 13, colors.highlight, 'center'); y += noteH; }
  for (const line of view.actions) {
    const w = (W - PAD * 2 - (line.length - 1) * 8) / line.length;
    line.forEach((action, i) => {
      const r = { x: PAD + i * (w + 8), y, w, h: 44 };
      theme.button(ctx, r, action.tone, action.label, line.length > 2 ? 15 : 16);
      hits.push({ id: action.id, rect: r });
    });
    y += 52;
  }
  theme.text(ctx, view.footer, W / 2, Math.min(y + 10, view.bottom - 8), 12, colors.muted, 'center');
  return hits;
}

// arcTo rather than roundRect: some mini-game canvases lack roundRect.
function round(ctx: CanvasRenderingContext2D, r: Rect, radius: number) {
  ctx.beginPath(); ctx.moveTo(r.x + radius, r.y);
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + r.h, radius); ctx.arcTo(r.x + r.w, r.y + r.h, r.x, r.y + r.h, radius);
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y, radius); ctx.arcTo(r.x, r.y, r.x + r.w, r.y, radius); ctx.closePath();
}

export type TunerVerdict = 'ok' | 'easy' | 'hard';
export type TunerCell = { id: string; label: string; value: string; verdict: TunerVerdict };
export type TunerGridView = {
  title: string;
  /** Summary lines above the grid (counts, section averages). */
  lines: string[];
  cells: TunerCell[];
  /** Colour key under the grid. */
  legend: Record<TunerVerdict, string>;
  actions: TunerAction[];
  top: number;
  bottom: number;
};
export const VERDICT_COLORS: Record<TunerVerdict, string> = { ok: '#2f9e44', easy: '#e8930c', hard: '#d9363e' };

/** Overview of every level's check (10 per row), coloured by verdict; tapping a cell returns its id. */
export function drawTunerGrid(ctx: CanvasRenderingContext2D, view: TunerGridView, theme: TunerTheme): TunerHit[] {
  const hits: TunerHit[] = [], { colors } = theme;
  let y = view.top;
  theme.text(ctx, view.title, W / 2, y + 22, 26, colors.text, 'center');
  y += 48;
  for (const line of view.lines) { theme.text(ctx, line, W / 2, y + 9, 14, colors.text, 'center'); y += 21; }
  y += 4;
  const columns = 10, gap = 4, cellW = (W - PAD * 2 - gap * (columns - 1)) / columns;
  const rows = Math.ceil(view.cells.length / columns);
  const room = view.bottom - y - 28 - (view.actions.length ? 52 : 0) - 8;
  const cellH = Math.max(30, Math.min(46, (room - gap * (rows - 1)) / Math.max(1, rows)));
  view.cells.forEach((cell, i) => {
    const r = { x: PAD + (i % columns) * (cellW + gap), y: y + Math.floor(i / columns) * (cellH + gap), w: cellW, h: cellH };
    ctx.fillStyle = VERDICT_COLORS[cell.verdict];
    round(ctx, r, 7); ctx.fill();
    theme.text(ctx, cell.label, r.x + r.w / 2, r.y + r.h * .28, 10, colors.detail, 'center');
    theme.text(ctx, cell.value, r.x + r.w / 2, r.y + r.h * .66, cellH >= 38 ? 14 : 12, colors.text, 'center');
    hits.push({ id: cell.id, rect: r });
  });
  y += rows * (cellH + gap) + 4;
  const keys = Object.keys(view.legend) as TunerVerdict[], keyW = (W - PAD * 2) / keys.length;
  keys.forEach((key, i) => {
    const x = PAD + i * keyW + 10;
    ctx.fillStyle = VERDICT_COLORS[key]; round(ctx, { x, y: y + 4, w: 14, h: 14 }, 4); ctx.fill();
    theme.text(ctx, view.legend[key], x + 20, y + 11, 13, colors.text, 'left');
  });
  y += 30;
  const w = (W - PAD * 2 - (view.actions.length - 1) * 8) / Math.max(1, view.actions.length);
  view.actions.forEach((action, i) => {
    const r = { x: PAD + i * (w + 8), y: Math.min(y, view.bottom - 48), w, h: 44 };
    theme.button(ctx, r, action.tone, action.label, 16);
    hits.push({ id: action.id, rect: r });
  });
  return hits;
}

/** Plain shapes for games without button art. */
export function codeTheme(font: string): TunerTheme {
  const fills: Record<TunerTone, string> = { primary: '#38b63d', secondary: '#2f7de1', accent: '#f5a524', active: '#38b63d' };
  const text: TunerTheme['text'] = (ctx, value, x, y, size, color, align) => {
    ctx.font = `700 ${size}px ${font}`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = color; ctx.fillText(value, x, y);
  };
  return {
    text,
    card(ctx, r) { ctx.fillStyle = '#2b6fd6'; round(ctx, r, 14); ctx.fill(); },
    button(ctx, r, tone, label, size) { ctx.fillStyle = fills[tone]; round(ctx, r, r.h / 2); ctx.fill(); text(ctx, label, r.x + r.w / 2, r.y + r.h / 2, size, '#ffffff', 'center'); },
    colors: { text: '#ffffff', detail: '#d6e6ff', highlight: '#ffd34d', muted: '#cfe0ff' },
  };
}
