/**
 * Decorate-the-yard preview (docs/YARD.md; 1.1.3 shell over pretend data), by real taps: settings → 装修小院（预览）,
 * a "+" opens the drawer with three styles, a card previews its style in the yard, the cream button buys it with the
 * pretend coins, an owned style switches for free, short of coins the button turns grey with 「前往」 to the shop,
 * filling the gate shows the "done" ribbon and its reward, taking it parts the garden's cloud and the camera moves in.
 * The real wallet and save never change. YARD_SHOTS=<dir> also saves a picture of each state.
 *   node scripts/yard-smoke.mjs
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { once } from 'node:events';
import path from 'node:path';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';

await buildAll();
const server = serve(0); await once(server, 'listening');
const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(localChrome) ? localChrome : undefined);
const shots = process.env.YARD_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const errors = [];
let browser;

/** Taps a target, by default in its middle; `at` = [fx, fy] picks another point of it (fractions). */
const tap = async (page, id, at = [.5, .5]) => {
  const point = await page.evaluate(([id, [fx, fy]]) => {
    const g = window.__game, hit = [...g.hits].reverse().find(h => h.id === id), canvas = document.querySelector('canvas').getBoundingClientRect();
    return hit ? { x: canvas.left + g.offsetX + (hit.rect.x + hit.rect.w * fx) * g.scale, y: canvas.top + g.offsetY + (hit.rect.y + hit.rect.h * fy) * g.scale } : null;
  }, [id, at]);
  assert.ok(point, `no "${id}" (have: ${(await page.evaluate(() => window.__game.hits.map(h => h.id))).join(', ')})`);
  await page.mouse.click(point.x, point.y); await page.waitForTimeout(180);
};
const has = (page, id) => page.evaluate(id => window.__game.hits.some(h => h.id === id), id);
const yard = page => page.evaluate(() => { const y = window.__game.yardPage; return { coins: y.coins, area: y.area, place: y.place, preview: y.preview, placed: { ...y.state.placed }, owned: [...y.state.owned], claimed: [...y.state.claimed] }; });
const settle = page => page.waitForFunction(() => !window.__game.yardPage.animating(Date.now()), null, { timeout: 5000 });
const shot = async (page, name) => { if (shots) { await settle(page); await page.waitForTimeout(120); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };

try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { localStorage.clear(); localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'); });
  await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1&device=plain&stamina=free`);
  await page.waitForFunction(() => window.__game && !window.__game.booting);
  await page.evaluate(() => { const g = window.__game; g.goHome(); g.overlay = null; g.draw(); });
  const wallet = await page.evaluate(() => ({ coins: window.__game.economy.coins, save: localStorage.getItem('wood-blocks.economy.v1') }));

  // 1. Not on the home page; the test build's settings open it. Its art loads only now.
  assert.equal(await page.evaluate(() => window.__game.pageArt.has('yard_base')), false, 'yard art is not loaded at start-up');
  await tap(page, 'homeSettings');
  await tap(page, 'yard');
  assert.equal(await page.evaluate(() => window.__game.overlay), 'yard');
  await page.waitForFunction(() => window.__game.pageArt.has('yard_base') && window.__game.pageArt.has('yard_item_gate_pot_2'), null, { timeout: 8000 });
  let y = await yard(page);
  assert.equal(y.area, 'gate');
  assert.equal(y.coins, 2000);
  assert.deepEqual(y.placed, { 'gate.path': 1, 'gate.mailbox': 1, 'gate.pot': 2 });
  // "+" on the three empty places of the gate; the clouds keep the inner areas.
  for (const place of ['gate.lamp', 'gate.bench', 'gate.fence']) assert.ok(await has(page, `yard:place:${place}`), place);
  assert.ok(await has(page, 'yard:locked'));
  await shot(page, 'y1-overview');

  // 2. A "+" opens the drawer; a card previews; buying takes the pretend coins and places the piece.
  await tap(page, 'yard:place:gate.bench');
  y = await yard(page);
  assert.equal(y.place, 'gate.bench'); assert.equal(y.preview, null);
  for (const n of [1, 2, 3]) assert.ok(await has(page, `yard:style:${n}`));
  await tap(page, 'yard:style:2');
  assert.equal((await yard(page)).preview, 2);
  assert.ok(await has(page, 'yard:buy'));
  await shot(page, 'y2-drawer');
  await tap(page, 'yard:buy');
  y = await yard(page);
  assert.equal(y.coins, 2000 - 600);
  assert.equal(y.placed['gate.bench'], 2);
  assert.ok(y.owned.includes('gate.bench.2'));
  // Another style of the same place: bought too, then the first one back for free.
  await tap(page, 'yard:style:1');
  await tap(page, 'yard:buy');
  y = await yard(page);
  assert.equal(y.coins, 1400 - 300); assert.equal(y.placed['gate.bench'], 1);
  await tap(page, 'yard:style:2');
  y = await yard(page);
  assert.equal(y.coins, 1100, 'switching to an owned style is free'); assert.equal(y.placed['gate.bench'], 2);
  // Tapping the yard closes the drawer.
  await tap(page, 'yard:dismiss', [.03, .03]);
  assert.equal((await yard(page)).place, null);

  // 3. Short of coins: grey button and 「前往」 to the shop (the rare lamp costs 1000, the rare fence 1600).
  await tap(page, 'yard:place:gate.fence');
  await tap(page, 'yard:style:3');
  assert.equal(await has(page, 'yard:buy'), false, 'no buy button when short');
  assert.ok(await has(page, 'yard:shop'));
  await shot(page, 'y2-short');
  // Back closes the drawer, not the page.
  await page.evaluate(() => window.__game.back());
  assert.equal(await page.evaluate(() => window.__game.overlay), 'yard');
  assert.equal((await yard(page)).place, null);

  // 4. Fill the gate: the ribbon and the reward; taking it opens the garden and the camera moves in.
  await page.evaluate(() => { window.__game.yardPage.coins = 5000; });
  for (const place of ['gate.lamp', 'gate.fence']) { await tap(page, `yard:place:${place}`); await tap(page, 'yard:style:1'); await tap(page, 'yard:buy'); }
  y = await yard(page);
  assert.equal(Object.keys(y.placed).length, 6);
  assert.equal(y.place, null, 'the drawer gives way to the celebration');
  assert.ok(await has(page, 'yard:claim'));
  await shot(page, 'y3-done');
  await tap(page, 'yard:claim');
  y = await yard(page);
  assert.deepEqual(y.claimed, ['gate']); assert.equal(y.area, 'garden');
  await settle(page);
  const zoom = await page.evaluate(() => window.__game.yardPage.cam.k);
  assert.ok(zoom > 1.5, `the camera comes close to the garden (${zoom})`);
  for (const place of ['garden.trellis', 'garden.can', 'garden.bed', 'garden.arch', 'garden.scarecrow', 'garden.tree']) assert.ok(await has(page, `yard:place:${place}`), place);
  await shot(page, 'garden');
  await tap(page, 'yard:place:garden.tree'); await tap(page, 'yard:style:3');
  await shot(page, 'garden-drawer');
  await tap(page, 'yard:dismiss', [.03, .03]);
  // The arrows go back to the whole yard.
  await tap(page, 'yard:prev');
  assert.equal((await yard(page)).area, 'gate');
  await shot(page, 'gate-after');

  // 5. Leaving: back to the home page; the real wallet and save never changed.
  await tap(page, 'close');
  assert.equal(await page.evaluate(() => window.__game.overlay), null);
  assert.deepEqual(await page.evaluate(() => ({ coins: window.__game.economy.coins, save: localStorage.getItem('wood-blocks.economy.v1') })), wallet);
  assert.deepEqual(errors, []);
  console.log('yard smoke passed');
} finally {
  await browser?.close();
  server.close();
}
