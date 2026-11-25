/**
 * Daily tasks (docs/SYSTEMS.md §7): three small goals a day, picked from the date so every player gets the same set,
 * each paying coins; finishing all three opens a chest that a rewarded video can double.
 * Pure: the caller applies the returned rewards (meta.ts applyReward) and saves.
 */
export type TaskKind = 'lines' | 'wins' | 'booster' | 'stars3' | 'combo' | 'endless' | 'games';
import { N } from '../i18n/index.ts';

export type TaskDef = { kind: TaskKind; target: number; label: string };
/** Labels are i18n keys ({0} = target); the translations use the plural forms of these targets, so recheck them when a target changes. */
export const TASK_POOL: Readonly<Record<TaskKind, TaskDef>> = {
  lines: { kind: 'lines', target: 30, label: N('消除 {0} 行或列') },
  wins: { kind: 'wins', target: 2, label: N('闯关成功 {0} 次') },
  booster: { kind: 'booster', target: 1, label: N('使用 {0} 次道具') },
  stars3: { kind: 'stars3', target: 1, label: N('三星过关 {0} 次') },
  combo: { kind: 'combo', target: 3, label: N('打出 {0} 次连消') },
  endless: { kind: 'endless', target: 1500, label: N('无尽挑战一局得 {0} 分') },
  games: { kind: 'games', target: 3, label: N('玩 {0} 局') },
};
export const TASK_COINS = 50;
export const TASK_CHEST = Object.freeze({ coins: 100, bomb: 1 });

export type TaskDay = { date: string; progress: number[]; claimed: boolean[]; chest: boolean };

/** One easy task (lines or games) plus two of the rest, fixed by the date. */
export function tasksFor(date: string): TaskDef[] {
  let h = 2166136261;
  for (const ch of date) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const easy: TaskKind[] = ['lines', 'games'], rest: TaskKind[] = ['wins', 'booster', 'stars3', 'combo', 'endless'];
  const first = easy[h % easy.length];
  const a = rest[(h >>> 3) % rest.length], b = rest.filter(k => k !== a)[(h >>> 7) % (rest.length - 1)];
  return [first, a, b].map(kind => TASK_POOL[kind]);
}

const fresh = (date: string): TaskDay => ({ date, progress: [0, 0, 0], claimed: [false, false, false], chest: false });

export function sanitizeTasks(value: unknown, today: string): TaskDay {
  const r = value && typeof value === 'object' ? value as Partial<TaskDay> : {};
  if (r.date !== today) return fresh(today);
  const defs = tasksFor(today);
  const progress = defs.map((d, i) => { const v = Array.isArray(r.progress) ? r.progress[i] : 0; return Number.isSafeInteger(v) && (v as number) > 0 ? Math.min(d.target, v as number) : 0; });
  const claimed = defs.map((d, i) => Array.isArray(r.claimed) && r.claimed[i] === true && progress[i] >= d.target);
  return { date: today, progress, claimed, chest: r.chest === true && claimed.every(Boolean) };
}

/**
 * Records play. `amount` adds for counters; for 'endless' it is one game's score and only counts when it reaches the
 * target (a single run, not a sum). Returns the same object when nothing changed.
 */
export function recordTask(day: TaskDay, kind: TaskKind, amount = 1): TaskDay {
  const defs = tasksFor(day.date);
  let changed = false;
  const progress = day.progress.map((v, i) => {
    const d = defs[i];
    if (d.kind !== kind || v >= d.target || !(amount > 0)) return v;
    changed = true;
    return kind === 'endless' ? (amount >= d.target ? d.target : v) : Math.min(d.target, v + Math.floor(amount));
  });
  return changed && progress.some((v, i) => v !== day.progress[i]) ? { ...day, progress } : day;
}

export function claimTask(day: TaskDay, index: number): { day: TaskDay; coins: number } | null {
  const d = tasksFor(day.date)[index];
  if (!d || day.claimed[index] || day.progress[index] < d.target) return null;
  return { day: { ...day, claimed: day.claimed.map((c, i) => c || i === index) }, coins: TASK_COINS };
}

export const chestReady = (day: TaskDay) => !day.chest && day.claimed.every(Boolean);
export function claimChest(day: TaskDay): TaskDay | null { return chestReady(day) ? { ...day, chest: true } : null; }
/** Anything to collect: drives the red dot on the home entry. */
export const tasksBadge = (day: TaskDay) => chestReady(day) || tasksFor(day.date).some((d, i) => !day.claimed[i] && day.progress[i] >= d.target);
