import test from 'node:test';
import { createLevel, placePiece } from '../src/core/game.ts';
import { LEVELS } from '../src/core/levels.ts';
import assert from 'node:assert/strict';
import { CAMPAIGN_STORAGE_KEY, sanitizeCampaign } from '../src/services/campaign.ts';
import { ECONOMY_STORAGE_KEY, sanitizeEconomy } from '../src/services/economy.ts';
import { closePurchase, grantPurchase, reopenPurchase } from '../src/services/purchases.ts';
import { BEST_SCORE_KEY, RUN_KEY, createCloudSync, decide, isFresh, progressOf, readCopy, runConflict, settleConflict, withLedger, type CloudCopy, type CloudPlugin, type Saves } from '../src/services/cloud-save.ts';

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
  assert.equal(decide(saves(5, 10), { ...copy(saves(5)), dev: 'this' }, 'this'), 'upload', 'same progress, other coins than its own earlier copy: the phone wins');
  assert.equal(decide(saves(5, 10), copy(saves(5))), 'offer', 'other coins than an unsigned copy (maybe another phone\'s spend): asked');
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

test('after a restore the leaving page uploads nothing: its pause and destroy saves stay off the cloud (Codex review 12-01, #2)', async () => {
  const h = harness(saves(8, 650), saves(3, 20));
  await h.sync.start();
  h.sync.acceptOffer();
  assert.equal(h.replaced.length, 1);
  // The old page's lifecycle saves its level under way (it never saw the restore) and the page goes to the background.
  h.setPhone(saves(3, 20)); h.sync.changed(); await wait(40);
  assert.equal(await h.sync.flush(), false);
  assert.equal(await h.sync.declineOffer(), false);
  h.sync.acceptOffer();
  assert.equal(h.writes.length, 0, 'nothing went up over the restored cloud');
  assert.equal(h.replaced.length, 1, 'restored once');
  // The same for a reinstall restored by itself.
  const auto = harness(saves(7, 300), {});
  await auto.sync.start();
  auto.setPhone(saves(0, 5)); auto.sync.changed(); await wait(40);
  assert.equal(await auto.sync.flush(), false);
  assert.equal(auto.writes.length, 0);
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
  assert.equal(decide(withWallet(9, 5000, ['order-b']), { ...copy(withWallet(5, 650, ['order-b'])), dev: 'this-phone' }, 'this-phone'), 'upload', 'further than its own earlier copy: the phone wins');
  assert.equal(decide(withWallet(9, 5000, ['order-b']), copy(withWallet(5, 650, ['order-b']))), 'offer', 'another phone\'s (or an unsigned) copy with another wallet is never written over unasked (Codex retest of 1.0.4)');
  assert.equal(decide(withWallet(9, 650, ['order-b']), copy(withWallet(5, 650, ['order-b']))), 'upload', 'the same wallet, further along: uploaded');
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

/** Codex independent retest of 0.9.4: two phones that both compared once, and a write the plugin refused. */
function sharedCloud(initial: CloudCopy | null) {
  let stored = initial ? JSON.stringify(initial) : '';
  const reads: string[] = [], writes: string[] = [];
  const plugin = (name: string, refuse?: () => string | null): CloudPlugin => ({
    status: async () => ({ available: true, signedIn: true }),
    signIn: async () => ({ signedIn: true }),
    read: async () => { reads.push(name); return { data: stored }; },
    // Like CloudSavePlugin.write: refuses when the saved game no longer holds `expected`.
    write: async options => {
      const why = refuse?.() ?? (options.expected !== undefined && options.expected !== stored ? 'changed' : null);
      if (why) throw new Error(why);
      writes.push(name); stored = options.data;
    },
  });
  return { plugin, reads, writes, coins: () => JSON.parse(readCopy(stored)!.saves[ECONOMY_STORAGE_KEY]!).coins as number, set(copy: CloudCopy) { stored = JSON.stringify(copy); } };
}
const client = (plugin: CloudPlugin, phone: () => Saves, device: string, confirmMs?: number) =>
  createCloudSync(plugin, { read: phone, replace() {} }, { held: () => false, describe: () => '', onChange() {}, delayMs: 5, device, ...(confirmMs ? { confirmMs } : {}) });

test('two phones that both compared at start: the second never writes over the first one\'s new coins and order', async () => {
  let a = withWallet(5, 50), b = withWallet(5, 50);
  const cloud = sharedCloud({ v: 1, at: 1, dev: 'A', saves: a });
  const phoneA = client(cloud.plugin('A'), () => a, 'A'), phoneB = client(cloud.plugin('B'), () => b, 'B');
  await Promise.all([phoneA.start(), phoneB.start()]);
  a = withWallet(5, 650, ['order-on-A']);
  assert.equal(await phoneA.flush(), true);
  assert.equal(cloud.coins(), 650);
  assert.equal(await phoneB.flush(), false, 'B reads first and sees another phone\'s copy');
  assert.equal(cloud.coins(), 650, 'not overwritten');
  assert.equal(phoneB.state().offer?.kind, 'differs', 'B is asked, both wallets shown');
  assert.deepEqual(phoneB.state().offer?.local, { levels: 5, coins: 50 });
  // A keeps playing: its own copy is still in the cloud, so it writes as before.
  a = withWallet(5, 700, ['order-on-A']);
  assert.equal(await phoneA.flush(), true);
  assert.equal(cloud.coins(), 700);
});

/**
 * Codex independent retest of 0.9.9: Play's saved games have no conditional commit, so two phones can both pass the
 * `expected` check on the same copy and both commit. Worst case modelled here: both are told it worked and the cloud
 * silently keeps the last one. Neither phone's saves are touched by that; the phone whose copy was dropped reads the
 * cloud again shortly after its write (1.0.4), finds a copy it never saw, and compares (here: asked) without waiting for
 * its next save, so nothing is lost without the player.
 */
test('two phones commit over the same copy at once and the cloud keeps only one: the other finds out by itself within seconds', async () => {
  let a = withWallet(5, 50), b = withWallet(5, 50);
  let stored = JSON.stringify({ v: 1, at: 1, dev: 'A', ledger: 2, saves: a }), racing = false, checked = 0, release = () => {};
  const both = new Promise<void>(resolve => { release = resolve; });
  const plugin = (name: string): CloudPlugin => ({
    status: async () => ({ available: true, signedIn: true }),
    signIn: async () => ({ signedIn: true }),
    read: async () => ({ data: stored }),
    write: async options => {
      if (options.expected !== undefined && options.expected !== stored) throw new Error('changed');
      if (racing) { if (++checked === 2) release(); await both; if (name === 'B') await wait(5); }
      stored = options.data;
    },
  });
  const phoneA = client(plugin('A'), () => a, 'A', 30), phoneB = client(plugin('B'), () => b, 'B', 30);
  await Promise.all([phoneA.start(), phoneB.start()]);
  a = withWallet(5, 650, ['order-on-A']); b = withWallet(6, 50);
  racing = true;
  assert.deepEqual(await Promise.all([phoneA.flush(), phoneB.flush()]), [true, true], 'both commits reported success');
  racing = false;
  assert.equal(readCopy(stored)!.dev, 'B', 'the cloud kept only B\'s copy');
  assert.equal(phoneA.state().offer, null);
  await wait(80);
  assert.equal(readCopy(stored)!.dev, 'B', 'A\'s check read compares before writing: B\'s copy not written over');
  assert.equal(phoneB.state().offer, null, 'B\'s check finds its own copy: nothing to do');
  assert.deepEqual(phoneA.state().offer && { kind: phoneA.state().offer!.kind, local: phoneA.state().offer!.local }, { kind: 'further', local: { levels: 5, coins: 650 } }, 'A is asked; its 600 are still on A');
  assert.equal(await phoneA.declineOffer(), true, 'A keeps its own saves: written over B\'s copy');
  await wait(80);
  assert.equal(phoneB.state().offer?.kind, undefined, 'B has not read since');
  assert.equal(await phoneB.flush(), false, 'B in turn finds a copy it never saw');
  assert.equal(phoneB.state().offer?.kind, 'differs', 'B is asked (A\'s order is in the cloud), its level 6 still on B');
});

/** Codex independent retest of 1.0.4: the check after a write only reads; another phone's spend is never written over unasked. */
test('the check after a write never writes: another phone\'s spend, a stale cache, offline then online, repeated syncs', async () => {
  // Same progress and orders; B spent 600 (50 left) after A wrote its 650.
  const order = ['order-shared'];
  let a = withWallet(5, 650, order), stored = '', reads = 0, failing = false;
  const writes: string[] = [];
  let staleCopy: string | null = null;
  const plugin: CloudPlugin = {
    status: async () => ({ available: true, signedIn: true }),
    signIn: async () => ({ signedIn: true }),
    read: async () => { reads++; if (failing) throw new Error('offline'); return { data: staleCopy ?? stored }; },
    write: async options => { if (options.expected !== undefined && options.expected !== (staleCopy ?? stored)) throw new Error('changed'); writes.push(options.data); stored = options.data; },
  };
  const phoneA = client(plugin, () => a, 'A', 20);
  await phoneA.start();
  assert.equal(writes.length, 1, 'A wrote its 650');
  stored = JSON.stringify({ v: 1, at: 2, dev: 'B', ledger: 2, saves: withWallet(5, 50, order) });
  await wait(60);
  assert.equal(writes.length, 1, 'the check did not write A\'s 650 back over B\'s spend');
  assert.equal(readCopy(stored)!.dev, 'B');
  assert.deepEqual(phoneA.state().offer && { kind: phoneA.state().offer!.kind, coins: phoneA.state().offer!.coins, local: phoneA.state().offer!.local.coins }, { kind: 'differs', coins: 50, local: 650 }, 'A is asked, both wallets shown');
  // An ordinary sync does not write over it either while the question waits, nor after "keep this phone" is undecided.
  assert.equal(await phoneA.flush(), false);
  assert.equal(writes.length, 1);

  // A stale cache: every read returns this phone's own older copy. The check reads, writes nothing, schedules nothing more.
  let b = withWallet(5, 650, order);
  stored = ''; writes.length = 0; staleCopy = null;
  const phoneB = client(plugin, () => b, 'B2', 20);
  await phoneB.start();
  assert.equal(writes.length, 1);
  staleCopy = JSON.stringify({ v: 1, at: 0, dev: 'B2', ledger: 2, saves: withWallet(4, 600, order) });
  const before = reads;
  await wait(100);
  assert.equal(writes.length, 1, 'no write from the check');
  assert.equal(reads - before, 1, 'one check read, none rescheduled');
  // The next ordinary sync compares and writes once (over its own older copy), then one check, which writes nothing.
  b = withWallet(5, 700, order);
  assert.equal(await phoneB.flush(), true);
  assert.equal(writes.length, 2);
  staleCopy = null; await wait(60);
  assert.equal(writes.length, 2, 'repeated syncs: no extra writes');

  // Offline at the check: it fails quietly, nothing written or rescheduled; back online the next sync writes once.
  failing = true; b = withWallet(5, 720, order);
  assert.equal(await phoneB.flush(), false);
  failing = false; await wait(60);
  assert.equal(writes.length, 2);
  assert.equal(await phoneB.flush(), true);
  assert.equal(writes.length, 3);
});

test('a write the plugin refused (conflict, or the saved game changed) is compared again on the next sync', async () => {
  const cloud = sharedCloud({ v: 1, at: 1, dev: 'A', saves: withWallet(5, 50) });
  let refuse: string | null = null, mine = withWallet(5, 50);
  const phone = client(cloud.plugin('B', () => { const why = refuse; refuse = null; return why; }), () => mine, 'B');
  await phone.start();
  mine = withWallet(5, 60);
  refuse = 'conflict';
  assert.equal(await phone.flush(), false, 'Play answered conflict');
  assert.equal(phone.state().failed, true);
  // What the conflict was about: another phone's copy, now in the cloud.
  cloud.set({ v: 1, at: 2, dev: 'A', saves: withWallet(5, 650, ['order-on-A']) });
  const readsBefore = cloud.reads.length;
  assert.equal(await phone.flush(), false);
  assert.equal(cloud.reads.length, readsBefore + 1, 'read again before any retry');
  assert.equal(cloud.coins(), 650, 'never overwritten with 60');
  assert.equal(phone.state().offer?.kind, 'differs');

  // The plugin itself refuses a write over a copy the phone did not see (another phone wrote between read and write).
  const race = sharedCloud({ v: 1, at: 1, dev: 'A', saves: withWallet(5, 50) });
  let other = withWallet(5, 50);
  const plugin = race.plugin('B');
  let racing = false;
  const slow: CloudPlugin = { ...plugin, read: async () => { const r = await plugin.read(); if (racing) race.set({ v: 1, at: 3, dev: 'A', saves: withWallet(5, 900, ['order-x']) }); return r; } };
  const p = client(slow, () => other, 'B');
  await p.start();
  other = withWallet(6, 60); racing = true;
  assert.equal(await p.flush(), false, 'refused: changed');
  assert.equal(race.coins(), 900);
  assert.equal(p.state().failed, true);
});

test('single phone: every sync reads, then writes over its own copy', async () => {
  let phone = withWallet(3, 10);
  const cloud = sharedCloud(null);
  const p = client(cloud.plugin('A'), () => phone, 'A');
  await p.start();
  assert.deepEqual(cloud.writes, ['A'], 'first upload');
  phone = withWallet(4, 0);
  assert.equal(await p.flush(), true, 'spent coins on its own copy: fine');
  assert.equal(await p.flush(), true, 'again (leaving the app flushes): still its own copy');
  assert.deepEqual(cloud.writes, ['A', 'A', 'A']);
  assert.equal(cloud.coins(), 0);
});

/** Codex independent retest of 0.9.6. */
test('coins bought and spent on tools, or any store order on record, is not a new install: offered, never restored over', () => {
  const spent: Saves = { [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...sanitizeEconomy(null), coins: 0, inventory: { hint: 15, rotate: 3, refresh: 3, bomb: 0, bulldozer: 0 }, purchases: { tokens: ['order-600'], open: ['order-600'], noAds: false, superPack: false } }) };
  assert.equal(isFresh(spent), false);
  assert.equal(decide(spent, copy(saves(5))), 'offer');
  const toolsOnly: Saves = { [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...sanitizeEconomy(null), inventory: { hint: 4, rotate: 3, refresh: 3, bomb: 0, bulldozer: 0 } }) };
  assert.equal(isFresh(toolsOnly), false, 'more tools than a new install starts with');
  const orderOnly: Saves = { [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...sanitizeEconomy(null), purchases: { tokens: ['spent-order'], noAds: false, superPack: false } }) };
  assert.equal(isFresh(orderOnly), false, 'an order on record');
  const usedTools: Saves = { [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...sanitizeEconomy(null), inventory: { hint: 1, rotate: 3, refresh: 3, bomb: 0, bulldozer: 0 } }) };
  assert.equal(isFresh(usedTools), true, 'fewer tools than a new install: still nothing to keep');
  const noAdsBack: Saves = { [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...sanitizeEconomy(null), purchases: { tokens: ['no-ads-order'], open: ['no-ads-order'], noAds: true, superPack: false } }) };
  assert.equal(isFresh(noAdsBack), true, '"no ads" Play handed back is still a new install');
});

