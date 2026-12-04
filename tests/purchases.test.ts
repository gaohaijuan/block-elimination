import test from 'node:test';
import assert from 'node:assert/strict';
import { COIN_PACKS, NO_ADS_REVOKE_MS, PRODUCTS, RETIRED, checkNoAds, closePurchase, coinBonus, grantPurchase, hasPurchase, productDef, reopenPurchase, restoreNoAds, type Purchase } from '../src/services/purchases.ts';
import { createPlayBilling, createPreviewBilling } from '../src/services/billing.ts';
import { sanitizeEconomy } from '../src/services/economy.ts';

const bought = (productId: string, token = `t-${productId}`): Purchase => ({ productId, token, state: 'purchased', acknowledged: false });

test('a purchase is granted once per token, pending and unknown ones never', () => {
  const start = sanitizeEconomy(null);
  const once = grantPurchase(start, bought('coins_3400'));
  assert.equal(once?.coins, 3400);
  assert.equal(grantPurchase(once!, bought('coins_3400')), null, 'same token again');
  assert.equal(grantPurchase(once!, bought('coins_3400', 't2'))?.coins, 6800, 'a new purchase of the same pack');
  assert.equal(grantPurchase(start, { ...bought('coins_600'), state: 'pending' }), null);
  assert.equal(grantPurchase(start, bought('coins_999')), null);
  assert.equal(start.coins, 0, 'the input save is not mutated');
});

test('the $49.99 and $99.99 packs are off sale, but an order already paid for one is still granted and consumed', async () => {
  assert.deepEqual(PRODUCTS.map(p => p.id), ['coins_600', 'coins_3400', 'coins_7500', 'coins_15500', 'super_pack', 'no_ads']);
  assert.deepEqual(RETIRED.map(p => [p.id, p.usd]), [['coins_41500', 49.99], ['coins_89000', 99.99]]);
  assert.deepEqual(COIN_PACKS.map(p => p.usd), [0.99, 4.99, 9.99, 19.99]);
  assert.ok(PRODUCTS.every(p => p.usd < 49.99), 'nothing on sale at $49.99 or more');
  assert.equal(grantPurchase(sanitizeEconomy(null), bought('coins_89000'))?.coins, 89000, 'a paid or pending order from before');
  assert.equal(grantPurchase(sanitizeEconomy(null), bought('coins_41500'))?.coins, 41500);
  const f = fakePlugin(), play = createPlayBilling(f.plugin);
  await play.prices();
  assert.ok(f.calls.includes('products 6'), 'only the products on sale are priced');
  await play.finish(bought('coins_89000', 'old'));
  assert.ok(f.calls.includes('consume old'), 'the old order is finished once granted');
});

test('Super Pack grants coins and tools and marks itself; No Ads only flips the flag', () => {
  const pack = grantPurchase(sanitizeEconomy(null), bought('super_pack'))!;
  assert.equal(pack.coins, 3000);
  assert.deepEqual(pack.inventory, { hint: 5, rotate: 5, refresh: 5, bomb: 3, bulldozer: 3 }, 'a new install starts with no tools (1.5.3)');
  assert.equal(pack.purchases.superPack, true);
  assert.equal(grantPurchase(pack, bought('super_pack')), null, 'a replayed callback of the same order pays nothing');
  assert.equal(grantPurchase(sanitizeEconomy(null), bought('super_pack', 'order-B'))?.coins, 3000, 'the limit is per save: a new save may buy it again with a new order');
  const ads = grantPurchase(pack, bought('no_ads'))!;
  assert.equal(ads.coins, 3000);
  assert.equal(ads.purchases.noAds, true);
});

test('the ledger survives a save round trip and drops junk', () => {
  const granted = grantPurchase(sanitizeEconomy(null), bought('no_ads'))!;
  const back = sanitizeEconomy(JSON.parse(JSON.stringify(granted)));
  assert.deepEqual(back.purchases, { tokens: ['t-no_ads'], open: ['t-no_ads'], products: { 't-no_ads': 'no_ads' }, noAds: true, superPack: false }, 'granted, not finished yet, with its product');
  assert.deepEqual(closePurchase(back, 't-no_ads')!.purchases, { tokens: ['t-no_ads'], products: { 't-no_ads': 'no_ads' }, noAds: true, superPack: false });
  assert.deepEqual(sanitizeEconomy({ ...granted, purchases: { tokens: ['t'], products: { t: 'coins_600', gone: 'coins_600', u: 5 } } }).purchases.products, { t: 'coins_600' }, 'products only for orders on record');
  assert.deepEqual(sanitizeEconomy({ ...granted, purchases: { tokens: [3, '', 't'], noAds: 'yes' } }).purchases, { tokens: ['t'], noAds: false, superPack: false });
  assert.deepEqual(sanitizeEconomy({ ...granted, purchases: undefined }).purchases, { tokens: [], noAds: false, superPack: false });
});

