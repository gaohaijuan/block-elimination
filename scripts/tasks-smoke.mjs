/**
 * Daily tasks through the real entries (user 2026-11-26: more tasks, done ones on top, no prize for finishing all,
 * names centred). Two fixed dates so the day's five tasks are known: 2026-12-03 (place, score, double, booster,
 * stars3) and 2026-12-08 (check-in first). Real drags count placements and points; a finished task moves to the top,
 * claiming pays 50 once and it stays above the unfinished ones; the check-in task counts the Daily Bonus claim.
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

await buildAll();
await mkdir('.local/qa', { recursive: true });
const server = serve(0); await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}/?debug=1&test=off&device=plain`;
const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(localChrome) ? localChrome : undefined);
const errors = [];
let browser;

async function open(date) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
  await page.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
  await page.goto(url);
  await page.waitForFunction(() => window.__game && !window.__game.booting && window.__game.hits.some(h => h.id === 'tasks'));
  await page.waitForTimeout(300);
  const hits = () => page.evaluate(() => window.__game.hits.map(h => ({ id: h.id, y: h.rect.y })));
  const tap = async id => {
    const point = await page.evaluate(id => {
      const g = window.__game, hit = [...g.hits].reverse().find(h => h.id === id), canvas = document.querySelector('canvas').getBoundingClientRect();
      return hit && { x: canvas.left + g.offsetX + (hit.rect.x + hit.rect.w / 2) * g.scale, y: canvas.top + g.offsetY + (hit.rect.y + hit.rect.h / 2) * g.scale };
    }, id);
    assert.ok(point, `no button "${id}" (have: ${(await hits()).map(h => h.id).join(', ')})`);
    await page.mouse.click(point.x, point.y);
    await page.waitForTimeout(100);
  };
  const texts = () => page.evaluate(() => {
    const g = window.__game, values = [], original = g.ctx.fillText;
    g.ctx.fillText = function (value, ...args) { values.push(String(value)); return original.call(this, value, ...args); };
    try { g.draw(); } finally { g.ctx.fillText = original; }
    return values;
  });
  const day = () => page.evaluate(() => window.__game.meta.tasks);
  /** Task buttons top to bottom (a claimed task has a stamp, no button). */
  const order = async () => (await hits()).filter(h => h.id.startsWith('task:')).sort((a, b) => a.y - b.y).map(h => Number(h.id.slice(5)));
  if (await page.evaluate(() => window.__game.overlay) === 'checkin') await tap('close');
  return { page, tap, texts, day, order, hits };
}

try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

  // 2026-12-03: place 40, score 3000, double clear 2, item 1, three stars 1.
  const a = await open('2026-12-03');
  await a.tap('tasks');
  assert.equal(await a.page.evaluate(() => window.__game.overlay), 'tasks');
  assert.deepEqual((await a.day()).kinds, ['place', 'score', 'double', 'booster', 'stars3']);
  assert.deepEqual(await a.order(), [0, 1, 2, 3, 4], 'five tasks, each with its button');
  let shown = await a.texts();
  assert.ok(shown.includes('今日已完成 0/5') && shown.includes('放置 40 个方块') && shown.includes('两行消除 2 次'), shown.join(' | '));
  assert.ok(!shown.some(t => /宝箱|完成全部/.test(t)), 'no prize for finishing all tasks');
  await a.page.screenshot({ path: '.local/qa/tasks-fresh.png' });

  // Real drags in Endless count each placement and the points it scored.
  await a.tap('close'); await a.tap('endless');
  for (let i = 0; i < 3; i++) {
    const move = findHint(await a.page.evaluate(() => window.__game.state));
    const points = await a.page.evaluate(h => {
      const g = window.__game, p = g.state.pieces[h.index];
      const width = Math.max(...p.cells.map(c => c.x + 1)), height = Math.max(...p.cells.map(c => c.y + 1));
      const slot = g.slots[h.index], rect = document.querySelector('canvas').getBoundingClientRect();
      const at = (x, y) => ({ x: rect.left + g.offsetX + x * g.scale, y: rect.top + g.offsetY + y * g.scale });
      return { start: at(slot.x + slot.w / 2, slot.y + slot.h / 2), end: at(g.board.x + (h.x + width / 2) * g.cell, g.board.y + (h.y + height / 2) * g.cell) };
    }, move);
    await a.page.mouse.move(points.start.x, points.start.y); await a.page.mouse.down();
    await a.page.mouse.move(points.end.x, points.end.y, { steps: 8 }); await a.page.mouse.up();
    await a.page.waitForTimeout(500);
  }
  const played = await a.day(), score = await a.page.evaluate(() => window.__game.state.score);
  assert.equal(played.progress[0], 3, 'three placements');
  assert.ok(score > 0 && played.progress[1] === score, `points counted (${played.progress[1]} of ${score})`);

  // Finish "double clear" (third on the list): it moves to the top; claiming pays 50 once and keeps it above the rest.
  await a.page.evaluate(() => { const g = window.__game; g.noteTask('double', 2); g.goHome(); g.overlay = null; g.draw(); });
  assert.ok(await a.page.evaluate(() => window.__game.hits.some(h => h.id === 'tasks')), 'home');
  await a.tap('tasks');
  assert.deepEqual(await a.order(), [2, 0, 1, 3, 4], 'the finished task is on top');
  const coins = await a.page.evaluate(() => window.__game.economy.coins);
  await a.tap('task:2');
  assert.equal(await a.page.evaluate(() => window.__game.economy.coins), coins + 50);
  assert.deepEqual(await a.order(), [0, 1, 3, 4], 'claimed: stamped, no button');
  await a.page.evaluate(() => window.__game.noteTask('place', 40));
  await a.page.evaluate(() => window.__game.draw());
  const rows = await a.page.evaluate(() => window.__game.hits.filter(h => h.id.startsWith('task:')).map(h => [h.id, h.rect.y]));
  const y = Object.fromEntries(rows);
  assert.ok(y['task:0'] < y['task:1'], 'a task waiting to be claimed sits above the unfinished ones');
  shown = await a.texts();
  assert.ok(shown.includes('今日已完成 1/5'));
  await a.page.screenshot({ path: '.local/qa/tasks-done-on-top.png' });
  await a.tap('task:0');
  assert.equal(await a.page.evaluate(() => window.__game.economy.coins), coins + 100);
  await a.page.close();

  // 2026-12-08: the check-in task counts the Daily Bonus claim and its Go button opens the check-in.
  const b = await open('2026-12-08');
  await b.tap('tasks');
  assert.equal((await b.day()).kinds[0], 'checkin');
  await b.tap('task:0');
  assert.equal(await b.page.evaluate(() => window.__game.overlay), 'checkin', 'Go opens the Daily Bonus');
  await b.tap('claim');
  await b.tap('close');
  await b.tap('tasks');
  assert.equal((await b.day()).progress[0], 1, 'the check-in counted');
  assert.deepEqual((await b.order())[0], 0, 'and its task is on top, ready to claim');
  await b.page.close();

  assert.deepEqual(errors, []);
  console.log('Tasks smoke passed: five tasks a day, no all-tasks prize, real drags count placements and points, finished tasks on top (claimable, then claimed), claims pay 50 once, check-in task counts the Daily Bonus.');
} finally {
  await browser?.close();
  server.close();
}
