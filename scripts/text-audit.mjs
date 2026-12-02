/**
 * Words and icons on every page in every language (user 2026-11-27: "white words not bold, many words not centred,
 * icons too small or out of line — check every page in every language"). Each state is drawn once per language with
 * the drawing calls recorded; then, by the ink each word really covers:
 * - bold: every word drawn at weight 700 or more;
 * - frames (buttons, chips, tabs, plaques, plates, tags, pills, toasts, ribbons): what sits on one (words and icons as
 *   a group) is centred on its face, the clay top without the darker lower lip (src/ui/page-faces.ts), within 2 px at
 *   1080 wide; fits inside it; words stand out from the face (contrast 4.5:1, large words 3:1);
 *   words are not squeezed narrower or shrunk to a small line; an icon beside words is near them, level with them and
 *   not smaller than they are;
 * - a word or icon level with the icon beside it on any row;
 * - nothing runs into what it does not belong to: words partly under a glow or over an effect picture (the three-star
 *   rays covered "Level 17"), or loose words over a button's face (the doubled-coins line ran under "Next level").
 *   node scripts/text-audit.mjs [--lang zh-Hans,en] [--state shop] [--json out.json] [--shots dir]
 * Exits 1 when anything is found.
 */
import { chromium } from 'playwright';
import { once } from 'node:events';
import { existsSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';
import { LEVELS } from '../src/core/levels.ts';
import { LOCALES } from '../src/i18n/index.ts';
import { PAGE_SPRITES } from '../src/ui/pages-data.ts';
import { PAGE_FACES } from '../src/ui/page-faces.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const langs = arg('--lang')?.split(',') ?? LOCALES.map(l => l.code);
const only = arg('--state')?.split(',');
const shots = arg('--shots');
if (shots) await mkdir(shots, { recursive: true });

/** Frames whose content is meant to sit in their middle. */
const FRAME = /^(btn_(terracotta|mint|orange|cream|moss|disabled)|chip|tab_on|tab_off|plaque_mint|plaque_terracotta|plate_score|plate_goal|tag_hard|tag_boss|tag_bonus|pill_timer|seg_on|toast|ribbon_win|ribbon_lose|sticker_yellow|btn_round|btn_round_small)$/;

/** Pictures around a frame rather than on it. */
const DECOR = /^(plaque_leaf_[lr]|fx_|cloud_|crown$|btn_plus$)/;
const server = serve(0); await once(server, 'listening');
await buildAll();

/** States to draw: each sets the game up in the page (g = the game). */
const STATES = [
  ['home', g => { g.goHome(); g.overlay = null; }],
  ['settings-page', g => { g.goHome(); g.openPage('homeSettings'); }],
  ['language', g => { g.openPage('language'); }],
  ['checkin', g => { g.openPage('checkin'); }],
  ['stamina', g => { g.meta = { ...g.meta, stamina: 0 }; g.openPage('stamina'); }],
  ['shop-boosters', g => { g.openPage('shop'); g.shopTab = 'boosters'; g.shopScroll = 0; }],
  ['shop-boosters-end', g => { g.openPage('shop'); g.shopTab = 'boosters'; g.shopScroll = 1e5; }],
  ['shop-coins', g => { g.openPage('shop'); g.shopTab = 'coins'; g.shopScroll = 0; }],
  ['shop-coins-mid', g => { g.openPage('shop'); g.shopTab = 'coins'; g.shopScroll = 520; }],
  ['shop-coins-end', g => { g.openPage('shop'); g.shopTab = 'coins'; g.shopScroll = 1e5; }],
  ['settings-cloud', g => {
    g.options.cloudSave = { state: () => ({ available: true, signedIn: true, busy: false, syncedAt: Date.now(), failed: false, offer: null }), signIn: async () => true, syncNow: async () => true, acceptOffer() {}, declineOffer: async () => true };
    g.goHome(); g.openPage('homeSettings');
  }],
  ['cloud-offer', g => {
    g.options.cloudSave = { state: () => ({ available: true, signedIn: true, busy: false, syncedAt: null, failed: false, offer: { kind: 'further', local: { levels: 3, coins: 50 }, progress: 1, levels: 128, coins: 45210, at: 1 } }), signIn: async () => true, syncNow: async () => true, acceptOffer() {}, declineOffer: async () => true };
    g.goHome(); g.overlay = null;
  }],
  ['cloud-offer-differs', g => {
    g.options.cloudSave = { state: () => ({ available: true, signedIn: true, busy: false, syncedAt: null, failed: false, offer: { kind: 'differs', local: { levels: 128, coins: 650 }, progress: 1, levels: 128, coins: 45210, at: 1 } }), signIn: async () => true, syncNow: async () => true, acceptOffer() {}, declineOffer: async () => true };
    g.goHome(); g.overlay = null;
  }],
  ['shop-preview-ask', g => { g.openPage('shop'); g.shopTab = 'coins'; g.shopScroll = 0; g.previewAsk = true; }],
  ['shop-preview-on', g => { g.options.paidPreview = { ...g.options.paidPreview, active: () => true }; g.openPage('shop'); g.shopTab = 'coins'; g.shopScroll = 0; }],
  ['age-decades', g => { g.options.ageGate = { state: () => 'ask', answer() {}, skip() {} }; g.goHome(); g.overlay = null; g.ageAsk = { decade: null, year: null, month: null }; }],
  ['age-years', g => { g.options.ageGate = { state: () => 'ask', answer() {}, skip() {} }; g.goHome(); g.overlay = null; g.ageAsk = { decade: 2000, year: null, month: null }; }],
  ['age-months', g => { g.options.ageGate = { state: () => 'ask', answer() {}, skip() {} }; g.goHome(); g.overlay = null; g.ageAsk = { decade: 2000, year: 2004, month: 9 }; }],
  ['settings-age', g => { g.options.ageGate = { state: () => 'skipped', answer() {}, skip() {} }; g.goHome(); g.openPage('homeSettings'); }],
  ['tasks', g => { g.openPage('tasks'); }],
  ['map', g => { g.overlay = null; g.openLevels(); g.scrollMapTo(16); }],
  ['map-boss', g => { g.overlay = null; g.openLevels(); g.scrollMapTo(62); }],
  ['endless', g => { g.goHome(); g.overlay = null; g.screen = 'game'; if (g.state.mode === 'level') g.returnToEndless(); }],
  ['level-hud', (g, ids) => { g.overlay = null; g.startLevel(ids.crates); g.overlay = null; }],
  ['level-hud-colors', (g, ids) => { g.overlay = null; g.startLevel(ids.colors); g.overlay = null; }],
  ['lesson', (g, ids) => { g.overlay = null; g.startLevel(ids.bombs); g.overlay = 'lesson'; }],
  ['game-settings', (g, ids) => { g.overlay = null; g.startLevel(ids.crates); g.overlay = null; g.openSettings(); }],
  ['leave-confirm', (g, ids) => { g.overlay = null; g.startLevel(ids.crates); g.overlay = null; g.openSettings(); g.leaveConfirm = true; }],
  ['acquire', (g, ids) => { g.overlay = null; g.startLevel(ids.crates); g.overlay = null; g.economy = { ...g.economy, coins: 500, inventory: { hint: 0, rotate: 0, refresh: 0, bomb: 0, bulldozer: 0 } }; g.openAcquire('bomb'); }],
  ['win', (g, ids) => {
    g.overlay = null; g.startLevel(ids.crates); g.overlay = null;
    for (const goal of g.levelDefinition.goals) { if (goal.kind === 'lines') g.state.lines = goal.target; else if (goal.kind === 'crates') g.state.level.crates = goal.target; }
    g.economy = { ...g.economy, levels: {}, claimedRuns: [], doubledRuns: [], pendingDoubles: [] };
    g.state = { ...g.state, score: 99999, status: 'won' }; g.finishCampaignVictory(); g.resultAt = Date.now() - 4000; g.particles = [];
  }],
  ['win-doubled', async (g, ids) => {
    g.overlay = null; g.startLevel(ids.crates); g.overlay = null;
    for (const goal of g.levelDefinition.goals) { if (goal.kind === 'lines') g.state.lines = goal.target; else if (goal.kind === 'crates') g.state.level.crates = goal.target; }
    g.economy = { ...g.economy, levels: {}, claimedRuns: [], doubledRuns: [], pendingDoubles: [] };
    g.state = { ...g.state, score: 99999, status: 'won' }; g.finishCampaignVictory(); g.resultAt = Date.now() - 4000; g.particles = [];
    g.requestReward = async () => 'completed'; g.overlay = null;
    await g.doubleCoins();
    g.keepToast = true;
  }],
  ['loss', (g, ids) => {
    g.overlay = null; g.startLevel(ids.crates); g.overlay = null;
    g.state = { ...g.state, status: 'lost', board: Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (x + y) % 2)) };
    g.powerUses.revive = 0; g.resultAt = Date.now() - 4000;
  }],
  // Decorate-the-yard (docs/YARD.md §8.3) over the player's wallet: 2000 coins, the rest corner and the tea corner in
  // (the tea corner with two styles owned).
  ['yard', async g => { yardWallet(g); g.openYard(); await yardArt(g); }],
  ['yard-drawer', async g => { yardWallet(g); g.openYard(); await yardArt(g); g.yardAction('item:flower'); g.yardAction('style:b'); }],
  ['yard-short', async g => { yardWallet(g, 100); g.openYard(); await yardArt(g); g.yardAction('item:pavilion'); g.yardAction('style:c'); }],
  ['yard-owned', async g => { yardWallet(g); g.openYard(); await yardArt(g); g.yardAction('item:tea'); }],
  ['yard-reward', async g => {
    yardWallet(g); g.openYard(); await yardArt(g); g.yardAction('item:tree'); g.yardAction('style:a'); g.yardAction('buy');
    // The reward card while it holds (it pops for 260 ms, then folds away after about 2.4 s).
    g.yardPage.reward.at = Date.now() - 800; g.yardPage.pop = null;
  }],
  ['yard-done', async g => {
    yardWallet(g, 1e5); g.openYard(); await yardArt(g);
    for (const item of ['tree', 'flower', 'water', 'wall', 'pavilion']) { g.yardAction(`item:${item}`); g.yardAction('style:a'); g.yardAction('buy'); }
    // The "done" ribbon and the reward card while they hold.
    g.yardPage.done = Date.now() - 800; g.yardPage.reward.at = Date.now() - 800; g.yardPage.pop = null;
  }],
  ['endless-over', g => { g.goHome(); g.overlay = null; g.screen = 'game'; if (g.state.mode === 'level') g.returnToEndless(); g.state = { ...g.state, status: 'lost', score: 4321 }; g.resultAt = Date.now() - 4000; }],
].filter(([name]) => !only || only.includes(name));

