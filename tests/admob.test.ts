import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdLog, createAdMobRewarded, createAdMobSession, type ConsentPlugin, type ConsentState } from '../src/services/admob.ts';

/** A stand-in for the native plugin: `script` decides what happens when the ad is shown. */
function fakePlugin(options: { load?: boolean; show?: 'reward' | 'close' | 'reject' } = {}) {
  const listeners = new Map<string, (info?: unknown) => void>(), calls: string[] = [];
  const emit = (event: string) => listeners.get(event)?.();
  return {
    calls,
    listeners,
    plugin: {
      async initialize() { calls.push('initialize'); },
      async prepareRewardVideoAd(o: { adId: string; isTesting?: boolean }) { calls.push(`prepare ${o.adId} ${o.isTesting}`); if (options.load === false) throw new Error('no fill'); },
      // Like the native plugin: the show promise resolves only when the reward is earned (never on an early close).
      showRewardVideoAd() {
        calls.push('show');
        if (options.show === 'reject') return Promise.reject(new Error('cannot show'));
        return new Promise(resolve => setTimeout(() => {
          if (options.show !== 'close') { emit('onRewardedVideoAdReward'); resolve({ type: 'coins', amount: 1 }); }
          emit('onRewardedVideoAdDismissed');
        }, 5));
      },
      async addListener(event: string, listener: (info?: unknown) => void) { listeners.set(event, listener); return { remove() { listeners.delete(event); } }; },
    },
  };
}

const state = (ok: boolean, status: string, canRequestAds: boolean, privacyOptions = false): ConsentState => ({ ok, status, canRequestAds, privacyOptions });
/** UMP stand-in: `update`/`form` script the answers; `stored` is what the SDK remembers from an earlier launch. */
function fakeConsent(script: { update?: ConsentState | 'throw'; form?: ConsentState; stored?: ConsentState; privacy?: ConsentState } = {}) {
  const calls: string[] = [];
  const stored = script.stored ?? state(true, 'UNKNOWN', false);
  const consent: ConsentPlugin = {
    async cached() { calls.push('cached'); return stored; },
    async update(options) { calls.push(`update${options?.debugGeography ? ` ${options.debugGeography}` : ''}`); if (script.update === 'throw') throw new Error('bridge'); return script.update ?? state(true, 'NOT_REQUIRED', true); },
    async showIfRequired() { calls.push('form'); return script.form ?? state(true, 'NOT_REQUIRED', true); },
    async showPrivacyOptions() { calls.push('privacy'); return script.privacy ?? state(true, 'OBTAINED', true, true); },
    async reset() { calls.push('reset'); return state(true, 'UNKNOWN', false); },
  };
  return { calls, consent };
}
const rewardedWith = (plugin: ReturnType<typeof fakePlugin>['plugin'], consent = fakeConsent().consent, log?: (step: string) => void) =>
  createAdMobRewarded(plugin, 'unit', true, createAdMobSession(plugin as any, consent, true, { log }), log);

test('a watched video completes, closing early cancels, and listeners are removed afterwards', async () => {
  const watched = fakePlugin({ show: 'reward' });
  assert.equal(await rewardedWith(watched.plugin).request('revive'), 'completed');
  assert.deepEqual(watched.calls, ['initialize', 'prepare unit true', 'show']);
  assert.equal(watched.listeners.size, 0);
  const closed = fakePlugin({ show: 'close' });
  assert.equal(await rewardedWith(closed.plugin).request('revive'), 'cancelled');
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
  assert.deepEqual(ad.calls, ['initialize', 'prepare unit true', 'show']);
  const steps = log.lines().map(line => line.replace(/^\+[\d.]+s /, ''));
  assert.deepEqual(steps, [
    'consent.update', 'consent.update -> ok status=NOT_REQUIRED canRequestAds=true privacyOptions=false',
    'consent.form', 'consent.form -> ok status=NOT_REQUIRED canRequestAds=true privacyOptions=false',
    'ads.initialize', 'rewarded revive: load', 'rewarded revive: show', 'rewarded revive: completed',
  ]);
  assert.ok(!log.lines().some(line => /ca-app-pub|unit/.test(line)), 'no ad unit or device ID in the log');
});

test('EEA: the required form decides; a refusal after a good update blocks ads until privacy options allow them', async () => {
  const eea = fakeConsent({ update: state(true, 'REQUIRED', false, true), form: state(true, 'OBTAINED', true, true) });
  const ad = fakePlugin({ show: 'reward' });
  const session = createAdMobSession(ad.plugin as any, eea.consent, true);
  await session.start();
  assert.equal(session.allowed(), true); assert.equal(session.privacyRequired(), true);
  assert.deepEqual(ad.calls, ['initialize']);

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
  assert.deepEqual(ad2.calls, ['initialize', 'prepare unit true', 'show']);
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
