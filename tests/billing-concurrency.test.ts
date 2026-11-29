import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayBilling } from '../src/services/billing.ts';
import { PRODUCTS, type Purchase } from '../src/services/purchases.ts';

/**
 * @capgo/native-purchases on Android as it behaves (NativePurchasesPlugin.java): one shared BillingClient. Every call
 * opens a new client, closing the open one; its answer comes back on that client after `ms`; then it closes whatever
 * client is open. A call whose client was closed meanwhile fails — getProducts as "Product not found" (it gets an
 * empty list with -1 "Service connection is disconnected"), the others as disconnected.
 */
function sharedClientPlugin(ms: Partial<Record<string, number>> = {}, flaky: string[] = []) {
  let open = 0, made = 0;
  const log: string[] = [];
  const call = <T>(name: string, answer: () => T, hang = false) => new Promise<T>((resolve, reject) => {
    const mine = ++made; open = mine; log.push(`${name} open`);
    if (hang) return;
    setTimeout(() => {
      const alive = open === mine && flaky[0] !== name;
      if (flaky[0] === name) flaky.shift();
      open = 0;
      log.push(`${name} ${alive ? 'ok' : 'disconnected'}`);
      if (alive) resolve(answer()); else reject(new Error(name === 'getProducts' ? 'Product not found' : 'Service connection is disconnected'));
    }, ms[name] ?? 5);
  });
  const owned = [{ productIdentifier: 'coins_600', purchaseToken: 'unfinished', purchaseState: '1', isAcknowledged: false }];
  const hung = new Set<string>();
  const plugin = {
    getProducts: () => call('getProducts', () => ({ products: PRODUCTS.map((p, i) => ({ identifier: p.id, price: i + 1, priceString: `HK$${i + 1}` })) }), hung.has('getProducts')),
    getPurchases: () => call('getPurchases', () => ({ purchases: owned })),
    purchaseProduct: ({ productIdentifier }: { productIdentifier: string }) => call('purchaseProduct', () => ({ productIdentifier, purchaseToken: 'new', purchaseState: '1', isAcknowledged: false })),
    consumePurchase: () => call('consumePurchase', () => undefined),
    acknowledgePurchase: () => call('acknowledgePurchase', () => undefined),
  };
  return { plugin, log, hang(name: string) { hung.add(name); }, unhang(name: string) { hung.delete(name); } };
}
const fast = { queryMs: 200, purchaseMs: 400, retryMs: 5, lostMs: 30 };
/** Each call settled before the next one opened. */
const oneAtATime = (log: string[]) => log.every((entry, i) => i % 2 ? !entry.endsWith(' open') : entry.endsWith(' open') && log[i + 1]?.startsWith(entry.replace(' open', '')));

test('the plugin really cuts concurrent calls off (Redmi 503: prices "暂不可用" on cold start and in the Coins tab)', async () => {
  const f = sharedClientPlugin();
  // getProducts goes out, getPurchases follows a millisecond later (the shop asks prices and restores at once).
  const [products, purchases] = await Promise.allSettled([f.plugin.getProducts(), f.plugin.getPurchases()]);
  assert.equal(products.status, 'rejected'); assert.equal(purchases.status, 'rejected');
  assert.deepEqual(f.log, ['getProducts open', 'getPurchases open', 'getProducts disconnected', 'getPurchases disconnected']);
});

test('the Play gateway asks one thing at a time: prices, restore and finishing all succeed when asked together', async () => {
  const f = sharedClientPlugin(), play = createPlayBilling(f.plugin, fast);
  const unfinished: Purchase = { productId: 'coins_600', token: 'unfinished', state: 'purchased', acknowledged: false };
  // Cold start / shop visit: prices and a reconcile at once, plus the settings Restore button and a finish.
  const [prices, owned, again] = await Promise.all([play.prices(), play.owned(), play.owned(), play.finish(unfinished)]);
  assert.equal(Object.keys(prices).length, 6, 'all six products on sale priced');
  assert.equal(prices[PRODUCTS[5].id]?.price, 'HK$6', 'Play\'s own price strings');
  assert.deepEqual(owned, [unfinished]); assert.deepEqual(again, [unfinished]);
  assert.ok(oneAtATime(f.log), f.log.join(' | '));
  assert.ok(!f.log.some(entry => entry.endsWith('disconnected')));
});