test('a restore keeps this phone\'s purchase ledger: an older copy cannot let a still-open order pay twice', async () => {
  const order = 'still-open-order';
  const phone: Saves = { ...saves(2), [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...JSON.parse(saves(2, 90_600)[ECONOMY_STORAGE_KEY]!), purchases: { tokens: [order, 'local-only'], open: [order], noAds: true, superPack: false } }) };
  // A backup further along whose ledger lost the order (0.9.4 trimmed it: 150 orders later, its list was full) though
  // its coins include it.
  const full = Array.from({ length: 100 }, (_, i) => `older-closed-${i}`);
  const backup = { ...saves(8, 90_600), [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...JSON.parse(saves(8, 90_600)[ECONOMY_STORAGE_KEY]!), purchases: { tokens: full, noAds: false, superPack: false } }) };
  const restored = withLedger(copy(backup), phone);
  const wallet = sanitizeEconomy(restored[ECONOMY_STORAGE_KEY]!);
  assert.equal(wallet.coins, 90_600, 'the backup\'s wallet');
  assert.ok([order, 'local-only'].every(token => wallet.purchases.tokens.includes(token)), 'both of this phone\'s orders on record (the oldest finished one trimmed)');
  assert.deepEqual(wallet.purchases.open, [order]);
  assert.equal(wallet.purchases.noAds, true);
  assert.equal(grantPurchase(wallet, { productId: 'coins_600', token: order, state: 'purchased', acknowledged: false }), null, 'Play reporting it again pays nothing');
  assert.equal(withLedger(copy(backup), {}), backup, 'nothing on the phone: the backup as it is');
  // A copy from 0.9.9 on never drops an open order: one it lacks was bought on this phone after it, so Play pays it
  // again onto the restored wallet (its coins went with the wallet the restore replaced). Finished ones stay on record.
  const newer = sanitizeEconomy(withLedger({ ...copy(backup), ledger: 2 }, phone)[ECONOMY_STORAGE_KEY]!);
  assert.ok(newer.purchases.tokens.includes('local-only') && !newer.purchases.tokens.includes(order));
  assert.equal(newer.purchases.open, undefined);
  assert.notEqual(grantPurchase(newer, { productId: 'coins_600', token: order, state: 'purchased', acknowledged: false }), null);
  assert.equal(newer.purchases.noAds, true);
  // Through the sync loop: choosing the cloud and a new install's restore both carry the ledger over.
  const h = harness(backup, phone);
  await h.sync.start();
  assert.equal(h.sync.state().offer?.kind, 'further');
  h.sync.acceptOffer();
  assert.ok(sanitizeEconomy(h.replaced[0][ECONOMY_STORAGE_KEY]!).purchases.tokens.includes(order));
});

