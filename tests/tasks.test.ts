import test from 'node:test';
import assert from 'node:assert/strict';
import { TASK_POOL, TASKS_PER_DAY, claimTask, recordTask, sanitizeTasks, taskOrder, tasksBadge, tasksFor } from '../src/services/tasks.ts';
import { sanitizeMeta } from '../src/services/meta.ts';

test('each day has five different tasks — an easy one, a day-long counter, three of the rest — the same for everyone', () => {
  const seen = new Set<string>(), kinds = new Set<string>();
  for (let d = 1; d <= 120; d++) {
    const date = `2026-${String((d % 12) + 1).padStart(2, '0')}-${String((d % 28) + 1).padStart(2, '0')}`;
    const defs = tasksFor(date);
    assert.equal(defs.length, TASKS_PER_DAY);
    assert.equal(new Set(defs.map(t => t.kind)).size, TASKS_PER_DAY, date);
    assert.ok(['games', 'place', 'checkin'].includes(defs[0].kind));
    assert.ok(['lines', 'score'].includes(defs[1].kind));
    assert.deepEqual(tasksFor(date), defs);
    seen.add(defs.map(t => t.kind).join()); defs.forEach(t => kinds.add(t.kind));
  }
  assert.ok(seen.size > 10, 'the set varies from day to day');
  assert.deepEqual([...kinds].sort(), Object.keys(TASK_POOL).sort(), 'every task in the pool comes up');
});

/** A date whose tasks include `kind`, for targeted tests. */
const dateWith = (kind: string) => { for (let d = 1; d < 400; d++) { const date = `2027-${String((d % 12) + 1).padStart(2, '0')}-${String((d % 28) + 1).padStart(2, '0')}`; if (tasksFor(date).some(t => t.kind === kind)) return date; } throw new Error(kind); };

test('progress caps at the target; endless needs one run at the target score', () => {
  const date = dateWith('endless'), i = tasksFor(date).findIndex(t => t.kind === 'endless');
  let day = sanitizeTasks(null, date);
  day = recordTask(day, 'endless', TASK_POOL.endless.target - 1);
  assert.equal(day.progress[i], 0, 'a near miss does not count');
  day = recordTask(day, 'endless', TASK_POOL.endless.target + 500);
  assert.equal(day.progress[i], TASK_POOL.endless.target);
  const lines = sanitizeTasks(null, dateWith('lines')), li = tasksFor(lines.date).findIndex(t => t.kind === 'lines');
  assert.equal(recordTask(recordTask(lines, 'lines', 25), 'lines', 25).progress[li], TASK_POOL.lines.target);
  const absent = (Object.keys(TASK_POOL) as (keyof typeof TASK_POOL)[]).find(k => !tasksFor(lines.date).some(t => t.kind === k))!;
  assert.equal(recordTask(lines, absent), lines, 'events for tasks not on today\'s list leave the day untouched');
});

test('claims pay once each, no prize for finishing them all, done tasks listed first, and a new day starts fresh', () => {
  const date = '2026-12-05', defs = tasksFor(date);
  let day = sanitizeTasks(null, date);
  assert.equal(claimTask(day, 0), null, 'not done yet');
  assert.deepEqual(taskOrder(day), [0, 1, 2, 3, 4]);
  day = recordTask(day, defs[3].kind, defs[3].target);
  assert.equal(tasksBadge(day), true);
  assert.deepEqual(taskOrder(day), [3, 0, 1, 2, 4], 'a finished task moves to the top');
  day = recordTask(day, defs[1].kind, defs[1].target);
  const first = claimTask(day, 3)!;
  assert.equal(first.coins, 20, "20 coins a task (user 2026-11-29)");
  assert.equal(claimTask(first.day, 3), null, 'once');
  assert.deepEqual(taskOrder(first.day), [1, 3, 0, 2, 4], 'waiting to be claimed, then claimed, then the rest');
  for (const d of defs) day = recordTask(day, d.kind, d.target);
  for (let i = 0; i < TASKS_PER_DAY; i++) day = claimTask(day, i)!.day;
  assert.equal(tasksBadge(day), false, 'all claimed: nothing more to collect');
  assert.ok(!('chest' in day));
  assert.deepEqual(sanitizeTasks(day, '2026-12-06'), { date: '2026-12-06', kinds: tasksFor('2026-12-06').map(d => d.kind), progress: [0, 0, 0, 0, 0], claimed: [false, false, false, false, false] });
  assert.deepEqual(sanitizeTasks(JSON.parse(JSON.stringify(day)), date), day, 'survives a save round trip');
});

test('a record saved by the three-task version on the same day starts the day over', () => {
  const date = '2026-12-05';
  const old = { date, progress: [3, 1, 1], claimed: [true, true, false], chest: false };
  assert.deepEqual(sanitizeTasks(old, date), sanitizeTasks(null, date));
});

test('saved junk cannot claim unfinished tasks', () => {
  const date = '2026-12-05', kinds = tasksFor(date).map(d => d.kind);
  const day = sanitizeTasks({ date, kinds, progress: [999, -3, 'x'], claimed: [true, true, true, true, true] }, date);
  assert.equal(day.progress[0], tasksFor(date)[0].target);
  assert.deepEqual(day.progress.slice(1), [0, 0, 0, 0]);
  assert.deepEqual(day.claimed, [true, false, false, false, false]);
  assert.equal(sanitizeMeta(null, Date.UTC(2026, 11, 5, 12)).tasks.progress.length, TASKS_PER_DAY);
});
