/**
 * The one rule for minors (studio rule 2026-11-29; baseline 12 #26, 07 §2–3, 11 §4.2/4.4; docs/ADS_AGE.md), end to end
 * over stand-in bridges: every age state × inside/outside the EEA × consent given/refused. Asserted for each: what UMP
 * is asked (under-age tag, form or not), the request setting the SDK ends up holding (treatment, content rating), the
 * SDK's start options, whether a rewarded ad is requested, and the Analytics and crash-report switches.
 * Under 18 is the same everywhere: CHILD + G, no form, ads go on, nothing measured. No country is ever read.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdGate, type AgeBand } from '../src/services/ad-eligibility.ts';
import { createAdMobRewarded, createAdMobSession, type ConsentPlugin, type ConsentState } from '../src/services/admob.ts';
import { analyticsPlan, consentRegion } from '../src/services/analytics.ts';
import { crashPlan } from '../src/services/crash.ts';

type Region = 'eea' | 'other';
const st = (status: string, canRequestAds: boolean, gdprApplies: number, storageConsent: boolean): ConsentState =>
  ({ ok: true, status, canRequestAds, privacyOptions: gdprApplies === 1, gdprApplies, storageConsent });

/** UMP and the request setting as the native AdConsentPlugin answers them. */
function bridges(region: Region, consentGiven: boolean) {
  const umpCalls: string[] = [], sdk = { rating: '', treatment: '' }, adCalls: string[] = [];
  const gdpr = region === 'eea' ? 1 : 0;
  const consent: ConsentPlugin = {
    async cached() { return st('UNKNOWN', false, -1, false); },
    async update(options) {
      umpCalls.push(`update${options?.underAgeOfConsent ? ' underAge' : ''}`);
      // Tagged under age: UMP asks nothing; ads may be requested (limited / non-personalised), no storage consent.
      if (options?.underAgeOfConsent) return st('NOT_REQUIRED', true, gdpr, false);
      return region === 'eea' ? st('REQUIRED', false, 1, false) : st('NOT_REQUIRED', true, 0, false);
    },
    async showIfRequired() {
      umpCalls.push('form');
      if (region !== 'eea') return st('NOT_REQUIRED', true, 0, false);
      return consentGiven ? st('OBTAINED', true, 1, true) : st('REQUIRED', false, 1, false);
    },
    async showPrivacyOptions() { return st('OBTAINED', true, gdpr, consentGiven); },
    async reset() { return st('UNKNOWN', false, -1, false); },
    async configure({ treatment }) {
      sdk.rating = treatment === 'child' ? 'G' : 'T'; sdk.treatment = treatment === 'child' ? 'CHILD' : 'UNSPECIFIED';
      return { ok: true, ...sdk };
    },
    // AdConsentPlugin.initialize (Codex review #6): the setting and MobileAds.initialize in one call; the SDK starts with it.
    async initialize({ treatment }) {
      sdk.rating = treatment === 'child' ? 'G' : 'T'; sdk.treatment = treatment === 'child' ? 'CHILD' : 'UNSPECIFIED';
      adCalls.push(`start ${sdk.rating} ${sdk.treatment}`);
      return { ok: true, ...sdk };
    },
  };
  const ads = {
    // The AdMob plugin's own initialize replaces the setting (no CHILD) before starting the SDK: never called.
    async initialize() { adCalls.push('admob.initialize'); },
    async prepareRewardVideoAd() { adCalls.push('load'); },
    showRewardVideoAd() { adCalls.push('show'); return new Promise(resolve => setTimeout(() => { listeners.get('onRewardedVideoAdReward')?.forEach(f => f()); resolve({}); listeners.get('onRewardedVideoAdDismissed')?.forEach(f => f()); }, 2)); },
    addListener(event: string, f: () => void) { (listeners.get(event) ?? listeners.set(event, new Set()).get(event)!).add(f); return { remove: async () => { listeners.get(event)?.delete(f); } }; },
  };
  const listeners = new Map<string, Set<() => void>>();
  return { consent, ads, umpCalls, adCalls, sdk };
}

