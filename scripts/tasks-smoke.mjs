/**
 * Daily tasks through the real entries (user 2026-11-26: more tasks, done ones on top, no prize for finishing all,
 * names centred; then "check the tasks can really be finished"). Fixed dates make the day's five tasks known, and
 * together they cover all eleven kinds, each finished by real play and claimed on the Tasks page:
 *   2027-05-07  place 40 · score 3000 · Endless run 1500 · combo 3 · double clear 2  — real drags in Endless
 *   2027-01-10  play 3 · clear 30 lines · use 1 item · win 2 · three stars 1         — levels 1–3 by their routes,
 *                                                                                      the Hint button, then Endless
 *   2026-12-08  Daily Bonus first                                                     — its Go button and Claim
 * Also: no prize for finishing all, a finished task moves to the top, claims pay 20 once (60 after a watched video,
 * nothing for a closed or missing one, free with No Ads, no video button with ads off).
 *   node scripts/tasks-smoke.mjs
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';
import { findHint } from '../src/core/game.ts';
import { LEVELS } from '../src/core/levels.ts';
import { TASK_POOL, tasksFor } from '../src/services/tasks.ts';
import { t } from '../src/i18n/index.ts';

await buildAll();
await mkdir('.local/qa', { recursive: true });
const server = serve(0); await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}/?debug=1&test=off&device=plain`;
const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(localChrome) ? localChrome : undefined);
const errors = [], report = [];
let browser;

async function open(date) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  await page.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
  await page.goto(url);
  await page.waitForFunction(() => window.__game && !window.__game.booting && window.__game.hits.some(h => h.id === 'tasks'));
  await page.waitForTimeout(300);
  const g = fn => page.evaluate(fn);
  const hits = () => g(() => window.__game.hits.map(h => ({ id: h.id, y: h.rect.y })));
  const at = (x, y) => page.evaluate(([x, y]) => {
    const game = window.__game, canvas = document.querySelector('canvas').getBoundingClientRect();
    return { x: canvas.left + game.offsetX + x * game.scale, y: canvas.top + game.offsetY + y * game.scale };
  }, [x, y]);
  const tap = async id => {
    const r = await page.evaluate(id => [...window.__game.hits].reverse().find(h => h.id === id)?.rect, id);
    assert.ok(r, `no button "${id}" (have: ${(await hits()).map(h => h.id).join(', ')})`);
    const p = await at(r.x + r.w / 2, r.y + r.h / 2);
    await page.mouse.click(p.x, p.y); await page.waitForTimeout(100);
  };
  /** Taps a rectangle the game lays out (result buttons, dock, lesson), like the other smokes. */
  const press = async (method, index = 0) => {
    // A won level's sheet buttons answer only once they have popped in (Codex review #14).
    // The clock here is fixed: it is moved on 3 s when they are not in yet.
    if (/modal/i.test(method) && !(await page.evaluate(() => { const g = window.__game; return [0, 1, 2, 3, 4].every(i => g.resultButtonReady(i)); }))) await page.clock.setFixedTime(new Date(await page.evaluate(() => Date.now()) + 3000));
    const r = await page.evaluate(([m, i]) => { const v = window.__game[m](); return Array.isArray(v) ? v[i] : v; }, [method, index]);
    assert.ok(r, `${method}[${index}]`);
    const p = await at(r.x + r.w / 2, r.y + r.h / 2);
    await page.mouse.click(p.x, p.y); await page.waitForTimeout(150);
  };
  const drag = async move => {
    const r = await page.evaluate(m => {
      const game = window.__game, piece = game.state.pieces[m.index], slot = game.slots[m.index];
      const w = Math.max(...piece.cells.map(c => c.x + 1)), h = Math.max(...piece.cells.map(c => c.y + 1));
      return { sx: slot.x + slot.w / 2, sy: slot.y + slot.h / 2, ex: game.board.x + (m.x + w / 2) * game.cell, ey: game.board.y + (m.y + h / 2) * game.cell };
    }, move);
    const s = await at(r.sx, r.sy), e = await at(r.ex, r.ey);
    await page.mouse.move(s.x, s.y); await page.mouse.down(); await page.mouse.move(e.x, e.y, { steps: 2 }); await page.mouse.up();
    await page.waitForTimeout(40);
  };
  const texts = () => g(() => {
    const game = window.__game, values = [], original = game.ctx.fillText;
    game.ctx.fillText = function (value, ...args) { values.push(String(value)); return original.call(this, value, ...args); };
    try { game.draw(); } finally { game.ctx.fillText = original; }
    return values;
  });
  const state = () => g(() => window.__game.state);
  const day = () => g(() => window.__game.meta.tasks);
  const done = async () => { const d = await day(); return tasksFor(date).map((def, i) => d.progress[i] >= def.target); };
  /** Task buttons top to bottom (a claimed task has a stamp, no button). */
  const order = async () => (await hits()).filter(h => h.id.startsWith('task:')).sort((a, b) => a.y - b.y).map(h => Number(h.id.slice(5)));
  const home = async () => { await g(() => { const game = window.__game; game.goHome(); game.overlay = null; game.draw(); }); };
  if (await g(() => window.__game.overlay) === 'checkin') await tap('close');
  return { page, g, tap, press, drag, texts, state, day, done, order, home, date };
}

