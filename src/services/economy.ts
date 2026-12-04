import { LEVELS } from '../core/levels.ts';
import { isEmptyYard, sanitizeYard, type YardState } from './yard.ts';

export type InventoryKind = 'hint' | 'rotate' | 'refresh' | 'bomb' | 'bulldozer';
export type LevelReward = { bestScore: number; stars: number; rewardStars: number };
export type EconomyState = {
  version: 1;
  coins: number;
  inventory: Record<InventoryKind, number>;
  levels: Record<string, LevelReward>;
  claimedRuns: string[];
  doubledRuns: string[];
  pendingDoubles: { runId: string; coins: number }[];
  /** Store purchases (src/services/purchases.ts): tokens already granted, and the one-time unlocks. */
  purchases: PurchaseLedger;
  /** Decorate-the-yard (docs/YARD.md §5): pieces bought, where they stand, rewards given. Left out while empty. */
  yard?: YardState;
};
/**
 * `tokens`: orders granted, the last HISTORY_LIMIT finished ones plus every one still `open` (granted, not yet consumed or
 * acknowledged: Play may report it again however many orders come after, so it never leaves the ledger, however many
 * there are). `open` is left out when empty. An order granted before 0.9.2 (in `tokens` only) is opened again when
 * Play still lists it unfinished (purchases.ts reopenPurchase).
 */
/** `noAdsGone`: when Play was first seen listing no No Ads order while noAds is on (purchases.ts checkNoAds). */
export type PurchaseLedger = { tokens: string[]; open?: string[]; products?: Record<string, string>; noAds: boolean; superPack: boolean; noAdsGone?: number };
/**
 * `products`: the product each order in `tokens` was for, recorded from 1.0.3 on (left out when empty), so a restore of
 * an older copy can grant again an order the copy never had (cloud-save.ts withLedger). Only orders still on record.
 */
export function ledgerProducts(products: unknown, tokens: readonly string[]): Record<string, string> | undefined {
  if (!products || typeof products !== 'object' || Array.isArray(products)) return undefined;
  const out: Record<string, string> = {};
  for (const token of tokens) {
    const id = (products as Record<string, unknown>)[token];
    if (typeof id === 'string' && id.length > 0 && id.length <= 64) out[token] = id;
  }
  return Object.keys(out).length ? out : undefined;
}
export type CompletionReward = {
  state: EconomyState;
  stars: number;
  coinsGranted: number;
  chest: { kind: InventoryKind; count: number } | null;
  canDouble: boolean;
  runId: string;
};

export const ECONOMY_STORAGE_KEY = 'wood-blocks.economy.v1';
export const TOOL_PRICES: Readonly<Record<InventoryKind, number>> = Object.freeze({ hint: 50, rotate: 75, refresh: 100, bomb: 150, bulldozer: 200 });
const INVENTORY_KINDS: readonly InventoryKind[] = ['hint', 'rotate', 'refresh', 'bomb', 'bulldozer'];
const CHEST_KINDS: readonly InventoryKind[] = ['hint', 'rotate', 'refresh'];
const TOTAL_COINS = [0, 10, 15, 40];
const HISTORY_LIMIT = 100;
const validRun = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128 && value === value.trim();
const validToken = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 512;
const nonnegative = (value: unknown, fallback = 0): number => Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : fallback;
const isKind = (kind: unknown): kind is InventoryKind => INVENTORY_KINDS.includes(kind as InventoryKind);
const add = (value: number, increment: number) => Math.min(Number.MAX_SAFE_INTEGER, value + increment);
/** The ledger's tokens: every open one, and the newest HISTORY_LIMIT of the rest, in order. */
export function trimLedger(tokens: readonly string[], open: readonly string[]): string[] {
  const keep = new Set(open), out: string[] = [];
  let room = HISTORY_LIMIT;
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (keep.has(tokens[i])) out.push(tokens[i]);
    else if (room > 0) { room--; out.push(tokens[i]); }
  }
  return out.reverse();
}

