import test from 'node:test';
import assert from 'node:assert/strict';
import { TASK_POOL, chestReady, claimChest, claimTask, recordTask, sanitizeTasks, tasksBadge, tasksFor } from '../src/services/tasks.ts';
import { sanitizeMeta } from '../src/services/meta.ts';

test('each day has three different tasks, the first an easy one, the same for everyone', () => {
  const seen = new Set<string>();
  for (let d = 1; d <= 60; d++) {
    const date = `2026-12-${String((d % 28) + 1).padStart(2, '0')}`;
    const defs = tasksFor(date);
    assert.equal(new Set(defs.map(t => t.kind)).size, 3, date);
    assert.ok(['lines', 'games'].includes(defs[0].kind));
    assert.deepEqual(tasksFor(date), defs);
    seen.add(defs.map(t => t.kind).join());
  }
  assert.ok(seen.size > 5, 'the set varies from day to day');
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

test('claims pay once, the chest needs all three, and a new day starts fresh', () => {
  const date = '2026-12-05', defs = tasksFor(date);
  let day = sanitizeTasks(null, date);
  assert.equal(claimTask(day, 0), null, 'not done yet');
  for (const d of defs) day = recordTask(day, d.kind, d.kind === 'endless' ? d.target : d.target);
  assert.equal(tasksBadge(day), true);
  const first = claimTask(day, 0)!;
  assert.equal(first.coins, 50);
  assert.equal(claimTask(first.day, 0), null, 'once');
  assert.equal(chestReady(first.day), false);
  day = claimTask(claimTask(first.day, 1)!.day, 2)!.day;
  assert.equal(chestReady(day), true);
  const opened = claimChest(day)!;
  assert.equal(claimChest(opened), null);
  assert.equal(tasksBadge(opened), false);
  assert.deepEqual(sanitizeTasks(opened, '2026-12-06'), { date: '2026-12-06', progress: [0, 0, 0], claimed: [false, false, false], chest: false });
  assert.deepEqual(sanitizeTasks(JSON.parse(JSON.stringify(opened)), date), opened, 'survives a save round trip');
});

test('saved junk cannot claim unfinished tasks or open the chest', () => {
  const date = '2026-12-05';
  const day = sanitizeTasks({ date, progress: [999, -3, 'x'], claimed: [true, true, true], chest: true }, date);
  assert.equal(day.progress[0], tasksFor(date)[0].target);
  assert.deepEqual(day.progress.slice(1), [0, 0]);
  assert.deepEqual(day.claimed, [true, false, false]);
  assert.equal(day.chest, false);
  assert.equal(sanitizeMeta(null, Date.UTC(2026, 11, 5, 12)).tasks.progress.length, 3);
});
