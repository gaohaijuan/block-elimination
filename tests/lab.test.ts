import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, findHint, getLevelGoals, placePiece, CRATE, CRATE_CRACKED, STEEL } from '../src/core/game.ts';
import type { GameState } from '../src/core/game.ts';
import { LAB_LEVELS } from '../src/core/lab-levels.ts';

// Lab fixtures reuse a lab level's progress shape on a hand-built board.
function fixture(id: string, rows: string[]): GameState {
  const state = createLevel(id);
  state.board = rows.map(row => [...row].map(cell => cell === 'S' ? STEEL : cell === 'C' ? CRATE : cell === 'c' ? CRATE_CRACKED : cell === '.' ? 0 : Number(cell)));
  state.level!.bombs = [];
  state.pieces = [{ id: 'single', color: 0, cells: [{ x: 0, y: 0 }] }, null, null];
  return state;
}
const EMPTY = '........';

test('every lab level starts playable with its counters and stays off the campaign list', () => {
  assert.equal(LAB_LEVELS.length, 10);
  for (const level of LAB_LEVELS) {
    const state = createLevel(level.id);
    assert.equal(state.status, 'playing', level.id);
    assert.ok(level.lab);
    assert.deepEqual([state.level!.detonated, state.level!.brokenCrates, state.level!.bestCombo], [0, 0, 0]);
    assert.ok(getLevelGoals(state).every(goal => goal.current === 0));
  }
});

test('a crate cracks on its first clear and breaks on the second; steel never clears but fills lines', () => {
  let state = fixture('lab-01', ['.1234SC2', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  let result = placePiece(state, 0, 0, 0)!;
  assert.deepEqual(result.rows, [0]);
  assert.deepEqual(result.state.board[0], [0, 0, 0, 0, 0, STEEL, CRATE_CRACKED, 0]);
  assert.deepEqual(result.hits, [{ x: 6, y: 0 }]);
  assert.equal(getLevelGoals(result.state)[0].current, 0);
  state = { ...result.state, pieces: [{ id: 'row', color: 1, cells: [0, 1, 2, 3, 4].map(x => ({ x, y: 0 })) }, { id: 'one', color: 2, cells: [{ x: 0, y: 0 }] }, null] };
  result = placePiece(state, 0, 0, 0)!;
  result = placePiece(result.state, 1, 7, 0)!;
  assert.deepEqual(result.state.board[0], [0, 0, 0, 0, 0, STEEL, 0, 0]);
  assert.equal(getLevelGoals(result.state)[0].current, 1);
});

test('a cleared bomb blasts 3×3, hits crates and sets off bombs it reaches', () => {
  const state = fixture('lab-04', [
    '.1234512',
    '2.C3....',
    '..3.....',
    '...4C...',
    EMPTY, EMPTY, EMPTY, EMPTY,
  ]);
  state.level!.bombs = [{ x: 2, y: 0 }, { x: 3, y: 1 }];
  const result = placePiece(state, 0, 0, 0)!;
  // Row 0 clears and fires (2,0); its blast clears the block under (3,1), which fires the second bomb.
  assert.deepEqual(result.blasts, [{ x: 2, y: 0 }, { x: 3, y: 1 }]);
  assert.equal(result.state.board[1][2], 0, 'the crate took one hit from each blast and broke');
  assert.equal(result.state.board[2][2], 0);
  assert.equal(result.state.board[1][0], 2, 'outside both blasts');
  assert.equal(result.state.board[3][4], CRATE);
  assert.equal(result.state.level!.detonated, 2);
  assert.equal(result.state.level!.brokenCrates, 1);
  assert.deepEqual(result.state.level!.bombs, []);
  assert.equal(result.gained, 10 + 20 + 2 * 30 + 20);
});

test('a bomb carried by a piece lands on its first cell and waits until that block is cleared', () => {
  const state = fixture('lab-03', [EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  state.pieces = [{ id: 'bomb', color: 2, bomb: true, cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }, null, null];
  const result = placePiece(state, 0, 4, 4)!;
  assert.deepEqual(result.state.level!.bombs, [{ x: 4, y: 4 }]);
  assert.equal(result.blasts, undefined);
});

test('the combo goal records the best streak of consecutive clearing placements', () => {
  let state = fixture('lab-08', ['.1234512', '.1234512', '.1234512', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  state.pieces = [0, 1, 2].map(i => ({ id: `s${i}`, color: 0, cells: [{ x: 0, y: 0 }] }));
  for (let y = 0; y < 3; y++) state = placePiece(state, y, 0, y)!.state;
  assert.equal(getLevelGoals(state)[0].current, 3);
  assert.equal(state.status, 'won');
});

test('the built-in hint can finish the first crate and bomb lessons without tools', () => {
  for (const id of ['lab-01', 'lab-03']) {
    let state = createLevel(id);
    while (state.status === 'playing' && state.moves < 200) {
      const hint = findHint(state)!;
      state = placePiece(state, hint.index, hint.x, hint.y)!.state;
    }
    assert.equal(state.status, 'won', id);
  }
});

test('combo goals forgive one miss in a row; a second miss resets the streak', () => {
  let state = fixture('lab-09', ['.1234512', '.1234512', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  const single = (id: string) => ({ id, color: 0, cells: [{ x: 0, y: 0 }] });
  state.pieces = [single('a'), single('b'), single('c')];
  state = placePiece(state, 0, 0, 0)!.state;           // clear → ×1
  state = placePiece(state, 1, 4, 5)!.state;           // miss → kept
  assert.equal(state.combo, 1);
  assert.equal(state.level!.comboMisses, 1);
  state = placePiece(state, 2, 0, 1)!.state;           // clear → ×2
  assert.equal(state.combo, 2);
  assert.equal(state.level!.comboMisses, 0);
  state.pieces = [single('d'), single('e'), single('f')];
  state = placePiece(state, 0, 6, 6)!.state;
  state = placePiece(state, 1, 6, 7)!.state;           // two misses → reset
  assert.equal(state.combo, 0);
  assert.equal(getLevelGoals(state)[0].current, 2);
});

test('campaign combo stays strict outside combo goals', () => {
  let state = fixture('lab-01', ['.1234512', EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY, EMPTY]);
  state.pieces = [0, 1, 2].map(i => ({ id: `s${i}`, color: 0, cells: [{ x: 0, y: 0 }] }));
  state = placePiece(state, 0, 0, 0)!.state;
  state = placePiece(state, 1, 4, 5)!.state;
  assert.equal(state.combo, 0);
});
