import test from 'node:test';
import assert from 'node:assert/strict';
import { SHAPES, SHAPES_BY_FAMILY } from '../src/core/shapes.ts';
import { FULL, emptyRows, resolve, canPlace } from '../src/core/board.ts';
import { solvable } from '../src/core/dealer.ts';
import { newGame, place, revive, lineBase, noMoves, shapeOf, isGameState } from '../src/core/game.ts';
import { playOut } from '../scripts/bot.ts';

test('shape catalog has expected orientation counts', () => {
  const counts = Object.fromEntries(Object.entries(SHAPES_BY_FAMILY).map(([k, v]) => [k, v.length]));
  assert.deepEqual(counts, { dot: 1, i2: 2, i3: 2, i4: 2, i5: 2, l3: 4, o2: 1, l4: 8, t4: 4, s4: 4, l5: 4, r6: 2, o3: 1 });
  assert.equal(new Set(SHAPES.map(s => s.id)).size, SHAPES.length);
});

test('row and column clear at the same time, crossing cell counted once', () => {
  const rows = emptyRows();
  rows[0] = FULL & ~1;
  for (let y = 1; y < 8; y++) rows[y] = 1;
  const dot = SHAPES_BY_FAMILY.dot[0];
  assert.ok(canPlace(rows, dot, 0, 0));
  const r = resolve(rows, dot, 0, 0);
  assert.deepEqual(r.fullRows, [0]);
  assert.deepEqual(r.fullCols, [0]);
  assert.ok(r.rows.every(v => v === 0));
});

test('scoring: place points + line base x combo, perfect bonus', () => {
  assert.equal(lineBase(1), 20);
  assert.equal(lineBase(2), 60);
  const s = newGame(1);
  s.rows = emptyRows(); s.colors.fill(0);
  s.rows[7] = FULL & ~0b11;
  for (let x = 2; x < 8; x++) s.colors[56 + x] = 1;
  s.tray = [{ shape: SHAPES_BY_FAMILY.i2[0].id, color: 2 }, { shape: 'dot0', color: 0 }, null];
  const r = place(s, 0, 0, 7)!;
  assert.equal(r.fullRows.length, 1);
  assert.equal(r.combo, 1);
  assert.ok(r.perfect);
  assert.equal(s.score, 2 + 20 + 300);
});

test('every dealt tray is solvable on a fresh board, and game is deterministic', () => {
  for (let seed = 1; seed < 40; seed++) {
    const s = newGame(seed);
    assert.ok(solvable(s.rows, s.tray.map(p => shapeOf(p!))));
  }
  assert.deepEqual(newGame(7), newGame(7));
});

test('revive clears a band once and leaves a playable tray', () => {
  const s = newGame(3);
  s.rows = Array(8).fill(FULL & ~0b1); s.rows[0] = FULL; s.colors.fill(1);
  s.tray = [{ shape: 'o30', color: 0 }, null, null];
  s.over = noMoves(s);
  assert.ok(s.over);
  assert.ok(revive(s));
  assert.equal(s.over, false);
  assert.equal(revive(s), null);
  assert.ok(isGameState(JSON.parse(JSON.stringify(s))));
});

test('greedy bot games last a reasonable while (pacing guard)', () => {
  const moves: number[] = [];
  for (let seed = 100; seed < 130; seed++) moves.push(playOut(seed, 600).moves);
  moves.sort((a, b) => a - b);
  const median = moves[15];
  assert.ok(median >= 40, `median moves ${median} too short`);
});
