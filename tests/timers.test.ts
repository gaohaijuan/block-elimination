/**
 * Timed bombs (1.3.0, docs/CAMPAIGN.md): a colour block counting down one per placement; clearing its block defuses it;
 * reaching 0 turns the plain colour blocks in its 3×3 to stone. Stone fills lines like steel, breaks in a blast or a tool.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBulldozer, createLevel, getLevelGoals, placePiece, STONE, TIMER_START, type GameState, type Piece } from '../src/core/game.ts';
import { checkLevel } from '../src/core/bots.ts';
import { LEVELS } from '../src/core/levels.ts';
import type { LevelDefinition } from '../src/core/level-types.ts';

const emptyBoard = () => Array.from({ length: 8 }, () => Array<number>(8).fill(0));
const single = (extra: Partial<Piece> = {}): Piece => ({ id: 'single', color: 0, cells: [{ x: 0, y: 0 }], ...extra });
let n = 0;
function withLevel(run: (level: LevelDefinition) => void, overrides: Partial<LevelDefinition> = {}) {
  const level: LevelDefinition = {
    id: `timer-unit-${++n}`, number: 1, mechanic: 'timers', learning: false, title: 'Timer fixture', subtitle: '', description: '',
    difficulty: 6, starScores: [1, 2, 3], board: emptyBoard(), gems: [], ice: [], goals: [{ kind: 'timers', target: 3 }],
    batches: [[single(), single(), single()]], solution: [], maxMoves: 300, timeLimitSeconds: null,
    flow: { seed: 4242, openingBatches: 2 }, ...overrides,
  };
  LEVELS.push(level);
  try { run(level); } finally { LEVELS.splice(LEVELS.indexOf(level), 1); }
}
/** A level state with a hand-made board and tray. */
function setUp(level: LevelDefinition, board: number[][], pieces: (Piece | null)[], timers = level.timers ?? []): GameState {
  const state = createLevel(level.id);
  state.board = board.map(row => row.slice());
  state.pieces = pieces;
  state.level!.timers = timers.map(t => ({ ...t }));
  return state;
}

test('a timed bomb counts down one per placement and goes off at 0: colour blocks around it turn to stone, empties stay empty', () => {
  const board = emptyBoard();
  board[1][1] = 2; board[0][0] = 3; board[2][2] = 4; board[1][2] = 5;
  withLevel(level => {
    let state = setUp(level, board, [single(), single(), single()], [{ x: 1, y: 1, left: 3 }]);
    state.level!.gems = [{ x: 2, y: 2 }];
    for (const [x, left] of [[7, 2], [6, 1]] as const) {
      state = placePiece(state, x === 7 ? 0 : 1, x, 7)!.state;
      assert.equal(state.level!.timers![0].left, left);
    }
    const last = placePiece(state, 2, 5, 7)!;
    state = last.state;
    assert.deepEqual(state.level!.timers, []);
    assert.equal(state.level!.fizzled, 1);
    assert.equal(state.level!.defused, 0);
    assert.equal(state.board[1][1], STONE, 'its own block');
    assert.equal(state.board[0][0], STONE); assert.equal(state.board[1][2], STONE);
    assert.equal(state.board[2][2], 4, 'a block carrying a star stays');
    assert.equal(state.board[0][1], 0, 'empty cells stay empty');
    assert.deepEqual(last.fizzles?.[0].center, { x: 1, y: 1 });
    assert.equal(state.status, 'playing', 'going off makes the board harder, it never ends the level');
  });
});

test('clearing the row of a timed bomb defuses it: goal progress and 30 points', () => {
  const board = emptyBoard();
  board[3] = [1, 2, 3, 4, 5, 1, 2, 0];
  withLevel(level => {
    const state = setUp(level, board, [single(), single(), single()], [{ x: 2, y: 3, left: 1 }]);
    const result = placePiece(state, 0, 7, 3)!;
    assert.deepEqual(result.defused, [{ x: 2, y: 3 }]);
    assert.equal(result.state.level!.defused, 1);
    assert.equal(result.state.level!.fizzled, 0, 'defused on the move it would have gone off');
    assert.equal(getLevelGoals(result.state)[0].current, 1);
    assert.equal(result.gained, 10 + 20 + 30);
  });
});

