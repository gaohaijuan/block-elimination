import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, createLevel, placePiece } from '../src/core/game.ts';
import { sanitizeRun } from '../src/services/run.ts';

const saved = (state = createLevel('level-01')) => ({ v: 1, state, uses: { refresh: 1, rotate: 0, revive: 0 }, grants: { refresh: 3, rotate: 2 }, runId: 'run-1' });

test('a level under way survives a save round trip as JSON or as an object', () => {
  let state = createLevel('level-01');
  const moved = placePiece(state, 0, 0, 0) ?? placePiece(state, 0, 2, 0);
  assert.ok(moved); state = moved.state;
  for (const stored of [JSON.stringify(saved(state)), saved(state)]) {
    const run = sanitizeRun(stored)!;
    assert.ok(run);
    assert.deepEqual(run.state, JSON.parse(JSON.stringify(state)));
    assert.deepEqual(run.uses, { refresh: 1, rotate: 0, revive: 0 }); assert.deepEqual(run.grants, { refresh: 3, rotate: 2 });
    assert.equal(run.runId, 'run-1');
  }
});

test('only a well-formed campaign level still being played is restored', () => {
  const level = createLevel('level-01');
  const broken: unknown[] = [
    null, '', '{', 42, [], { ...saved(), v: 2 }, { ...saved(), runId: '' },
    saved({ ...level, status: 'won' }), saved({ ...level, status: 'lost' }),
    saved(createGame('endless', false)), saved(createGame('endless', true)),
    saved({ ...level, level: { ...level.level!, id: 'level-999' } }),
    saved({ ...level, board: level.board.slice(1) }), saved({ ...level, board: level.board.map(row => row.map(() => -1)) }),
    saved({ ...level, pieces: [] }), saved({ ...level, pieces: [{ id: 'x', cells: [{ x: 9, y: 0 }] }, null, null] }),
    saved({ ...level, score: NaN }), saved({ ...level, level: { ...level.level!, clearedColors: [1, -1] } }),
    { ...saved(), uses: { refresh: -1, rotate: 0, revive: 0 } },
  ];
  for (const value of broken) assert.equal(sanitizeRun(value), null, JSON.stringify(value)?.slice(0, 80));
});
