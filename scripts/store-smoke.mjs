/**
 * Real-money shop through the real entries (Play 405 field report, 2026-11-26: 0.4.5 drew no button for the eight
 * products). Home → Shop → "金币礼包" tab, with a scripted billing gateway in place of Google Play: prices loading
 * ('…', no buy button), a failed load ('暂不可用', retried on the next visit), Play's localized prices, a purchase of a
 * coin pack, the super pack and No Ads by tapping their buttons, a pending payment, and Restore from the shop and
 * from settings.
 *   node scripts/store-smoke.mjs
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';

await buildAll();
await mkdir('.local/qa', { recursive: true });
const server = serve(0); await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}/?debug=1&test=off&device=plain`;
const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(localChrome) ? localChrome : undefined);
const PRODUCTS = ['super_pack', 'no_ads', 'coins_600', 'coins_3400', 'coins_7500', 'coins_15500', 'coins_41500', 'coins_89000'];
const errors = [];
let browser;
try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${new URL(response.url()).pathname}`); });
  // A returning player (the first launch goes straight into the tutorial).
  await page.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
  await page.goto(url);
  await page.waitForFunction(() => window.__game && !window.__game.booting && window.__game.hits.some(h => h.id === 'shop'));
  // A Play stand-in the page controls: prices resolve or fail on command; buy answers from a script.
  await page.evaluate(() => {
    const log = [], pending = [], open = [];
    let next = 0, buyAnswer = 'purchased';
    window.__billing = { log, pending, open, setBuy(answer) { buyAnswer = answer; } };
    window.__game.options.billing = {
      prices() { log.push('prices'); return new Promise((resolve, reject) => pending.push({ resolve, reject })); },
      async buy(id) {
        log.push(`buy ${id}`);
        if (buyAnswer !== 'purchased') return { status: buyAnswer };
        const purchase = { productId: id, token: `t${next++}`, state: 'purchased', acknowledged: false };
        open.push(purchase);
        return { status: 'purchased', purchase };
      },
      async owned() { log.push('owned'); return open.map(p => ({ ...p })); },
      async finish(p) { log.push(`finish ${p.productId}`); const i = open.findIndex(o => o.token === p.token); if (i >= 0) open.splice(i, 1); },
    };
  });
  const hits = () => page.evaluate(() => window.__game.hits.map(h => h.id));
  const tap = async id => {
    const point = await page.evaluate(id => {
      const g = window.__game, hit = [...g.hits].reverse().find(h => h.id === id), canvas = document.querySelector('canvas').getBoundingClientRect();
      if (!hit) return null;
      return { x: canvas.left + g.offsetX + (hit.rect.x + hit.rect.w / 2) * g.scale, y: canvas.top + g.offsetY + (hit.rect.y + hit.rect.h / 2) * g.scale };
    }, id);
    assert.ok(point, `no button "${id}" on screen (have: ${(await hits()).join(', ')})`);
    await page.mouse.click(point.x, point.y);
    await page.waitForTimeout(80);
  };
  const billing = () => page.evaluate(() => [...window.__billing.log]);
  const settle = async (how, prices) => {
    await page.evaluate(({ how, prices }) => { const p = window.__billing.pending.shift(); if (how === 'resolve') p.resolve(prices); else p.reject(new Error('offline')); }, { how, prices });
    await page.waitForTimeout(80);
  };
  // Scrolls the shop list by dragging it, like a finger, until `id` is fully inside the list.
  const scrollTo = async id => {
    for (let i = 0; i < 12 && !(await hits()).includes(id); i++) {
      await page.mouse.move(195, 700); await page.mouse.down();
      await page.mouse.move(195, 420, { steps: 6 }); await page.mouse.up();
      await page.waitForTimeout(60);
    }
    assert.ok((await hits()).includes(id), `scrolled to ${id}`);
  };
  const iapHits = async () => (await hits()).filter(id => id.startsWith('iap:'));
  const shot = name => page.screenshot({ path: `.local/qa/store-${name}.png` });

  // The daily check-in opens by itself on the first visit of the day; close it first.
  await page.waitForTimeout(400);
  if (await page.evaluate(() => window.__game.overlay) === 'checkin') await tap('close');
  assert.equal(await page.evaluate(() => window.__game.overlay), null);

  // 1. Home → Shop: prices are requested once; the Coins tab shows every product but no buy button while loading.
  await tap('shop');
  assert.equal(await page.evaluate(() => window.__game.overlay), 'shop');
  assert.deepEqual((await billing()).filter(x => x === 'prices'), ['prices']);
  await tap('tab:coins');
  assert.equal(await page.evaluate(() => window.__game.shopTab), 'coins');
  assert.deepEqual(await iapHits(), [], 'loading: no product can be bought yet');
  await shot('loading');

  // 2. A failed load: still no buy button ('暂不可用'); leaving and coming back asks Play again.
  await settle('reject');
  assert.equal(await page.evaluate(() => window.__game.storeStatus), 'failed');
  assert.deepEqual(await iapHits(), []);
  await shot('failed');
  await tap('close');
  await tap('shop');
  assert.deepEqual((await billing()).filter(x => x === 'prices'), ['prices', 'prices'], 'retried on the next visit');

  // 3. Play's localized prices: all eight products get a live button labelled with Play's price string.
  const localized = Object.fromEntries(PRODUCTS.map((id, i) => [id, { price: `HK$${(8 + i * 10).toFixed(2)}`, amount: 8 + i * 10 }]));
  await settle('resolve', localized);
  await tap('tab:coins');
  const seen = new Set(await iapHits());
  for (const id of PRODUCTS) {
    if (!seen.has(`iap:${id}`)) { await scrollTo(`iap:${id}`); for (const h of await iapHits()) seen.add(h); }
  }
  assert.deepEqual([...seen].sort(), PRODUCTS.map(id => `iap:${id}`).sort(), 'eight product buttons');
  assert.deepEqual(await page.evaluate(() => Object.keys(window.__game.storePrices).sort()), [...PRODUCTS].sort());
  await page.evaluate(() => { window.__game.shopScroll = 0; window.__game.invalidate(); });
  await page.waitForTimeout(60);
  await shot('prices');

  // 4. Buying by tapping: a coin pack, the super pack and No Ads are granted, then finished.
  const coins = () => page.evaluate(() => window.__game.economy.coins);
  const before = await coins();
  await scrollTo('iap:coins_3400');
  await tap('iap:coins_3400');
  await page.waitForFunction(() => window.__billing.log.includes('finish coins_3400'));
  assert.equal(await coins(), before + 3400);
  await page.evaluate(() => { window.__game.shopScroll = 0; window.__game.invalidate(); });
  await page.waitForTimeout(60);
  await tap('iap:super_pack');
  await page.waitForFunction(() => window.__billing.log.includes('finish super_pack'));
  assert.equal(await page.evaluate(() => window.__game.economy.purchases.superPack), true);
  assert.ok(!(await iapHits()).includes('iap:super_pack'), 'the one-off super pack leaves the shop');
  await tap('iap:no_ads');
  await page.waitForFunction(() => window.__billing.log.includes('finish no_ads'));
  assert.equal(await page.evaluate(() => window.__game.economy.purchases.noAds), true);
  assert.ok(!(await iapHits()).includes('iap:no_ads'), 'No Ads leaves the shop once owned');

  // 5. A pending payment grants nothing yet.
  await page.evaluate(() => window.__billing.setBuy('pending'));
  const pendingBefore = await coins();
  await scrollTo('iap:coins_600');
  await tap('iap:coins_600');
  await page.waitForTimeout(120);
  assert.equal(await coins(), pendingBefore);
  assert.match(await page.evaluate(() => window.__game.toast.text), /付款处理中|Payment pending/);

  // 6. Restore from the shop asks Play for owned purchases and grants one paid but never finished.
  await page.evaluate(() => window.__billing.open.push({ productId: 'coins_600', token: 'unfinished', state: 'purchased', acknowledged: false }));
  const restoreBefore = await coins();
  await scrollTo('restore');
  await tap('restore');
  await page.waitForFunction(() => window.__billing.log.includes('finish coins_600'));
  assert.equal(await coins(), restoreBefore + 600);

  // 7. Settings also offers Restore purchases when the store is real.
  await tap('close');
  await tap('homeSettings');
  assert.ok((await hits()).includes('restore'), 'settings row');
  const owned = (await billing()).filter(x => x === 'owned').length;
  await tap('restore');
  await page.waitForTimeout(80);
  assert.ok((await billing()).filter(x => x === 'owned').length > owned, 'settings Restore asks Play again');
  // The privacy policy row appears once store-release.json has the address, and opens it outside the game.
  assert.ok(!(await hits()).includes('policy'), 'no policy row without an address');
  await tap('close');
  await page.evaluate(() => { window.__opened = []; Object.assign(window.__game.options, { privacyPolicyUrl: 'https://www.example.com/privacy', openUrl: url => window.__opened.push(url) }); });
  await tap('homeSettings');
  await tap('policy');
  assert.deepEqual(await page.evaluate(() => window.__opened), ['https://www.example.com/privacy'], 'the policy row opens its page');
  assert.equal(await page.evaluate(() => window.__game.overlay), 'homeSettings', 'the game stays on the settings page');
  await shot('settings');

  // 8. Play bridge (Play 503 on a Redmi: every product "暂不可用"): the real gateway over a plugin that, like
  // @capgo/native-purchases, keeps one shared connection that each call reopens and closes. Coming back to the app
  // asks prices and owned purchases at once; both must answer, and the shop shows all eight products.
  const fresh = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  fresh.on('pageerror', error => errors.push(error.message));
  await fresh.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
  await fresh.goto(url);
  await fresh.waitForFunction(() => window.__game && !window.__game.booting && window.__createPlayBilling);
  await fresh.evaluate(() => {
    let open = 0, made = 0;
    const log = [], call = (name, answer) => new Promise((resolve, reject) => {
      const mine = ++made; open = mine; log.push(`${name} open`);
      setTimeout(() => { const alive = open === mine; open = 0; log.push(`${name} ${alive ? 'ok' : 'disconnected'}`); alive ? resolve(answer()) : reject(new Error(name === 'getProducts' ? 'Product not found' : 'Service connection is disconnected')); }, 20);
    });
    const ids = ['super_pack', 'no_ads', 'coins_600', 'coins_3400', 'coins_7500', 'coins_15500', 'coins_41500', 'coins_89000'];
    const plugin = {
      getProducts: () => call('getProducts', () => ({ products: ids.map((identifier, i) => ({ identifier, price: i + 1, priceString: `HK$${i + 1}.00` })) })),
      getPurchases: () => call('getPurchases', () => ({ purchases: [{ productIdentifier: 'coins_600', purchaseToken: 'paid-before', purchaseState: '1', isAcknowledged: false }] })),
      purchaseProduct: () => call('purchaseProduct', () => ({})),
      consumePurchase: () => call('consumePurchase', () => undefined),
      acknowledgePurchase: () => call('acknowledgePurchase', () => undefined),
    };
    window.__plugin = { log, plugin };
    const g = window.__game;
    g.options.billing = window.__createPlayBilling(plugin);
    g.storeStatus = 'idle';
  });
  const coinsBefore = await fresh.evaluate(() => window.__game.economy.coins);
  // Back from the background: one refresh asks prices and restores together, as on a cold start.
  await fresh.evaluate(() => {
    const hidden = value => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => value }); document.dispatchEvent(new Event('visibilitychange')); };
    hidden(true); hidden(false);
  });
  await fresh.waitForFunction(() => window.__game.storeStatus !== 'loading' && !window.__game.reconciling && window.__plugin.log.length >= 4, null, { timeout: 5000 });
  await fresh.waitForTimeout(200);
  const bridge = await fresh.evaluate(() => ({ status: window.__game.storeStatus, prices: Object.keys(window.__game.storePrices).length, coins: window.__game.economy.coins, log: [...window.__plugin.log] }));
  assert.equal(bridge.status, 'ready', `prices answered (${bridge.log.join(' | ')})`);
  assert.equal(bridge.prices, 8);
  assert.equal(bridge.coins, coinsBefore + 600, 'the unfinished order was granted');
  assert.ok(!bridge.log.some(entry => entry.endsWith('disconnected')), bridge.log.join(' | '));
  assert.ok(bridge.log.every((entry, i) => i % 2 ? entry.endsWith(' ok') : entry.endsWith(' open')), `one call at a time: ${bridge.log.join(' | ')}`);
  await fresh.close();

  assert.deepEqual(errors, []);
  console.log('Store smoke passed: shop → Coins tab, loading / failed / localized prices, 8 product buttons, coin pack, super pack, No Ads, pending, restore (shop and settings), Play bridge one call at a time on resume.');
} finally {
  await browser?.close();
  server.close();
}
