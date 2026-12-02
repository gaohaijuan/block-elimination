/**
 * Real-money store items (docs/SYSTEMS.md §5). Prices always come from the store (Google Play's localized strings);
 * `usd` is only the default price entered in Play Console and the browser preview's stand-in.
 * Grants are pure and keyed by purchase token, so a purchase that is reported twice (the buy call, then the
 * startup reconcile before it was consumed) is granted once.
 */
import { ledgerProducts, sanitizeEconomy, trimLedger, type EconomyState, type InventoryKind, type PurchaseLedger } from './economy.ts';

export type ProductId = 'coins_600' | 'coins_3400' | 'coins_7500' | 'coins_15500' | 'coins_41500' | 'coins_89000' | 'super_pack' | 'no_ads';
export type ProductDef = {
  id: ProductId;
  coins: number;
  items?: Readonly<Partial<Record<InventoryKind, number>>>;
  /** Consumed after granting (can be bought again); otherwise acknowledged and restored from the store. */
  consumable: boolean;
  usd: number;
};
export const PRODUCTS: readonly ProductDef[] = [
  { id: 'coins_600', coins: 600, consumable: true, usd: 0.99 },
  { id: 'coins_3400', coins: 3400, consumable: true, usd: 4.99 },
  { id: 'coins_7500', coins: 7500, consumable: true, usd: 9.99 },
  { id: 'coins_15500', coins: 15500, consumable: true, usd: 19.99 },
  // New-player offer (SUPER_PACK_HOURS after the first launch), one per save: consumed like coins and hidden once
  // bought, so nothing is granted twice on restore.
  { id: 'super_pack', coins: 3000, items: { hint: 5, rotate: 5, refresh: 5, bomb: 3, bulldozer: 3 }, consumable: true, usd: 4.99 },
  // Rewarded entries pay out at once without a video (the game shows no interstitials since 1.1.1; before, No Ads
  // also turned those off). Restored from the store on a new install.
  { id: 'no_ads', coins: 0, consumable: false, usd: 3.99 },
];
/**
 * Taken off sale (user 2026-11-29: no $49.99 / $99.99 tiers; deactivated in Play Console too). Never shown or priced,
 * but an order already paid for one (bought before, or still pending) is still granted and finished.
 */
export const RETIRED: readonly ProductDef[] = [
  { id: 'coins_41500', coins: 41500, consumable: true, usd: 49.99 },
  { id: 'coins_89000', coins: 89000, consumable: true, usd: 99.99 },
];
export const COIN_PACKS = PRODUCTS.filter(p => p.id.startsWith('coins_'));
export const SUPER_PACK_HOURS = 72;
/** Milliseconds left on the new-player Super Pack offer (0 = over). */
export const superPackLeft = (firstSeenAt: number, now: number) => Math.max(0, firstSeenAt + SUPER_PACK_HOURS * 3600_000 - now);
/** Any product an order may be for, on sale or retired. */
export const productDef = (id: unknown) => PRODUCTS.find(p => p.id === id) ?? RETIRED.find(p => p.id === id) ?? null;
/** Products on sale (shown, priced and buyable). */
export const onSale = (id: unknown) => PRODUCTS.some(p => p.id === id);

/** A store price: the localized display string and the amount in the store's currency. */
export type StorePrice = { price: string; amount: number };
export type Purchase = { productId: string; token: string; state: 'purchased' | 'pending'; acknowledged: boolean };
/** 'cancelled' also covers an answer that was lost or wrong (Play can report USER_CANCELED for a paid order): the game
 * asks owned() again after any purchase it did not deliver. */
export type BuyResult = { status: 'purchased'; purchase: Purchase } | { status: 'pending' | 'cancelled' | 'unavailable' };
export interface BillingGateway {
  /** Localized prices by product id; products the store doesn't return are missing (not buyable). */
  prices(): Promise<Partial<Record<ProductId, StorePrice>>>;
  buy(id: ProductId): Promise<BuyResult>;
  /** Completed purchases not yet consumed, acknowledged non-consumables, and pending ones. */
  owned(): Promise<Purchase[]>;
  /** Consume (consumables) or acknowledge (others). Call only after the grant is saved. */
  finish(purchase: Purchase): Promise<void>;
  /**
   * owned() lists every non-consumable the Play account still owns (Play Billing), so a No Ads order missing from it
   * was refunded or revoked (checkNoAds). Unset for the browser preview, whose orders live only in memory.
   */
  authoritative?: boolean;
  /**
   * Store app: the game's own screen is in front again (true) or covered (false). A purchase still unanswered a moment
   * after the game is back lost its answer (Play's screen has closed); it is given up and the order is found by owned().
   */
  foreground?(active: boolean): void;
}

/** The ledger with its tokens trimmed to `open` and the newest finished ones, and products kept only for those. */
function ledger(purchases: PurchaseLedger, tokens: readonly string[], open: readonly string[], products = purchases.products): PurchaseLedger {
  const kept = trimLedger(tokens, open), known = ledgerProducts(products, kept);
  return { tokens: kept, ...(open.length ? { open: [...open] } : {}), ...(known ? { products: known } : {}), noAds: purchases.noAds, superPack: purchases.superPack, ...(purchases.noAdsGone ? { noAdsGone: purchases.noAdsGone } : {}) };
}

