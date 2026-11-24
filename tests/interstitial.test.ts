import test from 'node:test';
import assert from 'node:assert/strict';
import { INTERSTITIAL_RULES, adShown, countBreak, interstitialDue, startPacing } from '../src/services/interstitial.ts';
import { createAdMobInterstitial, createAdMobSession } from '../src/services/admob.ts';

const { fromLevel, every, gapMs } = INTERSTITIAL_RULES;

test('interstitials wait for level 8, every third result, 90 s apart, and never with No Ads', () => {
  const t0 = 1_000_000;
  let p = startPacing(t0);
  for (let i = 0; i < every; i++) p = countBreak(p);
  assert.equal(interstitialDue(p, fromLevel, t0 + gapMs, false), true);
  assert.equal(interstitialDue(p, fromLevel - 1, t0 + gapMs, false), false, 'early levels stay ad-free');
  assert.equal(interstitialDue(p, fromLevel, t0 + gapMs - 1, false), false, 'not within the gap after the session starts');
  assert.equal(interstitialDue(p, fromLevel, t0 + gapMs, true), false, 'No Ads');
  assert.equal(interstitialDue(countBreak(startPacing(t0)), 99, t0 + gapMs, false), false, 'one result is not enough');
  const after = adShown(t0 + gapMs);
  assert.deepEqual(after, { breaks: 0, lastAt: t0 + gapMs });
});

/** The AdMob bridge, recording calls; consent and show outcomes are scripted. */
function fakeAdMob(options: { consent?: 'required' | 'none' | 'blocked' | 'error'; load?: boolean; show?: 'dismiss' | 'fail' } = {}) {
  const calls: string[] = [], listeners = new Map<string, () => void>();
  const info = (status: string, can = true, privacy = 'NOT_REQUIRED') => ({ status, isConsentFormAvailable: true, canRequestAds: can, privacyOptionsRequirementStatus: privacy });
  return {
    calls,
    plugin: {
      async requestConsentInfo() {
        calls.push('consent');
        if (options.consent === 'error') throw new Error('offline');
        return options.consent === 'required' ? info('REQUIRED', false, 'REQUIRED') : options.consent === 'blocked' ? info('REQUIRED', false) : info('NOT_REQUIRED');
      },
      async showConsentForm() { calls.push('form'); return options.consent === 'blocked' ? { ...info('REQUIRED', false), isConsentFormAvailable: true } : info('OBTAINED', true, 'REQUIRED'); },
      async showPrivacyOptionsForm() { calls.push('privacy'); },
      async initialize() { calls.push('init'); },
      async prepareInterstitial() { calls.push('load'); if (options.load === false) throw new Error('no fill'); },
      async showInterstitial() { calls.push('show'); setTimeout(() => listeners.get(options.show === 'fail' ? 'interstitialAdFailedToShow' : 'interstitialAdDismissed')?.(), 5); },
      async prepareRewardVideoAd() {}, async showRewardVideoAd() {},
      async addListener(event: string, listener: () => void) { listeners.set(event, listener); return { remove() { listeners.delete(event); } }; },
    },
  };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 20));

test('consent comes before the SDK; a required form is shown and unlocks privacy options', async () => {
  const f = fakeAdMob({ consent: 'required' });
  const session = createAdMobSession(f.plugin, true);
  await session.start(); await session.start();
  assert.deepEqual(f.calls, ['consent', 'form', 'init'], 'once, in order');
  assert.equal(session.privacyRequired(), true);
  await session.showPrivacyOptions();
  assert.equal(f.calls.at(-1), 'privacy');
});

test('no consent means no ads; an unreachable consent service does not block them', async () => {
  const blocked = fakeAdMob({ consent: 'blocked' });
  await assert.rejects(createAdMobSession(blocked.plugin, true).start());
  assert.ok(!blocked.calls.includes('init'));
  const offline = fakeAdMob({ consent: 'error' });
  await createAdMobSession(offline.plugin, true).start();
  assert.deepEqual(offline.calls, ['consent', 'init']);
});

test('an interstitial shows only when preloaded, resolves on dismiss, then loads the next one', async () => {
  const f = fakeAdMob();
  const ad = createAdMobInterstitial(f.plugin, 'unit', true, createAdMobSession(f.plugin, true));
  assert.equal(await ad.show(), false, 'nothing loaded yet: the game continues at once');
  await settle();
  assert.equal(await ad.show(), true);
  await settle();
  assert.deepEqual(f.calls.filter(c => c === 'load' || c === 'show'), ['load', 'show', 'load']);
  const failing = fakeAdMob({ show: 'fail' });
  const bad = createAdMobInterstitial(failing.plugin, 'unit', true, createAdMobSession(failing.plugin, true));
  bad.preload(); await settle();
  assert.equal(await bad.show(), false);
  const empty = fakeAdMob({ load: false });
  const none = createAdMobInterstitial(empty.plugin, 'unit', true, createAdMobSession(empty.plugin, true));
  none.preload(); await settle();
  assert.equal(await none.show(), false);
});