/** Codex independent retest of 0.9.9: an old copy that never trimmed its ledger cannot hold a later order's coins. */
test('restoring an old copy whose ledger was never full: an order bought after it and still open is paid again, once', () => {
  const later = 'open-after-backup', paid = (wallet: ReturnType<typeof sanitizeEconomy>) => grantPurchase(wallet, { productId: 'coins_600', token: later, state: 'purchased', acknowledged: false });
  const phone: Saves = { ...saves(2), [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...JSON.parse(saves(2, 600)[ECONOMY_STORAGE_KEY]!), purchases: { tokens: ['finished-here', later], open: [later], noAds: false, superPack: false } }) };
  const ledger = (tokens: string[], open?: string[]) => ({ ...saves(8, 50), [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...JSON.parse(saves(8, 50)[ECONOMY_STORAGE_KEY]!), purchases: { tokens, ...(open ? { open } : {}), noAds: false, superPack: false } }) });
  const restore = (backup: Saves, ledger2 = false) => sanitizeEconomy(withLedger({ ...copy(backup), ...(ledger2 ? { ledger: 2 as const } : {}) }, phone)[ECONOMY_STORAGE_KEY]!);
  // 0.8.1 to 0.9.8 copies that never held 100 orders: empty, a few, 98 finished plus an open one.
  for (const backup of [ledger([]), ledger(['bought-before']), ledger([...Array.from({ length: 98 }, (_, i) => `f-${i}`), 'o-1'], ['o-1'])]) {
    const wallet = restore(backup);
    assert.equal(wallet.coins, 50, 'the backup\'s wallet');
    assert.equal(wallet.purchases.tokens.includes(later), false, 'left off: the backup never had it');
    assert.ok(wallet.purchases.tokens.includes('finished-here'), 'finished orders stay on record');
    assert.equal(paid(wallet)?.coins, 650, 'Play reporting it pays it onto the restored wallet');
  }
  // The order already in the backup (granted there, so its coins are in that wallet): kept, never paid twice.
  const inBackup = restore(ledger(['bought-before', later], [later]));
  assert.equal(paid(inBackup), null);
  assert.deepEqual(inBackup.purchases.open, [later]);
  // A full old ledger may have cut it with its coins inside: kept on record (Codex retest of 0.9.6).
  const full = restore(ledger(Array.from({ length: 100 }, (_, i) => `f-${i}`)));
  assert.equal(paid(full), null);
  // Trimmed, then one of its orders reopened (Codex retest of 1.0.1): 99 finished and 1 open is still 100 on record.
  const reopened = restore(ledger([...Array.from({ length: 99 }, (_, i) => `f-${i}`), 'o-1'], ['o-1']));
  assert.equal(paid(reopened), null);
  // A 0.9.9 copy: the same as a never-full one, even when full.
  assert.equal(paid(restore(ledger(Array.from({ length: 100 }, (_, i) => `f-${i}`)), true))?.coins, 650);
});