async function run(band: AgeBand | null, region: Region, consentGiven: boolean) {
  let saved: string | null = null;
  const gate = createAdGate({ read: () => saved, write: v => { saved = v; } });
  if (band) gate.answer(band);
  const b = bridges(region, consentGiven);
  let last: ConsentState | null = null;
  const session = createAdMobSession(b.ads as any, b.consent, true, { gate: gate.eligibility });
  const origUpdate = b.consent.update, origForm = b.consent.showIfRequired;
  b.consent.update = async o => (last = await origUpdate(o));
  b.consent.showIfRequired = async () => (last = await origForm());
  const result = await createAdMobRewarded(b.ads as any, 'unit', true, session).request('hint');
  const e = gate.eligibility();
  const analytics = analyticsPlan(e.analytics, true, consentRegion(last)).mode;
  const crash = crashPlan(e.band, analytics, true);
  return { result, ump: b.umpCalls, ads: b.adCalls, sdk: { ...b.sdk }, analytics, crash };
}

for (const region of ['eea', 'other'] as const) for (const consentGiven of [true, false]) {
  const where = `${region}/${consentGiven ? 'agree' : 'refuse'}`;

  test(`no answer yet (${where}): nothing reaches UMP or the SDK, nothing measured`, async () => {
    const r = await run(null, region, consentGiven);
    assert.equal(r.result, 'unavailable');
    assert.deepEqual(r.ump, []); assert.deepEqual(r.ads, []); assert.deepEqual(r.sdk, { rating: '', treatment: '' });
    assert.equal(r.analytics, 'off');
    assert.deepEqual(r.crash, { on: false, discard: false }, 'reports wait: the age is still open');
  });

  for (const band of ['under13', 'teen'] as const) test(`${band} (${where}): CHILD + G like everywhere, no form, ad served, nothing measured`, async () => {
    const r = await run(band, region, consentGiven);
    assert.deepEqual(r.ump, ['update underAge'], 'tagged under age, never a form');
    assert.deepEqual(r.sdk, { rating: 'G', treatment: 'CHILD' });
    assert.deepEqual(r.ads, ['start G CHILD', 'load', 'show'], 'the SDK starts with CHILD + G in place');
    assert.equal(r.result, 'completed');
    assert.equal(r.analytics, 'off');
    assert.deepEqual(r.crash, { on: false, discard: true }, 'crash reports off, waiting ones deleted');
  });

  test(`adult (${where}): consent decides, rating T, measured as the region allows`, async () => {
    const r = await run('adult', region, consentGiven);
    assert.deepEqual(r.ump, ['update', 'form']);
    if (region === 'eea' && !consentGiven) {
      assert.equal(r.result, 'unavailable'); assert.deepEqual(r.ads, [], 'refused: no ad request');
      assert.equal(r.analytics, 'off'); assert.deepEqual(r.crash, { on: false, discard: false });
      return;
    }
    assert.deepEqual(r.sdk, { rating: 'T', treatment: 'UNSPECIFIED' });
    assert.deepEqual(r.ads, ['start T UNSPECIFIED', 'load', 'show']);
    assert.equal(r.result, 'completed');
    assert.equal(r.analytics, region === 'eea' ? 'consent' : 'on');
    assert.deepEqual(r.crash, { on: true, discard: false });
  });
}

test('the answer never depends on a country: the gate has no region input, the UMP bridge has no region method', () => {
  const b = bridges('other', true);
  assert.ok(!('region' in b.consent));
  const gate = createAdGate({ read: () => null, write: () => {} });
  gate.answer('teen');
  assert.deepEqual(gate.eligibility(), { ads: true, treatment: 'child', band: 'teen', analytics: false, reason: '13-17 as a child' });
});
