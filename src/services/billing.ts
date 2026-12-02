/**
 * Google Play Billing for the store app (Capacitor + @capgo/native-purchases, docs/MOBILE.md), reached through the
 * native bridge like AdMob. Purchases are never auto-finished: the game saves the grant first, then calls finish()
 * (consume or acknowledge). Anything paid but not yet granted shows up again in owned() and is granted then.
 */
import { onSale, PRODUCTS, productDef, type BillingGateway, type BuyResult, type ProductId, type Purchase, type StorePrice } from './purchases.ts';

type Tx = { productIdentifier?: string; purchaseToken?: string; transactionId?: string; purchaseState?: string; isAcknowledged?: boolean };
type PurchasesPlugin = {
  getProducts(options: { productIdentifiers: string[]; productType?: string }): Promise<{ products: { identifier: string; price: number; priceString: string }[] }>;
  purchaseProduct(options: { productIdentifier: string; productType?: string; quantity?: number; isConsumable?: boolean; autoAcknowledgePurchases?: boolean }): Promise<Tx>;
  getPurchases(options?: { productType?: string }): Promise<{ purchases: Tx[] }>;
  consumePurchase(options: { purchaseToken: string }): Promise<void>;
  acknowledgePurchase(options: { purchaseToken: string }): Promise<void>;
};

export function nativePurchases(): PurchasesPlugin | null {
  const cap = (globalThis as any).Capacitor;
  try { return cap?.isNativePlatform?.() && cap.Plugins?.NativePurchases ? cap.Plugins.NativePurchases as PurchasesPlugin : null; } catch { return null; }
}

/** Play reports purchaseState "1" = purchased, "2" = pending. */
function toPurchase(tx: Tx): Purchase | null {
  const token = tx.purchaseToken ?? tx.transactionId;
  if (!tx.productIdentifier || !token) return null;
  return { productId: tx.productIdentifier, token, state: tx.purchaseState === '1' ? 'purchased' : 'pending', acknowledged: tx.isAcknowledged === true };
}

/**
 * The plugin keeps one shared BillingClient: every call opens a new one and closes whatever is open, and every call
 * closes the shared one when it finishes. Two calls at once cut each other off (Play 503 on a Redmi: getProducts was
 * answered -1 "Service connection is disconnected" because getPurchases started 1 ms later), so each call waits for
 * the one before to settle. A query that still fails (Play can drop the connection by itself) is asked once more.
 */
export const PLAY_TIMEOUTS = { queryMs: 30_000, purchaseMs: 300_000, retryMs: 400, lostMs: 4_000 };

export function createPlayBilling(plugin: PurchasesPlugin, timing = PLAY_TIMEOUTS): BillingGateway {
  let busy = false;
  let queue: Promise<unknown> = Promise.resolve();
  let lose: (() => void) | null = null, lostTimer: ReturnType<typeof setTimeout> | undefined;
  const inTurn = <T>(task: () => Promise<T>, ms: number): Promise<T> => {
    const run = queue.then(() => new Promise<T>((resolve, reject) => {
      // A call the plugin never answers must not hold the queue forever; the next call closes its client anyway.
      const timer = setTimeout(() => reject(new Error('Play billing call timed out')), ms);
      task().then(resolve, reject).finally(() => clearTimeout(timer));
    }));
    queue = run.catch(() => undefined);
    return run;
  };
  const query = async <T>(task: () => Promise<T>): Promise<T> => {
    try { return await inTurn(task, timing.queryMs); } catch {
      await new Promise(resolve => setTimeout(resolve, timing.retryMs));
      return inTurn(task, timing.queryMs);
    }
  };
  return {
    async prices() {
      const { products } = await query(() => plugin.getProducts({ productIdentifiers: PRODUCTS.map(p => p.id), productType: 'inapp' }));
      const out: Partial<Record<ProductId, StorePrice>> = {};
      for (const p of products ?? []) if (onSale(p.identifier) && p.priceString) out[p.identifier as ProductId] = { price: p.priceString, amount: Number(p.price) || 0 };
      return out;
    },
    async buy(id): Promise<BuyResult> {
      if (busy) return { status: 'cancelled' };
      busy = true;
      try {
        // Never retried: a second purchase dialog is the player's choice.
        const tx = await inTurn(() => new Promise<Tx>((resolve, reject) => {
          lose = () => reject(new Error('no answer after the game came back'));
          plugin.purchaseProduct({ productIdentifier: id, productType: 'inapp', quantity: 1, isConsumable: false, autoAcknowledgePurchases: false }).then(resolve, reject);
        }).finally(() => { lose = null; clearTimeout(lostTimer); }), timing.purchaseMs);
        const purchase = toPurchase(tx);
        if (!purchase) return { status: 'cancelled' };
        return purchase.state === 'purchased' ? { status: 'purchased', purchase } : { status: 'pending' };
      } catch (error) {
        // The plugin rejects a pending payment with this message; user cancels and errors carry no reward either way.
        // Anything paid but unanswered or answered "cancelled" (Play 505: USER_CANCELED for a paid order) comes back
        // through owned(), which the game asks again after every purchase it did not deliver.
        return /pending/i.test(String((error as Error)?.message ?? error)) ? { status: 'pending' } : { status: 'cancelled' };
      } finally { busy = false; }
    },
    authoritative: true,
    async owned() {
      const { purchases } = await query(() => plugin.getPurchases({ productType: 'inapp' }));
      // No list is no answer (never "owns nothing"): a revoke of No Ads follows only real answers (Codex review #16).
      if (!Array.isArray(purchases)) throw new Error('no purchase list');
      return purchases.map(toPurchase).filter((p): p is Purchase => p !== null);
    },
    async finish(purchase) {
      const def = productDef(purchase.productId);
      if (!def || purchase.state !== 'purchased') return;
      // Safe to repeat: the grant is keyed by the order token, and a finished order no longer shows in owned().
      if (def.consumable) await query(() => plugin.consumePurchase({ purchaseToken: purchase.token }));
      else if (!purchase.acknowledged) await query(() => plugin.acknowledgePurchase({ purchaseToken: purchase.token }));
    },
    foreground(active) {
      clearTimeout(lostTimer);
      // Play's purchase screen covers the game; once the game is in front again its answer follows at once. One that
      // never comes would hold every other call for purchaseMs, so it is given up and owned() finds the order.
      if (!active || !lose) return;
      const giveUp = lose;
      lostTimer = setTimeout(() => { if (lose === giveUp) giveUp(); }, timing.lostMs);
    },
  };
}

/** Browser preview only: USD prices, every purchase succeeds at once. */
export function createPreviewBilling(): BillingGateway {
  let next = 0;
  const open: Purchase[] = [];
  return {
    async prices() { return Object.fromEntries(PRODUCTS.map(p => [p.id, { price: `$${p.usd.toFixed(2)}`, amount: p.usd }])); },
    async buy(id) {
      const purchase: Purchase = { productId: id, token: `preview-${Date.now()}-${next++}`, state: 'purchased', acknowledged: false };
      open.push(purchase);
      return { status: 'purchased', purchase };
    },
    async owned() { return open.map(p => ({ ...p })); },
    async finish(purchase) {
      const i = open.findIndex(p => p.token === purchase.token);
      if (i < 0) return;
      if (productDef(purchase.productId)?.consumable) open.splice(i, 1); else open[i].acknowledged = true;
    },
  };
}
