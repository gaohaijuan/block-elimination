/**
 * Words and icons on every page in every language (user 2026-11-27: "white words not bold, many words not centred,
 * icons too small or out of line — check every page in every language"). Each state is drawn once per language with
 * the drawing calls recorded; then, by the ink each word really covers:
 * - bold: every word drawn at weight 700 or more;
 * - frames (buttons, chips, tabs, plaques, plates, tags, pills, toasts, ribbons): what sits on one (words and icons as
 *   a group) is centred on its face, the clay top without the darker lower lip (src/ui/page-faces.ts); fits inside it;
 *   words are not squeezed narrower or shrunk to a small line; an icon beside words is near them, level with them and
 *   not smaller than they are;
 * - a word or icon level with the icon beside it on any row.
 *   node scripts/text-audit.mjs [--lang zh-Hans,en] [--state shop] [--json out.json]
 * Exits 1 when anything is found.
 */
import { chromium } from 'playwright';
import { once } from 'node:events';
import { existsSync, writeFileSync } from 'node:fs';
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
    g.options.cloudSave = { state: () => ({ available: true, signedIn: true, busy: false, syncedAt: null, failed: false, offer: { progress: 1, levels: 128, coins: 45210, at: 1 } }), signIn: async () => true, syncNow: async () => true, acceptOffer() {}, declineOffer: async () => true };
    g.goHome(); g.overlay = null;
  }],
  ['shop-preview-ask', g => { g.openPage('shop'); g.shopTab = 'coins'; g.shopScroll = 0; g.previewAsk = true; }],
  ['shop-preview-on', g => { g.options.paidPreview = { ...g.options.paidPreview, active: () => true }; g.openPage('shop'); g.shopTab = 'coins'; g.shopScroll = 0; }],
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
  ['loss', (g, ids) => {
    g.overlay = null; g.startLevel(ids.crates); g.overlay = null;
    g.state = { ...g.state, status: 'lost', board: Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (x + y) % 2)) };
    g.powerUses.revive = 0; g.resultAt = Date.now() - 4000;
  }],
  ['endless-over', g => { g.goHome(); g.overlay = null; g.screen = 'game'; if (g.state.mode === 'level') g.returnToEndless(); g.state = { ...g.state, status: 'lost', score: 4321 }; g.resultAt = Date.now() - 4000; }],
].filter(([name]) => !only || only.includes(name));

/** Installed once per page: records words, frames and icons drawn on the screen canvas while __audit.on is set. */
function instrument() {
  const A = window.__audit = { on: false, events: [] };
  const g = window.__game, screen = g.ctx.canvas, P = CanvasRenderingContext2D.prototype, fill = P.fillText;
  const box = (ctx, x, y, w, h) => { const m = ctx.getTransform(); return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f, w: m.a * w, h: m.d * h }; };
  P.fillText = function (text, x, y, maxWidth) {
    if (A.on && this.canvas === screen && String(text).trim()) {
      const t = this.measureText(text), squeeze = maxWidth !== undefined && t.width > maxWidth ? maxWidth / t.width : 1;
      const left = (t.actualBoundingBoxLeft) * squeeze, right = t.actualBoundingBoxRight * squeeze;
      const font = /(\d{3}|bold|normal)?\s*([\d.]+)px/.exec(this.font) ?? [];
      const weight = font[1] === 'bold' ? 700 : font[1] && font[1] !== 'normal' ? Number(font[1]) : 400;
      A.events.push({ kind: 'text', text: String(text), weight, size: Number(font[2]) * this.getTransform().d, squeeze, alpha: this.globalAlpha, ink: box(this, x - left, y - t.actualBoundingBoxAscent, left + right, t.actualBoundingBoxAscent + t.actualBoundingBoxDescent) });
    }
    return fill.apply(this, arguments);
  };
  // Only the top layer counts: a page, a sheet, a result or the map starts afresh over whatever lies under it.
  for (const name of ['pageBg', 'dim', 'drawSheet', 'drawLevelResultSheet', 'drawLevelMenu', 'drawCheckin', 'drawStamina', 'drawHomeSettings', 'drawLanguage']) {
    const own = g[name];
    if (typeof own === 'function') g[name] = function (...args) { if (A.on) A.events.length = 0; return own.apply(this, args); };
  }
  const art = g.pageArt, nine = art.nine, fit = art.fit;
  let depth = 0;
  art.nine = function (ctx, name, x, y, w, h) {
    const drawn = nine.apply(this, arguments);
    if (A.on && ctx.canvas === screen && drawn) A.events.push({ kind: 'frame', name, nine: true, rect: box(ctx, x, y, w, h), w, h, k: this.nineScale(name, w, h) });
    return drawn;
  };
  art.fit = function (ctx, name, cx, cy, maxW, maxH) {
    depth++;
    try {
      const drawn = fit.apply(this, arguments);
      if (A.on && ctx.canvas === screen && drawn.w && depth === 1) A.events.push({ kind: 'fit', name, rect: box(ctx, cx - drawn.w / 2, cy - drawn.h / 2, drawn.w, drawn.h) });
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
      const events = await page.evaluate(([setup, ids]) => {
        const g = window.__game;
        // eslint-disable-next-line no-new-func
        delete g.options.cloudSave;
        new Function('g', 'ids', `(${setup})(g, ids)`)(g, ids);
        g.toast.at = 0; g.particles = [];
        window.__audit.events = []; window.__audit.on = true;
        try { g.draw(); } finally { window.__audit.on = false; }
        return { events: window.__audit.events, scale: g.scale };
      }, [setup.toString(), ids]);
      check(lang, state, events.events, events.scale);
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

function check(lang, state, events, scale) {
  const add = (rule, detail, where) => findings.push({ lang, state, rule, detail, where });
  const texts = events.filter(e => e.kind === 'text');
  for (const t of texts) {
    if (t.weight < 700) add('not bold', `"${t.text}" weight ${t.weight}`);
    if (t.squeeze < .9) add('squeezed', `"${t.text}" drawn at ${(t.squeeze * 100).toFixed(0)}% width`);
    if (t.ink.x < -1 || t.ink.x + t.ink.w > 390 * scale + 1) add('off screen', `"${t.text}"`);
  }
  const frames = events.map((e, i) => ({ ...e, i })).filter(e => (e.kind === 'frame' || e.kind === 'fit') && FRAME.test(e.name));
  const inside = (r, p) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  const centre = r => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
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
    const refX = plus ? (f.rect.x + plus.rect.x) / 2 : f.rect.x + f.rect.w / 2;
    const dx = (g.x + g.r) / 2 - refX, fy = faceY(f), wordsY = (Math.min(...words.map(w => w.ink.y)) + Math.max(...words.map(w => w.ink.y + w.ink.h))) / 2, dy = wordsY - fy;
    const where = `${f.name} "${label}"`;
    if (Math.abs(dx) > Math.max(2, f.rect.w * .02)) add('off centre (across)', `${dx > 0 ? '+' : ''}${dx.toFixed(1)} px`, where);
    if (Math.abs(dy) > Math.max(1.5, f.rect.h * .05)) add('off centre (up/down)', `${dy > 0 ? '+' : ''}${dy.toFixed(1)} px from the face's middle`, where);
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
console.log(findings.length ? `Text audit: ${rows.length} problems (${findings.length} sightings) over ${STATES.length} states × ${langs.length} languages.` : `Text audit passed: ${STATES.length} states × ${langs.length} languages, every word bold, framed words and icons centred and fitting.`);
process.exit(findings.length ? 1 : 0);