/** Codex independent retest of 1.0.1: going back to an older copy must not undo real money paid since, nor pay twice. */
test('restoring a copy older than this phone\'s orders grants each one it never had again, once, open or finished', async () => {
  const order = (token: string) => ({ productId: 'coins_600', token, state: 'purchased' as const, acknowledged: false });
  const backup = (coins: number, hint: number, tokens: string[] = []) => ({ ...saves(8, coins), [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...JSON.parse(saves(8, coins)[ECONOMY_STORAGE_KEY]!), inventory: { hint, rotate: 3, refresh: 3, bomb: 0, bulldozer: 0 }, purchases: { tokens, noAds: false, superPack: false } }) });
  // This phone: 600 bought and spent on 12 hints (finished), then another 600 (still open in Play).
  let wallet = closePurchase(grantPurchase(sanitizeEconomy(null), order('first'))!, 'first')!;
  wallet = { ...wallet, coins: 0, inventory: { ...wallet.inventory, hint: 15 } };
  wallet = grantPurchase(wallet, order('second'))!;
  const phone: Saves = { ...saves(2), [ECONOMY_STORAGE_KEY]: JSON.stringify(wallet) };
  const restore = (copyOf: Saves, extra: Partial<CloudCopy> = {}) => sanitizeEconomy(withLedger({ ...copy(copyOf), ...extra }, phone)[ECONOMY_STORAGE_KEY]!);
  // A backup from before both: its 50 coins and 4 hints, and both orders paid onto it.
  const before = restore(backup(50, 4));
  assert.deepEqual({ coins: before.coins, hint: before.inventory.hint }, { coins: 1250, hint: 4 }, 'the backup\'s tools, both orders\' coins');
  assert.deepEqual(before.purchases.open, ['second'], 'still open as on this phone');
  assert.ok(before.purchases.tokens.includes('first'));
  assert.equal(grantPurchase(before, order('second')), null, 'Play reporting the open one again pays nothing');
  assert.equal(grantPurchase(before, order('first')), null);
  // A backup that already had the first (its 600 spent on hints there): only the second.
  const after = restore(backup(0, 15, ['first']));
  assert.deepEqual({ coins: after.coins, hint: after.inventory.hint }, { coins: 600, hint: 15 });
  // The same through a 0.9.9 copy, and through the sync loop: the offer shows what the restore gives.
  assert.equal(restore(backup(50, 4), { ledger: 2 }).coins, 1250);
  const h = harness(backup(50, 4), phone);
  await h.sync.start();
  assert.equal(h.sync.state().offer?.coins, 1250, 'the offer shows the coins the restore gives');
  h.sync.acceptOffer();
  assert.equal(sanitizeEconomy(h.replaced[0][ECONOMY_STORAGE_KEY]!).coins, 1250);
  // A copy that may have cut them (a full old ledger): nothing paid again, the records kept.
  const full = restore(backup(50, 4, Array.from({ length: 100 }, (_, i) => `f-${i}`)));
  assert.equal(full.coins, 50);
  assert.ok(['first', 'second'].every(token => full.purchases.tokens.includes(token)));
  // Granted before 1.0.3 (no product on record): an open one is left for Play to pay; a finished one stays on record,
  // its coins gone with this phone's wallet (nothing says what it was).
  const unrecorded: Saves = { ...phone, [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...wallet, purchases: { ...wallet.purchases, products: undefined } }) };
  const old = sanitizeEconomy(withLedger(copy(backup(50, 4)), unrecorded)[ECONOMY_STORAGE_KEY]!);
  assert.equal(old.coins, 50);
  assert.ok(old.purchases.tokens.includes('first') && !old.purchases.tokens.includes('second'));
  assert.equal(grantPurchase(old, order('second'))?.coins, 650);
});