/**
 * Whether trimming may have dropped tokens from this ledger: it holds HISTORY_LIMIT tokens or more, open ones included.
 * Tokens leave a ledger only by trimming, which leaves HISTORY_LIMIT behind (0.9.1 and earlier cut the whole list at
 * HISTORY_LIMIT; later ones keep the newest HISTORY_LIMIT finished ones beside the open ones), and nothing makes it
 * shorter again: reopening a finished order (purchases.ts reopenPurchase) moves it to open without removing it (Codex
 * retest of 1.0.1: a trimmed 0.9.4 ledger with one order reopened held 99 finished and 1 open, and counting finished
 * ones only took it for never trimmed). Below that, nothing was ever cut, so a token it lacks was never in it, and since a
 * grant saves its coins and its token together, neither are that order's coins (cloud-save.ts withLedger).
 */
export function mayHaveTrimmed(ledger: PurchaseLedger): boolean {
  return new Set([...ledger.tokens, ...(ledger.open ?? [])]).size >= HISTORY_LIMIT;
}

function initialEconomy(): EconomyState {
  return { version: 1, coins: 0, inventory: { hint: 0, rotate: 0, refresh: 0, bomb: 0, bulldozer: 0 }, levels: {}, claimedRuns: [], doubledRuns: [], pendingDoubles: [], purchases: { tokens: [], noAds: false, superPack: false } };
}

/** Saves own all nested data. Invalid versions start clean and never invent rewards. */
export function sanitizeEconomy(value: unknown): EconomyState {
  try {
    const source = typeof value === 'string' ? JSON.parse(value) : value;
    if (!source || typeof source !== 'object' || Array.isArray(source) || source.version !== 1) return initialEconomy();
    const inventory = source.inventory && typeof source.inventory === 'object' && !Array.isArray(source.inventory)
      ? Object.fromEntries(INVENTORY_KINDS.map(kind => [kind, nonnegative(source.inventory[kind])])) as Record<InventoryKind, number>
      : initialEconomy().inventory;
    const levels: Record<string, LevelReward> = {};
    for (const level of LEVELS) {
      const record = source.levels?.[level.id];
      if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
      const stars = Math.min(3, nonnegative(record.stars));
      levels[level.id] = { bestScore: nonnegative(record.bestScore), stars,
        rewardStars: Math.min(stars, nonnegative(record.rewardStars, stars)) };
    }
    const history = (entries: unknown) => [...new Set(Array.isArray(entries) ? entries.filter(validRun) : [])].slice(-HISTORY_LIMIT) as string[];
    const claimedRuns = history(source.claimedRuns);
    const doubledRuns = history(source.doubledRuns).filter(id => claimedRuns.includes(id));
    const pending = new Map<string, number>();
    if (Array.isArray(source.pendingDoubles)) for (const item of source.pendingDoubles) {
      if (!item || !validRun(item.runId) || !claimedRuns.includes(item.runId) || doubledRuns.includes(item.runId) ||
        !Number.isSafeInteger(item.coins) || item.coins <= 0 || item.coins > 40) continue;
      pending.set(item.runId, item.coins);
    }
    const bought = source.purchases && typeof source.purchases === 'object' ? source.purchases : {};
    const all = [...new Set(Array.isArray(bought.tokens) ? bought.tokens.filter(validToken) : [])] as string[];
    // Never cut: an open order dropped here could be paid again when Play reports it (each is a real unfinished order).
    const open = [...new Set(Array.isArray(bought.open) ? bought.open.filter(validToken) : [])] as string[];
    for (const token of open) if (!all.includes(token)) all.push(token);
    const tokens = trimLedger(all, open), products = ledgerProducts(bought.products, tokens);
    const purchases: PurchaseLedger = { tokens, ...(open.length ? { open } : {}), ...(products ? { products } : {}), noAds: bought.noAds === true, superPack: bought.superPack === true,
      ...(bought.noAds === true && Number.isSafeInteger(bought.noAdsGone) && bought.noAdsGone > 0 ? { noAdsGone: bought.noAdsGone } : {}) };
    const yard = sanitizeYard(source.yard);
    return { version: 1, coins: nonnegative(source.coins), inventory, levels, claimedRuns, doubledRuns,
      pendingDoubles: [...pending].slice(-HISTORY_LIMIT).map(([runId, coins]) => ({ runId, coins })), purchases, ...(isEmptyYard(yard) ? {} : { yard }) };
  } catch { return initialEconomy(); }
}

