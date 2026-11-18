import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, createLevel, extraStraight, hasMove, placePiece, refreshPieces, unlockExtraSlot, CANDIDATE_COUNT } from '../src/core/game.ts';
import { LEVELS } from '../src/core/levels.ts';

const empty = () => Array.from({ length: 8 }, () => Array(8).fill(0));

test('extra straights are 1–4 cells across or down and deterministic', () => {
  const lengths = new Set<number>(), shapes = new Set<string>();
  for (let n = 0; n < 200; n++) {
    const piece = extraStraight(12345, n);
    assert.deepEqual(piece, extraStraight(12345, n));
    const xs = new Set(piece.cells.map(c => c.x)), ys = new Set(piece.cells.map(c => c.y));
    assert.ok(xs.size === 1 || ys.size === 1);
    assert.ok(piece.cells.length >= 1 && piece.cells.length <= 4);
    lengths.add(piece.cells.length); shapes.add(piece.id.slice(-1));
  }
  assert.deepEqual([...lengths].sort(), [1, 2, 3, 4]);
  assert.deepEqual([...shapes].sort(), ['h', 'v']);
});

test('the slot unlocks once, only in a playing campaign level', () => {
  assert.equal(unlockExtraSlot(createGame('endless', false, 3)), null);
  const state = createLevel(LEVELS[0].id), open = unlockExtraSlot(state)!;
  assert.equal(open.pieces.length, CANDIDATE_COUNT + 1);
  assert.equal(open.extraSlot, 1);
  assert.equal(state.pieces.length, CANDIDATE_COUNT, 'input untouched');
  assert.equal(unlockExtraSlot(open), null);
});

test('using the main three refills only them; the extra stays until it is used, then redeals', () => {
  let state = unlockExtraSlot(createLevel(LEVELS[0].id))!;
  state.board = empty();
  state.pieces = [0, 1, 2].map(i => ({ id: `s${i}`, color: i, cells: [{ x: 0, y: 0 }] })).concat([state.pieces[3]!]) as typeof state.pieces;
  const extra = state.pieces[3]!;
  for (let i = 0; i < 3; i++) state = placePiece(state, i, i, 0)!.state;
  assert.equal(state.pieces.length, 4);
  assert.ok(state.pieces.slice(0, 3).every(Boolean), 'main three refilled');
  assert.deepEqual(state.pieces[3], extra, 'extra kept');
  const before = state.pieces.slice(0, 3);
  const used = placePiece(state, 3, 4, 4)!.state;
  assert.deepEqual(used.pieces.slice(0, 3), before, 'main three untouched');
  assert.ok(used.pieces[3]);
  assert.equal(used.extraSlot, 2);
  assert.deepEqual(used.pieces[3], extraStraight(state.seed, 1));
});

test('a run stays alive while only the extra fits, and refresh leaves the extra alone', () => {
  const state = unlockExtraSlot(createLevel(LEVELS[0].id))!;
  state.board = empty();
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) state.board[y][x] = 1;
  state.pieces = [{ id: 'big', color: 0, cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }, null, null, { id: 'one', color: 1, cells: [{ x: 0, y: 0 }] }];
  assert.ok(hasMove(state.board, state.pieces));
  assert.equal(hasMove(state.board, state.pieces.slice(0, 3)), false);
  state.pieces[0] = { id: 'pair', color: 0, cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }] };
  state.board[0][1] = 0; state.board[0][2] = 0; state.board[0][0] = 1;
  const refreshed = refreshPieces(state)!;
  assert.equal(refreshed.pieces[3]!.id, 'one');
  assert.equal(refreshed.pieces[0]!.cells.length, 1);
});
