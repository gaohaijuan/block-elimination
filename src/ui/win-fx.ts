/**
 * The win celebration and the win sheet's timeline (user 2026-11-29: take star-ring-mobile's level-complete sequence).
 * Ported from that game's Cocos code to this canvas: client/assets/scripts/game/gameView.ts celebrate() (flash, ray
 * burst, ring, confetti cannons from both bottom corners, four fireworks), result.ts and config/game_ui.json "win"
 * (the sheet pops in, the ribbon drops, stars land one by one, score and coins roll up, buttons pop in last).
 * Times here are seconds unless named ...Ms. Everything has settled WIN.endMs after the win.
 */
export const WIN = {
  /** The celebration plays alone this long, then the sheet comes. */
  sheetMs: 850,
  // From the sheet's start:
  popS: .28, ribbonAt: .08, ribbonS: .32,
  starAt: .22, starGap: .14, starS: .26,
  scoreAt: .2, scoreS: .4,
  coinsAt: .6, coinsS: .35,
  buttonsAt: .5, buttonGap: .07, buttonS: .28,
  /** Fireworks: the i-th at fireworkAt + i * fireworkGap after the win. */
  fireworkAt: .1, fireworkGap: .2,
  /** All drawing is done by then. */
  endMs: 2400,
};
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
export const easeOutQuad = (t: number) => 1 - (1 - t) * (1 - t);
export const easeOutBack = (t: number) => { const s = 1.70158; return 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2; };
export function easeOutBounce(t: number) {
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375;
  return n * (t -= 2.625 / d) * t + .984375;
}
/** The block colours (unchanged palette): red, yellow, green, blue, purple. */
const COLORS = ['#f75e58', '#fdc321', '#75d239', '#2d86ef', '#b857e9'];
const FIREWORK_COLORS = ['#ffd640', '#6ed7ff', '#ff78c8', '#8cff78'];

type Confetti = { x0: number; y0: number; x1: number; y1: number; x2: number; y2: number; up: number; fall: number; spin: number; flutter: number; w: number; h: number; color: string; angle: number };
type Spark = { a: number; d: number; color: string; size: number };
type Firework = { x: number; y: number; at: number; color: string; sparks: Spark[] };
export type WinFx = { at: number; cx: number; cy: number; reach: number; confetti: Confetti[]; fireworks: Firework[] };

/**
 * One celebration: `cx, cy` the board's middle, `bottom` where the cannons stand, `left, width, height` the logical screen.
 * `rand` is Math.random in play (tests pass a fixed one).
 */
export function makeWinFx(at: number, cx: number, cy: number, bottom: number, left: number, width: number, height: number, rand: () => number = Math.random): WinFx {
  const confetti: Confetti[] = [], power = height * .85;
  for (const [x0, deg] of [[left - 10, 68], [left + width + 10, 112]] as const) {
    for (let i = 0; i < 60; i++) {
      const a = (deg + (rand() - .5) * 50) * Math.PI / 180, r = power * (.45 + rand() * .55);
      const x1 = x0 + Math.cos(a) * r, y1 = bottom - Math.sin(a) * r;
      confetti.push({ x0, y0: bottom, x1, y1, x2: x1 + (rand() - .5) * 110, y2: y1 + height * (.4 + rand() * .15), up: .32 + rand() * .18, fall: 1 + rand() * .8,
        spin: (rand() < .5 ? -1 : 1) * (5 + rand() * 6), flutter: 6 + rand() * 8, w: 6 + rand() * 3, h: 9 + rand() * 4, color: COLORS[i % COLORS.length], angle: rand() * Math.PI * 2 });
    }
  }
  const spots = [[-105, 95], [95, 45], [-25, -30], [80, -110]];
  const fireworks = spots.map(([dx, dy], i) => {
    const color = FIREWORK_COLORS[i], sparks: Spark[] = [];
    for (let k = 0; k < 26; k++) sparks.push({ a: k / 26 * Math.PI * 2 + rand() * .4, d: 140 * (.6 + rand() * .5), color, size: 7 });
    for (let k = 0; k < 12; k++) sparks.push({ a: k / 12 * Math.PI * 2 + rand() * .4, d: 70 * (.6 + rand() * .5), color: '#ffffff', size: 4.5 });
    return { x: cx + dx, y: cy + dy, at: WIN.fireworkAt + i * WIN.fireworkGap, color, sparks };
  });
  return { at, cx, cy, reach: Math.hypot(width, height) * .6, confetti, fireworks };
}

