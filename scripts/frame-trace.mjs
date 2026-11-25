/**
 * Frame trace for a move on level 1 (Play 405 field report, 2026-11-26: Redmi Android 13 dropped 62 of 72 frames
 * while a single line cleared). A finger drags a piece for 240 ms and lets go: a plain placement, one line, two lines.
 * Chrome runs a phone-sized page at the phone's pixel ratio with the CPU slowed down and records every frame's gap and
 * draw time.
 * - Software canvas (default): a second run splits each frame's cost by drawing step (each step is forced to paint
 *   before the next starts, so painting cost lands on the step that caused it).
 * - --gpu draws through Chrome's GPU canvas (SwiftShader), as Android WebView does. Painting then happens in the GPU
 *   process where a split cannot see it, so each move is repeated with one kind of drawing switched off at a time.
 *   node scripts/frame-trace.mjs [--gpu [--only all,no-shadow]] [--moves place,single,double] [--cpu 4] [--dpr 2.75] [--out .local/qa/frame-trace]
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const CPU = Number(arg('cpu', 4)), DPR = Number(arg('dpr', 2.75)), OUT = arg('out', '.local/qa/frame-trace');
const GPU = process.argv.includes('--gpu'), ONLY = arg('only', '').split(',').filter(Boolean), MOVES = arg('moves', '').split(',').filter(Boolean);
// A 1080×2400 phone at 2.75: 393×873 CSS pixels.
const VIEW = { width: 393, height: 873 };
const DRAG_MS = 240, AFTER_MS = 1400, VSYNC = 1000 / 60;
const SECTIONS = ['gameBg', 'drawHeader', 'drawBoard', 'drawClear', 'drawTray', 'drawPowers', 'drawParticles', 'drawGain', 'drawPop', 'drawFloats', 'drawReturn'];
/** GPU runs: what each variant switches off (page-side code, run before the move). */
const VARIANTS = {
  all: '',
  'no-shadow': `Object.defineProperty(CanvasRenderingContext2D.prototype, 'shadowBlur', { configurable: true, get: () => 0, set() {} });`,
  'no-filter': `Object.defineProperty(CanvasRenderingContext2D.prototype, 'filter', { configurable: true, get: () => 'none', set() {} });`,
  'no-background': `g.gameBg = function () { this.ctx.fillStyle = '#ebc5af'; this.ctx.fillRect(-this.offsetX / this.scale, 0, this.width / this.scale, this.logicalH); };`,
  'no-wells': `{ const draw = g.pageArt.draw; g.pageArt.draw = function (ctx, name, ...rest) { return name === 'cell_empty' ? true : draw.call(this, ctx, name, ...rest); }; }`,
  'no-effects': `for (const name of ['drawClear', 'drawParticles', 'drawGain', 'drawPop', 'drawFloats']) g[name] = () => {};`,
  'no-clear': `g.drawClear = () => {};`,
  'no-particles': `g.drawParticles = () => {};`,
  'no-praise': `g.drawPop = () => {};`,
  'no-halo': `g.softStroke = function (glow, blur, core, width = 1) { if (core) { this.ctx.strokeStyle = core; this.ctx.lineWidth = width; this.ctx.stroke(); } };`,
  'no-band': `{ const draw = g.pageArt.draw; g.pageArt.draw = function (ctx, name, ...rest) { return name === 'fx_line_clear' ? true : draw.call(this, ctx, name, ...rest); }; }`,
  'no-clip': `CanvasRenderingContext2D.prototype.clip = function () {};`,
  'no-pieces': `{ const tile = g.tile; g.tile = function (...args) { if (this.clearFx && Date.now() - this.clearFx.at < 1400 && this.__inClear) return; return tile.apply(this, args); }; const clear = g.drawClear; g.drawClear = function (...args) { this.__inClear = true; try { return clear.apply(this, args); } finally { this.__inClear = false; } }; }`,
  'no-shake': `g.shake = { at: 0, power: 0 }; Object.defineProperty(g, 'shake', { configurable: true, get: () => ({ at: 0, power: 0 }), set() {} });`,
};

// Level 1's own opening board; rows 3 and 5 each lack two cells.
const LEVEL1 = ['........', '........', '........', '541111..', '........', '..135244', '........', '........'];
const SCENARIOS = {
  place: { board: LEVEL1, piece: [[0, 0], [1, 0], [0, 1], [1, 1]], at: [1, 0], lines: 0 },
  single: { board: LEVEL1, piece: [[0, 0], [1, 0]], at: [6, 3], lines: 1 },
  double: { board: ['........', '........', '........', '541111..', '231452..', '........', '........', '........'], piece: [[0, 0], [1, 0], [0, 1], [1, 1]], at: [6, 3], lines: 2 },
};

