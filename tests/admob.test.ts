import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdLog, createAdMobRewarded, createAdMobSession, type ConsentPlugin, type ConsentState } from '../src/services/admob.ts';

/**
 * A stand-in for the native plugin as the store app reaches it: `window.Capacitor.Plugins.AdMob` is the object Android
 * generates (JSExport), whose addListener returns `{ remove }` at once — not a promise (Redmi 601: the code chained
 * `.then` on it, so only the reward listener was ever added and the dismissal found "No listeners"). `shape: 'promise'`
 * is the @capacitor/core proxy instead. Events reach only listeners still registered, like Plugin.notifyListeners.
 * `show`: 'reward' earns then closes, 'close' closes early, 'reject' cannot open, 'fail' opens and reports
 * onRewardedVideoAdFailedToShow, 'late' closes and only then reports the reward.
 */
function fakePlugin(options: { load?: boolean; show?: 'reward' | 'close' | 'reject' | 'fail' | 'late'; shape?: 'native' | 'promise' } = {}) {
  const listeners = new Map<string, Set<(info?: unknown) => void>>(), calls: string[] = [], unheard: string[] = [];
  const emit = (event: string) => {
    const set = listeners.get(event);
    if (!set?.size) { unheard.push(event); return; }
    for (const listener of [...set]) listener();
  };
  const add = (event: string, listener: (info?: unknown) => void) => {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(listener);
    const handle = { remove: async () => { listeners.get(event)?.delete(listener); } };
    return options.shape === 'promise' ? Promise.resolve(handle) : handle;
  };
  return {
    calls,
    unheard,
    listeners,
    count: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
    plugin: {
      async initialize() { calls.push('initialize'); },
      async prepareRewardVideoAd(o: { adId: string; isTesting?: boolean }) { calls.push(`prepare ${o.adId} ${o.isTesting}`); if (options.load === false) throw new Error('no fill'); },
      // Like the native plugin: the show promise resolves only when the reward is earned (never on an early close).
      showRewardVideoAd() {
        calls.push('show');
        if (options.show === 'reject') return Promise.reject(new Error('cannot show'));
        return new Promise(resolve => setTimeout(() => {
          if (options.show === 'fail') { emit('onRewardedVideoAdFailedToShow'); return; }
          if (options.show === 'late') { emit('onRewardedVideoAdDismissed'); setTimeout(() => { emit('onRewardedVideoAdReward'); resolve({ type: 'coins', amount: 1 }); }, 30); return; }
          if (options.show !== 'close') { emit('onRewardedVideoAdReward'); resolve({ type: 'coins', amount: 1 }); }
          emit('onRewardedVideoAdDismissed');
        }, 5));
      },
      addListener: add as (event: string, listener: (info?: unknown) => void) => any,
    },
  };
}

const state = (ok: boolean, status: string, canRequestAds: boolean, privacyOptions = false): ConsentState => ({ ok, status, canRequestAds, privacyOptions });
/** UMP stand-in: `update`/`form` script the answers; `stored` is what the SDK remembers from an earlier launch. */
function fakeConsent(script: { update?: ConsentState | 'throw'; form?: ConsentState; stored?: ConsentState; privacy?: ConsentState } = {}) {
  const calls: string[] = [], sdk: string[] = [];
  const stored = script.stored ?? state(true, 'UNKNOWN', false);
  const consent: ConsentPlugin = {
    async cached() { calls.push('cached'); return stored; },
    async update(options) { calls.push(`update${options?.debugGeography ? ` ${options.debugGeography}` : ''}`); if (script.update === 'throw') throw new Error('bridge'); return script.update ?? state(true, 'NOT_REQUIRED', true); },
    async showIfRequired() { calls.push('form'); return script.form ?? state(true, 'NOT_REQUIRED', true); },
    async showPrivacyOptions() { calls.push('privacy'); return script.privacy ?? state(true, 'OBTAINED', true, true); },
    async reset() { calls.push('reset'); return state(true, 'UNKNOWN', false); },
    async region() { return { sim: 'us', network: 'us' }; },
    async configure({ treatment }) { return { ok: true, rating: treatment === 'child' ? 'G' : 'T', treatment: treatment === 'child' ? 'CHILD' : 'UNSPECIFIED' }; },
    // The SDK starts through this app's own bridge (setting and start in one call), never the AdMob plugin's initialize.
    async initialize({ treatment }) { sdk.push(treatment); return { ok: true, rating: treatment === 'child' ? 'G' : 'T', treatment: treatment === 'child' ? 'CHILD' : 'UNSPECIFIED' }; },
  };
  return { calls, consent, sdk };
}
const rewardedWith = (plugin: ReturnType<typeof fakePlugin>['plugin'], consent = fakeConsent().consent, log?: (step: string) => void) =>
  createAdMobRewarded(plugin, 'unit', true, createAdMobSession(plugin as any, consent, true, { log }), log);

