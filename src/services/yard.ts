/**
 * The yard's rules (docs/YARD.md §8.3): buying a style puts it in, owned styles switch for free, an item's first style
 * costs its price and each further style 1.5 times that; the first time an item goes in gives its reward, every item
 * in gives the "done" reward, each once. Pure functions over a plain state (kept in the economy save, field `yard`).
 */
import { ALL_PIECES, MAX_YARD_PRICE, MORE_STYLE_FACTOR, YARD_DONE_REWARD, YARD_ITEMS, itemDef, pieceOf, type YardItem, type YardPiece, type YardStyle } from '../config/yard.ts';
import type { Reward } from './meta.ts';

export type YardState = {
  /** Styles bought, as `item.style`. */
  owned: readonly string[];
  /** The style in use for each item. */
  placed: Readonly<Partial<Record<YardItem, YardStyle>>>;
  /** Items whose first-time reward was given, and `all` for the "done" reward. */
  claimed: readonly string[];
};

export const emptyYard = (): YardState => ({ owned: [], placed: {}, claimed: [] });
export const isEmptyYard = (state: YardState) => !state.owned.length && !state.claimed.length;
const PIECES = new Set<string>(ALL_PIECES);
/**
 * A saved yard owns nothing it should not: only styles that exist (older test builds' pieces are dropped), a style in
 * use only when owned, and a reward marked given only for an item that is in (`all` only when every item is).
 */
export function sanitizeYard(value: unknown): YardState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyYard();
  const source = value as Record<string, unknown>;
  const owned = [...new Set(Array.isArray(source.owned) ? source.owned.filter((id): id is string => typeof id === 'string' && PIECES.has(id)) : [])];
  const placed: Partial<Record<YardItem, YardStyle>> = {};
  const given = source.placed && typeof source.placed === 'object' && !Array.isArray(source.placed) ? source.placed as Record<string, unknown> : {};
  for (const def of YARD_ITEMS) {
    const style = given[def.id];
    if (def.styles.includes(style as YardStyle) && owned.includes(pieceOf(def.id, style as YardStyle))) placed[def.id] = style as YardStyle;
  }
  const state: YardState = { owned, placed, claimed: [] };
  const claimed = Array.isArray(source.claimed) ? source.claimed : [];
  const kept = YARD_ITEMS.filter(def => claimed.includes(def.id) && placed[def.id]).map(def => def.id as string);
  if (claimed.includes('all') && allIn(state)) kept.push('all');
  return { ...state, claimed: kept };
}
export const owns = (state: YardState, item: YardItem, style: YardStyle) => state.owned.includes(pieceOf(item, style));
/** Items with a style in. */
export const placedCount = (state: YardState) => YARD_ITEMS.filter(def => state.placed[def.id]).length;
export const allIn = (state: YardState) => placedCount(state) === YARD_ITEMS.length;
/** What a style costs now: the item's price while it has none, 1.5 times that once it has one. */
export function priceOf(state: YardState, item: YardItem, style: YardStyle) {
  const def = itemDef(item);
  if (!def?.styles.includes(style)) return 0;
  return def.styles.some(s => owns(state, item, s)) ? Math.min(MAX_YARD_PRICE, Math.round(def.price * MORE_STYLE_FACTOR)) : def.price;
}

export type YardBuy = { ok: true; state: YardState; coins: number; price: number; rewards: Reward[] } | { ok: false; reason: 'owned' | 'coins' | 'unknown' };
/**
 * Buys a style for `coins` and puts it in. The rewards it brings (the item's first time in, then the "done" one when
 * it was the last item) come back to be paid in the same save.
 */
export function buyPiece(state: YardState, coins: number, item: YardItem, style: YardStyle): YardBuy {
  const price = priceOf(state, item, style);
  if (!price) return { ok: false, reason: 'unknown' };
  if (owns(state, item, style)) return { ok: false, reason: 'owned' };
  if (coins < price) return { ok: false, reason: 'coins' };
  let next: YardState = { ...state, owned: [...state.owned, pieceOf(item, style)], placed: { ...state.placed, [item]: style } };
  const rewards: Reward[] = [];
  if (!next.claimed.includes(item)) { rewards.push(itemDef(item).reward); next = { ...next, claimed: [...next.claimed, item] }; }
  if (allIn(next) && !next.claimed.includes('all')) { rewards.push(YARD_DONE_REWARD); next = { ...next, claimed: [...next.claimed, 'all'] }; }
  return { ok: true, price, coins: coins - price, state: next, rewards };
}
/** Puts an owned style in (free); null when it is not owned. */
export function usePiece(state: YardState, item: YardItem, style: YardStyle): YardState | null {
  if (!owns(state, item, style)) return null;
  return state.placed[item] === style ? state : { ...state, placed: { ...state.placed, [item]: style } };
}
/** The cheapest thing still to put in (the home button's red dot and first-steps note), or null when all are in. */
export function cheapestEmpty(state: YardState): number | null {
  const prices = YARD_ITEMS.filter(def => !state.placed[def.id]).map(def => def.price);
  return prices.length ? Math.min(...prices) : null;
}
/** Rewards added together (several can come with one purchase). */
export function sumRewards(list: readonly Reward[]): Reward {
  const total: Record<string, number> = {};
  for (const r of list) for (const [k, n] of Object.entries(r)) total[k] = (total[k] ?? 0) + (n ?? 0);
  return total as Reward;
}
export type { YardPiece };