test('a read that met a conflict (the plugin kept the other phone\'s copy) is compared and asked about, never written over', async () => {
  const mine = { v: 1 as const, at: 1, dev: 'B', ledger: 2 as const, saves: withWallet(5, 50) };
  let data = JSON.stringify(mine), conflict = false, other = '';
  const writes: string[] = [];
  const plugin: CloudPlugin = {
    status: async () => ({ available: true, signedIn: true }),
    signIn: async () => ({ signedIn: true }),
    read: async options => { assert.equal(options?.device, 'B', 'the plugin is told which copies are this phone\'s'); return conflict ? { data, conflict, other } : { data }; },
    write: async options => { writes.push(options.data); data = options.data; },
  };
  let phone = withWallet(5, 50);
  const sync = createCloudSync(plugin, { read: () => phone, replace() {} }, { held: () => false, describe: () => '', onChange() {}, delayMs: 5, device: 'B' });
  await sync.start();
  // Another phone committed from the same copy; the plugin kept that phone's copy (orders this phone never saw).
  other = data; data = JSON.stringify({ v: 1, at: 2, dev: 'A', saves: withWallet(5, 650, ['order-A']) }); conflict = true;
  phone = withWallet(5, 60);
  assert.equal(await sync.flush(), false);
  assert.equal(writes.length, 0);
  assert.equal(sync.state().offer?.kind, 'differs', 'asked, both wallets shown');
});

