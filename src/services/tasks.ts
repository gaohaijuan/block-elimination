/**
 * Daily tasks (docs/SYSTEMS.md §7): five small goals a day, picked from the date so every player gets the same set,
 * each paying coins. Pure: the caller applies the returned rewards (meta.ts applyReward) and saves.
 */
export type TaskKind = 'lines' | 'wins' | 'booster' | 'stars3' | 'combo' | 'endless' | 'games' | 'place' | 'double' | 'score' | 'checkin';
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
  place: { kind: 'place', target: 40, label: N('放置 {0} 个方块') },
  double: { kind: 'double', target: 2, label: N('两行消除 {0} 次') },
  score: { kind: 'score', target: 3000, label: N('累计得 {0} 分') },
  checkin: { kind: 'checkin', target: 1, label: N('完成每日签到') },
};
/** Coins per finished task (user 2026-11-29: 50 made the ×3 video pay too much; 20, so 60 with the video). */
export const TASK_COINS = 20;
/** A finished task can instead be claimed after a rewarded video for this many times the coins. */
export const TASK_VIDEO_TIMES = 3;
export const TASKS_PER_DAY = 5;

/** `kinds` names the day's tasks, so a record saved under another pool (an older version) reads as a fresh day. */
export type TaskDay = { date: string; kinds: TaskKind[]; progress: number[]; claimed: boolean[] };

/** One easy task, one counted over the day (lines or points), and three of the rest, fixed by the date. */
export function tasksFor(date: string): TaskDef[] {
  let h = 2166136261;
  for (const ch of date) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const easy: TaskKind[] = ['games', 'place', 'checkin'], steady: TaskKind[] = ['lines', 'score'];
  const rest: TaskKind[] = ['wins', 'booster', 'stars3', 'combo', 'endless', 'double'];
  const picked: TaskKind[] = [easy[h % easy.length], steady[(h >>> 2) % steady.length]];
  for (let shift = 4; picked.length < TASKS_PER_DAY; shift += 4) {
    const left = rest.filter(k => !picked.includes(k));
    picked.push(left[(h >>> shift) % left.length]);
  }
  return picked.map(kind => TASK_POOL[kind]);
}

const fresh = (date: string): TaskDay => ({ date, kinds: tasksFor(date).map(d => d.kind), progress: Array(TASKS_PER_DAY).fill(0), claimed: Array(TASKS_PER_DAY).fill(false) });

export function sanitizeTasks(value: unknown, today: string): TaskDay {
  const r = value && typeof value === 'object' ? value as Partial<TaskDay> : {};
  const defs = tasksFor(today);
  if (r.date !== today || !Array.isArray(r.kinds) || r.kinds.length !== defs.length || defs.some((d, i) => r.kinds![i] !== d.kind)) return fresh(today);
  const progress = defs.map((d, i) => { const v = Array.isArray(r.progress) ? r.progress[i] : 0; return Number.isSafeInteger(v) && (v as number) > 0 ? Math.min(d.target, v as number) : 0; });
  const claimed = defs.map((d, i) => Array.isArray(r.claimed) && r.claimed[i] === true && progress[i] >= d.target);
  return { date: today, kinds: defs.map(d => d.kind), progress, claimed };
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

/** Display order: done and waiting to be claimed, then claimed, then the rest; the day's own order within each. */
export function taskOrder(day: TaskDay): number[] {
  const defs = tasksFor(day.date), rank = (i: number) => day.claimed[i] ? 1 : day.progress[i] >= defs[i].target ? 0 : 2;
  return defs.map((_, i) => i).sort((a, b) => rank(a) - rank(b) || a - b);
}
/** Anything to collect: drives the red dot on the home entry. */
export const tasksBadge = (day: TaskDay) => tasksFor(day.date).some((d, i) => !day.claimed[i] && day.progress[i] >= d.target);
