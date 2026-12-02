import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ALL_PIECES, YARD_DONE_REWARD, YARD_ITEMS, YARD_ORDER, itemBox, pieceBox, pieceSprite, plotSprite } from '../src/config/yard.ts';
import { YARD_BOXES, YARD_PICTURE } from '../src/config/yard-layout.ts';
import { PAGE_SPRITES } from '../src/ui/pages-data.ts';
import { pagePack } from '../src/ui/packs.ts';
import { allIn, buyPiece, cheapestEmpty, emptyYard, priceOf, sanitizeYard, sumRewards, usePiece, type YardState } from '../src/services/yard.ts';
import { sanitizeEconomy } from '../src/services/economy.ts';

const sprites = PAGE_SPRITES as Record<string, { file: string }>;
const art = (name: string) => { const s = sprites[name]; assert.ok(s, `${name} in pages-data`); assert.ok(existsSync(new URL(`../assets/pages/${s.file}`, import.meta.url)), s.file); assert.equal(pagePack(name), 'yard', `${name} loads with the yard`); };

test('seven items, two or three styles each (20 in all), each area style cut out and placed inside the picture', () => {
  assert.deepEqual(YARD_ITEMS.map(d => d.id), ['rest', 'tree', 'tea', 'flower', 'water', 'wall', 'pavilion']);
  assert.equal(ALL_PIECES.length, 20);
  assert.deepEqual(YARD_ITEMS.map(d => d.price), [700, 750, 800, 800, 1200, 1200, 1800], 'docs/YARD.md §8.3 prices');
  assert.deepEqual([...YARD_ORDER].sort(), YARD_ITEMS.filter(d => d.id !== 'wall').map(d => d.id).sort(), 'every area drawn, the wall set is the plot');
  const areaPieces = ALL_PIECES.filter(p => !p.startsWith('wall.'));
  assert.deepEqual(areaPieces.slice().sort(), Object.keys(YARD_BOXES).sort(), 'config styles = cut-outs');
  for (const id of areaPieces) {
    const [item, style] = id.split('.') as [never, never], [x, y, w, h] = pieceBox(item, style);
    assert.ok(x >= 0 && y >= 0 && w > 100 && h > 100 && x + w <= YARD_PICTURE.w && y + h <= YARD_PICTURE.h, `${id} box ${[x, y, w, h]}`);
    art(pieceSprite(item, style));
  }
  for (const wall of [undefined, 'a', 'b', 'c'] as const) art(plotSprite(wall));
  for (const name of ['yard_slot_plus', 'yard_slot_tag', 'yard_drawer', 'yard_card', 'yard_card_on', 'yard_badge_owned']) art(name);
  // The areas' places do not sit on top of one another (a tap on one never opens another).
  const centre = (id: (typeof YARD_ITEMS)[number]['id']) => { const [x, y, w, h] = itemBox(id); return [x + w / 2, y + h / 2]; };
  const ids = YARD_ITEMS.map(d => d.id);
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const [ax, ay] = centre(ids[i]), [bx, by] = centre(ids[j]);
    assert.ok(Math.hypot(ax - bx, ay - by) > 200, `${ids[i]} and ${ids[j]} are apart`);
  }
});