/** Real drags in Endless (best move each time; a lost run is restarted from its result) until `until()` holds. */
async function playEndless(s, until, limit = 900) {
  let moves = 0, runs = 1, bestRun = 0;
  while (!(await until()) && moves < limit) {
    const st = await s.state();
    if (st.status === 'lost') {
      bestRun = Math.max(bestRun, st.score);
      await s.page.waitForTimeout(400); await s.press('modalButtons', 1); runs++;
      assert.equal((await s.state()).status, 'playing', 'restarted from the result');
      continue;
    }
    await s.drag(findHint(st)); moves++;
  }
  bestRun = Math.max(bestRun, (await s.state()).score);
  return { moves, runs, bestRun };
}

/** Claims every task from the Tasks page by tapping its button; returns the coins paid. */
async function claimAll(s) {
  await s.home(); await s.tap('tasks');
  assert.equal(await s.g(() => window.__game.overlay), 'tasks');
  const before = await s.g(() => window.__game.economy.coins);
  for (const i of await s.order()) await s.tap(`task:${i}`);
  const paid = await s.g(() => window.__game.economy.coins) - before;
  return paid;
}

try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

  // ---- 2027-05-07: place, score, Endless 1500, combo, double clear — all from one stretch of real Endless play.
  const a = await open('2027-05-07');
  assert.deepEqual((await a.day()).kinds, ['place', 'score', 'endless', 'combo', 'double']);
  await a.tap('tasks');
  let shown = await a.texts();
  assert.ok(shown.includes('今日已完成 0/5') && !shown.some(x => /宝箱|完成全部/.test(x)), 'no prize for finishing all tasks');
  assert.deepEqual(await a.order(), [0, 1, 2, 3, 4]);
  // Each task name (all its lines together) sits on its +20 chip's middle line (user 2026-11-26).
  const placed = await a.g(() => {
    const game = window.__game, values = [], original = game.text;
    game.text = function (value, x, y, ...rest) { values.push([String(value), y]); return original.call(this, value, x, y, ...rest); };
    try { game.draw(); } finally { game.text = original; }
    return values;
  });
  const chipYs = placed.filter(([v]) => v === '+20').map(([, y]) => y).sort((p, q) => p - q);
  tasksFor('2027-05-07').forEach((def, k) => {
    const label = t(def.label, def.target), lines = placed.filter(([v, y]) => v !== '+20' && label.includes(v) && Math.abs(y - chipYs[k]) < 25);
    const middle = lines.reduce((sum, [, y]) => sum + y, 0) / lines.length;
    assert.ok(lines.length && Math.abs(middle - chipYs[k]) < .5, `${def.kind}: name on the chip line (${lines.map(l => l.join('@'))} vs ${chipYs[k]})`);
  });
  await a.tap('close'); await a.tap('endless');
  const first = await playEndless(a, async () => (await a.done())[0]);
  assert.equal((await a.day()).progress[0], 40, 'place: 40 real placements');
  // A finished task goes to the top of the list.
  await a.home(); await a.tap('tasks');
  assert.equal((await a.order())[0], 0, 'place, finished, is listed first');
  await a.tap('close'); await a.tap('endless');
  const endless = await playEndless(a, async () => (await a.done()).every(Boolean));
  assert.deepEqual(await a.done(), [true, true, true, true, true], `all five done by real play: ${JSON.stringify(await a.day())}`);
  report.push(`05-07 Endless: ${first.moves + endless.moves} real moves, ${endless.runs} run(s), best run ${endless.bestRun} (place 40, score 3000, run 1500, combo 3, double 2)`);
  // "Score 1500 in one run" counted in the middle of the run, not only when it ended.
  assert.equal((await a.state()).status, 'playing');
  await a.page.screenshot({ path: '.local/qa/tasks-endless-run.png' });
  await a.home(); await a.page.waitForTimeout(150);
  assert.ok(await a.g(() => window.__game.hits.some(h => h.id === 'tasks')));
  await a.tap('tasks');
  shown = await a.texts();
  assert.ok(shown.includes('今日已完成 0/5'), shown.join(' | '));
  assert.deepEqual(await a.order(), [0, 1, 2, 3, 4], 'five tasks waiting to be claimed');
  await a.page.screenshot({ path: '.local/qa/tasks-all-claimable.png' });
  // Claim ×3: a finished task offers a rewarded video for 60 instead of 20; a video not watched or not available pays
  // nothing and leaves the task to claim.
  await a.g(() => { window.__ads = []; window.__adAnswer = 'completed'; window.__game.options.rewarded = { request: async p => { window.__ads.push(p); return window.__adAnswer; }, dispose() {} }; });
  const coins = () => a.g(() => window.__game.economy.coins);
  let before = await coins();
  await a.tap('taskTriple:0'); await a.page.waitForTimeout(100);
  assert.equal(await coins(), before + 60, 'video watched: three times the coins');
  assert.equal((await a.day()).claimed[0], true);
  assert.ok(!(await a.order()).includes(0) && !(await a.g(() => window.__game.hits.some(h => h.id === 'taskTriple:0'))), 'claimed: no buttons left');
  await a.g(() => { window.__adAnswer = 'cancelled'; });
  before = await coins();
  await a.tap('taskTriple:1'); await a.page.waitForTimeout(100);
  assert.equal(await coins(), before, 'video closed early: nothing paid');
  assert.match(await a.g(() => window.__game.toast.text), /视频未看完/);
  assert.equal((await a.day()).claimed[1], false, 'the task can still be claimed');
  await a.g(() => { window.__adAnswer = 'unavailable'; });
  await a.tap('taskTriple:2'); await a.page.waitForTimeout(100);
  assert.equal(await coins(), before, 'no video: nothing paid');
  assert.match(await a.g(() => window.__game.toast.text), /视频暂不可用/);
  assert.deepEqual(await a.g(() => window.__ads), ['taskTriple', 'taskTriple', 'taskTriple']);
  // Storage refuses the wallet: the claim is not stored either, so the coins can be claimed again once it works (Codex
  // review 12-01, #12: the task was stored as claimed and its 60 coins lost).
  await a.g(() => {
    window.__adAnswer = 'completed';
    const real = Storage.prototype.setItem; window.__realSetItem = real;
    Storage.prototype.setItem = function (key, value) { if (key === 'wood-blocks.economy.v1') throw new DOMException('full', 'QuotaExceededError'); return real.call(this, key, value); };
  });
  await a.tap('taskTriple:1'); await a.page.waitForTimeout(100);
  await a.g(() => { Storage.prototype.setItem = window.__realSetItem; });
  assert.equal(await coins(), before, 'nothing paid that could not be stored');
  assert.match(await a.g(() => window.__game.toast.text), /暂时无法保存/);
  assert.equal((await a.day()).claimed[1], false, 'not claimed in memory');
  assert.equal(JSON.parse(await a.g(() => localStorage.getItem('wood-blocks.meta.v1'))).tasks.claimed[1], false, 'nor on disk');
  await a.tap('task:1');
  assert.equal(await coins(), before + 20, 'plain Claim pays 20');
  assert.equal(await claimAll(a), 60, 'the other three, 20 each');
  shown = await a.texts();
  assert.ok(shown.includes('今日已完成 5/5'));
  assert.deepEqual(await a.order(), [], 'every task stamped');
  await a.tap('task:0').catch(() => undefined);
  assert.equal(await claimAll(a), 0, 'nothing pays twice');
  await a.home();
  await a.page.screenshot({ path: '.local/qa/tasks-all-claimed.png' });
  await a.page.close();

  // ---- 2027-01-10: games 3, lines 30, item 1, wins 2, three stars 1 — levels 1–3 by their routes with the Hint button.
  const b = await open('2027-01-10');
  assert.deepEqual((await b.day()).kinds, ['games', 'lines', 'booster', 'wins', 'stars3']);
  await b.tap('play');
  for (let n = 0; n < 3; n++) {
    const def = LEVELS[n];
    if (n === 0) { await b.g(() => window.__game.scrollMapTo(0)); await b.press('levelButtons', 0); }
    else await b.press('modalButtons', 0);
    if (await b.g(() => window.__game.overlay) === 'lesson') await b.press('lessonButton');
    assert.equal((await b.state()).level.id, def.id);
    if (n === 0) {
      // The Hint button in the dock spends one hint: "use 1 item".
      const hints = await b.g(() => window.__game.economy.inventory.hint);
      await b.press('dockButtons', 0);
      assert.equal(await b.g(() => window.__game.economy.inventory.hint), hints - 1, 'a hint was used');
    }
    for (const move of def.solution) { await b.drag(move); if ((await b.state()).status === 'won') break; }
    assert.equal((await b.state()).status, 'won', `${def.id} won`);
    await b.page.waitForTimeout(300); await b.g(() => window.__game.draw());
  }
  let progress = (await b.day()).progress;
  assert.deepEqual([progress[0], progress[2], progress[3], progress[4]], [3, 1, 2, 1], `three games, one item, wins and three stars: ${progress}`);
  const linesFromLevels = progress[1];
  // The rest of the 30 lines in Endless.
  await b.home(); await b.tap('endless');
  const lines = await playEndless(b, async () => (await b.done())[1]);
  assert.deepEqual(await b.done(), [true, true, true, true, true]);
  // Ads switched off: only Claim, no video button.
  await b.g(() => { window.__game.options.adsAvailable = () => false; });
  await b.home(); await b.tap('tasks');
  assert.ok(!(await b.g(() => window.__game.hits.some(h => h.id.startsWith('taskTriple:')))), 'no ×3 without ads');
  assert.deepEqual(await b.order(), [0, 1, 2, 3, 4]);
  report.push(`01-10 levels 1–3 by real drags (3 games, 2 wins, 3 stars, 1 hint), ${linesFromLevels} lines there + ${lines.moves} Endless moves to 30`);
  assert.equal(await claimAll(b), 100);
  await b.page.close();

  // ---- 2026-12-08: the Daily Bonus task — Go opens the check-in; claiming it completes the task.
  const c = await open('2026-12-08');
  await c.tap('tasks');
  assert.equal((await c.day()).kinds[0], 'checkin');
  await c.tap('task:0');
  assert.equal(await c.g(() => window.__game.overlay), 'checkin', 'Go opens the Daily Bonus');
  await c.tap('claim'); await c.tap('close'); await c.tap('tasks');
  assert.equal((await c.day()).progress[0], 1, 'the check-in counted');
  assert.equal((await c.order())[0], 0, 'and its task is on top, ready to claim');
  // Bought No Ads: ×3 is free, paid at once without a video.
  await c.g(() => { const g = window.__game; window.__ads = []; g.options.rewarded = { request: async p => { window.__ads.push(p); return 'cancelled'; }, dispose() {} }; g.economy = { ...g.economy, purchases: { ...g.economy.purchases, noAds: true } }; g.draw(); });
  const before3 = await c.g(() => window.__game.economy.coins);
  await c.tap('taskTriple:0'); await c.page.waitForTimeout(100);
  assert.equal(await c.g(() => window.__game.economy.coins), before3 + 60, 'No Ads: ×3 without a video');
  assert.deepEqual(await c.g(() => window.__ads), [], 'no ad requested');
  report.push('12-08 Daily Bonus claimed from its Go button; task claimed ×3 free with No Ads');
  await c.page.close();

  // A ×3 video started at 23:59:58 and finished after midnight pays the task it was started for, once (Codex review
  // 12-01, #13: it looked up the new day's task of the same index, not done, and paid nothing).
  const m = await open('2026-12-08');
  await m.tap('tasks'); await m.tap('task:0'); await m.tap('claim'); await m.tap('close'); await m.tap('tasks');
  await m.page.clock.setFixedTime(new Date('2026-12-08T23:59:58'));
  await m.g(() => { window.__finish = null; window.__game.options.rewarded = { request: () => new Promise(resolve => { window.__finish = resolve; }), dispose() {} }; });
  const beforeMidnight = await m.g(() => window.__game.economy.coins);
  await m.tap('taskTriple:0');
  await m.page.waitForFunction(() => !!window.__finish);
  await m.page.clock.setFixedTime(new Date('2026-12-09T00:00:03'));
  await m.g(() => window.__finish('completed')); await m.page.waitForTimeout(100);
  assert.equal(await m.g(() => window.__game.economy.coins), beforeMidnight + 60, 'the watched video pays the task it was started for');
  const stored = JSON.parse(await m.g(() => localStorage.getItem('wood-blocks.meta.v1'))).tasks;
  assert.equal(stored.date, '2026-12-08'); assert.equal(stored.claimed[0], true, 'that task claimed, once');
  const today = await m.g(() => window.__game.tasksToday());
  assert.equal(today.date, '2026-12-09'); assert.ok(today.claimed.every(c => !c), 'the new day starts fresh');
  report.push('12-08 23:59:58 ×3 video finished after midnight paid its own task');
  await m.page.close();

  const covered = new Set(['2027-05-07', '2027-01-10', '2026-12-08'].flatMap(d => tasksFor(d).map(x => x.kind)));
  assert.deepEqual([...covered].sort(), Object.keys(TASK_POOL).sort(), 'all eleven task kinds covered');
  assert.deepEqual(errors, []);
  for (const line of report) console.log(`  ${line}`);
  console.log(`Tasks smoke passed: all ${covered.size} task kinds finished by real play and claimed (${Object.values(TASK_POOL).map(d => t(d.label, d.target)).join(' / ')}); no all-tasks prize; finished tasks on top; claims pay 50 once, ×3 after a watched video (free with No Ads).`);
} finally {
  await browser?.close();
  server.close();
}