test('an order granted but never finished keeps its place in the ledger however many orders follow (Codex review of 0.8.8)', () => {
  const order = (token: string): Purchase => ({ productId: 'coins_600', token, state: 'purchased', acknowledged: false });
  let economy = grantPurchase(sanitizeEconomy(null), order('stuck'))!;
  for (let i = 0; i < 150; i++) economy = closePurchase(grantPurchase(economy, order(`later-${i}`))!, `later-${i}`)!;
  economy = sanitizeEconomy(JSON.parse(JSON.stringify(economy)));
  assert.ok(economy.purchases.tokens.includes('stuck'), 'still recorded');
  assert.equal(economy.purchases.tokens.length, 101, 'the newest 100 finished ones and the open one');
  assert.equal(grantPurchase(economy, order('stuck')), null, 'Play reporting it again pays nothing');
  assert.equal(Object.keys(economy.purchases.products ?? {}).length, 101, 'a product for each order on record, no more');
  assert.equal(economy.coins, 600 * 151);
  assert.ok(hasPurchase(economy, 'stuck'), 'so the game finishes it');
  const done = closePurchase(economy, 'stuck')!;
  assert.deepEqual(done.purchases.open, undefined);
  assert.equal(grantPurchase(done, order('newer'))!.purchases.tokens.includes('stuck'), false, 'once finished it ages out like the rest');
  assert.equal(closePurchase(done, 'stuck'), null, 'closing twice does nothing');
});

test('an order granted by 0.8.8 (tokens only) that Play still lists is reopened, and open orders are never cut on reading (Codex retest of 0.9.4)', () => {
  const order = (token: string): Purchase => ({ productId: 'coins_600', token, state: 'purchased', acknowledged: false });
  const legacy = sanitizeEconomy({ version: 1, coins: 600, purchases: { tokens: ['from-0.8.8'], noAds: false, superPack: false } });
  assert.equal(legacy.purchases.open, undefined);
  let economy = reopenPurchase(legacy, 'from-0.8.8')!;
  assert.deepEqual(economy.purchases.open, ['from-0.8.8']);
  assert.equal(reopenPurchase(economy, 'from-0.8.8'), null, 'once');
  assert.equal(reopenPurchase(economy, 'never-granted'), null, 'only orders already granted');
  for (let i = 0; i < 150; i++) economy = closePurchase(grantPurchase(economy, order(`later-${i}`))!, `later-${i}`)!;
  economy = sanitizeEconomy(JSON.parse(JSON.stringify(economy)));
  assert.equal(grantPurchase(economy, order('from-0.8.8')), null, 'still recorded: no second 600');

  let big = grantPurchase(sanitizeEconomy(null), order('oldest'))!;
  for (let i = 0; i < 600; i++) big = grantPurchase(big, order(`open-${i}`))!;
  big = sanitizeEconomy(JSON.parse(JSON.stringify(big)));
  assert.equal(big.purchases.open!.length, 601, 'every open order survives a save round trip');
  assert.equal(grantPurchase(big, order('oldest')), null);
});

test('bonus labels follow the real prices and never round up', () => {
  const usd = Object.fromEntries(PRODUCTS.map(p => [p.id, { price: `$${p.usd}`, amount: p.usd }]));
  assert.deepEqual(COIN_PACKS.map(p => coinBonus(p, usd)), [null, 10, 20, 25]);
  // A local price where the big pack is relatively dearer: the label shrinks with it.
  assert.equal(coinBonus(productDef('coins_3400')!, { coins_600: { price: '', amount: 100 }, coins_3400: { price: '', amount: 560 } }), null);
  assert.equal(coinBonus(productDef('coins_3400')!, { coins_3400: usd.coins_3400 }), null, 'no base price, no label');
});

/** The native plugin, recording calls; `buy` decides how purchaseProduct settles. */
function fakePlugin(buy: 'ok' | 'pending' | 'cancel' = 'ok') {
  const calls: string[] = [];
  return {
    calls,
    plugin: {
      async getProducts(o: { productIdentifiers: string[] }) { calls.push(`products ${o.productIdentifiers.length}`); return { products: [{ identifier: 'coins_600', price: 0.99, priceString: 'US$0.99' }, { identifier: 'other', price: 1, priceString: 'x' }] }; },
      async purchaseProduct(o: any) {
        calls.push(`buy ${o.productIdentifier} consumable=${o.isConsumable} ack=${o.autoAcknowledgePurchases}`);
        if (buy === 'pending') throw new Error('Purchase is pending');
        if (buy === 'cancel') throw new Error('Purchase is not purchased');
        return { productIdentifier: o.productIdentifier, purchaseToken: 'tok', purchaseState: '1', isAcknowledged: false };
      },
      async getPurchases() { return { purchases: [{ productIdentifier: 'no_ads', purchaseToken: 'a', purchaseState: '1', isAcknowledged: true }, { productIdentifier: 'coins_600', purchaseToken: 'b', purchaseState: '2' }] }; },
      async consumePurchase(o: { purchaseToken: string }) { calls.push(`consume ${o.purchaseToken}`); },
      async acknowledgePurchase(o: { purchaseToken: string }) { calls.push(`ack ${o.purchaseToken}`); },
    },
  };
}