test('a conflict comes with both copies: the sync keeps one, grants it the other\'s paid orders, then resolves (Codex review 12-01, #3)', async () => {
  // A: 4 levels, 50 coins. B: 1 level, 650 coins, 600 of them a paid order (finished, product on record).
  const walletB = { ...JSON.parse(withWallet(1, 650)[ECONOMY_STORAGE_KEY]!), purchases: { tokens: ['order-B'], products: { 'order-B': 'coins_600' }, noAds: false, superPack: false } };
  const a = JSON.stringify({ v: 1, at: 2, dev: 'A', ledger: 2, saves: withWallet(4, 50) });
  const b = JSON.stringify({ v: 1, at: 3, dev: 'B', ledger: 2, saves: { ...withWallet(1, 650), [ECONOMY_STORAGE_KEY]: JSON.stringify(walletB) } });
  let stored = '', open = true;
  const resolved: { conflictId: string; data: string; progress: number }[] = [], writes: string[] = [], replaced: Saves[] = [];
  const plugin: CloudPlugin = {
    status: async () => ({ available: true, signedIn: true }),
    signIn: async () => ({ signedIn: true }),
    read: async () => open ? { data: a, other: b, conflict: true, conflictId: 'c-1' } : { data: stored },
    resolve: async options => { assert.ok(open, 'resolved once'); resolved.push(options); stored = options.data; open = false; },
    write: async options => { writes.push(options.data); stored = options.data; },
  };
  // A new install C (a third phone, or either phone reinstalled under a new name): neither copy is its own.
  const sync = createCloudSync(plugin, { read: () => ({}), replace: s => { replaced.push(s); } }, { held: () => false, describe: () => '', onChange() {}, delayMs: 5, device: 'C' });
  await sync.start();
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].conflictId, 'c-1');
  const kept = readCopy(resolved[0].data)!, wallet = sanitizeEconomy(kept.saves[ECONOMY_STORAGE_KEY]!);
  assert.equal(sanitizeCampaign(kept.saves[CAMPAIGN_STORAGE_KEY]!).completed.length, 4, 'the copy further along stays');
  assert.equal(wallet.coins, 650, 'B\'s paid 600 granted onto A\'s 50');
  assert.ok(wallet.purchases.tokens.includes('order-B'), 'the order on record, never paid again');
  assert.equal(resolved[0].progress, progressOf(kept.saves));
  assert.equal(replaced.length, 1, 'C restores what the cloud kept');
  assert.equal(sanitizeEconomy(replaced[0][ECONOMY_STORAGE_KEY]!).coins, 650);
  assert.equal(writes.length, 0);
  // A copy this phone wrote is its history (its saves are on the phone, compared next): the other phone's stays as is.
  assert.equal(settleConflict(a, b, 'A'), b);
  assert.equal(settleConflict(a, b, 'B'), a);
  // Nothing to grant (the dropped copy's orders are on the kept one): the kept copy is unchanged.
  assert.equal(settleConflict(a, JSON.stringify({ v: 1, at: 9, dev: 'B', saves: withWallet(1, 900) })), a);
  // A copy that is empty or not ours never wins over a real one.
  assert.equal(settleConflict('', a), a);
  assert.equal(settleConflict(a, 'junk'), a);
});