test('a watched video completes, closing early cancels, and listeners are removed afterwards (Android plugin object)', async () => {
  const watched = fakePlugin({ show: 'reward' });
  assert.equal(await rewardedWith(watched.plugin).request('extraSlot'), 'completed');
  assert.deepEqual(watched.calls, ['prepare unit true', 'show']);
  assert.deepEqual(watched.unheard, [], 'reward and dismissal both heard');
  assert.equal(watched.count(), 0, 'listeners removed');
  const closed = fakePlugin({ show: 'close' });
  assert.equal(await rewardedWith(closed.plugin).request('extraSlot'), 'cancelled');
  assert.deepEqual(closed.unheard, []);
  assert.equal(closed.count(), 0);
});

test('the same through the @capacitor/core proxy, whose addListener returns a promise', async () => {
  const watched = fakePlugin({ show: 'reward', shape: 'promise' });
  assert.equal(await rewardedWith(watched.plugin).request('taskTriple'), 'completed');
  assert.equal(watched.count(), 0);
  assert.equal(await rewardedWith(fakePlugin({ show: 'close', shape: 'promise' }).plugin).request('taskTriple'), 'cancelled');
});

test('a reward reported just after the dismissal still counts; an ad that fails to show pays nothing', async () => {
  assert.equal(await rewardedWith(fakePlugin({ show: 'late' }).plugin).request('checkinDouble'), 'completed');
  const failed = fakePlugin({ show: 'fail' });
  assert.equal(await rewardedWith(failed.plugin).request('freeCoins'), 'error');
  assert.equal(failed.count(), 0);
});

test('every request adds its listeners once and removes them: ten videos in a row leave none behind', async () => {
  const f = fakePlugin({ show: 'reward' }), gateway = rewardedWith(f.plugin);
  for (let i = 0; i < 10; i++) assert.equal(await gateway.request('stamina'), 'completed');
  assert.equal(f.count(), 0);
  assert.deepEqual(f.unheard, []);
});

test('no fill is unavailable, a failed show is an error, a second request while one runs is busy', async () => {
  assert.equal(await rewardedWith(fakePlugin({ load: false }).plugin).request('hint'), 'unavailable');
  assert.equal(await rewardedWith(fakePlugin({ show: 'reject' }).plugin).request('hint'), 'error');
  const gateway = rewardedWith(fakePlugin({ show: 'reward' }).plugin);
  const first = gateway.request('hint');
  assert.equal(await gateway.request('bomb'), 'busy');
  assert.equal(await first, 'completed');
  gateway.dispose();
  assert.equal(await gateway.request('hint'), 'unavailable');
});

test('real network: update, form only if required, then the SDK, then the ad, logged in order without IDs', async () => {
  const ad = fakePlugin({ show: 'reward' }), log = createAdLog(() => 0);
  const { calls, consent } = fakeConsent();
  assert.equal(await rewardedWith(ad.plugin, consent, log.add).request('revive'), 'completed');
  assert.deepEqual(calls, ['update', 'form']);
  assert.deepEqual(ad.calls, ['prepare unit true', 'show']);
  const steps = log.lines().map(line => line.replace(/^\+[\d.]+s /, ''));
  assert.deepEqual(steps, [
    'consent.update', 'consent.update -> ok status=NOT_REQUIRED canRequestAds=true privacyOptions=false',
    'consent.form', 'consent.form -> ok status=NOT_REQUIRED canRequestAds=true privacyOptions=false',
    'ads.initialize adult', 'ads.configure adult -> rating=T treatment=UNSPECIFIED', 'ads.initialize adult -> rating=T treatment=UNSPECIFIED', 'rewarded revive: load', 'rewarded revive: show', 'rewarded revive: completed',
  ]);
  assert.ok(!log.lines().some(line => /ca-app-pub|unit/.test(line)), 'no ad unit or device ID in the log');
});