test('Play billing never auto-finishes, maps pending and cancel, and finishes by product kind', async () => {
  const f = fakePlugin();
  const play = createPlayBilling(f.plugin);
  assert.deepEqual(await play.prices(), { coins_600: { price: 'US$0.99', amount: 0.99 } });
  const r = await play.buy('coins_600');
  assert.equal(r.status, 'purchased');
  assert.ok(f.calls.includes('buy coins_600 consumable=false ack=false'));
  assert.deepEqual(await play.owned(), [
    { productId: 'no_ads', token: 'a', state: 'purchased', acknowledged: true },
    { productId: 'coins_600', token: 'b', state: 'pending', acknowledged: false },
  ]);
  await play.finish(bought('coins_600', 'c1'));
  await play.finish(bought('no_ads', 'n1'));
  await play.finish({ ...bought('no_ads', 'n2'), acknowledged: true });
  await play.finish({ ...bought('coins_600', 'p'), state: 'pending' });
  assert.deepEqual(f.calls.filter(c => /^(consume|ack)/.test(c)), ['consume c1', 'ack n1']);
  assert.equal((await createPlayBilling(fakePlugin('pending').plugin).buy('coins_600')).status, 'pending');
  assert.equal((await createPlayBilling(fakePlugin('cancel').plugin).buy('coins_600')).status, 'cancelled');
});

test('preview billing keeps a non-consumable until restore and drops finished consumables', async () => {
  const preview = createPreviewBilling();
  assert.equal((await preview.prices()).coins_15500?.price, '$19.99');
  assert.equal((await preview.prices()).coins_89000, undefined, 'retired: not priced');
  const coins = await preview.buy('coins_600'), ads = await preview.buy('no_ads');
  assert.equal(coins.status, 'purchased'); assert.equal(ads.status, 'purchased');
  if (coins.status === 'purchased') await preview.finish(coins.purchase);
  if (ads.status === 'purchased') await preview.finish(ads.purchase);
  assert.deepEqual((await preview.owned()).map(p => [p.productId, p.acknowledged]), [['no_ads', true]]);
});

test('a refunded No Ads is taken back only after Play lists no No Ads order twice, an hour apart', () => {
  const owner = grantPurchase(sanitizeEconomy(null), bought('no_ads'))!;
  assert.equal(owner.purchases.noAds, true);
  const listed = [{ ...bought('no_ads'), acknowledged: true }];
  assert.equal(checkNoAds(owner, listed, 1000), null, 'still listed: nothing changes');
  const first = checkNoAds(owner, [], 1000)!;
  assert.deepEqual([first.revoked, first.economy.purchases.noAds, first.economy.purchases.noAdsGone], [false, true, 1000], 'first miss only starts the clock');
  const kept = sanitizeEconomy(JSON.parse(JSON.stringify(first.economy)));
  assert.equal(kept.purchases.noAdsGone, 1000, 'the clock survives a save and reload');
  assert.equal(checkNoAds(kept, [], 1000 + NO_ADS_REVOKE_MS - 1), null, 'too soon: still on');
  const back = checkNoAds(kept, listed, 2000)!;
  assert.deepEqual([back.revoked, back.economy.purchases.noAds, 'noAdsGone' in back.economy.purchases], [false, true, false], 'listed again: the clock is cleared');
  const revoked = checkNoAds(kept, [], 1000 + NO_ADS_REVOKE_MS)!;
  assert.deepEqual([revoked.revoked, revoked.economy.purchases.noAds, 'noAdsGone' in revoked.economy.purchases], [true, false, false], 'missing an hour later: taken back');
  assert.ok(revoked.economy.purchases.tokens.includes('t-no_ads'), 'the refunded order stays in the ledger, never granted again');
  const pending = checkNoAds(kept, [{ productId: 'no_ads', token: 'new', state: 'pending', acknowledged: false }], 1000 + NO_ADS_REVOKE_MS);
  assert.equal(pending?.economy.purchases.noAds, true, 'a pending No Ads order counts as listed');
  assert.equal(checkNoAds(sanitizeEconomy(null), [], 5), null, 'nothing to check without No Ads');
  const rebought = grantPurchase(revoked.economy, bought('no_ads', 'second'))!;
  assert.equal(rebought.purchases.noAds, true, 'buying again grants it again');
});

test('only Play billing is trusted to list everything owned', () => {
  const play = createPlayBilling({ getProducts: async () => ({ products: [] }), purchaseProduct: async () => ({}), getPurchases: async () => ({ purchases: [] }), consumePurchase: async () => {}, acknowledgePurchase: async () => {} });
  assert.equal(play.authoritative, true);
  assert.equal(createPreviewBilling().authoritative, undefined);
});

test('Play listing No Ads as owned on an order the ledger already has turns it back on (Codex review 12-01, #16)', () => {
  const old = sanitizeEconomy({ version: 1, purchases: { tokens: ['na-old'], noAds: false, superPack: false } });
  assert.equal(restoreNoAds(old)?.purchases.noAds, true);
  assert.equal(restoreNoAds(restoreNoAds(old)!), null, 'once');
});