test('801 granted an order, a later version consumed it, then a backup from before the purchase is restored: the paid coins stay (Codex review 12-01, #4)', () => {
  // 801's ledger: the token only (no open list, no product), 650 coins = 50 + the 600 bought.
  const before = withWallet(3, 50);
  const shipped = sanitizeEconomy({ ...JSON.parse(withWallet(3, 650)[ECONOMY_STORAGE_KEY]!), purchases: { tokens: ['t-801'], noAds: false, superPack: false } });
  // After the upgrade Play lists it unfinished with its product: recorded (open, named) before it is consumed, then closed.
  const recorded = reopenPurchase(shipped, 't-801', 'coins_600')!;
  assert.deepEqual(recorded.purchases.open, ['t-801']);
  assert.equal(recorded.purchases.products?.['t-801'], 'coins_600');
  const consumed = closePurchase(recorded, 't-801')!;
  assert.equal(reopenPurchase(consumed, 't-801', 'coins_600', false), null, 'nothing more to record');
  const phone: Saves = { ...withWallet(3, 650), [ECONOMY_STORAGE_KEY]: JSON.stringify(consumed) };
  const restored = sanitizeEconomy(withLedger(copy(before), phone)[ECONOMY_STORAGE_KEY]!);
  assert.equal(restored.coins, 650, 'the 600 paid is granted onto the backup\'s 50');
  assert.ok(restored.purchases.tokens.includes('t-801'), 'and never paid a third time');
  // An acknowledged one-time order (No Ads) is only named, not reopened.
  const noAds = sanitizeEconomy({ ...sanitizeEconomy(null), purchases: { tokens: ['na'], noAds: true, superPack: false } });
  const named = reopenPurchase(noAds, 'na', 'no_ads', false)!;
  assert.equal(named.purchases.open, undefined);
  assert.equal(named.purchases.products?.['na'], 'no_ads');
});

