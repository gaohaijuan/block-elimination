/**
 * Real-money shop through the real entries (Play 405 field report, 2026-11-26: 0.4.5 drew no button for the eight
 * products). Home → Shop → "金币礼包" tab, with a scripted billing gateway in place of Google Play: prices loading
 * ('…', no buy button), a failed load ('暂不可用', retried on the next visit), Play's localized prices, a purchase of a
 * coin pack, the super pack and No Ads by tapping their buttons, a pending payment, Restore from the shop and from
 * settings, orders Play answers wrongly or not at all (paid then "cancelled", answer lost) found again by itself, and
 * promo codes redeemed in the Play Store (how Play reviewers get each of the six products without paying).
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
const PRODUCTS = ['super_pack', 'no_ads', 'coins_600', 'coins_3400', 'coins_7500', 'coins_15500'];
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
      async finish(p) {
        if (p.productId === 'no_ads' && p.acknowledged) return; // As the real gateway: nothing left to acknowledge.
        log.push(`finish ${p.productId}`);
        if (window.__billing.finishFails > 0) { window.__billing.finishFails--; throw new Error('consume failed'); }
        // As Play: a consumed order leaves the owned list; an acknowledged one-time product (No Ads) stays owned.
        const i = open.findIndex(o => o.token === p.token); if (i >= 0) { if (p.productId === 'no_ads') open[i].acknowledged = true; else open.splice(i, 1); }
      },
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

  // 3. Play's localized prices: all six products get a live button labelled with Play's price string.
  const localized = Object.fromEntries(PRODUCTS.map((id, i) => [id, { price: `HK$${(8 + i * 10).toFixed(2)}`, amount: 8 + i * 10 }]));
  await settle('resolve', localized);
  await tap('tab:coins');
  const seen = new Set(await iapHits());
  for (const id of PRODUCTS) {
    if (!seen.has(`iap:${id}`)) { await scrollTo(`iap:${id}`); for (const h of await iapHits()) seen.add(h); }
  }
  assert.deepEqual([...seen].sort(), PRODUCTS.map(id => `iap:${id}`).sort(), 'six product buttons');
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

  // 6b. Storage refuses the wallet (full or blocked): a purchase, and a restore, are neither granted nor finished — Play
  // keeps the order open — and once storage works again the restore grants it once, saved, then finishes it.
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('wood-blocks.economy.v1')));
  await page.evaluate(() => {
    const real = Storage.prototype.setItem;
    window.__storage = { real, broken: true };
    Storage.prototype.setItem = function (key, value) { if (window.__storage.broken && key === 'wood-blocks.economy.v1') throw new DOMException('full', 'QuotaExceededError'); return real.call(this, key, value); };
  });
  const brokenBefore = await coins(), diskBefore = await saved(), finishes = () => billing().then(log => log.filter(x => x.startsWith('finish ')).length);
  const finishedBefore = await finishes();
  await page.evaluate(() => window.__billing.setBuy('purchased'));
  await scrollTo('iap:coins_600');
  await tap('iap:coins_600');
  await page.waitForFunction(() => !window.__game.buying);
  assert.equal(await coins(), brokenBefore, 'nothing granted that could not be saved');
  assert.equal(await finishes(), finishedBefore, 'the order is not consumed');
  assert.match(await page.evaluate(() => window.__game.toast.text), /暂时无法保存|Couldn't save/);
  assert.deepEqual(await saved(), diskBefore, 'disk unchanged');
  await scrollTo('restore');
  await tap('restore');
  await page.waitForTimeout(150);
  assert.equal(await coins(), brokenBefore, 'restore while storage is broken grants nothing');
  assert.equal(await finishes(), finishedBefore, 'and finishes nothing');
  assert.equal(await page.evaluate(() => window.__billing.open.filter(p => p.productId !== 'no_ads').length), 1, 'the order still open in Play');
  const token = await page.evaluate(() => window.__billing.open.find(p => p.productId !== 'no_ads').token);
  await page.evaluate(() => { window.__storage.broken = false; });
  await tap('restore');
  await page.waitForFunction(n => window.__billing.log.filter(x => x.startsWith('finish ')).length > n, finishedBefore);
  assert.equal(await coins(), brokenBefore + 600, 'granted once storage works');
  const disk = await saved();
  assert.equal(disk.coins, brokenBefore + 600, 'on disk before it was finished');
  assert.ok(disk.purchases.tokens.includes(token), 'with its order in the ledger');
  await tap('restore');
  await page.waitForTimeout(150);
  assert.equal(await coins(), brokenBefore + 600, 'a later restore grants nothing more');
  await page.evaluate(() => { Storage.prototype.setItem = window.__storage.real; });

  // 6c. An order 0.8.8 granted (in the ledger's tokens, never marked open) that Play still lists unfinished: restore
  // pays nothing again, records it as open before finishing, keeps it open while finishing fails, closes it once done.
  await page.evaluate(() => {
    const g = window.__game, e = structuredClone(g.economy);
    e.purchases.tokens.push('granted-by-0.8.8'); delete e.purchases.open; g.saveEconomy(e);
    window.__billing.open.push({ productId: 'coins_600', token: 'granted-by-0.8.8', state: 'purchased', acknowledged: false });
    window.__billing.finishFails = 1;
  });
  const legacyCoins = await coins(), legacyFinishes = await finishes();
  await tap('restore');
  await page.waitForFunction(n => window.__billing.log.filter(x => x.startsWith('finish ')).length > n, legacyFinishes);
  await page.waitForTimeout(80);
  assert.equal(await coins(), legacyCoins, 'not paid again');
  assert.deepEqual((await saved()).purchases.open, ['granted-by-0.8.8'], 'on disk as open while its finish failed');
  // …with its product, saved before finishing: a restore of a copy from before it can grant it again (Codex review #4).
  assert.equal((await saved()).purchases.products?.['granted-by-0.8.8'], 'coins_600', 'its product on record');
  assert.equal(await page.evaluate(() => window.__billing.open.filter(p => p.productId !== 'no_ads').length), 1, 'still unfinished in Play');
  await tap('restore');
  await page.waitForFunction(() => window.__billing.open.filter(p => p.productId !== 'no_ads').length === 0);
  await page.waitForTimeout(80);
  assert.equal(await coins(), legacyCoins, 'still not paid again');
  assert.equal((await saved()).purchases.open, undefined, 'closed once finished');
  assert.equal((await saved()).purchases.products?.['granted-by-0.8.8'], 'coins_600', 'still named once finished');

  // 6d. No Ads refunded and revoked in Play: two successful answers without it turn it off (one is not enough, an error
  // never counts); Play listing it again turns it back on (Codex review 12-01, #16).
  const noAdsOn = () => page.evaluate(() => window.__game.economy.purchases.noAds);
  assert.equal(await noAdsOn(), true, 'No Ads owned from step 5');
  // Follow-up checks still scheduled from earlier steps would answer too: cleared, so each answer here is counted.
  await page.evaluate(() => { const g = window.__game; g.purchaseChecks.forEach(clearTimeout); g.purchaseChecks = []; });
  await page.waitForFunction(() => !window.__game.reconciling);
  const noAdsOrder = await page.evaluate(() => { const o = window.__billing.open, i = o.findIndex(p => p.productId === 'no_ads'); return i >= 0 ? o.splice(i, 1)[0] : null; });
  assert.ok(noAdsOrder, 'Play lists the acknowledged No Ads as owned');
  await scrollTo('restore');
  await tap('restore'); await page.waitForTimeout(120);
  assert.equal(await noAdsOn(), true, 'one answer without it is not enough');
  await page.evaluate(() => { window.__realOwned = window.__game.options.billing.owned; window.__game.options.billing.owned = async () => { throw new Error('offline'); }; });
  await tap('restore'); await page.waitForTimeout(120);
  assert.equal(await noAdsOn(), true, 'an unreachable store never counts');
  await page.evaluate(() => { window.__game.options.billing.owned = window.__realOwned; });
  await tap('restore'); await page.waitForTimeout(120);
  assert.equal(await noAdsOn(), false, 'the second answer without it (the error between does not count): off');
  assert.equal((await saved()).purchases.noAds, false, 'and on disk');
  await page.evaluate(order => window.__billing.open.push(order), noAdsOrder);
  await scrollTo('restore'); await tap('restore'); await page.waitForTimeout(120);
  assert.equal(await noAdsOn(), true, 'listed again: back on');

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
  // 1.1.8: a Chinese game opens the Chinese page, any other language the English one.
  await page.evaluate(() => { window.__opened = []; Object.assign(window.__game.options, { privacyPolicyUrl: 'https://www.example.com/privacy/en/', privacyPolicyUrlZh: 'https://www.example.com/privacy/zh/' }); });
  const localeBefore = await page.evaluate(() => window.__game.options.locale);
  const policyIn = async locale => {
    await page.evaluate(l => window.__game.changeLocale(l), locale);
    if (await page.evaluate(() => window.__game.overlay) !== 'homeSettings') { await page.evaluate(() => window.__game.closeOverlay?.()); await tap('homeSettings'); }
    await tap('policy');
  };
  await policyIn('zh-Hans'); await policyIn('zh-Hant'); await policyIn('en'); await policyIn('ja');
  assert.deepEqual(await page.evaluate(() => window.__opened), ['https://www.example.com/privacy/zh/', 'https://www.example.com/privacy/zh/', 'https://www.example.com/privacy/en/', 'https://www.example.com/privacy/en/'], 'Chinese opens /zh/, other languages /en/');
  await page.evaluate(l => window.__game.changeLocale(l), localeBefore ?? 'zh-Hans');
  if (await page.evaluate(() => window.__game.overlay) !== 'homeSettings') await tap('homeSettings');
  await shot('settings');

  // 9. Paid but answered "cancelled" (Play 505 on a Redmi: 600 coins paid; back from Play's purchase-verification
  // settings the plugin said USER_CANCELED and nothing came until Restore). The real gateway over a plugin whose new
  // orders Play lists only after a while: the game asks again by itself and pays each order once; a lost answer frees
  // the shop a moment after the game is back; a real cancel and a pending payment pay nothing.
  await page.evaluate(() => {
    const log = [], orders = [];
    let mode = 'ok', next = 0;
    const call = (name, work) => { log.push(name); return new Promise((resolve, reject) => setTimeout(() => { try { resolve(work()); } catch (e) { reject(e); } }, 15)); };
    const order = (productIdentifier, purchaseState, listedAfter) => { const o = { productIdentifier, purchaseToken: `order-${next++}`, purchaseState, isAcknowledged: false, at: Date.now() + listedAfter }; orders.push(o); return o; };
    const ids = ['super_pack', 'no_ads', 'coins_600', 'coins_3400', 'coins_7500', 'coins_15500'];
    const plugin = {
      getProducts: () => call('getProducts', () => ({ products: ids.map((identifier, i) => ({ identifier, price: i + 1, priceString: `HK$${i + 1}.00` })) })),
      getPurchases: () => call('getPurchases', () => ({ purchases: orders.filter(o => o.at <= Date.now()).map(({ at, ...o }) => ({ ...o })) })),
      purchaseProduct: ({ productIdentifier }) => { log.push(`purchase ${mode}`); return new Promise((resolve, reject) => {
        if (mode === 'lost') { order(productIdentifier, '1', 300); return; }
        setTimeout(() => {
          if (mode === 'ok') { const o = order(productIdentifier, '1', 0); resolve({ productIdentifier, purchaseToken: o.purchaseToken, purchaseState: '1', isAcknowledged: false }); }
          else if (mode === 'paidCancelled') { order(productIdentifier, '1', 1500); reject(new Error('Purchase is not purchased')); }
          else if (mode === 'pending') { order(productIdentifier, '2', 0); reject(new Error('Purchase is pending')); }
          else reject(new Error('Purchase is not purchased'));
        }, 30);
      }); },
      consumePurchase: ({ purchaseToken }) => call('consumePurchase', () => {
        const i = orders.findIndex(o => o.purchaseToken === purchaseToken);
        if (i < 0) throw new Error('Item not owned');
        log.push(`consumed ${purchaseToken}`); orders.splice(i, 1);
      }),
      acknowledgePurchase: () => call('acknowledgePurchase', () => undefined),
    };
    window.__play = { log, orders, setMode(m) { mode = m; } };
    const g = window.__game;
    g.options.billing = window.__createPlayBilling(plugin, { queryMs: 3000, purchaseMs: 60_000, retryMs: 50, lostMs: 400 });
    g.options.purchaseChecksMs = [0, 300, 800, 2000, 3500];
    g.storeStatus = 'idle';
  });
  const top = async () => { await page.evaluate(() => { window.__game.shopScroll = 0; window.__game.invalidate(); }); await page.waitForTimeout(60); };
  const consumed = () => page.evaluate(() => window.__play.log.filter(x => x.startsWith('consumed ')));
  // Tap a product; Play's screen covers the game (Activity paused), then closes (resumed).
  const buyAs = async (mode, id) => {
    await page.evaluate(m => window.__play.setMode(m), mode);
    await top(); await scrollTo(`iap:${id}`); await tap(`iap:${id}`);
    await page.evaluate(() => { window.__game.foreground(false); setTimeout(() => window.__game.foreground(true), 10); });
  };
  const paid = (base, amount, timeout = 6000) => page.waitForFunction(([b, a]) => window.__game.economy.coins === b + a, [base, amount], { timeout });
  await tap('close');
  await tap('shop');
  await page.waitForFunction(() => window.__game.storeStatus === 'ready');
  await tap('tab:coins');
  assert.equal(Object.keys(await page.evaluate(() => window.__game.storePrices)).length, 6, 'six prices through the real gateway');

  // a) Paid, answered USER_CANCELED, listed 1.5 s later: paid once by the follow-up checks, then finished.
  const start = await coins();
  await buyAs('paidCancelled', 'coins_600');
  await paid(start, 600);
  await page.waitForTimeout(2000);
  // More returns, Restore twice and a trip to the background find nothing more to pay.
  for (let i = 0; i < 3; i++) await page.evaluate(() => window.__game.foreground(true));
  await scrollTo('restore'); await tap('restore'); await tap('restore');
  await page.evaluate(() => { const hidden = value => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => value }); document.dispatchEvent(new Event('visibilitychange')); }; hidden(true); hidden(false); });
  await page.waitForTimeout(600);
  assert.equal(await coins(), start + 600, 'the order is paid once');
  assert.deepEqual(await consumed(), ['consumed order-0'], 'and consumed once');

  // b) The answer never comes: the shop is free again a moment after the game is back, and the order is paid once.
  const lostStart = Date.now(), b = await coins();
  await buyAs('lost', 'coins_3400');
  await paid(b, 3400, 3000);
  assert.ok(Date.now() - lostStart < 3000, 'not held for purchaseMs');
  await page.waitForFunction(() => !window.__game.buying);
  await page.waitForTimeout(3600);
  assert.equal(await coins(), b + 3400);

  // c) A real cancel: nothing listed, nothing paid through all the follow-up checks.
  const c = await coins();
  await buyAs('cancel', 'coins_600');
  await page.waitForTimeout(4000);
  assert.equal(await coins(), c, 'a real cancel pays nothing');

  // d) Pending: not paid while pending (toast says it comes by itself); paid once when Play approves it later.
  const d = await coins();
  await buyAs('pending', 'coins_7500');
  await page.waitForTimeout(200);
  assert.match(await page.evaluate(() => window.__game.toast.text), /付款处理中|Payment pending/);
  await page.waitForTimeout(3800);
  assert.equal(await coins(), d, 'a pending payment pays nothing');
  assert.deepEqual(await consumed(), ['consumed order-0', 'consumed order-1'], 'a pending order is not finished');
  await page.evaluate(() => { for (const o of window.__play.orders) o.purchaseState = '1'; window.__game.foreground(true); });
  await paid(d, 7500, 3000);
  for (let i = 0; i < 2; i++) await page.evaluate(() => window.__game.foreground(true));
  await page.waitForTimeout(400);
  assert.equal(await coins(), d + 7500);

  // e) A normal purchase is paid once; later returns change nothing.
  const e = await coins();
  await buyAs('ok', 'coins_600');
  await paid(e, 600, 3000);
  await page.evaluate(() => window.__game.foreground(true));
  await page.waitForTimeout(400);
  assert.equal(await coins(), e + 600);
  assert.deepEqual(await consumed(), ['consumed order-0', 'consumed order-1', 'consumed order-2', 'consumed order-3'], 'every paid order consumed once');
  assert.deepEqual(await page.evaluate(() => window.__play.orders), [], 'nothing left unfinished');
  assert.equal(await coins(), start + 600 + 3400 + 7500 + 600);
  assert.equal(Object.keys(await page.evaluate(() => window.__game.storePrices)).length, 6, 'six prices kept');

  // 8. Play bridge (Play 503 on a Redmi: every product "暂不可用"): the real gateway over a plugin that, like
  // @capgo/native-purchases, keeps one shared connection that each call reopens and closes. Coming back to the app
  // asks prices and owned purchases at once; both must answer, and the shop shows all six products.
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
    const ids = ['super_pack', 'no_ads', 'coins_600', 'coins_3400', 'coins_7500', 'coins_15500'];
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
  assert.equal(bridge.prices, 6);
  assert.equal(bridge.coins, coinsBefore + 600, 'the unfinished order was granted');
  assert.ok(!bridge.log.some(entry => entry.endsWith('disconnected')), bridge.log.join(' | '));
  assert.ok(bridge.log.every((entry, i) => i % 2 ? entry.endsWith(' ok') : entry.endsWith(' open')), `one call at a time: ${bridge.log.join(' | ')}`);
  await fresh.close();

  // 10. Promo codes (Play reviewers don't pay): a one-time code redeemed in the Play Store while the game is closed
  // reaches the game only through owned(). Each of the six products is granted once on the next cold start or on
  // coming back to the app, then consumed (No Ads acknowledged and kept for restore); later starts grant nothing.
  const promo = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  promo.on('pageerror', error => errors.push(error.message));
  await promo.addInitScript(() => {
    localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
    // Play's side survives reloads (sessionStorage); the game's save is its own localStorage.
    const load = () => JSON.parse(sessionStorage.getItem('play') || '{"orders":[],"log":[]}');
    const save = play => sessionStorage.setItem('play', JSON.stringify(play));
    const ids = ['super_pack', 'no_ads', 'coins_600', 'coins_3400', 'coins_7500', 'coins_15500'];
    const step = (name, fn) => new Promise(resolve => setTimeout(() => { const play = load(); play.log.push(name); const answer = fn(play); save(play); resolve(answer); }, 10));
    window.__play = { load, redeem(id, token) { const play = load(); play.orders.push({ productIdentifier: id, purchaseToken: token, purchaseState: '1', isAcknowledged: false }); save(play); } };
    window.__playPlugin = {
      getProducts: () => step('getProducts', () => ({ products: ids.map((identifier, i) => ({ identifier, price: i + 1, priceString: `US$${i + 1}.00` })) })),
      getPurchases: () => step('getPurchases', play => ({ purchases: play.orders.map(o => ({ ...o })) })),
      purchaseProduct: () => step('purchaseProduct', () => { throw new Error('not used'); }),
      consumePurchase: ({ purchaseToken }) => step(`consume ${purchaseToken}`, play => { play.orders = play.orders.filter(o => o.purchaseToken !== purchaseToken); }),
      acknowledgePurchase: ({ purchaseToken }) => step(`acknowledge ${purchaseToken}`, play => { for (const o of play.orders) if (o.purchaseToken === purchaseToken) o.isAcknowledged = true; }),
    };
  });
  const promoOpen = async () => {
    await promo.waitForFunction(() => window.__game && !window.__game.booting);
    await promo.waitForFunction(() => !window.__game.reconciling && window.__play.load().log.includes('getPurchases'), null, { timeout: 5000 });
    await promo.waitForTimeout(250);
    return promo.evaluate(() => ({ economy: window.__game.economy, play: window.__play.load() }));
  };
  await promo.goto(url);
  const promoStart = await promoOpen();
  assert.ok(!promoStart.economy.purchases.noAds && !promoStart.economy.purchases.superPack, 'a new player');
  // The game closed; the reviewer redeems codes in the Play Store, then opens the game.
  // Plus an order for a pack taken off sale in 1.0.8 ($99.99), paid before: still credited and consumed once.
  await promo.evaluate(ids => ids.forEach(id => window.__play.redeem(id, `promo-${id}`)), [...PRODUCTS, 'coins_89000']);
  await promo.evaluate(() => sessionStorage.setItem('play', JSON.stringify({ ...window.__play.load(), log: [] })));
  await promo.reload();
  const redeemed = await promoOpen();
  assert.equal(redeemed.economy.coins, promoStart.economy.coins + 600 + 3400 + 7500 + 15500 + 89000 + 3000, 'every pack, the retired pack\'s old order and the super pack credited once');
  const items = { hint: 5, rotate: 5, refresh: 5, bomb: 3, bulldozer: 3 };
  assert.deepEqual(redeemed.economy.inventory, Object.fromEntries(Object.entries(promoStart.economy.inventory).map(([k, n]) => [k, n + items[k]])), "the super pack's items");
  assert.ok(redeemed.economy.purchases.noAds && redeemed.economy.purchases.superPack, 'No Ads on, super pack marked bought');
  assert.deepEqual(redeemed.play.orders.map(o => `${o.productIdentifier} ${o.isAcknowledged}`), ['no_ads true'], 'consumables consumed, No Ads acknowledged');
  assert.deepEqual(redeemed.play.log.filter(l => /^(consume|acknowledge) /.test(l)).sort(), [...PRODUCTS, 'coins_89000'].map(id => `${id === 'no_ads' ? 'acknowledge' : 'consume'} promo-${id}`).sort(), 'each order finished once');
  // Another cold start: No Ads is still listed by Play and nothing is granted again.
  await promo.reload();
  const again = await promoOpen();
  assert.equal(again.economy.coins, redeemed.economy.coins, 'nothing granted twice');
  // Redeemed while the game sits in the background (Play Store in front): granted when the game is back.
  await promo.evaluate(() => window.__play.redeem('coins_600', 'promo-later'));
  await promo.evaluate(() => {
    const hidden = value => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => value }); document.dispatchEvent(new Event('visibilitychange')); };
    hidden(true); hidden(false);
  });
  await promo.waitForFunction(() => window.__play.load().log.includes('consume promo-later'), null, { timeout: 5000 });
  assert.equal(await promo.evaluate(() => window.__game.economy.coins), redeemed.economy.coins + 600, 'back in the game: granted once');
  await promo.close();

  // 11. The free preview of the paid items (Play reviewers): Shop → Coins & Packs → "免费预览付费商品" → start. The real
  // save waits aside; each of the six products is granted at once with no call to Play; exit (a reload) or closing the
  // app brings the real save back, and it can be done again. Play gives no prices here (a test install), so the preview
  // shows the default ones.
  const preview = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  preview.on('pageerror', error => errors.push(error.message));
  await preview.addInitScript(() => {
    localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
    const log = JSON.parse(sessionStorage.getItem('play-log') || '[]');
    const step = (name, fn) => new Promise((resolve, reject) => setTimeout(() => { log.push(name); sessionStorage.setItem('play-log', JSON.stringify(log)); try { resolve(fn()); } catch (e) { reject(e); } }, 10));
    window.__playLog = log;
    window.__playPlugin = {
      getProducts: () => step('getProducts', () => { throw new Error('Product not found'); }),
      getPurchases: () => step('getPurchases', () => ({ purchases: [] })),
      purchaseProduct: () => step('purchaseProduct', () => { throw new Error('a preview must not buy'); }),
      consumePurchase: () => step('consumePurchase', () => undefined),
      acknowledgePurchase: () => step('acknowledgePurchase', () => undefined),
    };
  });
  const pv = {
    hits: () => preview.evaluate(() => window.__game.hits.map(h => h.id)),
    tap: async id => {
      const point = await preview.evaluate(id => {
        const g = window.__game, hit = [...g.hits].reverse().find(h => h.id === id), canvas = document.querySelector('canvas').getBoundingClientRect();
        return hit ? { x: canvas.left + g.offsetX + (hit.rect.x + hit.rect.w / 2) * g.scale, y: canvas.top + g.offsetY + (hit.rect.y + hit.rect.h / 2) * g.scale } : null;
      }, id);
      assert.ok(point, `no "${id}" on screen (have: ${(await pv.hits()).join(', ')})`);
      await preview.mouse.click(point.x, point.y); await preview.waitForTimeout(120);
    },
    scrollTo: async id => {
      for (let i = 0; i < 14 && !(await pv.hits()).includes(id); i++) { await preview.mouse.move(195, 700); await preview.mouse.down(); await preview.mouse.move(195, 460, { steps: 6 }); await preview.mouse.up(); await preview.waitForTimeout(60); }
      assert.ok((await pv.hits()).includes(id), `scrolled to ${id}`);
    },
    toTop: () => preview.evaluate(() => { window.__game.shopScroll = 0; window.__game.draw(); }),
    // The saves as kept (meta without staminaAt, which any launch with full stamina rewrites).
    save: () => preview.evaluate(() => Object.fromEntries(['economy', 'campaign', 'meta', 'best'].map(k => {
      const raw = localStorage.getItem(`wood-blocks.${k}.v1`);
      if (k !== 'meta' || !raw) return [k, raw];
      const { staminaAt, ...rest } = JSON.parse(raw); return [k, JSON.stringify(rest)];
    }))),
    open: async () => { await preview.waitForFunction(() => window.__game && !window.__game.booting); await preview.evaluate(() => { const g = window.__game; g.overlay = null; g.openPage('shop'); g.shopTab = 'coins'; g.draw(); }); },
  };
  await preview.goto(url);
  await pv.open();
  // A player with progress of their own.
  await preview.evaluate(() => { const g = window.__game; g.saveEconomy({ ...g.economy, coins: 1234 }); g.saveCampaign({ ...g.campaignProgress, completed: ['level-01', 'level-02'] }); g.draw(); });
  const real = await pv.save();
  await pv.tap('previewAsk');
  assert.deepEqual((await pv.hits()).slice(-2).sort(), ['previewCancel', 'previewStart'], 'the sheet takes the taps');
  await pv.tap('previewCancel');
  assert.equal(await preview.evaluate(() => window.__game.options.paidPreview.active()), false, 'cancel starts nothing');
  await preview.waitForFunction(() => !window.__game.reconciling && window.__game.storeStatus !== 'loading');
  const playBefore = (await preview.evaluate(() => window.__playLog)).length;
  await pv.tap('previewAsk'); await pv.tap('previewStart');
  await preview.waitForFunction(() => window.__game.storeStatus === 'ready', null, { timeout: 8000 });
  assert.equal(await preview.evaluate(() => window.__game.options.paidPreview.active()), true);
  assert.ok((await pv.hits()).includes('previewExit'), 'the preview card offers the way out');
  const start11 = await preview.evaluate(() => structuredClone(window.__game.economy));
  for (const id of PRODUCTS) {
    await pv.toTop(); await pv.scrollTo(`iap:${id}`); await pv.tap(`iap:${id}`);
    await preview.waitForFunction(id => window.__game.economy.purchases.tokens.some(t => t.startsWith('preview-')) && !window.__game.buying, id);
  }
  const after11 = await preview.evaluate(() => structuredClone(window.__game.economy));
  assert.equal(after11.coins, start11.coins + 600 + 3400 + 7500 + 15500 + 3000, 'every pack and the super pack credited');
  assert.deepEqual(after11.inventory, Object.fromEntries(Object.entries(start11.inventory).map(([k, n]) => [k, n + { hint: 5, rotate: 5, refresh: 5, bomb: 3, bulldozer: 3 }[k]])), "the super pack's items");
  assert.ok(after11.purchases.noAds && after11.purchases.superPack, 'No Ads and the super pack in force');
  assert.deepEqual((await preview.evaluate(() => window.__playLog)).slice(playBefore).filter(x => x !== 'getProducts'), [], 'in the preview nothing reached Play but a price query');
  // Leaving: the page reloads and the real save is back, nothing of the preview kept.
  await pv.toTop(); await pv.tap('previewExit');
  await preview.waitForFunction(() => window.__game && !window.__game.booting);
  assert.deepEqual(await pv.save(), real, 'the real save is back');
  assert.equal(await preview.evaluate(() => localStorage.getItem('wood-blocks.paid-preview.v1')), null);
  assert.match(await preview.evaluate(() => window.__game.toast.text), /已退出预览|Preview ended/);
  // Again, then the app closes mid-preview: the next launch brings the real save back too.
  await pv.open(); await pv.tap('previewAsk'); await pv.tap('previewStart');
  await preview.waitForFunction(() => window.__game.storeStatus === 'ready', null, { timeout: 8000 });
  await pv.scrollTo('iap:coins_600'); await pv.tap('iap:coins_600');
  await preview.waitForFunction(() => window.__game.economy.coins > 1234);
  await preview.reload();
  await preview.waitForFunction(() => window.__game && !window.__game.booting);
  assert.deepEqual(await pv.save(), real, 'closing the app mid-preview restores the real save');
  await preview.close();

  assert.deepEqual(errors, []);
  console.log('Store smoke passed: shop → Coins tab, loading / failed / localized prices, 6 product buttons, coin pack, super pack, No Ads, pending, restore (shop and settings), storage refusing the wallet (nothing granted or finished; granted once and finished when it works), an order 0.8.8 granted reopened and never paid twice, paid-but-cancelled / lost answer / real cancel / pending / normal purchase each paid once, Play bridge one call at a time on resume, six promo-code redemptions from the Play Store granted once on a cold start or return, the free paid-item preview (all six granted with no Play call, exit and closing the app restore the real save, repeatable).');
} finally {
  await browser?.close();
  server.close();
}