test('EEA: the required form decides; a refusal after a good update blocks ads until privacy options allow them', async () => {
  const eea = fakeConsent({ update: state(true, 'REQUIRED', false, true), form: state(true, 'OBTAINED', true, true) });
  const ad = fakePlugin({ show: 'reward' });
  const session = createAdMobSession(ad.plugin as any, eea.consent, true);
  await session.start();
  assert.equal(session.allowed(), true); assert.equal(session.privacyRequired(), true);
  assert.deepEqual(ad.calls, [], 'the AdMob plugin\'s initialize is never called');
  assert.deepEqual(eea.sdk, ['adult'], 'the SDK started through the bridge');

  const refused = fakeConsent({ update: state(true, 'REQUIRED', false, true), form: state(true, 'REQUIRED', false, true), privacy: state(true, 'OBTAINED', true, true) });
  const ad2 = fakePlugin({ show: 'reward' });
  const s2 = createAdMobSession(ad2.plugin as any, refused.consent, true);
  const gateway = createAdMobRewarded(ad2.plugin, 'unit', true, s2);
  assert.equal(await gateway.request('hint'), 'unavailable');
  assert.equal(s2.blocked(), true, 'ad entries hide');
  assert.equal(await gateway.request('hint'), 'unavailable');
  assert.deepEqual(refused.calls, ['update', 'form'], 'a clean refusal is not asked again in the same launch');
  assert.deepEqual(ad2.calls, [], 'zero ad requests');
  await s2.showPrivacyOptions();
  assert.equal(s2.blocked(), false);
  assert.equal(await gateway.request('hint'), 'completed');
  assert.deepEqual(ad2.calls, ['prepare unit true', 'show']);
});

test('a failed update or form uses only what the SDK has stored: no history means no requests, a valid one allows them', async () => {
  for (const script of [{ update: state(false, 'UNKNOWN', false) }, { update: 'throw' as const }, { update: state(true, 'REQUIRED', false), form: state(false, 'REQUIRED', false) }]) {
    const { calls, consent } = fakeConsent(script), ad = fakePlugin({ show: 'reward' });
    const session = createAdMobSession(ad.plugin as any, consent, true), gateway = createAdMobRewarded(ad.plugin, 'unit', true, session);
    assert.equal(await gateway.request('bomb'), 'unavailable');
    assert.deepEqual(ad.calls, [], `zero ad requests (${JSON.stringify(script)})`);
    assert.equal(session.allowed(), false); assert.equal(session.blocked(), false, 'unknown is retried, not hidden');
    await gateway.request('bomb');
    assert.equal(calls.filter(c => c === 'update').length, 2, 'the next ad tries the update again');
  }
  const history = fakeConsent({ update: state(false, 'OBTAINED', true), stored: state(true, 'OBTAINED', true) }), ad = fakePlugin({ show: 'reward' });
  assert.equal(await rewardedWith(ad.plugin, history.consent).request('bomb'), 'completed');
  assert.deepEqual(history.calls, ['update'], 'no form after a failed update');
  const bridge = fakeConsent({ update: 'throw', stored: state(true, 'OBTAINED', true) }), ad2 = fakePlugin({ show: 'reward' });
  assert.equal(await rewardedWith(ad2.plugin, bridge.consent).request('bomb'), 'completed');
  assert.deepEqual(bridge.calls, ['update', 'cached']);
  const none = fakePlugin({ show: 'reward' });
  assert.equal(await createAdMobRewarded(none.plugin, 'unit', true, createAdMobSession(none.plugin as any, null, true)).request('bomb'), 'unavailable');
  assert.deepEqual(none.calls, [], 'no consent plugin, no ads');
});

test('US regulated state: no form, privacy options offered, ads allowed', async () => {
  const us = fakeConsent({ update: state(true, 'NOT_REQUIRED', true, true), form: state(true, 'NOT_REQUIRED', true, true) }), ad = fakePlugin();
  const session = createAdMobSession(ad.plugin as any, us.consent, true);
  await session.start();
  assert.equal(session.privacyRequired(), true); assert.equal(session.allowed(), true);
});

