/**
 * Decorate-the-yard (docs/YARD.md), by real taps over the player's own wallet (1.2.0): settings → 装修小院（预览）,
 * a "+" opens the drawer with three styles, a card previews its style in the yard, the cream button buys it with the
 * player's coins (coins and piece saved together), an owned style switches for free, short of coins the button turns
 * grey with 「前往」 to the shop, filling the gate shows the "done" ribbon, taking it adds its boosters and parts the
 * garden's cloud, and everything is still there after a reload. YARD_SHOTS=<dir> also saves a picture of each state.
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
  // A player with 2000 coins whose gate is half done (path, mailbox and the fine pot), once, before the first load.
  await page.addInitScript(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.clear(); localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
    localStorage.setItem('wood-blocks.economy.v1', JSON.stringify({ version: 1, coins: 2000, inventory: { hint: 3, rotate: 3, refresh: 3, bomb: 0, bulldozer: 0 },
      yard: { owned: ['gate.path.1', 'gate.mailbox.1', 'gate.pot.1', 'gate.pot.2'], placed: { 'gate.path': 1, 'gate.mailbox': 1, 'gate.pot': 2 }, claimed: [] } })); });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('wood-blocks.economy.v1')));
  await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1&device=plain&stamina=free`);
  await page.waitForFunction(() => window.__game && !window.__game.booting);
  await page.evaluate(() => { const g = window.__game; g.goHome(); g.overlay = null; g.draw(); });

  // 1. The home page keeps its own scene while the yard is remade (YARD_HOME off, user 2026-12-01): no yard, no way in;
  // the yard page opens from the test builds' settings.
  await page.waitForTimeout(600); await page.evaluate(() => window.__game.draw());
  assert.ok(!(await has(page, 'yard')), 'no yard on the home page');
  assert.ok(!(await page.evaluate(() => window.__game.pageArt.has('yard_base'))), 'the home page does not load the yard art');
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
  await page.evaluate(() => { window.__ev = []; window.__game.options.analytics = { log: (name, params) => window.__ev.push([name, params]) }; });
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
  let s = await saved();
  assert.equal(s.coins, 1400, 'the coins are saved'); assert.equal(s.yard.placed['gate.bench'], 2, 'with the piece, in the same save');
  assert.equal(await page.evaluate(() => window.__game.economy.coins), 1400, 'the game wallet too');
  const ev = await page.evaluate(() => window.__ev);
  assert.deepEqual(ev.find(e => e[0] === 'select_content'), ['select_content', { content_type: 'yard', item_id: 'gate.bench.2' }], 'the style card looked at');
  assert.deepEqual(ev.find(e => e[0] === 'spend_virtual_currency'), ['spend_virtual_currency', { virtual_currency_name: 'coins', value: 600, item_name: 'gate.bench.2' }], 'the coins spent');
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
  await page.evaluate(() => { const g = window.__game; g.economy = { ...g.economy, coins: 5000 }; });
  for (const place of ['gate.lamp', 'gate.fence']) { await tap(page, `yard:place:${place}`); await tap(page, 'yard:style:1'); await tap(page, 'yard:buy'); }
  y = await yard(page);
  assert.equal(Object.keys(y.placed).length, 6);
  assert.equal(y.place, null, 'the drawer gives way to the celebration');
  assert.ok(await has(page, 'yard:claim'));
  await shot(page, 'y3-done');
  // The "done" ribbon pops, holds about 2 s and folds away; the reward card and its take button stay (user 2026-12-01).
  const ribbonDrawn = () => page.evaluate(() => { const g = window.__game, P = CanvasRenderingContext2D.prototype, fill = P.fillText; let seen = false;
    P.fillText = function (text, ...rest) { if (String(text).includes('完工啦')) seen = true; return fill.call(this, text, ...rest); };
    try { g.draw(); } finally { P.fillText = fill; } return seen; });
  assert.ok(await ribbonDrawn(), 'the ribbon shows when the area is filled');
  await page.waitForTimeout(2600);
  assert.ok(!(await ribbonDrawn()), 'the ribbon is gone after about 2 s');
  assert.ok(await has(page, 'yard:claim'), 'the take button stays');
  // Before / after: the gate's pieces go away and come back; nothing is bought or lost.
  await tap(page, 'yard:compare');
  assert.equal(await page.evaluate(() => window.__game.yardPage.before), true);
  await tap(page, 'yard:compare');
  assert.equal(await page.evaluate(() => window.__game.yardPage.before), false);
  await tap(page, 'yard:claim');
  y = await yard(page);
  assert.deepEqual(y.claimed, ['gate']); assert.equal(y.area, 'garden');
  s = await saved();
  assert.deepEqual(s.yard.claimed, ['gate']);
  assert.deepEqual([s.inventory.hint, s.inventory.rotate, s.inventory.refresh], [5, 5, 5], 'the gate reward: two of each, saved');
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

  // 5. Leaving, then a cold start: the yard and the coins are still the player's.
  await tap(page, 'close');
  assert.equal(await page.evaluate(() => window.__game.overlay), null);
  const before = await saved();
  await page.reload();
  await page.waitForFunction(() => window.__game && !window.__game.booting);
  assert.deepEqual(await saved(), before, 'nothing lost or doubled on reload');
  assert.deepEqual(await page.evaluate(() => window.__game.economy.yard), before.yard);
  assert.equal(await page.evaluate(() => window.__game.economy.coins), before.coins);
  assert.deepEqual(errors, []);
  console.log('yard smoke passed');
} finally {
  await browser?.close();
  server.close();
}