/** Installed once per page: records words, frames and icons drawn on the screen canvas while __audit.on is set. */
function instrument() {
  const A = window.__audit = { on: false, events: [] };
  const g = window.__game, screen = g.ctx.canvas, P = CanvasRenderingContext2D.prototype, fill = P.fillText;
  const box = (ctx, x, y, w, h) => { const m = ctx.getTransform(); return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f, w: m.a * w, h: m.d * h }; };
  // The clip window (scrolling lists), kept across save/restore.
  const rect = P.rect, clip = P.clip, save = P.save, restore = P.restore;
  P.rect = function (x, y, w, h) { if (this.canvas === screen) this.__rect = box(this, x, y, w, h); return rect.apply(this, arguments); };
  P.clip = function () { if (this.canvas === screen && this.__rect) this.__clip = this.__rect; return clip.apply(this, arguments); };
  P.save = function () { if (this.canvas === screen) (this.__clips ??= []).push(this.__clip); return save.apply(this, arguments); };
  P.restore = function () { if (this.canvas === screen) this.__clip = (this.__clips ?? []).pop(); return restore.apply(this, arguments); };
  P.fillText = function (text, x, y, maxWidth) {
    if (A.on && this.canvas === screen && String(text).trim()) {
      const t = this.measureText(text), squeeze = maxWidth !== undefined && t.width > maxWidth ? maxWidth / t.width : 1;
      const left = (t.actualBoundingBoxLeft) * squeeze, right = t.actualBoundingBoxRight * squeeze;
      const font = /(\d{3}|bold|normal)?\s*([\d.]+)px/.exec(this.font) ?? [];
      const weight = font[1] === 'bold' ? 700 : font[1] && font[1] !== 'normal' ? Number(font[1]) : 400;
      A.events.push({ kind: 'text', clip: this.__clip, text: String(text), weight, size: Number(font[2]) * this.getTransform().d, squeeze, alpha: this.globalAlpha, color: typeof this.fillStyle === 'string' ? this.fillStyle : null, ink: box(this, x - left, y - t.actualBoundingBoxAscent, left + right, t.actualBoundingBoxAscent + t.actualBoundingBoxDescent) });
    }
    return fill.apply(this, arguments);
  };
  // Only the top layer counts: a page, a sheet, a result or the map starts afresh over whatever lies under it.
  for (const name of ['pageBg', 'dim', 'drawSheet', 'drawLevelResultSheet', 'drawLevelMenu', 'drawCheckin', 'drawStamina', 'drawHomeSettings', 'drawLanguage', 'drawYard']) {
    const own = g[name];
    if (typeof own === 'function') g[name] = function (...args) { if (A.on) A.events.length = 0; return own.apply(this, args); };
  }
  // Glows: a radial gradient filled over a circle, as the box of its outer circle on the screen.
  const radial = P.createRadialGradient, fillShape = P.fill;
  P.createRadialGradient = function (x0, y0, r0, x1, y1, r1) { const g = radial.apply(this, arguments); g.__glow = { x1, y1, r1 }; return g; };
  P.fill = function () {
    const glow = this.fillStyle?.__glow;
    if (A.on && this.canvas === screen && glow) A.events.push({ kind: 'glow', rect: box(this, glow.x1 - glow.r1, glow.y1 - glow.r1, glow.r1 * 2, glow.r1 * 2) });
    return fillShape.apply(this, arguments);
  };
  const art = g.pageArt, nine = art.nine, fit = art.fit;
  let depth = 0;
  art.nine = function (ctx, name, x, y, w, h) {
    const drawn = nine.apply(this, arguments);
    if (A.on && ctx.canvas === screen && drawn) A.events.push({ kind: 'frame', clip: ctx.__clip, name, nine: true, rect: box(ctx, x, y, w, h), w, h, k: this.nineScale(name, w, h) });
    return drawn;
  };
  art.fit = function (ctx, name, cx, cy, maxW, maxH) {
    depth++;
    try {
      const drawn = fit.apply(this, arguments);
      if (A.on && ctx.canvas === screen && drawn.w && depth === 1) A.events.push({ kind: 'fit', clip: ctx.__clip, name, rect: box(ctx, cx - drawn.w / 2, cy - drawn.h / 2, drawn.w, drawn.h) });
      return drawn;
    } finally { depth--; }
  };
}