test('debug region and simulated failures apply only in test builds; restart can reset the stored choice', async () => {
  const debug = () => ({ region: 'eea' as const, fail: '' as const });
  const test = fakeConsent(), ad = fakePlugin();
  const session = createAdMobSession(ad.plugin as any, test.consent, true, { debug });
  await session.start();
  assert.deepEqual(test.calls, ['update eea', 'form']);
  await session.restart(true);
  assert.deepEqual(test.calls.slice(2), ['reset', 'update eea', 'form']);
  const release = fakeConsent(), ad2 = fakePlugin();
  const s2 = createAdMobSession(ad2.plugin as any, release.consent, false, { debug });
  await s2.start(); await s2.restart(true);
  assert.deepEqual(release.calls, ['update', 'form'], 'a release ignores the debug region and cannot reset');
  for (const fail of ['update', 'form'] as const) {
    const sim = fakeConsent({ update: state(true, 'REQUIRED', false), stored: state(true, 'UNKNOWN', false) }), ad3 = fakePlugin();
    await assert.rejects(createAdMobSession(ad3.plugin as any, sim.consent, true, { debug: () => ({ region: '', fail }) }).start());
    assert.deepEqual(sim.calls, fail === 'update' ? ['cached'] : ['update', 'cached'], `simulated ${fail} failure reads the stored state`);
    assert.deepEqual(ad3.calls, []);
  }
});

test('reward events count only for the ad shown: a late reward for an earlier ad never pays the next one; a missing dismissal never leaves it busy (Codex review 12-01, pending item)', async () => {
  const listeners = new Map<string, Set<() => void>>();
  const emit = (event: string) => { for (const fn of [...(listeners.get(event) ?? [])]) fn(); };
  let loading: (() => void) | null = null, onShow: () => void = () => {};
  const plugin = {
    async initialize() {},
    prepareRewardVideoAd: () => new Promise<void>(resolve => { loading = resolve; }),
    showRewardVideoAd: () => { onShow(); return new Promise(() => {}); },
    addListener: (event: string, fn: () => void) => { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event)!.add(fn); return { remove() { listeners.get(event)!.delete(fn); } }; },
  };
  const count = () => [...listeners.values()].reduce((n, set) => n + set.size, 0);
  const session = createAdMobSession(plugin as any, fakeConsent().consent, true);
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  const loaded = async () => { while (!loading) await wait(1); const go = loading; loading = null; go(); };
  // A reward reported 700 ms after the dismissal still pays the ad it belongs to.
  const late = createAdMobRewarded(plugin as any, 'unit', true, session);
  onShow = () => { setTimeout(() => emit('onRewardedVideoAdDismissed'), 5); setTimeout(() => emit('onRewardedVideoAdReward'), 705); };
  let pending = late.request('taskTriple'); await loaded();
  assert.equal(await pending, 'completed');
  // A: dismissed, its reward comes only after the window (cancelled). B loads meanwhile and hears A's reward, then B is
  // closed early: B pays nothing.
  const gateway = createAdMobRewarded(plugin as any, 'unit', true, session, undefined, { lateMs: 30 });
  onShow = () => setTimeout(() => emit('onRewardedVideoAdDismissed'), 5);
  pending = gateway.request('taskTriple'); await loaded();
  assert.equal(await pending, 'cancelled', 'A: no reward in time');
  pending = gateway.request('hint');
  while (!loading) await wait(1);
  emit('onRewardedVideoAdReward'); // A's reward, late, while B loads.
  await loaded();
  assert.equal(await pending, 'cancelled', 'B closed early is not paid A\'s reward');
  assert.equal(count(), 0);
  // Rewarded, and the dismissal never comes: completed after a while, listeners gone, the next request not busy.
  const lost = createAdMobRewarded(plugin as any, 'unit', true, session, undefined, { noDismissMs: 40 });
  onShow = () => setTimeout(() => emit('onRewardedVideoAdReward'), 5);
  pending = lost.request('stamina'); await loaded();
  assert.equal(await pending, 'completed');
  assert.equal(count(), 0, 'no listener left behind');
  onShow = () => setTimeout(() => { emit('onRewardedVideoAdReward'); emit('onRewardedVideoAdDismissed'); }, 5);
  pending = lost.request('stamina'); await loaded();
  assert.equal(await pending, 'completed', 'the next request runs, not busy');
});