await buildAll();
await mkdir(OUT, { recursive: true });
const server = serve(0); await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}/?debug=1&test=off&device=plain&stamina=free&frames=1`;
const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(localChrome) ? localChrome : undefined);
const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}),
  ...(GPU ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] } : {}) });

/** One move on a fresh page; returns its frame summary (and the per-step split when `split`). */
async function run(name, scenario, { split = false, variant = '' } = {}) {
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: DPR, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
  await page.goto(url);
  await page.waitForFunction(() => window.__game && !window.__game.booting);
  // Level 1 with the scenario's board and the test piece in the first tray slot.
  await page.evaluate(({ board, piece }) => {
    const g = window.__game;
    if (g.overlay === 'checkin') g.overlay = null;
    g.startLevel('level-01');
    if (g.overlay === 'lesson') g.dismissLesson();
    const rows = board.map(row => [...row].map(c => c === '.' ? 0 : Number(c)));
    const pieces = [...g.state.pieces];
    pieces[0] = { id: 'trace', color: 2, cells: piece.map(([x, y]) => ({ x, y })) };
    g.state = { ...g.state, board: rows, pieces, combo: 0 };
    g.layoutSlots(); g.invalidate();
  }, scenario);
  assert.equal(await page.evaluate(() => window.__game.overlay), null, `${name}: no dialog over the board`);
  if (variant) await page.evaluate(`{ const g = window.__game; ${variant} }`);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await page.waitForTimeout(600);

  // Finger path: slot centre → the spot where the lifted piece's top-left lands on the target cell.
  const path = await page.evaluate(({ at, piece }) => {
    const g = window.__game, rect = document.querySelector('canvas').getBoundingClientRect();
    const css = (x, y) => ({ x: rect.left + g.offsetX + x * g.scale, y: rect.top + g.offsetY + y * g.scale });
    const slot = g.slots[0], cell = g.board.w / 8;
    const w = Math.max(...piece.map(p => p[0])) + 1, h = Math.max(...piece.map(p => p[1])) + 1;
    return { from: css(slot.x + slot.w / 2, slot.y + slot.h / 2), to: css(g.board.x + at[0] * cell + w * cell / 2, g.board.y + at[1] * cell + h * cell + 1.25 * cell) };
  }, scenario);

  // Recorder: every animation frame's timestamp, each draw's duration, and (split run) each step's share.
  await page.evaluate(({ split, sections }) => {
    const g = window.__game, proto = Object.getPrototypeOf(g), ctx = g.ctx, rec = { frames: [], draws: [], steps: [], on: true };
    window.__trace = rec;
    const fillText = ctx.fillText;
    ctx.fillText = function (text, ...rest) { if (/^\d+\/8$/.test(text)) rec.goal = text; return fillText.call(this, text, ...rest); };
    g.invalidate();
    const flush = () => ctx.getImageData(0, 0, 1, 1);
    const draw = proto.draw;
    let stack = [], mark = 0, frame = null;
    const charge = (name, ms) => { frame[name] = (frame[name] ?? 0) + ms; };
    g.draw = function () {
      const start = performance.now();
      if (split) { frame = {}; stack = ['other']; mark = start; }
      draw.call(this);
      if (split) {
        flush(); const end = performance.now(); charge('other', end - mark);
        const base = performance.now(); flush(); frame.flushCost = performance.now() - base;
        rec.steps.push(frame);
      }
      rec.draws.push({ at: start, ms: performance.now() - start });
    };
    if (split) for (const name of sections) {
      const original = g[name] === proto[name] ? proto[name] : g[name];
      g[name] = function (...args) {
        flush(); let now = performance.now(); charge(stack[stack.length - 1], now - mark); mark = now; stack.push(name);
        try { return original.apply(this, args); }
        finally { flush(); now = performance.now(); charge(name, now - mark); mark = now; stack.pop(); }
      };
    }
    const tick = t => { if (!rec.on) return; rec.frames.push(t); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }, { split, sections: SECTIONS });

  const before = await page.evaluate(() => { const g = window.__game; return { score: g.state.score, moves: g.state.moves, goal: window.__trace.goal }; });
  const t0 = await page.evaluate(() => performance.now());
  const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
  await touch('touchStart', path.from);
  const steps = 15, began = Date.now();
  for (let i = 1; i <= steps; i++) {
    const due = began + DRAG_MS * i / steps;
    while (Date.now() < due) await new Promise(r => setTimeout(r, 2));
    const k = i / steps;
    await touch('touchMove', { x: path.from.x + (path.to.x - path.from.x) * k, y: path.from.y + (path.to.y - path.from.y) * k });
  }
  await touch('touchEnd');
  const released = await page.evaluate(() => performance.now());
  await page.waitForTimeout(AFTER_MS * Math.max(1, CPU / 2));
  const data = await page.evaluate(() => {
    window.__trace.on = false; const g = window.__game;
    return { ...window.__trace, lines: g.state.lines, score: g.state.score, moves: g.state.moves, piece: g.state.pieces[0]?.id ?? null, meter: g.meterText };
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  // Input and reward: the dragged piece landed (one move, gone from the tray), the lines count toward the level goal
  // and score, and the test build's frame meter reported this move.
  assert.equal(data.lines, scenario.lines, `${name}: the move cleared ${scenario.lines} line(s)`);
  assert.equal(data.moves, before.moves + 1, `${name}: one move`);
  assert.notEqual(data.piece, 'trace', `${name}: the piece left the tray`);
  assert.ok(data.score > before.score, `${name}: scored`);
  assert.equal(data.goal, `${scenario.lines}/8`, `${name}: the goal plate shows the cleared lines`);
  assert.match(data.meter, scenario.lines ? new RegExp(`^消${scenario.lines}行 · \\d+帧`) : /^落子 · \d+帧/, `${name}: frame meter`);
  assert.deepEqual(errors, []);
  await context.close();

  // Frames from the touch to the end of the effects (the board goes still about 1.4 s after release).
  const inWindow = data.frames.filter(t => t >= t0 && t <= released + AFTER_MS);
  const gaps = inWindow.slice(1).map((t, i) => t - inWindow[i]);
  const draws = data.draws.filter(d => d.at >= t0 && d.at <= released + AFTER_MS).map(d => d.ms);
  const sorted = [...draws].sort((a, b) => a - b), pct = q => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0;
  const summary = {
    frames: gaps.length, janky: gaps.filter(g => g > VSYNC * 1.2).length, over33: gaps.filter(g => g > 33.4).length,
    meter: data.meter, maxGap: Math.round(Math.max(0, ...gaps)), drawP50: +pct(.5).toFixed(2), drawP95: +pct(.95).toFixed(2), drawMax: +(sorted.at(-1) ?? 0).toFixed(2),
    // When the slow frames happened, in ms after the finger lifted (negative: during the drag).
    slowAt: gaps.map((g, i) => [Math.round(inWindow[i + 1] - released), Math.round(g)]).filter(([, g]) => g > VSYNC * 1.2).map(([at, g]) => `${at}:${g}`).join(' '),
  };
  if (split) {
    const frames = data.steps.slice(-Math.max(1, draws.length));
    const keys = [...new Set(frames.flatMap(s => Object.keys(s)))].filter(k => k !== 'flushCost');
    const flushCost = frames.reduce((s, f) => s + (f.flushCost ?? 0), 0) / Math.max(1, frames.length);
    summary.split = Object.fromEntries(keys.map(k => [k, +(frames.reduce((s, f) => s + Math.max(0, (f[k] ?? 0) - (f[k] ? flushCost : 0)), 0) / frames.length).toFixed(2)]).sort((a, b) => b[1] - a[1]));
  }
  return summary;
}

const results = {};
try {
  const runs = GPU ? Object.entries(VARIANTS).filter(([label]) => !ONLY.length || ONLY.includes(label)).map(([label, variant]) => ({ label, variant })) : [{ label: 'plain' }, { label: 'split', split: true }];
  for (const { label, ...options } of runs) for (const [name, scenario] of Object.entries(SCENARIOS)) {
    if (MOVES.length && !MOVES.includes(name)) continue;
    const summary = await run(name, scenario, options);
    (results[name] ??= {})[label] = summary;
    console.log(`${label} ${name}: ${JSON.stringify(summary)}`);
  }
} finally {
  await browser.close();
  server.close();
}
const file = `${OUT}/frame-trace${GPU ? '-gpu' : ''}.json`;
await writeFile(file, JSON.stringify({ at: new Date().toISOString(), canvas: GPU ? 'gpu (SwiftShader)' : 'software', cpuThrottle: CPU, dpr: DPR, viewport: VIEW, dragMs: DRAG_MS, results }, null, 2));
console.log(`Frame trace written to ${file}`);
