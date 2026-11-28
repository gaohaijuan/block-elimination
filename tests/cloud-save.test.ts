import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMPAIGN_STORAGE_KEY } from '../src/services/campaign.ts';
import { ECONOMY_STORAGE_KEY, sanitizeEconomy } from '../src/services/economy.ts';
import { BEST_SCORE_KEY, createCloudSync, decide, isFresh, progressOf, readCopy, type CloudPlugin, type Saves } from '../src/services/cloud-save.ts';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `level-${String(i + 1).padStart(2, '0')}`);
const saves = (levels: number, coins = 0, best = 0): Saves => ({
  [CAMPAIGN_STORAGE_KEY]: JSON.stringify({ version: 1, completed: ids(levels) }),
  [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...sanitizeEconomy(null), coins, levels: Object.fromEntries(ids(levels).map(id => [id, { stars: 2, bestScore: 100 }])) }),
  [BEST_SCORE_KEY]: String(best),
});
const copy = (s: Saves) => ({ v: 1 as const, at: 1, saves: s });

test('a save is worth its levels, then stars, then best score; a new install is fresh', () => {
  assert.ok(progressOf(saves(3)) > progressOf(saves(2, 99999, 99999)));
  assert.ok(progressOf(saves(2, 0, 5000)) > progressOf(saves(2, 0, 100)));
  assert.equal(progressOf({}), 0);
  assert.ok(isFresh({}) && !isFresh(saves(0, 50)) && !isFresh(saves(1)));
  assert.equal(readCopy('not json'), null);
  assert.deepEqual(readCopy(JSON.stringify({ v: 1, at: 5, saves: { [BEST_SCORE_KEY]: '10', other: 'x' } }))?.saves[BEST_SCORE_KEY], '10');
});

test('a new install Play already gave "no ads" back to is still fresh and restores without asking', () => {
  const noAds = (coins: number, superPack = false): Saves => ({ [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...sanitizeEconomy(null), coins, purchases: { tokens: ['play-token'], noAds: true, superPack } }) });
  assert.ok(isFresh(noAds(0)));
  assert.equal(decide(noAds(0), copy(saves(5))), 'restore');
  assert.ok(!isFresh(noAds(600)), 'a coin pack bought before the cloud answered is kept: the player chooses');
  assert.ok(!isFresh(noAds(0, true)), 'a super pack too');
});

test('restore a new install, offer a cloud that got further, upload a phone that is as far or further', () => {
  assert.equal(decide({}, copy(saves(5))), 'restore');
  assert.equal(decide(saves(2), copy(saves(5))), 'offer');
  assert.equal(decide(saves(5), copy(saves(2))), 'upload');
  assert.equal(decide(saves(5), copy(saves(5))), 'none');
  assert.equal(decide(saves(5, 10), copy(saves(5))), 'upload', 'same progress, other coins: the phone wins');
  assert.equal(decide({}, null), 'none');
  assert.equal(decide(saves(1), null), 'upload');
});

/** A Play Games stand-in and a storage stand-in. */
function harness(cloud: Saves | null, local: Saves, signedIn = true) {
  const writes: { data: string; progress: number }[] = [], replaced: Saves[] = [];
  let stored = cloud ? JSON.stringify(copy(cloud)) : '';
  const plugin: CloudPlugin = {
    status: async () => ({ available: true, signedIn }),
    signIn: async () => ({ signedIn: true }),
    read: async () => ({ data: stored }),
    write: async options => { writes.push(options); stored = options.data; },
  };
  let held = false, phone = local;
  const sync = createCloudSync(plugin, { read: () => phone, replace: s => { replaced.push(s); } }, { held: () => held, describe: () => 'Block Spree', onChange() {}, delayMs: 10 });
  return { sync, writes, replaced, hold: (on: boolean) => { held = on; }, setPhone: (s: Saves) => { phone = s; } };
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('sync: a reinstall comes back from the cloud at once', async () => {
  const h = harness(saves(7, 300), {});
  await h.sync.start();
  assert.equal(h.replaced.length, 1);
  assert.equal(h.writes.length, 0, 'nothing uploaded over it');
});

test('sync: saves in a row make one upload, none while held (the free preview), none before signing in', async () => {
  const h = harness(saves(2), saves(3));
  await h.sync.start();
  assert.equal(h.writes.length, 1, 'the phone is further: uploaded at start');
  h.setPhone(saves(4)); h.sync.changed(); h.sync.changed(); h.sync.changed();
  await wait(40);
  assert.equal(h.writes.length, 2, 'three saves, one upload');
  h.hold(true); h.setPhone(saves(9)); h.sync.changed(); await wait(40);
  assert.equal(await h.sync.flush(), false);
  assert.equal(h.writes.length, 2, 'the preview is never uploaded');
  const out = harness(null, saves(3), false);
  await out.sync.start(); out.sync.changed(); await wait(40);
  assert.equal(out.writes.length, 0);
  assert.equal(await out.sync.signIn(), true);
  assert.equal(out.writes.length, 1, 'signing in syncs');
});

test('sync: a cloud further along is offered; keeping the phone overwrites it, choosing the cloud restores it', async () => {
  const h = harness(saves(8), saves(3));
  await h.sync.start();
  assert.deepEqual(h.sync.state().offer && { levels: h.sync.state().offer!.levels }, { levels: 8 });
  h.sync.changed(); await wait(40);
  assert.equal(await h.sync.flush(), false, 'no upload while the offer waits');
  assert.equal(h.writes.length, 0);
  h.sync.acceptOffer();
  assert.equal(h.replaced.length, 1);
  const keep = harness(saves(8), saves(3));
  await keep.sync.start();
  assert.equal(await keep.sync.declineOffer(), true);
  assert.equal(keep.writes.length, 1, 'kept the phone: uploaded over the cloud');
});

test('sync: never winds the cloud back by itself', async () => {
  const h = harness(saves(6), saves(6));
  await h.sync.start();
  h.setPhone(saves(5)); h.sync.changed(); await wait(40);
  assert.equal(h.writes.length, 0, 'a phone behind the cloud does not upload');
});