/** The order is in the ledger: granted and saved before. */
export const hasPurchase = (economy: EconomyState, token: string) => sanitizeEconomy(economy).purchases.tokens.includes(token);

/** Applies a completed purchase; null when it was already granted, is pending or unknown. */
export function grantPurchase(economy: EconomyState, purchase: Purchase): EconomyState | null {
  const def = productDef(purchase.productId);
  if (!def || purchase.state !== 'purchased' || typeof purchase.token !== 'string' || !purchase.token) return null;
  const state = sanitizeEconomy(economy);
  if (state.purchases.tokens.includes(purchase.token)) return null;
  state.coins = Math.min(Number.MAX_SAFE_INTEGER, state.coins + def.coins);
  for (const [kind, count] of Object.entries(def.items ?? {}) as [InventoryKind, number][])
    state.inventory[kind] = Math.min(Number.MAX_SAFE_INTEGER, state.inventory[kind] + count);
  if (def.id === 'no_ads') state.purchases.noAds = true;
  if (def.id === 'super_pack') state.purchases.superPack = true;
  // Recorded with its product, so a restore of a copy that never had it can grant it again (cloud-save.ts withLedger).
  state.purchases = ledger(state.purchases, [...state.purchases.tokens, purchase.token], [...(state.purchases.open ?? []), purchase.token], { ...state.purchases.products, [purchase.token]: def.id });
  return state;
}

/**
 * Play lists an order this ledger already granted: keep it open until finish() succeeds when `reopen` (an order granted
 * by 0.9.1 or earlier is only in `tokens` and would otherwise age out), and record its product when the ledger lacks it
 * (granted before 1.0.3, e.g. by 801), saved before it is finished, so a restore of a copy from before the purchase can
 * grant it again (cloud-save.ts withLedger; Codex review 12-01, #4: 801 granted 600, 1.1.x consumed it, a restore of the
 * backup from before left 50 coins and the token marked paid). Null when there is nothing to change.
 */
export function reopenPurchase(economy: EconomyState, token: string, productId?: string, reopen = true): EconomyState | null {
  const state = sanitizeEconomy(economy), open = state.purchases.open ?? [];
  if (!state.purchases.tokens.includes(token)) return null;
  const def = productId ? productDef(productId) : undefined;
  const opening = reopen && !open.includes(token), naming = !!def && !state.purchases.products?.[token];
  if (!opening && !naming) return null;
  state.purchases = ledger(state.purchases, state.purchases.tokens, opening ? [...open, token] : open, naming ? { ...state.purchases.products, [token]: def!.id } : state.purchases.products);
  return state;
}

/** Play lists No Ads as owned on an order already in the ledger (one recorded before 1.0.3, after a revoke): on again. */
export function restoreNoAds(economy: EconomyState): EconomyState | null {
  const state = sanitizeEconomy(economy);
  if (state.purchases.noAds) return null;
  state.purchases = { ...state.purchases, noAds: true };
  return state;
}

/** The order was consumed or acknowledged: no longer open, it may age out of the ledger. Null when it was not open. */
export function closePurchase(economy: EconomyState, token: string): EconomyState | null {
  const state = sanitizeEconomy(economy), open = state.purchases.open ?? [];
  if (!open.includes(token)) return null;
  const rest = open.filter(t => t !== token);
  state.purchases = ledger(state.purchases, state.purchases.tokens, rest);
  return state;
}

/** How long No Ads must stay missing from Play before it is taken back: one more check at least this much later. */
export const NO_ADS_REVOKE_MS = 3600_000;

/**
 * A refunded or revoked No Ads order (owner 2026-11-30, 1.2.0): Play stops listing it among owned purchases. Taken back
 * only when a successful check lists no No Ads order (bought or pending) twice, at least NO_ADS_REVOKE_MS apart, so a
 * one-off empty answer never costs a buyer the unlock; listed again in between, the clock is cleared. Null when nothing
 * changes; `revoked` when noAds was turned off now.
 */
export function checkNoAds(economy: EconomyState, owned: readonly Purchase[], now: number): { economy: EconomyState; revoked: boolean } | null {
  const state = sanitizeEconomy(economy), bought = state.purchases;
  const listed = owned.some(p => p.productId === 'no_ads');
  if (!bought.noAds || listed) {
    if (bought.noAdsGone === undefined) return null;
    delete bought.noAdsGone;
    return { economy: state, revoked: false };
  }
  if (bought.noAdsGone === undefined || bought.noAdsGone > now) { bought.noAdsGone = now; return { economy: state, revoked: false }; }
  if (now - bought.noAdsGone < NO_ADS_REVOKE_MS) return null;
  bought.noAds = false;
  delete bought.noAdsGone;
  return { economy: state, revoked: true };
}

/**
 * Extra coins over the smallest pack at the store's real prices, rounded down to a multiple of 5 so the label
 * never claims more than the player gets; null when it can't be computed or is under 5%.
 */
export function coinBonus(def: ProductDef, prices: Partial<Record<ProductId, StorePrice>>): number | null {
  const base = prices.coins_600, own = prices[def.id];
  if (def.id === 'coins_600' || !base || !own || !(base.amount > 0) || !(own.amount > 0)) return null;
  const ratio = (def.coins / own.amount) / (600 / base.amount);
  const bonus = Math.floor((ratio - 1) * 100 / 5 + 1e-9) * 5;
  return bonus >= 5 ? bonus : null;
}