test('stone fills a line like steel (the line clears around it) and breaks in a blast or with a tool', () => {
  const board = emptyBoard();
  board[7] = [STONE, 1, 2, 3, 4, 5, 1, 0];
  board[6][0] = 2;
  withLevel(level => {
    const state = setUp(level, board, [single(), single(), single()]);
    const after = placePiece(state, 0, 7, 7)!.state;
    assert.equal(after.board[7][0], STONE, 'a line clear leaves stone');
    assert.deepEqual(after.board[7].slice(1), [0, 0, 0, 0, 0, 0, 0]);
    const dozed = applyBulldozer(after)!;
    assert.equal(dozed.state.board[7][0], 0, 'the bulldozer breaks stone');
    assert.ok(dozed.cleared.some(cell => cell.x === 0 && cell.y === 7));
  });
  withLevel(level => {
    const b = emptyBoard();
    b[3] = [1, 2, 3, 4, 5, 1, 2, 0]; b[4][1] = STONE;
    const state = setUp(level, b, [single(), single(), single()]);
    state.level!.bombs = [{ x: 1, y: 3 }]; state.level!.detonated = 0; state.level!.brokenCrates = 0;
    const next = placePiece(state, 0, 7, 3)!.state;
    assert.equal(next.board[4][1], 0, 'a bomb blast breaks stone');
  }, { goals: [{ kind: 'timers', target: 3 }, { kind: 'bombs', target: 5 }] });
});

test('a timed bomb placed from the tray starts its count on the next move; a stone never covers another timed bomb', () => {
  const board = emptyBoard();
  board[0][0] = 1; board[0][1] = 1;
  withLevel(level => {
    let state = setUp(level, board, [single({ timer: 4 }), single(), single()], [{ x: 0, y: 0, left: 1 }]);
    state = placePiece(state, 0, 1, 1)!.state;
    assert.deepEqual(state.level!.timers, [{ x: 1, y: 1, left: 4 }], 'the old one went off, the new one has not counted');
    assert.equal(state.board[1][1], 1, 'the new timed bomb next to it is not turned to stone');
    assert.equal(state.board[0][1], STONE);
  });
});

test('timed-bomb goals keep two ticking (board and tray) with the level countdown, until the target is met', () => {
  withLevel(level => {
    const state = createLevel(level.id);
    const dealt = state.pieces.filter(piece => piece?.timer);
    assert.equal(dealt.length, 1, 'one per tray while fewer than two are in play');
    assert.equal(dealt[0]!.timer, 5);
    assert.deepEqual(state.level!.timers, []);
    assert.equal(state.level!.defused, 0);
  }, { timerStart: 5 });
  assert.equal(TIMER_START, 6);
  withLevel(level => {
    const state = createLevel(level.id);
    assert.equal(state.pieces.filter(piece => piece?.timer).length, 0, 'already two on the board');
  }, { timers: [{ x: 0, y: 0, left: 6 }, { x: 7, y: 7, left: 6 }], board: (() => { const b = emptyBoard(); b[0][0] = 1; b[7][7] = 2; return b; })() });
});

test('levels without timed bombs keep their exact progress shape', () => {
  const level = LEVELS[0];
  const state = createLevel(level.id);
  assert.ok(!('timers' in state.level!) && !('defused' in state.level!));
});

test('both bots play a timed-bomb level through: the expert wins it, the casual player sometimes', () => {
  withLevel(level => {
    const result = checkLevel(level.id, level.flow!.seed, { expert: 6, casual: 20 });
    assert.ok(result.expert >= .8, `expert ${result.expert}`);
    assert.ok(result.casual > 0 && result.casual < 1, `casual ${result.casual}`);
  }, { goals: [{ kind: 'timers', target: 6 }], timerStart: 5, flow: { seed: 77031, openingBatches: 2, pressure: .5 } });
});