test('buying: the item\'s price first, 1.5 times for more styles; coins and the piece together; owned styles switch free', () => {
  let s = emptyYard();
  assert.equal(priceOf(s, 'tea', 'c'), 800, 'any style first costs the item\'s price');
  assert.deepEqual(buyPiece(s, 799, 'tea', 'c'), { ok: false, reason: 'coins' });
  const first = buyPiece(s, 2000, 'tea', 'c');
  assert.ok(first.ok);
  assert.equal(first.coins, 1200); assert.equal(first.price, 800);
  assert.deepEqual(first.state.owned, ['tea.c']); assert.equal(first.state.placed.tea, 'c');
  assert.deepEqual(first.rewards, [{ stamina: 5 }], 'the tea corner\'s first time in');
  s = first.state;
  assert.equal(priceOf(s, 'tea', 'a'), 1200, 'a second style');
  assert.deepEqual(buyPiece(s, 5000, 'tea', 'c'), { ok: false, reason: 'owned' });
  const second = buyPiece(s, 5000, 'tea', 'a');
  assert.ok(second.ok);
  assert.equal(second.coins, 3800); assert.deepEqual(second.rewards, [], 'no reward twice'); assert.equal(second.state.placed.tea, 'a');
  s = second.state;
  const back = usePiece(s, 'tea', 'c');
  assert.equal(back?.placed.tea, 'c', 'owned style back in for free');
  assert.equal(usePiece(s, 'tea', 'b'), null, 'not owned');
  assert.equal(usePiece(s, 'tea', 'a'), s, 'already in');
  assert.deepEqual(buyPiece(s, 1e6, 'tree', 'c'), { ok: false, reason: 'unknown' }, 'the tree has two styles');
  const pav = buyPiece(s, 1e6, 'pavilion', 'a'); assert.ok(pav.ok);
  assert.equal(priceOf(pav.state, 'pavilion', 'b'), 1800, 'a second style never past 1800 (1800 x 1.5 capped)');
  assert.equal(priceOf(pav.state, 'water', 'b'), 1200);
});

test('the last item in brings its own reward and the "done" one, once', () => {
  let s: YardState = emptyYard(), coins = 1e6;
  const all: object[][] = [];
  for (const def of YARD_ITEMS) {
    assert.equal(allIn(s), false);
    const r = buyPiece(s, coins, def.id, def.styles[def.styles.length - 1]);
    assert.ok(r.ok); s = r.state; coins = r.coins; all.push(r.rewards);
  }
  assert.ok(allIn(s));
  assert.deepEqual(all.at(-1), [YARD_ITEMS.at(-1)!.reward, YARD_DONE_REWARD]);
  assert.equal(1e6 - coins, 7250, 'one style of each = 7,250');
  assert.equal(cheapestEmpty(s), null);
  const more = buyPiece(s, coins, 'rest', 'a');
  assert.ok(more.ok); assert.deepEqual(more.rewards, [], 'a further style after the yard is done gives nothing');
  assert.deepEqual(sumRewards([{ bomb: 1, refresh: 1 }, { bomb: 2, stamina: 5 }]), { bomb: 3, refresh: 1, stamina: 5 });
});

test('cheapest item still to put in (the home button\'s red dot and first-steps note)', () => {
  let s = emptyYard();
  assert.equal(cheapestEmpty(s), 700);
  const r = buyPiece(s, 800, 'rest', 'b'); assert.ok(r.ok); s = r.state;
  assert.equal(cheapestEmpty(s), 750);
});

test('a saved yard keeps only what is real: older test builds\' pieces dropped, in use only when owned, rewards only for items in', () => {
  assert.deepEqual(sanitizeYard(null), emptyYard());
  assert.deepEqual(sanitizeYard({ owned: ['gate.path.1', 'gate.bench.2'], placed: { 'gate.path': 1 }, claimed: ['gate'] }), emptyYard(), '1.2.0 test-build yard');
  assert.deepEqual(sanitizeYard({ owned: ['tea.b', 'tea.b', 'tree.c', 7], placed: { tea: 'b', tree: 'a', rest: 'a' }, claimed: ['tea', 'tree', 'all'] }),
    { owned: ['tea.b'], placed: { tea: 'b' }, claimed: ['tea'] });
  // The economy save carries it (field left out while empty).
  assert.equal('yard' in sanitizeEconomy({ version: 1, coins: 5 }), false);
  assert.deepEqual(sanitizeEconomy({ version: 1, coins: 5, yard: { owned: ['wall.c'], placed: { wall: 'c' }, claimed: ['wall'] } }).yard, { owned: ['wall.c'], placed: { wall: 'c' }, claimed: ['wall'] });
});