test('a level under way counts: another phone\'s board is never written over unasked, and a first board is worth uploading (Codex review 12-01, #8)', () => {
  /** A run of `levelIndex` with `moves` pieces placed. */
  const runAt = (levelIndex: number, moves: number, runId: string) => {
    let state = createLevel(LEVELS[levelIndex].id);
    for (let i = 0; i < moves; i++) {
      let placed: ReturnType<typeof placePiece> = null;
      for (let p = 0; p < state.pieces.length && !placed; p++) for (let y = 0; y < 8 && !placed; y++) for (let x = 0; x < 8 && !placed; x++) placed = placePiece(state, p, x, y);
      assert.ok(placed); state = placed!.state;
    }
    return JSON.stringify({ v: 1, state, uses: { refresh: 0, rotate: 0, revive: 0 }, grants: { refresh: 3, rotate: 3 }, runId });
  };
  // Both phones cleared level 1 with 50 coins; B placed a piece on level 2 and synced; A has no board.
  const a = withWallet(1, 50), b: Saves = { ...withWallet(1, 50), [RUN_KEY]: runAt(1, 1, 'run-B') };
  assert.ok(progressOf(b) > progressOf(a), 'the board under way is further');
  const cloudB = { v: 1 as const, at: 2, dev: 'B', saves: b };
  assert.equal(decide(a, cloudB, 'A'), 'offer', 'A asks instead of writing over B\'s level 2');
  // A on another board of the same level (another run), even with more moves: asked too.
  const a2: Saves = { ...a, [RUN_KEY]: runAt(1, 2, 'run-A') };
  assert.equal(runConflict(a2, cloudB, 'A'), true);
  assert.equal(decide(a2, cloudB, 'A'), 'offer');
  // The same run further along here (B's board restored on A, then played on): uploaded.
  const same: Saves = { ...a, [RUN_KEY]: runAt(1, 2, 'run-B') };
  assert.equal(decide(same, cloudB, 'A'), 'upload');
  // A board from fewer levels cleared is an old one; this phone's own copy is its history.
  assert.equal(decide(withWallet(2, 50), cloudB, 'A'), 'upload');
  assert.equal(decide(a2, { ...cloudB, dev: 'A' }, 'A'), 'upload');
  // Nothing cleared, the starting wallet, one piece placed on level 1: not a new install; uploaded to an empty cloud.
  const first: Saves = { [ECONOMY_STORAGE_KEY]: JSON.stringify(sanitizeEconomy(null)), [RUN_KEY]: runAt(0, 1, 'run-1') };
  assert.equal(isFresh(first), false);
  assert.equal(decide(first, null), 'upload');
});

test('after a restore that granted this phone\'s paid orders onto the cloud copy, the restarted page uploads it once instead of asking again (Codex review 12-01, #9)', async () => {
  // A: 650 coins, 600 of them its own recorded order. B's backup: more levels, 50 coins.
  const walletA = { ...JSON.parse(withWallet(2, 650)[ECONOMY_STORAGE_KEY]!), purchases: { tokens: ['order-A'], products: { 'order-A': 'coins_600' }, noAds: false, superPack: false } };
  const phone: Saves = { ...withWallet(2, 650), [ECONOMY_STORAGE_KEY]: JSON.stringify(walletA) };
  const backup = JSON.stringify({ v: 1, at: 1, dev: 'B', ledger: 2, saves: withWallet(5, 50) });
  let stored = backup;
  const writes: { data: string; expected?: string }[] = [];
  const plugin: CloudPlugin = {
    status: async () => ({ available: true, signedIn: true }), signIn: async () => ({ signedIn: true }),
    read: async () => ({ data: stored }),
    write: async options => { if (options.expected !== undefined && options.expected !== stored) throw new Error('changed'); writes.push(options); stored = options.data; },
  };
  const page = (local: Saves, restoredFrom?: string) => {
    const out: { replaced: { saves: Saves; from: string } | null; settled: number } = { replaced: null, settled: 0 };
    const sync = createCloudSync(plugin, { read: () => local, replace: (saves, from) => { out.replaced = { saves, from }; } },
      { held: () => false, describe: () => '', onChange() {}, delayMs: 5, device: 'A', ...(restoredFrom ? { restoredFrom, restoredSettled: () => { out.settled++; } } : {}) });
    return { sync, out };
  };
  const before = page(phone);
  await before.sync.start();
  assert.equal(before.sync.state().offer?.coins, 650, 'offered with the coins the restore gives');
  before.sync.acceptOffer();
  const restored = before.out.replaced!;
  assert.equal(restored.from, backup, 'the restore names the copy it came from');
  assert.equal(sanitizeEconomy(restored.saves[ECONOMY_STORAGE_KEY]!).coins, 650);
  // The page restarts on the restored saves: still that copy in the cloud, so the merge goes up over it, unasked.
  const after = page(restored.saves, restored.from);
  await after.sync.start();
  assert.equal(after.sync.state().offer, null, 'not asked again');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].expected, backup, 'written only over the copy it came from');
  assert.equal(sanitizeEconomy(readCopy(stored)!.saves[ECONOMY_STORAGE_KEY]!).coins, 650);
  assert.equal(after.out.settled, 1, 'the mark goes once the cloud was read');
  // A launch after that has nothing to ask either.
  const later = page(restored.saves);
  await later.sync.start();
  assert.equal(later.sync.state().offer, null);
  // Another phone wrote meanwhile: compared and asked about as a new difference.
  stored = JSON.stringify({ v: 1, at: 5, dev: 'C', ledger: 2, saves: withWallet(6, 900) });
  const moved = page(restored.saves, backup);
  await moved.sync.start();
  assert.equal(moved.sync.state().offer?.levels, 6, 'the newer copy is offered');
  assert.equal(writes.length, 1, 'nothing written over it');
});
