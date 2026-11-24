import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeEconomy } from '../src/services/economy.ts';
import {
  STAMINA_MAX, STAMINA_MS, addStamina, buyPack, checkinStatus, claimCheckin, claimFreeCoins, dayKey, freeCoinsLeft,
  refillStamina, regenStamina, sanitizeMeta, staminaWaitMs, useStamina,
} from '../src/services/meta.ts';

const T0 = new Date(2026, 10, 17, 9, 0, 0).getTime();
const DAY = 24 * 3600 * 1000;

test('stamina: spend from full starts the clock, regenerates every 10 minutes up to 5', () => {
  let m = sanitizeMeta(null, T0);
  assert.equal(m.stamina, STAMINA_MAX);
  m = useStamina(m, T0)!;
  assert.equal(m.stamina, 4);
  assert.equal(staminaWaitMs(m, T0 + 60_000), STAMINA_MS - 60_000);
  for (let i = 0; i < 4; i++) m = useStamina(m, T0)!;
  assert.equal(m.stamina, 0);
  assert.equal(useStamina(m, T0), null);
  assert.equal(regenStamina(m, T0 + STAMINA_MS * 2 + 5).stamina, 2);
  assert.equal(regenStamina(m, T0 + STAMINA_MS * 50).stamina, 5, 'offline time never exceeds the cap');
  assert.equal(addStamina(m, 9, T0).stamina, 9, 'rewards may exceed the cap');
});

test('stamina refill costs 300 coins and only when not full', () => {
  const m = { ...sanitizeMeta(null, T0), stamina: 1 };
  const rich = { ...sanitizeEconomy(null), coins: 350 };
  const r = refillStamina(m, rich, T0)!;
  assert.equal(r.meta.stamina, 5);
  assert.equal(r.economy.coins, 50);
  assert.equal(refillStamina(r.meta, r.economy, T0), null);
  assert.equal(refillStamina(m, { ...rich, coins: 299 }, T0), null);
});

test('check-in: one claim per day, gaps do not reset, cycle wraps after day 7, double grants x2', () => {
  let m = sanitizeMeta(null, T0), e = sanitizeEconomy(null);
  const start = e.coins;
  let r = claimCheckin(m, e, T0, false)!;
  assert.equal(r.index, 0);
  assert.equal(r.economy.coins, start + 50);
  assert.equal(claimCheckin(r.meta, r.economy, T0 + 1000, false), null);
  m = r.meta; e = r.economy;
  r = claimCheckin(m, e, T0 + 5 * DAY, true)!;
  assert.equal(r.index, 1, 'a missed week continues from the next day');
  assert.equal(r.economy.inventory.hint, e.inventory.hint + 2);
  m = r.meta; e = r.economy;
  for (let d = 6; d <= 10; d++) { r = claimCheckin(m, e, T0 + d * DAY, false)!; m = r.meta; e = r.economy; }
  assert.equal(r.index, 6);
  assert.equal(checkinStatus(m, T0 + 10 * DAY).claimedToday, true);
  assert.equal(checkinStatus(m, T0 + 11 * DAY).index, 0, 'a new cycle starts after day 7');
});

test('shop: pack once, free coins three times a day', () => {
  let m = sanitizeMeta(null, T0), e = { ...sanitizeEconomy(null), coins: 600 };
  const p = buyPack(m, e, T0)!;
  assert.equal(p.economy.coins, 300);
  assert.equal(p.economy.inventory.rotate, e.inventory.rotate + 3);
  assert.equal(buyPack(p.meta, p.economy, T0), null);
  for (let i = 0; i < 3; i++) { const r = claimFreeCoins(m, e, T0)!; m = r.meta; e = r.economy; }
  assert.equal(e.coins, 750, 'three videos at 50 coins');
  assert.equal(claimFreeCoins(m, e, T0), null);
  assert.equal(freeCoinsLeft(m, T0 + DAY), 3);
});

test('meta sanitizes junk and keeps local day keys', () => {
  const m = sanitizeMeta('{"stamina":-4,"checkinDay":42,"checkinDate":"bad","freeCoinUsed":9}', T0);
  assert.equal(m.stamina, 0); assert.equal(m.checkinDay, 7); assert.equal(m.checkinDate, ''); assert.equal(m.freeCoinUsed, 3);
  assert.equal(dayKey(T0), '2026-11-17');
});
