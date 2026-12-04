import test from 'node:test';
import assert from 'node:assert/strict';
import { clearLosses, easeFor, isProtectedLevel, lossesOn, markGifted, markLevelComplete, recordLoss, sanitizeCampaign, PROTECTED_LEVELS } from '../src/services/campaign.ts';
import { createLevel, placePiece, EASE_MAX } from '../src/core/game.ts';
import { sanitizeRun } from '../src/services/run.ts';
import { casualMove, seededRandom } from '../src/core/bots.ts';

const fresh = () => sanitizeCampaign({ version: 1, completed: [], lessonsSeen: [] });

test('baseline 61: losses in a row on one level ease the next try after 2 and 4, a win or another level restarts', () => {
  let p = fresh();
  assert.equal(easeFor(p, 'level-20'), 0);
  p = recordLoss(p, 'level-20'); assert.equal(easeFor(p, 'level-20'), 0);
  p = recordLoss(p, 'level-20'); assert.equal(easeFor(p, 'level-20'), 1);
  p = recordLoss(recordLoss(p, 'level-20'), 'level-20'); assert.equal(easeFor(p, 'level-20'), 2);
  p = recordLoss(p, 'level-20'); assert.equal(easeFor(p, 'level-20'), 2, 'capped at two steps');
  assert.equal(easeFor(p, 'level-21'), 0, 'only the level lost');
  assert.equal(lossesOn(recordLoss(p, 'level-21'), 'level-20'), 0, 'a loss elsewhere restarts the streak');
  assert.equal(clearLosses(p, 'level-20').losses, undefined);
  assert.equal(lossesOn(clearLosses(p, 'level-19'), 'level-20'), 5, 'a win elsewhere leaves it');
  assert.equal(lossesOn(markLevelComplete(p, 'level-01'), 'level-20'), 5, 'other progress keeps it');
  assert.equal(recordLoss(p, 'level-999').losses?.id, 'level-20', 'unknown ids ignored');
});

test('baseline 61: the streak and gifts survive JSON and damaged values are dropped', () => {
  const p = markGifted(recordLoss(recordLoss(fresh(), 'level-03'), 'level-03'), 'level-03');
  assert.deepEqual(sanitizeCampaign(JSON.stringify(p)), p);
  assert.deepEqual(markGifted(p, 'level-03').gifted, ['level-03'], 'once per level');
  assert.deepEqual(fresh(), { version: 1, completed: [], lessonsSeen: [] }, 'no new keys on an untouched save');
  for (const losses of [{ id: 'level-03', count: 0 }, { id: 'x', count: 2 }, { id: 'level-03', count: 1.5 }, 'level-03', null])
    assert.equal(sanitizeCampaign({ version: 1, completed: [], lessonsSeen: [], losses }).losses, undefined, JSON.stringify(losses));
  assert.equal(sanitizeCampaign({ version: 1, completed: [], lessonsSeen: [], gifted: ['nope', 3] }).gifted, undefined);
});

test('baseline 61: levels 1-10 are the protected ones', () => {
  assert.equal(PROTECTED_LEVELS, 10);
  assert.deepEqual([0, 1, 10, 11, undefined].map(isProtectedLevel), [false, true, true, false, false]);
});

test('baseline 61: an eased level keeps its board and goals, carries the step through moves and saves', () => {
  const plain = createLevel('level-117'), eased = createLevel('level-117', 2);
  assert.equal(plain.level!.ease, undefined);
  assert.equal(eased.level!.ease, 2);
  assert.deepEqual(eased.board, plain.board);
  assert.equal(createLevel('level-117', 9).level!.ease, EASE_MAX);
  let state = eased; const random = seededRandom(5);
  for (let i = 0; i < 6 && state.status === 'playing'; i++) { const m = casualMove(state, random)!; state = placePiece(state, m.index, m.x, m.y)!.state; }
  assert.equal(state.level!.ease, 2);
  const run = { v: 1, state, uses: { refresh: 0, rotate: 0, revive: 0 }, grants: { refresh: 3, rotate: 3 }, runId: 'r-1' };
  if (state.status === 'playing') {
    assert.equal(sanitizeRun(JSON.stringify(run))!.state.level!.ease, 2);
    assert.equal(sanitizeRun({ ...run, state: { ...state, level: { ...state.level, ease: 3 } } }), null);
  }
});

test('baseline 61: easing raises a hard level\'s casual win rate (60 games each)', () => {
  const rate = (ease: number) => {
    let wins = 0;
    for (let r = 0; r < 60; r++) {
      const level = createLevel('level-135', ease); // same seed: the supply is what changes
      let state = level; const random = seededRandom(1000 + r);
      for (let m = 0; m < 300 && state.status === 'playing'; m++) { const mv = casualMove(state, random); const res = mv && placePiece(state, mv.index, mv.x, mv.y); if (!res) break; state = res.state; }
      if (state.status === 'won') wins++;
    }
    return wins / 60;
  };
  const [a, b, c] = [rate(0), rate(1), rate(2)];
  assert.ok(b > a && c > a + .2, `${a} ${b} ${c}`);
});

test('baseline 61: tool unlock gifts and the Swap lesson are remembered once and survive saves', async () => {
  const { markUnlocked, markSwapTaught, TOOL_UNLOCKS, SWAP_LESSON_LEVEL } = await import('../src/services/campaign.ts');
  assert.deepEqual(TOOL_UNLOCKS.map(u => [u.kind, u.level]), [['refresh', 3], ['rotate', 6], ['hint', 10]]);
  assert.equal(SWAP_LESSON_LEVEL, 3);
  let p = markUnlocked(markUnlocked(fresh(), 'refresh'), 'refresh');
  assert.deepEqual(p.unlocked, ['refresh'], 'once');
  assert.deepEqual(markUnlocked(p, 'bomb').unlocked, ['refresh'], 'only the scheduled tools');
  p = markSwapTaught(p);
  assert.deepEqual(sanitizeCampaign(JSON.stringify(p)), p);
  assert.equal(sanitizeCampaign({ ...p, swapTaught: 'yes' }).swapTaught, undefined);
  assert.equal(sanitizeCampaign({ ...p, unlocked: ['x', 7] }).unlocked, undefined);
});
