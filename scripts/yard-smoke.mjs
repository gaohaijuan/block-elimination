/**
 * Decorate-the-yard (docs/YARD.md §8.3), by real taps over the player's own wallet: the home page's yard button (the
 * player's yard in it, a red dot when the coins buy something), a "+" brings the camera close and opens the drawer
 * with the item's styles, a card previews its style, the cream button buys it with the player's coins (coins, piece
 * and its first-time reward saved together), a second style costs 1.5 times, an owned style switches for free, short
 * of coins the button turns grey with 「前往」 to the shop, the wall set changes the whole plot, the last item brings
 * the "done" ribbon (about 2 s) and its reward, and everything is still there after a reload.
 * YARD_SHOTS=<dir> also saves a picture of each state.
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
const yard = page => page.evaluate(() => { const y = window.__game.yardPage; return { coins: y.coins, item: y.item, preview: y.preview, placed: { ...y.state.placed }, owned: [...y.state.owned], claimed: [...y.state.claimed] }; });
const settle = page => page.waitForFunction(() => !window.__game.yardPage.animating(Date.now()), null, { timeout: 5000 });
const shot = async (page, name) => { if (shots) { await settle(page); await page.waitForTimeout(120); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } };

try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  page.on('pageerror', error => errors.push(error.message));
  // A player with 1500 coins and the rest corner in, once, before the first load.
  await page.addInitScript(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.clear(); localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
    localStorage.setItem('wood-blocks.economy.v1', JSON.stringify({ version: 1, coins: 1500, inventory: { hint: 3, rotate: 3, refresh: 3, bomb: 0, bulldozer: 0 },
      yard: { owned: ['rest.a'], placed: { rest: 'a' }, claimed: ['rest'] } })); });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('wood-blocks.economy.v1')));
  await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1&device=plain&stamina=free`);
  await page.waitForFunction(() => window.__game && !window.__game.booting);
  await page.evaluate(() => { const g = window.__game; g.goHome(); g.overlay = null; g.draw(); });

  // 1. The home page: the yard button with the player's yard in it (its art loads after the home page) and a red dot,
  // as the coins buy the big tree (750).
  await page.waitForFunction(() => window.__game.pageArt.has('yard_plot_empty') && window.__game.pageArt.has('yard_piece_rest_a'), null, { timeout: 8000 });
  await page.evaluate(() => window.__game.draw());
  assert.ok(await has(page, 'yard'), 'the yard button on the home page');
  assert.ok(await page.evaluate(() => window.__game.homeYard.hasNews()), 'red dot: 1500 coins buy something');
  await shot(page, 'y0-home');
  await tap(page, 'yard');
  assert.equal(await page.evaluate(() => window.__game.overlay), 'yard');
  let y = await yard(page), s;
  assert.equal(y.coins, 1500); assert.deepEqual(y.placed, { rest: 'a' }); assert.equal(y.item, null);
  // "+" on the six items not in; the rest corner in is tapped to change it.
  for (const item of ['tree', 'tea', 'flower', 'water', 'wall', 'pavilion']) assert.ok(await has(page, `yard:item:${item}`), item);
  assert.ok(await has(page, 'yard:item:rest'));
  await shot(page, 'y1-overview');

  // 2. A "+" brings the camera close and opens the drawer; a card previews; buying takes the coins, puts the piece in
  // and pays its first-time reward, all in one save.
  await page.evaluate(() => { window.__ev = []; window.__game.options.analytics = { log: (name, params) => window.__ev.push([name, params]) }; });
  const whole = await page.evaluate(() => window.__game.yardPage.cam.k), stamina0 = await page.evaluate(() => window.__game.meta.stamina);
  await tap(page, 'yard:item:tea');
  y = await yard(page);
  assert.equal(y.item, 'tea'); assert.equal(y.preview, 'a', 'an item not in yet: its first style previewed at once');
  assert.ok(await has(page, 'yard:buy'), 'with its buy button');
  for (const style of ['a', 'b', 'c']) assert.ok(await has(page, `yard:style:${style}`));
  await settle(page);
  const close = await page.evaluate(() => window.__game.yardPage.cam.k);
  assert.ok(close > whole * 1.3, `the camera comes close to the tea corner (${whole.toFixed(3)} → ${close.toFixed(3)})`);
  await tap(page, 'yard:style:b');
  assert.equal((await yard(page)).preview, 'b');
  assert.ok(await has(page, 'yard:buy'));
  await shot(page, 'y2-drawer');
  // The meta (where the tea corner's stamina goes) cannot be written: nothing is bought, no coins go, the reward is
  // not marked as given and its card does not show (Codex QA 12-02: the stamina was lost for good).
  await page.evaluate(() => { const set = Storage.prototype.setItem; window.__setItem = set;
    Storage.prototype.setItem = function (key, value) { if (key === 'wood-blocks.meta.v1') throw new Error('quota'); return set.call(this, key, value); }; });
  await tap(page, 'yard:buy');
  y = await yard(page);
  assert.equal(y.coins, 1500); assert.equal(y.placed.tea, undefined); assert.deepEqual(y.claimed, ['rest'], 'the tea reward not marked as given');
  s = await saved();
  assert.equal(s.coins, 1500, 'no coins gone'); assert.equal(s.yard.placed.tea, undefined, 'nothing bought');
  assert.equal(await page.evaluate(() => window.__game.meta.stamina), stamina0, 'no stamina either');
  assert.ok(await page.evaluate(() => !window.__game.yardPage.reward), 'no reward card');
  await page.evaluate(() => { Storage.prototype.setItem = window.__setItem; });
  await tap(page, 'yard:buy');
  y = await yard(page);
  assert.equal(y.coins, 1500 - 800); assert.equal(y.placed.tea, 'b'); assert.ok(y.owned.includes('tea.b')); assert.ok(y.claimed.includes('tea'));
  s = await saved();
  assert.equal(s.coins, 700, 'the coins are saved'); assert.equal(s.yard.placed.tea, 'b', 'with the piece, in the same save');
  assert.equal(await page.evaluate(() => window.__game.meta.stamina), stamina0 + 5, 'the tea corner\'s reward: stamina +5 (rewards may go past full)');
  const ev = await page.evaluate(() => window.__ev);
  assert.deepEqual(ev.find(e => e[0] === 'select_content'), ['select_content', { content_type: 'yard', item_id: 'tea.b' }], 'the style card looked at');
  assert.deepEqual(ev.find(e => e[0] === 'spend_virtual_currency'), ['spend_virtual_currency', { virtual_currency_name: 'coins', value: 800, item_name: 'tea.b' }], 'the coins spent');
  assert.ok(await page.evaluate(() => !!window.__game.yardPage.reward), 'the reward card pops up');
  await shot(page, 'y2-reward');

  // 3. A second style costs 1.5 times: short of coins, a grey button and 「前往」 to the shop. Then with coins it is
  // bought, and the first one back for free.
  await tap(page, 'yard:style:a');
  assert.equal(await has(page, 'yard:buy'), false, 'no buy button when short (1200 > 700)');
  assert.ok(await has(page, 'yard:shop'));
  await shot(page, 'y3-short');
  // 「前往」 opens the shop on the coin packs, and closing it comes back to the yard as it was (Codex QA 12-02).
  await tap(page, 'yard:shop');
  assert.deepEqual(await page.evaluate(() => [window.__game.overlay, window.__game.shopTab]), ['shop', 'coins'], 'the shop on the coins');
  await tap(page, 'close');
  y = await yard(page);
  assert.equal(await page.evaluate(() => window.__game.overlay), 'yard', 'back to the yard');
  assert.equal(y.item, 'tea'); assert.equal(y.preview, 'a', 'its drawer and preview kept');
  await tap(page, 'yard:shop');
  await page.evaluate(() => window.__game.back());
  assert.equal(await page.evaluate(() => window.__game.overlay), 'yard', 'the back key too');
  await page.evaluate(() => { const g = window.__game; g.saveEconomy({ ...g.economy, coins: 3000 }); });
  await tap(page, 'yard:style:a'); await tap(page, 'yard:buy');
  y = await yard(page);
  assert.equal(y.coins, 1800, 'the second style: 1200'); assert.equal(y.placed.tea, 'a');
  await tap(page, 'yard:style:b');
  y = await yard(page);
  assert.equal(y.coins, 1800, 'switching to an owned style is free'); assert.equal(y.placed.tea, 'b');
  // Back closes the drawer, not the page; tapping the yard does too.
  await page.evaluate(() => window.__game.back());
  assert.equal(await page.evaluate(() => window.__game.overlay), 'yard');
  assert.equal((await yard(page)).item, null);
  await tap(page, 'yard:item:tea');
  await tap(page, 'yard:dismiss', [.03, .03]);
  assert.equal((await yard(page)).item, null);

  // 4. The wall set: the whole plot changes to its style.
  await page.evaluate(() => { const g = window.__game; g.saveEconomy({ ...g.economy, coins: 50000 }); });
  await tap(page, 'yard:item:wall'); await tap(page, 'yard:style:c'); await tap(page, 'yard:buy');
  assert.equal((await yard(page)).placed.wall, 'c');
  const plot = await page.evaluate(() => { const g = window.__game, P = CanvasRenderingContext2D.prototype, draw = P.drawImage, seen = [];
    P.drawImage = function (img, ...rest) { seen.push(img.src ?? ''); return draw.call(this, img, ...rest); };
    try { g.yardPage.pop = null; g.draw(); } finally { P.drawImage = draw; } return seen.filter(src => /yard_plot/.test(src)); });
  assert.ok(plot.some(src => /yard_plot_wall_c/.test(src)) && !plot.some(src => /yard_plot_empty/.test(src)), `the plot is the wall set's: ${plot.join(', ')}`);
  await tap(page, 'yard:dismiss', [.03, .03]);

  // 5. The last items: the "done" ribbon pops, holds about 2 s and folds away; its reward with the last item's.
  const inv0 = (await saved()).inventory;
  for (const item of ['tree', 'flower', 'water', 'pavilion']) { await tap(page, `yard:item:${item}`); await tap(page, 'yard:style:a'); await tap(page, 'yard:buy'); if (item !== 'pavilion') await tap(page, 'yard:dismiss', [.03, .03]); }
  y = await yard(page);
  assert.equal(Object.keys(y.placed).length, 7); assert.ok(y.claimed.includes('all')); assert.equal(y.item, null, 'the drawer gives way to the finished yard');
  s = await saved();
  // tree: refresh 2 + hint 1, flower: bomb 1 + refresh 1, water: bomb 2, pavilion: bulldozer 2, done: bulldozer 2 + bomb 2.
  assert.deepEqual([s.inventory.hint - inv0.hint, s.inventory.refresh - inv0.refresh, s.inventory.bomb - inv0.bomb, s.inventory.bulldozer - inv0.bulldozer], [1, 3, 5, 4], 'every reward paid once, saved');
  const ribbonDrawn = () => page.evaluate(() => { const g = window.__game, P = CanvasRenderingContext2D.prototype, fill = P.fillText; let seen = false;
    P.fillText = function (text, ...rest) { if (String(text).includes('完工啦')) seen = true; return fill.call(this, text, ...rest); };
    try { g.draw(); } finally { P.fillText = fill; } return seen; });
  await page.waitForTimeout(700);
  assert.ok(await ribbonDrawn(), 'the ribbon shows when the yard is done');
  await shot(page, 'y4-done');
  await page.waitForTimeout(2600);
  assert.ok(!(await ribbonDrawn()), 'the ribbon is gone after about 2 s');
  // Every item is in: no "+" left, each area opens its drawer.
  for (const item of ['rest', 'tree', 'tea', 'flower', 'water', 'wall', 'pavilion']) assert.ok(await has(page, `yard:item:${item}`), item);
  await shot(page, 'y5-finished');

  // 6. Leaving, then a cold start: the yard and the coins are still the player's.
  await tap(page, 'close');
  assert.equal(await page.evaluate(() => window.__game.overlay), null);
  const before = await saved();
  await page.reload();
  await page.waitForFunction(() => window.__game && !window.__game.booting);
  assert.deepEqual(await saved(), before, 'nothing lost or doubled on reload');
  assert.deepEqual(await page.evaluate(() => window.__game.economy.yard), before.yard);
  assert.equal(await page.evaluate(() => window.__game.economy.coins), before.coins);
  // 7. The first-steps hint on the home page (owner 12-02: "the little hand neither moves nor goes away"): a new player
  // past level 3 with coins for the cheapest item sees the note and a tapping hand; it fades after 6 s, shows again
  // on the next home visit, and not after the yard was opened. The clock is the page's, moved by hand.
  const hint = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  hint.on('pageerror', error => errors.push(error.message));
  await hint.addInitScript(() => { localStorage.clear(); localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
    localStorage.setItem('wood-blocks.economy.v1', JSON.stringify({ version: 1, coins: 800, inventory: { hint: 3, rotate: 3, refresh: 3, bomb: 0, bulldozer: 0 } })); });
  await hint.goto(`http://127.0.0.1:${server.address().port}/?debug=1&device=plain&stamina=free`);
  await hint.waitForFunction(() => window.__game && !window.__game.booting);
  await hint.waitForFunction(() => !window.__game.pageArt.pending, null, { timeout: 8000 }).catch(() => undefined); await hint.waitForTimeout(500);
  const frameAt = ms => hint.evaluate(ms => { const g = window.__game; Date.now = () => window.__hintT0 + ms; g.draw(); return g.options.canvas.toDataURL(); }, ms);
  await hint.evaluate(() => { const g = window.__game; window.__realNow = Date.now; window.__hintT0 = Date.now();
    g.campaignProgress = { ...g.campaignProgress, completed: ['level-01', 'level-02', 'level-03'] }; g.goHome(); g.overlay = null; Date.now = () => window.__hintT0; g.draw(); });
  assert.ok(await hint.evaluate(() => window.__game.yardHintFrom > 0), 'the hint starts on the home page');
  const a = await frameAt(300), b = await frameAt(800), late = await frameAt(6500);
  assert.notEqual(a, b, 'the hand moves (two frames half a second apart differ)');
  // The fingertip on the yard icon (owner 12-02: "the finger points off"): at the tap's deepest point (age 330 ms) it
  // is inside the icon (50 px, radius 25); at rest just off its rim, still on the round button (74 px); the hand never
  // covers the 「黏土小院」 chip.
  for (const [ms, max] of [[330, 22], [900, 33]]) {
    await frameAt(ms);
    const geo = await hint.evaluate(() => window.__game.yardHintGeo);
    const d = Math.hypot(geo.tip.x - geo.centre.x, geo.tip.y - geo.centre.y);
    assert.ok(d <= max, `fingertip ${d.toFixed(1)} px from the icon's middle at ${ms} ms (at most ${max})`);
    assert.ok(geo.tip.x < geo.centre.x && geo.tip.y > geo.centre.y, 'the finger comes from the lower left');
    const { chip } = geo;
    assert.ok(geo.corners.every(p => !(p.x > chip.x && p.x < chip.x + chip.w && p.y > chip.y && p.y < chip.y + chip.h)), 'the hand off the name chip');
  }
  await hint.evaluate(() => { window.__game.yardOpened = true; });
  const none = await frameAt(6500);
  assert.equal(late, none, 'after 6 s the hint is gone (the page is the same as with no hint)');
  await hint.evaluate(() => { const g = window.__game; g.yardOpened = false; g.goHome(); g.overlay = null; });
  await frameAt(7000); assert.notEqual(await frameAt(7500), none, 'the next home visit shows it again (fades in over 0.25 s)');
  await hint.evaluate(() => { const g = window.__game; g.openYard(); g.overlay = null; g.goHome(); g.overlay = null; });
  await frameAt(8000); assert.equal(await frameAt(8500), none, 'not after the yard was opened');
  await hint.evaluate(() => { Date.now = window.__realNow; });
  await hint.close();

  assert.deepEqual(errors, []);
  console.log('yard smoke passed: home button with the yard and a red dot, camera close on an area, preview, buy (coins, piece and first-time reward in one save), a second style at 1.5 times, short of coins → 前往, owned styles free, the wall set changes the plot, the last item brings the "done" ribbon (gone after about 2 s) and its reward, kept after a reload; the home hint taps and fades after 6 s, not again once the yard was opened');
} finally {
  await browser?.close();
  server.close();
}
