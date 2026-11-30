import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ALL_PLACES, YARD_AREAS, YARD_STYLES, pieceId, pieceSprite, placesOf, priceOf, type YardPlace } from '../src/config/yard.ts';
import { YARD_CLOUDS, YARD_PIECES, YARD_PLACES } from '../src/config/yard-layout.ts';
import { PAGE_SPRITES } from '../src/ui/pages-data.ts';
import { pagePack } from '../src/ui/packs.ts';
import { areaDone, buyPiece, claimArea, currentArea, emptyYard, isOpen, openAreas, unclaimedArea, usePiece } from '../src/services/yard.ts';

const sprites = PAGE_SPRITES as Record<string, { file: string }>;

test('the yard has 4 areas × 6 places × 3 styles, all placed on the picture with their art', () => {
  assert.equal(YARD_AREAS.length, 4);
  for (const area of YARD_AREAS) assert.equal(area.places.length, 6, area.id);
  assert.equal(ALL_PLACES.length, 24);
  assert.deepEqual([...ALL_PLACES].sort(), Object.keys(YARD_PLACES).sort(), 'config places = delivered places');
  const pieces = ALL_PLACES.flatMap(place => YARD_STYLES.map(style => ({ place, style })));
  assert.equal(pieces.length, 72);
  assert.deepEqual(pieces.map(p => pieceId(p.place, p.style)).sort(), Object.keys(YARD_PIECES).sort());
  for (const { place, style } of pieces) {
    const name = pieceSprite(place, style), sprite = sprites[name];
    assert.ok(sprite, `${name} in pages-data`);
    assert.ok(existsSync(new URL(`../assets/pages/${sprite.file}`, import.meta.url)), sprite.file);
    assert.equal(pagePack(name), 'yard', `${name} loads with the yard`);
  }
  for (const name of ['yard_base', 'yard_bg', 'yard_slot_plus', 'yard_slot_tag', 'yard_slot_glow', 'yard_drawer', 'yard_card', 'yard_card_on', 'yard_badge_owned', 'yard_progress_frame', 'yard_progress_on', 'yard_progress_off',
    ...['2', '3', '4'].flatMap(n => [`yard_cloud_area${n}`, `yard_cloud_area${n}_l`, `yard_cloud_area${n}_r`])]) {
    assert.ok(sprites[name] && existsSync(new URL(`../assets/pages/${sprites[name].file}`, import.meta.url)), name);
  }
  assert.deepEqual(Object.keys(YARD_CLOUDS).sort(), ['garden', 'pavilion', 'pond']);
});

test('prices follow docs/YARD.md: basic, fine ×2, rare ×4; 19,650 for every basic piece', () => {
  assert.equal(priceOf('gate.path', 1), 100);
  assert.equal(priceOf('gate.path', 2), 200);
  assert.equal(priceOf('gate.path', 3), 400);
  assert.equal(priceOf('pavilion.finial', 3), 8000);
  assert.equal(ALL_PLACES.reduce((sum, place) => sum + priceOf(place, 1), 0), 19650);
  assert.equal(ALL_PLACES.reduce((sum, place) => sum + YARD_STYLES.reduce((s, style) => s + priceOf(place, style), 0), 0), 137550);
  for (const area of YARD_AREAS) assert.ok(area.places.every((p, i, all) => i === 0 || p.price >= all[i - 1].price), `${area.id} cheapest first`);
});

test('buying takes the coins and places the piece; short of coins, owned or locked changes nothing', () => {
  let state = emptyYard();
  const bought = buyPiece(state, 150, 'gate.path', 1);
  assert.ok(bought.ok);
  assert.equal(bought.coins, 50);
  assert.equal(bought.state.placed['gate.path'], 1);
  assert.deepEqual(bought.state.owned, ['gate.path.1']);
  state = bought.state;
  assert.deepEqual(buyPiece(state, 50, 'gate.path', 2), { ok: false, reason: 'coins' });
  assert.deepEqual(buyPiece(state, 999, 'gate.path', 1), { ok: false, reason: 'owned' });
  assert.deepEqual(buyPiece(state, 9999, 'garden.tree', 1), { ok: false, reason: 'locked' });
  assert.deepEqual(buyPiece(state, 9999, 'gate.nothing' as YardPlace, 1), { ok: false, reason: 'unknown' });
});