/**
 * Draws the celebration at `now`; false once it is over. `spark` draws a little star (GameApp.spark), `screen` the
 * logical rectangle to flash.
 */
export function drawWinFx(c: CanvasRenderingContext2D, fx: WinFx, now: number, screen: { x: number; y: number; w: number; h: number }, spark: (x: number, y: number, r: number, color: string) => void): boolean {
  const t = (now - fx.at) / 1000;
  if (t < 0) return true;
  if (t * 1000 > WIN.endMs) return false;
  c.save();
  // A white flash, a turning burst of rays and a ring from the middle of the board.
  if (t < .35) { c.globalAlpha = .67 * (1 - t / .35); c.fillStyle = '#ffffff'; c.fillRect(screen.x, screen.y, screen.w, screen.h); }
  if (t < .6) {
    const k = easeOutQuad(t / .6), r = fx.reach * (.15 + .85 * k), turn = k * 50 * Math.PI / 180;
    c.globalAlpha = .8 * (t < .21 ? 1 : 1 - (t - .21) / .39); c.fillStyle = '#ffe27a';
    c.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = turn + i / 12 * Math.PI * 2;
      c.moveTo(fx.cx, fx.cy); c.lineTo(fx.cx + Math.cos(a - .09) * r, fx.cy + Math.sin(a - .09) * r); c.lineTo(fx.cx + Math.cos(a + .09) * r, fx.cy + Math.sin(a + .09) * r);
    }
    c.fill();
  }
  if (t < .45) {
    const k = easeOutQuad(t / .45);
    c.globalAlpha = .6 * (t < .11 ? 1 : 1 - (t - .11) / .34); c.strokeStyle = '#ffffff'; c.lineWidth = 6 * (1 - k) + 2;
    c.beginPath(); c.arc(fx.cx, fx.cy, 70 + (fx.reach - 70) * k, 0, Math.PI * 2); c.stroke();
  }
  // Fireworks: a glow, two rings and a burst of little stars each.
  for (const f of fx.fireworks) {
    const e = t - f.at;
    if (e < 0 || e > .7) continue;
    if (e < .3) {
      const k = e / .3, r = 120 * (.3 + .7 * easeOutQuad(k)), g = c.createRadialGradient?.(f.x, f.y, 0, f.x, f.y, r);
      if (g) { g.addColorStop(0, f.color); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; } else c.fillStyle = f.color;
      c.globalAlpha = .9 * (1 - k * k); c.beginPath(); c.arc(f.x, f.y, r, 0, Math.PI * 2); c.fill();
    }
    if (e < .45) {
      const k = easeOutQuad(e / .45);
      c.lineWidth = 3; c.globalAlpha = 1 - (e < .11 ? 0 : (e - .11) / .34);
      c.strokeStyle = f.color; c.beginPath(); c.arc(f.x, f.y, 30 + 180 * k, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = '#ffffff'; c.beginPath(); c.arc(f.x, f.y, 15 + 105 * k, 0, Math.PI * 2); c.stroke();
    }
    c.globalAlpha = 1;
    const out = easeOutQuad(Math.min(1, e / .45)), size = e < .45 ? .3 + .7 * out : Math.max(0, 1 - (e - .45) / .25);
    for (const s of f.sparks) if (size > .02) spark(f.x + Math.cos(s.a) * s.d * out, f.y + Math.sin(s.a) * s.d * out, s.size * size, s.color);
  }
  // Confetti from both bottom corners: up fast, then fluttering down and fading.
  for (const p of fx.confetti) {
    let x: number, y: number, alpha = 1;
    if (t < p.up) { const k = easeOutQuad(t / p.up); x = p.x0 + (p.x1 - p.x0) * k; y = p.y0 + (p.y1 - p.y0) * k; }
    else {
      const e = Math.min(1, (t - p.up) / p.fall), k = 1 - Math.cos(e * Math.PI / 2);
      x = p.x1 + (p.x2 - p.x1) * k; y = p.y1 + (p.y2 - p.y1) * k;
      if (e > .6) alpha = Math.max(0, 1 - (e - .6) / .4);
      if (e >= 1) continue;
    }
    c.globalAlpha = alpha; c.fillStyle = p.color;
    c.save(); c.translate(x, y); c.rotate(p.angle + p.spin * t); c.scale(Math.cos(t * p.flutter), 1);
    c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); c.restore();
  }
  c.restore();
  return true;
}