/** Completion is established by the caller's won state; these are score bands. */
export function rateLevelStars(levelId: string, score: number): number {
  const level = LEVELS.find(entry => entry.id === levelId);
  if (!level || !Number.isSafeInteger(score) || score < 0 || !Array.isArray(level.starScores) || level.starScores.length !== 3 ||
    level.starScores.some(value => !Number.isSafeInteger(value) || value < 0) || level.starScores[1] < level.starScores[0] || level.starScores[2] < level.starScores[1]) return 0;
  return score >= level.starScores[2] ? 3 : score >= level.starScores[1] ? 2 : 1;
}

/** A level's coin total rises 10→15→40; replaying the same star band grants zero. */
export function completeLevel(economy: EconomyState, levelId: string, score: number, runId: string, random: () => number = Math.random): CompletionReward | null {
  const stars = rateLevelStars(levelId, score);
  if (!stars || !validRun(runId)) return null;
  const state = sanitizeEconomy(economy);
  if (state.claimedRuns.includes(runId)) return { state, stars, coinsGranted: 0, chest: null,
    canDouble: state.pendingDoubles.some(entry => entry.runId === runId), runId };
  const previous = state.levels[levelId] ?? { bestScore: 0, stars: 0, rewardStars: 0 };
  const rewardStars = Math.max(previous.rewardStars, stars);
  const earned = TOTAL_COINS[rewardStars] - TOTAL_COINS[previous.rewardStars];
  const nextCoins = add(state.coins, earned), coinsGranted = nextCoins - state.coins;
  state.coins = nextCoins;
  state.levels[levelId] = { bestScore: Math.max(previous.bestScore, score), stars: Math.max(previous.stars, stars), rewardStars };
  state.claimedRuns = [...state.claimedRuns, runId].slice(-HISTORY_LIMIT);
  state.doubledRuns = state.doubledRuns.filter(id => state.claimedRuns.includes(id));
  state.pendingDoubles = state.pendingDoubles.filter(entry => state.claimedRuns.includes(entry.runId));
  if (coinsGranted > 0) state.pendingDoubles.push({ runId, coins: coinsGranted });
  let chest: CompletionReward['chest'] = null;
  if (previous.rewardStars < 3 && rewardStars === 3) {
    const value = random();
    const unit = Number.isNaN(value) ? 0 : Math.max(0, Math.min(1 - Number.EPSILON, value));
    const kind = CHEST_KINDS[Math.floor(unit * CHEST_KINDS.length)];
    state.inventory[kind] = add(state.inventory[kind], 1);
    chest = { kind, count: 1 };
  }
  return { state, stars, coinsGranted, chest, canDouble: coinsGranted > 0, runId };
}

/** Only an explicitly completed ad may call this; each new coin grant doubles once. */
export function doubleReward(economy: EconomyState, runId: string): { state: EconomyState; coinsGranted: number } | null {
  if (!validRun(runId)) return null;
  const state = sanitizeEconomy(economy), pending = state.pendingDoubles.find(entry => entry.runId === runId);
  if (!pending || state.doubledRuns.includes(runId)) return null;
  const nextCoins = add(state.coins, pending.coins), coinsGranted = nextCoins - state.coins;
  state.coins = nextCoins;
  state.pendingDoubles = state.pendingDoubles.filter(entry => entry.runId !== runId);
  state.doubledRuns = [...state.doubledRuns, runId].slice(-HISTORY_LIMIT);
  return { state, coinsGranted };
}

export function consumeInventory(economy: EconomyState, kind: InventoryKind): EconomyState | null {
  if (!isKind(kind)) return null;
  const state = sanitizeEconomy(economy);
  if (state.inventory[kind] <= 0) return null;
  state.inventory[kind]--;
  return state;
}

/** Grants must be called only after a completed ad or another established reward. */
export function grantInventory(economy: EconomyState, kind: InventoryKind, count = 1): EconomyState {
  const state = sanitizeEconomy(economy);
  if (isKind(kind) && Number.isSafeInteger(count) && count > 0) state.inventory[kind] = add(state.inventory[kind], count);
  return state;
}

/** A coin purchase grants one tool and debits its price together, without mutating the save. */
export function purchaseInventory(economy: EconomyState, kind: InventoryKind): EconomyState | null {
  if (!isKind(kind)) return null;
  const state = sanitizeEconomy(economy), price = TOOL_PRICES[kind];
  if (state.coins < price || state.inventory[kind] === Number.MAX_SAFE_INTEGER) return null;
  state.coins -= price;
  state.inventory[kind]++;
  return state;
}