const findings = [];
const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
const ids = { crates: LEVELS.find(l => l.mechanic === 'crates').id, colors: LEVELS.find(l => l.mechanic === 'colors').id, bombs: LEVELS.find(l => l.mechanic === 'bombs').id };
try {
  for (const lang of langs) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
    await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1&stamina=free&test=off&layers=off&device=plain&lang=${lang}`);
    await page.waitForFunction(() => window.__game && !window.__game.booting && window.__game.assets?.ready);
    if (['zh-Hans', 'zh-Hant', 'ja', 'ko'].includes(lang)) await page.waitForFunction(() => [...document.fonts].some(f => f.status === 'loaded'), null, { timeout: 8000 });
    await page.waitForTimeout(400);
    await page.evaluate(instrument);
    // Some progress, so the map shows played, current and locked levels.
    await page.evaluate(ids => { const g = window.__game; g.saveCampaign({ ...g.campaignProgress, completed: ids }); g.economy = { ...g.economy, levels: Object.fromEntries(ids.map((id, i) => [id, { stars: 1 + i % 3 }])) }; }, LEVELS.slice(0, 16).map(l => l.id));
    for (const [state, setup] of STATES) {
      const events = await page.evaluate(async ([setup, ids]) => {
        const g = window.__game;
        // eslint-disable-next-line no-new-func
        delete g.options.cloudSave; delete g.options.ageGate; g.ageAsk = null;
        g.keepToast = false;
        // The yard's art arrives when the yard opens.
        window.yardArt ??= g => new Promise(done => { const wait = () => g.pageArt.has('yard_plot_empty') && g.pageArt.has('yard_drawer') && !g.pageArt.pending ? done() : setTimeout(wait, 30); wait(); });
        window.yardWallet ??= (g, coins = 2000) => { g.goHome(); g.yardPage = new g.yardPage.constructor();
          g.economy = { ...g.economy, coins, yard: { owned: ['rest.a', 'tea.b', 'tea.c'], placed: { rest: 'a', tea: 'b' }, claimed: ['rest', 'tea'] } }; };
        await new Function('g', 'ids', 'yardArt', 'yardWallet', `return (${setup})(g, ids, yardArt, yardWallet)`)(g, ids, window.yardArt, window.yardWallet);
        if (!g.keepToast) g.toast.at = 0;
        g.particles = [];
        window.__audit.events = []; window.__audit.on = true;
        try { g.draw(); } finally { window.__audit.on = false; }
        // The colour around each word: the median of pixels just beside and above/below its ink (other words' ink and
        // icons left out), for the contrast check.
        const ctx = g.ctx, W = ctx.canvas.width, H = ctx.canvas.height, data = ctx.getImageData(0, 0, W, H).data;
        const boxes = window.__audit.events.filter(e => e.kind === 'text' || e.kind === 'fit').map(e => e.ink ?? e.rect);
        const inside = (x, y) => boxes.some(b => x >= b.x - 1 && x <= b.x + b.w + 1 && y >= b.y - 1 && y <= b.y + b.h + 1);
        for (const e of window.__audit.events.filter(e => e.kind === 'text')) {
          const b = e.ink, lum = [], cols = [];
          const take = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H || inside(x, y)) return; const i = (y * W + x) * 4; cols.push([data[i], data[i + 1], data[i + 2]]); };
          for (let d = 3; d <= 6; d++) for (let k = 0; k <= 4; k++) { take(b.x - d, b.y + b.h * k / 4); take(b.x + b.w + d, b.y + b.h * k / 4); }
          for (let k = 0; k <= 8; k++) { take(b.x + b.w * k / 8, b.y - 4); take(b.x + b.w * k / 8, b.y + b.h + 4); }
          if (cols.length) { cols.sort((p, q) => (p[0] + p[1] + p[2]) - (q[0] + q[1] + q[2])); e.bg = cols[cols.length >> 1]; }
        }
        return { events: window.__audit.events, scale: g.scale };
      }, [setup.toString(), ids]);
      check(lang, state, events.events, events.scale);
      // --shots <dir>: the drawn state as a picture, for looking at by eye (the canvas as drawn, no new frame).
      if (shots) { const url = await page.evaluate(() => window.__game.ctx.canvas.toDataURL('image/jpeg', .85)); await writeFile(path.join(shots, `${state}.${lang}.jpg`), Buffer.from(url.split(',')[1], 'base64')); }
    }
    if (errors.length) findings.push({ lang, state: '-', rule: 'page error', detail: errors.join(' | ') });
    await page.close();
  }
} finally { await browser.close(); server.close(); }

function faceY(frame) {
  const s = PAGE_SPRITES[frame.name], f = PAGE_FACES[frame.name];
  if (!s || !f) return frame.rect.y + frame.rect.h / 2;
  const mid = (f[0] + f[1]) / 2, sy = frame.rect.h / (frame.h ?? frame.rect.h);
  if (!frame.nine || !s.insets) return frame.rect.y + frame.rect.h * mid / s.h;
  const [, t, , b] = s.insets, k = frame.k;
  const y = mid < t ? mid * k : mid > s.h - b ? frame.h - (s.h - mid) * k : t * k + (mid - t) / (s.h - t - b) * (frame.h - (t + b) * k);
  return frame.rect.y + y * sy;
}

/** A frame's clay face (top to lip) on the screen. */
function faceBox(frame) {
  const s = PAGE_SPRITES[frame.name], f = PAGE_FACES[frame.name];
  if (!s || !f) return frame.rect;
  const at = v => {
    const sy = frame.rect.h / (frame.h ?? frame.rect.h);
    if (!frame.nine || !s.insets) return frame.rect.y + frame.rect.h * v / s.h;
    const [, t, , b] = s.insets, k = frame.k;
    return frame.rect.y + sy * (v < t ? v * k : v > s.h - b ? frame.h - (s.h - v) * k : t * k + (v - t) / (s.h - t - b) * (frame.h - (t + b) * k));
  };
  const top = at(f[0]), lip = at(f[1]);
  return { x: frame.rect.x, y: top, w: frame.rect.w, h: lip - top };
}
function rgbOf(c) {
  if (typeof c !== 'string') return null;
  let m = /^#([0-9a-f]{3})$/i.exec(c); if (m) return [...m[1]].map(h => parseInt(h + h, 16));
  m = /^#([0-9a-f]{6})/i.exec(c); if (m) return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
  m = /rgba?\(([^)]+)\)/.exec(c); if (m) return m[1].split(',').slice(0, 3).map(Number);
  return null;
}
function contrast(a, b) {
  const L = c => { const [r, g, bl] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * bl; };
  const x = L(a), y = L(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}
function overlap(a, b) { return Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); }

function check(lang, state, events, scale) {
  const add = (rule, detail, where) => findings.push({ lang, state, rule, detail, where });
  // Centred means within 2 px on a 1080-wide screen (studio gate, game-studio-pipeline 04 §2b, 2026-11-29): 0.72 of
  // the game's 390 px.
  const TOL = 2 / 1080 * 390 * scale;
  const texts = events.filter(e => e.kind === 'text');
  for (const t of texts) {
    if (t.weight < 700) add('not bold', `"${t.text}" weight ${t.weight}`);
    if (t.squeeze < .9) add('squeezed', `"${t.text}" drawn at ${(t.squeeze * 100).toFixed(0)}% width`);
    if (t.ink.x < -1 || t.ink.x + t.ink.w > 390 * scale + 1) add('off screen', `"${t.text}"`);
  }
  const frames = events.map((e, i) => ({ ...e, i })).filter(e => (e.kind === 'frame' || e.kind === 'fit') && FRAME.test(e.name));
  const inside = (r, p) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  const centre = r => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  // Running into things: a glow reaching part of a word (a word in a glow's middle is what it lights), an effect
  // picture under words, loose words over a button's face.
  const indexed = events.map((e, i) => ({ ...e, i }));
  for (const t of indexed.filter(e => e.kind === 'text')) {
    // Only what shows: words in a scrolling list are cut to its window.
    const clip = t.clip ?? { x: -1e5, y: -1e5, w: 2e5, h: 2e5 }, cx = Math.max(t.ink.x, clip.x), cy = Math.max(t.ink.y, clip.y);
    const ink = { x: cx, y: cy, w: Math.min(t.ink.x + t.ink.w, clip.x + clip.w) - cx, h: Math.min(t.ink.y + t.ink.h, clip.y + clip.h) - cy };
    if (ink.w <= 0 || ink.h <= 0) continue;
    const mid = centre(ink), area = ink.w * ink.h;
    for (const glow of indexed.filter(e => e.kind === 'glow' && e.i < t.i)) {
      // The glow is round (or oval): what of the word lies inside the ellipse, sampled.
      const rx = glow.rect.w / 2, ry = glow.rect.h / 2, gx = glow.rect.x + rx, gy = glow.rect.y + ry;
      const within = (x, y) => ((x - gx) / rx) ** 2 + ((y - gy) / ry) ** 2 < .8;
      let hit = 0; for (let a = 0; a < 5; a++) for (let b = 0; b < 3; b++) if (within(ink.x + ink.w * (a + .5) / 5, ink.y + ink.h * (b + .5) / 3)) hit++;
      // The three-star light on a win lights the stars only: no word at all may sit in it.
      if (hit && (state.startsWith('win') || !within(mid.x, mid.y))) add('words under a glow', `"${t.text}" ${hit}/15 of it in the glow`);
    }
    for (const fx of indexed.filter(e => e.kind === 'fit' && /^fx_/.test(e.name) && e.i < t.i)) if (overlap(ink, fx.rect) > area * .2) add('words over an effect picture', `"${t.text}" on ${fx.name}`);
    // Words on a frame lie within its face (a picture's box also holds its shadow and margins); words partly on one
    // run into it.
    // A fixed control drawn over a scrolling list (the map under its start button) covers it on purpose.
    const fixedOver = f => f.i > t.i && t.clip && JSON.stringify(f.clip) !== JSON.stringify(t.clip);
    if (!frames.some(f => overlap(ink, faceBox(f)) > area * .8)) for (const f of frames) if (!fixedOver(f) && overlap(ink, faceBox(f)) > area * .1) add('words run into a frame', `"${t.text}" onto ${f.name}`);
  }
  const groups = [];
  for (const f of frames) {
    // What sits on the frame: later words and icons whose middle is on it, unless a later frame holds them.
    const later = frames.filter(o => o.i > f.i && o.rect.w * o.rect.h < f.rect.w * f.rect.h && inside(f.rect, centre(o.rect)));
    const content = events.slice(f.i + 1).filter(e => (e.kind === 'text' || e.kind === 'fit') && !FRAME.test(e.name ?? '') && !DECOR.test(e.name ?? '') && inside(f.rect, centre(e.ink ?? e.rect)) && !later.some(o => inside(o.rect, centre(e.ink ?? e.rect))));
    const words = content.filter(e => e.kind === 'text'), icons = content.filter(e => e.kind === 'fit');
    if (!words.length) continue;
    const boxes = [...words.map(e => e.ink), ...icons.map(e => e.rect)];
    const g = { x: Math.min(...boxes.map(b => b.x)), y: Math.min(...boxes.map(b => b.y)), r: Math.max(...boxes.map(b => b.x + b.w)), b: Math.max(...boxes.map(b => b.y + b.h)) };
    const label = words.map(w => w.text).join(' ');
    // A plus button at a chip's right end is a control of its own: the label centres in the room left of it.
    const plus = events.slice(f.i + 1).find(e => e.kind === 'fit' && e.name === 'btn_plus' && inside(f.rect, centre(e.rect)));
    // With a plus at the right end the icon stands at the left end as far in (user 2026-11-29: the chips' groups sat
    // 20 px in on the left but 5 px on the right) and the words centre between the two.
    const pinned = plus && icons.length ? icons[0] : null;
    if (pinned) {
      const inL = pinned.rect.x - f.rect.x, inR = f.rect.x + f.rect.w - (plus.rect.x + plus.rect.w);
      if (Math.abs(inL - inR) > 2) add('chip ends uneven', `icon ${inL.toFixed(1)} px in, plus ${inR.toFixed(1)} px in`, `${f.name} "${words.map(w => w.text).join(' ')}"`);
    }
    const refX = pinned ? (pinned.rect.x + pinned.rect.w + plus.rect.x) / 2 : plus ? (f.rect.x + plus.rect.x) / 2 : f.rect.x + f.rect.w / 2;
    const wx = pinned ? (Math.min(...words.map(w => w.ink.x)) + Math.max(...words.map(w => w.ink.x + w.ink.w))) / 2 : (g.x + g.r) / 2;
    const dx = wx - refX, fy = faceY(f), wordsY = (Math.min(...words.map(w => w.ink.y)) + Math.max(...words.map(w => w.ink.y + w.ink.h))) / 2, dy = wordsY - fy;
    const where = `${f.name} "${label}"`;
    // The part furthest left when it stands before the words (an icon, or one glyph such as ∞), for columns below.
    const first = [...words.map(e => ({ e, box: e.ink })), ...icons.map(e => ({ e, box: e.rect }))].sort((a, b) => a.box.x - b.box.x)[0];
    const leads = first.box.x + first.box.w <= Math.min(...words.filter(w => w !== first.e).map(w => w.ink.x)) && (first.e.kind === 'fit' || [...first.e.text].length === 1);
    groups.push({ f, g, refX, dx, where, lead: leads ? first.box.x + first.box.w / 2 : null, title: Math.max(...words.filter(w => w !== first.e).map(w => w.size)), lines: new Set(words.filter(w => w !== first.e).map(w => Math.round(w.ink.y + w.ink.h / 2))).size });
    // Contrast (studio gate, 2026-11-29): words on a frame against the face around them, 4.5:1 (large words 3:1).
    // A disabled button is greyed on purpose (WCAG leaves inactive controls out).
    if (f.name !== 'btn_disabled') for (const w of words) {
      const fg = rgbOf(w.color), bg = w.bg;
      if (!fg || !bg) continue;
      const ratio = contrast(fg, bg), large = w.size / scale >= 18.66;
      if (ratio < (large ? 3 : 4.5)) add('low contrast', `"${w.text}" ${ratio.toFixed(2)}:1 (${large ? 'large' : 'small'} ${(w.size / scale).toFixed(0)} px, ${w.color} on rgb(${bg.join(',')}))`, `${f.name}`);
    }
    if (Math.abs(dy) > TOL) add('off centre (up/down)', `${dy > 0 ? '+' : ''}${dy.toFixed(1)} px from the face's middle`, where);
    if (g.x < f.rect.x + 2 || g.r > f.rect.x + f.rect.w - 2) add('overflows its frame', `${(g.r - g.x).toFixed(0)} in ${f.rect.w.toFixed(0)}`, where);
    // Small words on a big face, by type size (Latin ink is shorter than Chinese at the same size), or by the block's
    // height when the words stack in lines; stickers excepted.
    const face = PAGE_FACES[f.name], faceH = face ? f.rect.h * (face[1] - face[0]) / PAGE_SPRITES[f.name].h : f.rect.h;
    const size = Math.max(...words.map(w => w.size)), lines = new Set(words.map(w => Math.round(w.ink.y + w.ink.h / 2))).size;
    const measure = lines > 1 ? Math.max(size, Math.max(...words.map(w => w.ink.y + w.ink.h)) - Math.min(...words.map(w => w.ink.y))) : size;
    if (measure < faceH * .3 && faceH > 26 && f.name !== 'sticker_yellow') add('words small for the frame', `${size.toFixed(1)} px type on a ${faceH.toFixed(0)} px face`, where);
    for (const icon of icons) {
      const near = words.reduce((best, w) => { const gap = Math.max(w.ink.x - (icon.rect.x + icon.rect.w), icon.rect.x - (w.ink.x + w.ink.w)); return gap < best.gap ? { gap, w } : best; }, { gap: Infinity, w: null });
      if (!near.w) continue;
      if (near.gap > Math.max(12, near.w.size * .7)) add('icon far from its words', `${icon.name} ${near.gap.toFixed(0)} px`, where);
      // Level with the words beside it taken together (two lines stack around the icon's middle).
      const iy = icon.rect.y + icon.rect.h / 2;
      if (Math.abs(iy - wordsY) > Math.max(2, near.w.size * .12)) add('icon not level with its words', `${icon.name} ${(iy - wordsY).toFixed(1)} px`, where);
      if (icon.rect.h < near.w.ink.h * 1.1) add('icon smaller than its words', `${icon.name} ${icon.rect.h.toFixed(0)} vs ink ${near.w.ink.h.toFixed(0)}`, where);
    }
  }
  // Big buttons stacked one over the other with an icon before a title and a second line (Play over Endless) read as one column
  // (user 2026-11-29: "the Play icon is not in line with the Endless one; is 闯关 bigger than 无尽挑战?"): their icons
  // in line, their titles the same size, and the column as a whole, its widest row, on the middle.
  const stacked = a => a.lead !== null && a.lines > 1 && /^btn_/.test(a.f.name);
  const columns = groups.filter(stacked).map(a => [a, ...groups.filter(b => b !== a && stacked(b) && Math.abs(b.refX - a.refX) <= 2 && b.f.rect.y > a.f.rect.y && b.f.rect.y - (a.f.rect.y + a.f.rect.h) < 40)]).filter(c => c.length > 1);
  const inColumn = new Set();
  for (const column of columns) {
    const [top, ...rest] = column;
    for (const other of rest) {
      const where = `${top.where} / ${other.where}`;
      if (Math.abs(other.lead - top.lead) > 2) add('stacked icons out of line', `${(other.lead - top.lead).toFixed(1)} px`, where);
      if (Math.abs(other.title - top.title) > .5) add('stacked titles differ in size', `${top.title} vs ${other.title} px`, where);
    }
    const left = Math.min(...column.map(c => c.g.x)), right = Math.max(...column.map(c => c.g.r)), dx = (left + right) / 2 - top.refX;
    if (Math.abs(dx) > TOL) add('off centre (across)', `${dx > 0 ? '+' : ''}${dx.toFixed(1)} px`, `${top.where} (column)`);
    column.forEach(c => inColumn.add(c));
  }
  for (const a of groups) if (!inColumn.has(a) && Math.abs(a.dx) > TOL) add('off centre (across)', `${a.dx > 0 ? '+' : ''}${a.dx.toFixed(1)} px`, a.where);
}

// Report: each problem once, with the languages it shows in.
const grouped = new Map();
for (const f of findings) {
  const key = `${f.state} | ${f.rule} | ${f.where ?? ''}`.replace(/"[^"]*"/, '"…"');
  if (!grouped.has(key)) grouped.set(key, { ...f, langs: new Set() });
  grouped.get(key).langs.add(f.lang);
}
const rows = [...grouped.values()].sort((a, b) => a.state.localeCompare(b.state) || a.rule.localeCompare(b.rule));
for (const r of rows) console.log(`${r.state.padEnd(18)} ${r.rule.padEnd(30)} ${r.where ?? ''} ${r.detail} [${r.langs.size === langs.length ? 'all' : [...r.langs].join(',')}]`);
const json = arg('--json');
if (json) writeFileSync(json, JSON.stringify(findings, null, 1));
console.log(findings.length ? `Text audit: ${rows.length} problems (${findings.length} sightings) over ${STATES.length} states × ${langs.length} languages.` : `Text audit passed: ${STATES.length} states × ${langs.length} languages, every word bold, framed words and icons centred (2 px at 1080) and fitting, words on buttons in contrast.`);
process.exit(findings.length ? 1 : 0);
