/**
 * Coins in and out for the yard (docs/YARD.md §2–3), simulated day by day for many players, with the game's own
 * reward numbers (level stars, check-in, free coins, daily tasks) and the level pass rates from the game-tuner audit.
 * Two kinds of player: one who never watches videos, one who takes every video doubling. Each buys the yard's basic
 * styles in price order as soon as the coins allow; the table says on which day each area is filled.
 *   node scripts/yard-economy-sim.mjs [audit json ...]   (default: /home/dev/game-tuner-work/out/be/audit_b*.json)
 * Assumptions (stated in the output): 8–12 tries a day (15–20 minutes), stars on a win 3★ 40% / 2★ 40% / 1★ 20%
 * (about 25 coins a first win, docs/YARD.md §2), boosters and stamina take 25% of the coins earned (10% with videos,
 * which pay boosters too), all five daily tasks done.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { CHECKIN_REWARDS, FREE_COINS, FREE_COIN_DAILY } from '../src/services/meta.ts';
import { TASK_COINS, TASK_VIDEO_TIMES } from '../src/services/tasks.ts';
import { YARD_AREAS } from '../src/config/yard.ts';
import { LEVELS } from '../src/core/levels.ts';

const STAR_COINS = [0, 10, 15, 40];   // economy.ts TOTAL_COINS: the total a level pays at 0–3 stars (first time / better)
const PLAYERS = 400, DAYS = 150, TASKS = 5;
const files = process.argv.slice(2).length ? process.argv.slice(2)
  : readdirSync('/home/dev/game-tuner-work/out/be').filter(f => /^audit_b\d+\.json$/.test(f)).map(f => path.join('/home/dev/game-tuner-work/out/be', f));
// Pass rate per level: the casual bot's wins, merged over the batches.
const pass = new Map();
for (const f of files) for (const r of JSON.parse(readFileSync(f, 'utf8'))) { const p = pass.get(r.id) ?? [0, 0]; p[0] += r.casual * r.games.casual; p[1] += r.games.casual; pass.set(r.id, p); }
const rate = LEVELS.map(l => { const p = pass.get(l.id); return p ? p[0] / p[1] : .7; });
// Seeded random, so the table is the same every run.
let seed = 20261130; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const stars = () => { const x = rnd(); return x < .4 ? 3 : x < .8 ? 2 : 1; };
// The areas open in order, so buying goes area by area, cheapest place first inside each.
// YARD_SCALE=pond:0.8,pavilion:0.5 tries other prices (what-if) without touching the game.
const scale = Object.fromEntries((process.env.YARD_SCALE ?? '').split(',').filter(Boolean).map(x => { const [k, v] = x.split(':'); return [k, Number(v)]; }));
const order = YARD_AREAS.flatMap(a => a.places.map(p => ({ area: a.id, price: Math.round(p.price * (scale[a.id] ?? 1)) })));

function player(video) {
  let coins = 0, level = 0, next = 0; const best = new Map(), filled = {};
  for (let day = 1; day <= DAYS && next < order.length; day++) {
    let earned = 0;
    for (let t = 8 + Math.floor(rnd() * 5); t > 0 && level < LEVELS.length; t--) {
      if (rnd() >= rate[level]) continue;
      const s = stars(), had = best.get(level) ?? 0, gain = STAR_COINS[s] - STAR_COINS[had];
      if (gain > 0) { earned += gain * (video ? 2 : 1); best.set(level, s); }
      level++;
    }
    const c = CHECKIN_REWARDS[(day - 1) % 7].coins ?? 0;
    earned += c * (video ? 2 : 1) + TASKS * TASK_COINS * (video ? TASK_VIDEO_TIMES : 1) + (video ? FREE_COINS * FREE_COIN_DAILY : 0);
    coins += earned * (video ? .9 : .75);
    while (next < order.length && coins >= order[next].price) {
      coins -= order[next].price; next++;
      const area = order[next - 1].area;
      if (next === order.length || order[next].area !== area) filled[area] = day;
    }
  }
  return filled;
}
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const rows = [];
for (const [name, video] of [['不看视频', false], ['常看视频', true]]) {
  const runs = Array.from({ length: PLAYERS }, () => player(video));
  for (const a of YARD_AREAS) {
    const days = runs.map(r => r[a.id] ?? Infinity);
    rows.push({ name, area: a.id, p25: q(days, .25), median: q(days, .5), p75: q(days, .75) });
  }
}
console.log(`金币模拟:${PLAYERS} 人 × 2 类,关卡过关率取自 ${files.length} 批体检;假设见脚本开头。`);
console.log('| 玩家 | 区 | 摆满基础款(天,25% / 中位 / 75%) |\n|---|---|---|');
for (const r of rows) console.log(`| ${r.name} | ${r.area} | ${r.p25} / ${r.median} / ${r.p75} |`);
