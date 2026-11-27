import { sanitizeEconomy, type EconomyState, type InventoryKind } from './economy.ts';
import { sanitizeTasks, type TaskDay } from './tasks.ts';

/** Stamina, daily check-in and shop limits (docs/SYSTEMS.md). Pure functions; `now` is epoch ms. */
export const META_STORAGE_KEY = 'wood-blocks.meta.v1';
export const STAMINA_MAX = 5;
export const STAMINA_CAP = 99;
export const STAMINA_MS = 10 * 60 * 1000;
export const STAMINA_REFILL_PRICE = 300;
export const PACK_PRICE = 300;
export const PACK_CONTENTS: Readonly<Partial<Record<InventoryKind, number>>> = { hint: 3, rotate: 3, refresh: 3 };
export const FREE_COINS = 50;
export const FREE_COIN_DAILY = 3;

export type Reward = { coins?: number; stamina?: number } & Partial<Record<InventoryKind, number>>;
export const CHECKIN_REWARDS: readonly Reward[] = [
  { coins: 50 }, { hint: 1 }, { coins: 100 }, { stamina: 2 }, { rotate: 1 }, { coins: 200 },
  { coins: 300, hint: 1, rotate: 1, refresh: 1, bomb: 1 },
];

export type MetaState = {
  version: 1;
  stamina: number;
  /** When the next regeneration interval started; ignored while stamina is full. */
  staminaAt: number;
  /** Claims in the current 7-day cycle (0–7). */
  checkinDay: number;
  checkinDate: string;
  packBought: boolean;
  freeCoinDate: string;
  freeCoinUsed: number;
  lastHomeDate: string;
  /** First launch (epoch ms): starts the new-player Super Pack window. */
  firstSeenAt: number;
  /** Today's daily tasks (src/services/tasks.ts); another day's record reads as a fresh day. */
  tasks: TaskDay;
};

const int = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, Math.floor(value))) : fallback;
const day = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';

export function dayKey(now: number) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function sanitizeMeta(value: unknown, now: number): MetaState {
  let raw = value as Partial<MetaState> | null;
  if (typeof value === 'string') { try { raw = JSON.parse(value); } catch { raw = null; } }
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    version: 1,
    stamina: int(r.stamina, 0, STAMINA_CAP, STAMINA_MAX),
    staminaAt: int(r.staminaAt, 0, now, now),
    checkinDay: int(r.checkinDay, 0, 7, 0),
    checkinDate: day(r.checkinDate),
    packBought: r.packBought === true,
    freeCoinDate: day(r.freeCoinDate),
    freeCoinUsed: int(r.freeCoinUsed, 0, FREE_COIN_DAILY, 0),
    lastHomeDate: day(r.lastHomeDate),
    firstSeenAt: int(r.firstSeenAt, 0, now, now),
    tasks: sanitizeTasks(r.tasks, dayKey(now)),
  };
}

/** Apply offline/online regeneration up to the cap of 5. */
export function regenStamina(meta: MetaState, now: number): MetaState {
  // Full: nothing to count (using one starts the clock, useStamina); not rewritten on every look (cloud save churn).
  if (meta.stamina >= STAMINA_MAX) return meta;
  const gained = Math.floor(Math.max(0, now - meta.staminaAt) / STAMINA_MS);
  if (!gained) return meta;
  const stamina = Math.min(STAMINA_MAX, meta.stamina + gained);
  return { ...meta, stamina, staminaAt: stamina >= STAMINA_MAX ? now : meta.staminaAt + gained * STAMINA_MS };
}
export function staminaWaitMs(meta: MetaState, now: number) {
  return meta.stamina >= STAMINA_MAX ? 0 : Math.max(0, meta.staminaAt + STAMINA_MS - now);
}
export function useStamina(meta: MetaState, now: number): MetaState | null {
  const m = regenStamina(meta, now);
  if (m.stamina <= 0) return null;
  // Dropping below the cap starts the regeneration clock now.
  return { ...m, stamina: m.stamina - 1, staminaAt: m.stamina >= STAMINA_MAX ? now : m.staminaAt };
}
export function addStamina(meta: MetaState, amount: number, now: number): MetaState {
  const m = regenStamina(meta, now);
  return { ...m, stamina: Math.min(STAMINA_CAP, m.stamina + Math.max(0, Math.floor(amount))) };
}
export function refillStamina(meta: MetaState, economy: EconomyState, now: number) {
  const m = regenStamina(meta, now);
  if (m.stamina >= STAMINA_MAX || economy.coins < STAMINA_REFILL_PRICE) return null;
  const e = sanitizeEconomy(economy);
  e.coins -= STAMINA_REFILL_PRICE;
  return { meta: { ...m, stamina: STAMINA_MAX, staminaAt: now }, economy: e };
}

/** Today's slot in the 7-day cycle (0–6) and whether it was already claimed. */
export function checkinStatus(meta: MetaState, now: number) {
  const claimedToday = meta.checkinDate === dayKey(now);
  const index = claimedToday ? Math.max(0, meta.checkinDay - 1) : meta.checkinDay % 7;
  return { index, claimedToday, claimed: claimedToday ? meta.checkinDay : meta.checkinDay % 7 };
}

export function applyReward(meta: MetaState, economy: EconomyState, reward: Reward, now: number, times = 1) {
  const e = sanitizeEconomy(economy);
  let m = meta;
  for (const [key, value] of Object.entries(reward)) {
    const amount = (value ?? 0) * times;
    if (key === 'coins') e.coins = Math.min(Number.MAX_SAFE_INTEGER, e.coins + amount);
    else if (key === 'stamina') m = addStamina(m, amount, now);
    else e.inventory[key as InventoryKind] = Math.min(Number.MAX_SAFE_INTEGER, e.inventory[key as InventoryKind] + amount);
  }
  return { meta: m, economy: e };
}

export function claimCheckin(meta: MetaState, economy: EconomyState, now: number, double: boolean) {
  const status = checkinStatus(meta, now);
  if (status.claimedToday) return null;
  const result = applyReward(meta, economy, CHECKIN_REWARDS[status.index], now, double ? 2 : 1);
  return { index: status.index, meta: { ...result.meta, checkinDay: status.index + 1, checkinDate: dayKey(now) }, economy: result.economy };
}

export function buyPack(meta: MetaState, economy: EconomyState, now: number) {
  if (meta.packBought || economy.coins < PACK_PRICE) return null;
  const paid = sanitizeEconomy(economy);
  paid.coins -= PACK_PRICE;
  const result = applyReward(meta, paid, PACK_CONTENTS, now);
  return { meta: { ...result.meta, packBought: true }, economy: result.economy };
}

export function freeCoinsLeft(meta: MetaState, now: number) {
  return meta.freeCoinDate === dayKey(now) ? FREE_COIN_DAILY - meta.freeCoinUsed : FREE_COIN_DAILY;
}
export function claimFreeCoins(meta: MetaState, economy: EconomyState, now: number) {
  const left = freeCoinsLeft(meta, now);
  if (left <= 0) return null;
  const result = applyReward(meta, economy, { coins: FREE_COINS }, now);
  return { meta: { ...result.meta, freeCoinDate: dayKey(now), freeCoinUsed: FREE_COIN_DAILY - left + 1 }, economy: result.economy };
}