test('a reconcile on return from the Play dialog waits for the purchase instead of closing it', async () => {
  const f = sharedClientPlugin({ purchaseProduct: 40 }), play = createPlayBilling(f.plugin, fast);
  const buying = play.buy('coins_3400');
  await new Promise(resolve => setTimeout(resolve, 10));
  // The activity resumes while the dialog is still answering: the game asks prices and owned purchases.
  const [bought, owned, prices] = await Promise.all([buying, play.owned(), play.prices()]);
  assert.equal(bought.status, 'purchased');
  assert.equal(owned.length, 1); assert.equal(Object.keys(prices).length, PRODUCTS.length);
  assert.deepEqual(f.log.slice(0, 2), ['purchaseProduct open', 'purchaseProduct ok']);
  assert.ok(oneAtATime(f.log), f.log.join(' | '));
});

test('a query Play drops by itself is asked once more; a purchase is never repeated', async () => {
  const f = sharedClientPlugin({}, ['getProducts', 'getPurchases', 'purchaseProduct']), play = createPlayBilling(f.plugin, fast);
  assert.equal(Object.keys(await play.prices()).length, PRODUCTS.length);
  assert.equal((await play.owned()).length, 1);
  assert.equal((await play.buy('coins_600')).status, 'cancelled', 'a failed purchase is not retried (the order, if paid, returns through owned)');
  assert.deepEqual(f.log.filter(entry => entry.startsWith('purchaseProduct')), ['purchaseProduct open', 'purchaseProduct disconnected']);
});

test('a call the plugin never answers times out and frees the queue', async () => {
  const f = sharedClientPlugin(), play = createPlayBilling(f.plugin, fast);
  f.hang('getProducts');
  const prices = play.prices().then(() => 'priced', () => 'failed');
  const owned = play.owned();
  assert.equal((await owned).length, 1, 'restore still answers after the stuck query gives up');
  assert.equal(await prices, 'failed', 'the stuck query reports a failure (the shop shows 暂不可用 and asks again next visit)');
  f.unhang('getProducts');
  assert.equal(Object.keys(await play.prices()).length, PRODUCTS.length);
});

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('a purchase still unanswered once the game is back is given up, and the shop and restore go on (callback lost)', async () => {
  const f = sharedClientPlugin(), play = createPlayBilling(f.plugin, { ...fast, purchaseMs: 5_000 });
  f.plugin.purchaseProduct = () => { f.log.push('purchaseProduct open'); return new Promise(() => undefined); };
  const started = Date.now(), buying = play.buy('coins_600');
  await wait(10);
  play.foreground?.(false); play.foreground?.(true);
  // Back in the game the shop asks owned purchases at once; that waits for the purchase, which is given up after lostMs.
  const owned = play.owned();
  assert.equal((await buying).status, 'cancelled');
  assert.ok(Date.now() - started < 1_000, 'given up a moment after the return, not after purchaseMs');
  assert.equal((await owned).length, 1, 'the order is found by owned()');
});

test('covered again before the grace ends (Play\'s screen came back), the purchase keeps waiting for its answer', async () => {
  const f = sharedClientPlugin(), play = createPlayBilling(f.plugin, fast);
  let answer: (tx: unknown) => void = () => undefined;
  f.plugin.purchaseProduct = (({ productIdentifier }: { productIdentifier: string }) => new Promise(resolve => {
    answer = () => resolve({ productIdentifier, purchaseToken: 'late', purchaseState: '1', isAcknowledged: false });
  })) as typeof f.plugin.purchaseProduct;
  const buying = play.buy('coins_600');
  await wait(5);
  play.foreground?.(true); await wait(10); play.foreground?.(false);
  await wait(fast.lostMs * 3);
  answer(null);
  assert.equal((await buying).status, 'purchased');
});

test('an answer that comes promptly after the return is kept; a later return does not touch the next purchase', async () => {
  const f = sharedClientPlugin({ purchaseProduct: 10 }), play = createPlayBilling(f.plugin, fast);
  const buying = play.buy('coins_600');
  play.foreground?.(true);
  assert.equal((await buying).status, 'purchased');
  await wait(fast.lostMs * 2);
  assert.equal((await play.buy('coins_3400')).status, 'purchased', 'the earlier grace timer was cleared');
});
