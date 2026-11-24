/**
 * Google Play Billing for the store app (Capacitor + @capgo/native-purchases, docs/MOBILE.md), reached through the
 * native bridge like AdMob. Purchases are never auto-finished: the game saves the grant first, then calls finish()
 * (consume or acknowledge). Anything paid but not yet granted shows up again in owned() and is granted then.
 */
import { PRODUCTS, productDef, type BillingGateway, type BuyResult, type ProductId, type Purchase, type StorePrice } from './purchases.ts';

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

export function createPlayBilling(plugin: PurchasesPlugin): BillingGateway {
  let busy = false;
  return {
    async prices() {
      const { products } = await plugin.getProducts({ productIdentifiers: PRODUCTS.map(p => p.id), productType: 'inapp' });
      const out: Partial<Record<ProductId, StorePrice>> = {};
      for (const p of products ?? []) if (productDef(p.identifier) && p.priceString) out[p.identifier as ProductId] = { price: p.priceString, amount: Number(p.price) || 0 };
      return out;
    },
    async buy(id): Promise<BuyResult> {
      if (busy) return { status: 'cancelled' };
      busy = true;
      try {
        const tx = await plugin.purchaseProduct({ productIdentifier: id, productType: 'inapp', quantity: 1, isConsumable: false, autoAcknowledgePurchases: false });
        const purchase = toPurchase(tx);
        if (!purchase) return { status: 'cancelled' };
        return purchase.state === 'purchased' ? { status: 'purchased', purchase } : { status: 'pending' };
      } catch (error) {
        // The plugin rejects a pending payment with this message; user cancels and errors carry no reward either way.
        return /pending/i.test(String((error as Error)?.message ?? error)) ? { status: 'pending' } : { status: 'cancelled' };
      } finally { busy = false; }
    },
    async owned() {
      const { purchases } = await plugin.getPurchases({ productType: 'inapp' });
      return (purchases ?? []).map(toPurchase).filter((p): p is Purchase => p !== null);
    },
    async finish(purchase) {
      const def = productDef(purchase.productId);
      if (!def || purchase.state !== 'purchased') return;
      if (def.consumable) await plugin.consumePurchase({ purchaseToken: purchase.token });
      else if (!purchase.acknowledged) await plugin.acknowledgePurchase({ purchaseToken: purchase.token });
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
