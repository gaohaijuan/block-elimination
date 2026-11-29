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

/** Codex review of 0.8.8: three ways a less valuable phone wrote over the cloud's wallet. */
const withWallet = (levels: number, coins: number, tokens: string[] = []): Saves => {
  const s = saves(levels, coins);
  return { ...s, [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...JSON.parse(s[ECONOMY_STORAGE_KEY]!), purchases: { tokens, noAds: false, superPack: false } }) };
};

test('same progress, a richer cloud from another install (or from before installs signed copies) is offered with both wallets', async () => {
  const cloud = withWallet(5, 650), phone = withWallet(5, 50);
  assert.equal(decide(phone, copy(cloud)), 'offer', 'unsigned copy: the player chooses');
  assert.equal(decide(phone, { ...copy(cloud), dev: 'other-phone' }, 'this-phone'), 'offer');
  assert.equal(decide(phone, { ...copy(cloud), dev: 'this-phone' }, 'this-phone'), 'upload', "this phone's own earlier copy: the 600 were spent here");
  assert.equal(decide(withWallet(9, 5000), { ...copy(withWallet(5, 650, ['order-b'])), dev: 'this-phone' }, 'this-phone'), 'offer', 'an order this phone never recorded is never thrown away silently');
  assert.equal(decide(withWallet(9, 5000, ['order-b']), copy(withWallet(5, 650, ['order-b']))), 'upload', 'further, richer and holding every order: the phone wins');
  const h = harness(cloud, phone);
  await h.sync.start();
  assert.deepEqual(h.sync.state().offer, { kind: 'differs', progress: progressOf(cloud), levels: 5, coins: 650, at: 1, local: { levels: 5, coins: 50 } });
  assert.equal(await h.sync.flush(), false);
  assert.equal(h.writes.length, 0, 'nothing written over it without the player');
  assert.equal(await h.sync.declineOffer(), true, 'keeping this phone is the player\'s call');
  assert.equal(JSON.parse(JSON.parse(h.writes[0].data).saves[ECONOMY_STORAGE_KEY]).coins, 50);
});

test('writes go one at a time, each with the saves as they are when it starts: an older one never lands last', async () => {
  const writes: string[] = [];
  let stored = '', phone = withWallet(5, 650);
  const plugin: CloudPlugin = {
    status: async () => ({ available: true, signedIn: true }),
    signIn: async () => ({ signedIn: true }),
    read: async () => ({ data: stored }),
    // The 680 write is slow, the 700 one quick (the 0.8.8 race: 700 finished first, then the older write landed over it).
    write: async options => { const coins = JSON.parse(JSON.parse(options.data).saves[ECONOMY_STORAGE_KEY]).coins; writes.push(`start ${coins}`); await wait(coins === 680 ? 40 : 2); stored = options.data; writes.push(`done ${coins}`); },
  };
  const sync = createCloudSync(plugin, { read: () => phone, replace() {} }, { held: () => false, describe: () => '', onChange() {}, delayMs: 5, device: 'me' });
  await sync.start();
  phone = withWallet(5, 680);
  const first = sync.flush();
  await wait(5);
  phone = withWallet(5, 700);
  const second = sync.flush();
  await Promise.all([first, second]);
  assert.deepEqual(writes, ['start 650', 'done 650', 'start 680', 'done 680', 'start 700', 'done 700'], 'one at a time, in order');
  assert.equal(JSON.parse(JSON.parse(stored).saves[ECONOMY_STORAGE_KEY]).coins, 700, 'the newest saves are what the cloud keeps');
  assert.equal(JSON.parse(stored).dev, 'me', 'signed by this install');
});

test('a failed first read is read again before anything is written', async () => {
  let reads = 0, stored = JSON.stringify(copy(withWallet(5, 650)));
  const writes: string[] = [];
  const plugin: CloudPlugin = {
    status: async () => ({ available: true, signedIn: true }),
    signIn: async () => ({ signedIn: true }),
    read: async () => { if (reads++ === 0) throw new Error('offline'); return { data: stored }; },
    write: async options => { writes.push(options.data); stored = options.data; },
  };
  const sync = createCloudSync(plugin, { read: () => withWallet(5, 50), replace() {} }, { held: () => false, describe: () => '', onChange() {}, delayMs: 5 });
  await sync.start();
  assert.equal(sync.state().failed, true);
  assert.equal(await sync.flush(), false, 'the player taps Sync: the cloud is read first');
  assert.equal(reads, 2);
  assert.equal(writes.length, 0, '650 in the cloud not overwritten by 50');
  assert.equal(sync.state().offer?.kind, 'differs');
});