test('an owned style switches for free; one not owned does not', () => {
  const one = buyPiece(emptyYard(), 1000, 'gate.pot', 1);
  assert.ok(one.ok);
  const two = buyPiece(one.state, one.coins, 'gate.pot', 2);
  assert.ok(two.ok);
  assert.equal(two.coins, 1000 - 200 - 400);
  assert.equal(two.state.placed['gate.pot'], 2);
  const back = usePiece(two.state, 'gate.pot', 1);
  assert.equal(back?.placed['gate.pot'], 1);
  assert.equal(usePiece(two.state, 'gate.pot', 3), null);
});

test('filling an area opens the next and gives its reward once', () => {
  let state = emptyYard(), coins = 1e6;
  assert.deepEqual(openAreas(state), ['gate']);
  for (const place of placesOf('gate')) {
    const r = buyPiece(state, coins, place, 1);
    assert.ok(r.ok); state = r.state; coins = r.coins;
  }
  assert.equal(coins, 1e6 - 1400);
  assert.ok(areaDone(state, 'gate'));
  assert.ok(isOpen(state, 'garden'));
  assert.equal(currentArea(state), 'garden');
  assert.equal(unclaimedArea(state), 'gate');
  const claimed = claimArea(state, 'gate');
  assert.deepEqual(claimed?.reward, { hint: 2, rotate: 2, refresh: 2 });
  assert.equal(claimArea(claimed!.state, 'gate'), null, 'only once');
  assert.equal(unclaimedArea(claimed!.state), null);
  assert.equal(claimArea(claimed!.state, 'garden'), null, 'not before it is filled');
});

test('a saved yard keeps only real pieces, owned styles and rewards of filled areas, in order (1.2.0 wallet)', async () => {
  const { sanitizeYard } = await import('../src/services/yard.ts');
  assert.deepEqual(sanitizeYard(undefined), emptyYard());
  assert.deepEqual(sanitizeYard('x'), emptyYard());
  const y = sanitizeYard({ owned: ['gate.path.1', 'gate.path.1', 'gate.nope.1', 'gate.bench.9', 42], placed: { 'gate.path': 1, 'gate.bench': 2, 'pond.koi': 3 }, claimed: ['gate', 'garden'] });
  assert.deepEqual(y.owned, ['gate.path.1'], 'duplicates and unknown pieces dropped');
  assert.deepEqual(y.placed, { 'gate.path': 1 }, 'a style stands only when owned');
  assert.deepEqual(y.claimed, [], 'the gate is not filled: no reward marked given');
  const places = ['path', 'mailbox', 'pot', 'lamp', 'bench', 'fence'];
  const full = sanitizeYard({ owned: places.map(p => `gate.${p}.1`), placed: Object.fromEntries(places.map(p => [`gate.${p}`, 1])), claimed: ['garden', 'gate'] });
  assert.deepEqual(full.claimed, ['gate'], 'the garden is not filled');
});

test('the economy save carries the yard, and leaves it out while empty', async () => {
  const { sanitizeEconomy } = await import('../src/services/economy.ts');
  assert.equal('yard' in sanitizeEconomy({ version: 1, coins: 5 }), false, 'old saves read as before');
  const e = sanitizeEconomy({ version: 1, coins: 50, yard: { owned: ['gate.path.1'], placed: { 'gate.path': 1 }, claimed: [] } });
  assert.deepEqual(e.yard, { owned: ['gate.path.1'], placed: { 'gate.path': 1 }, claimed: [] });
  assert.deepEqual(sanitizeEconomy(JSON.stringify(e)), e, 'round trip');
});

test('cloud save: yard pieces bought on another phone count as wallet (no silent overwrite)', async () => {
  const { walletConflict } = await import('../src/services/cloud-save.ts');
  const { ECONOMY_STORAGE_KEY } = await import('../src/services/economy.ts');
  const wallet = (yard?: object) => JSON.stringify({ version: 1, coins: 100, inventory: { hint: 3, rotate: 3, refresh: 3, bomb: 0, bulldozer: 0 }, ...(yard ? { yard } : {}) });
  const local = { [ECONOMY_STORAGE_KEY]: wallet() };
  const cloud = { v: 1 as const, at: 1, dev: 'other', saves: { [ECONOMY_STORAGE_KEY]: wallet({ owned: ['gate.path.1'], placed: { 'gate.path': 1 }, claimed: [] }) } };
  assert.equal(walletConflict(local, cloud, 'mine'), true);
  assert.equal(walletConflict({ [ECONOMY_STORAGE_KEY]: cloud.saves[ECONOMY_STORAGE_KEY] }, cloud, 'mine'), false);
});
