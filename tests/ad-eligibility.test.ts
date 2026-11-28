import test from 'node:test';
import assert from 'node:assert/strict';
import { ageOn, bandOf, createAdGate, eligibility, readAge, regionOf, TEEN_MIN_AGE, type AgeRecord } from '../src/services/ad-eligibility.ts';
import { createAdMobInterstitial, createAdMobRewarded, createAdMobSession, type ConsentPlugin } from '../src/services/admob.ts';

const day = new Date(2026, 10, 28); // 28 November 2026
const born = (year: number, month: number): AgeRecord => ({ v: 1, year, month, at: 0 });

test('age from a birth month: the birth month itself counts as the younger age', () => {
  assert.equal(ageOn(2013, 10, day), 13);
  assert.equal(ageOn(2013, 11, day), 12, 'born this month: not 13 until the month is over');
  assert.equal(ageOn(2013, 12, day), 12);
  assert.equal(ageOn(2008, 10, day), 18);
  assert.equal(ageOn(2008, 11, day), 17);
  assert.equal(ageOn(2026, 11, day), 0);
  assert.deepEqual([null, 5, 13, 15, 16, 17, 18, 40].map(bandOf), ['unknown', 'under13', '13-15', '13-15', '16-17', '16-17', 'adult', 'adult']);
});

test('a saved answer is read strictly; a broken or future one is no answer', () => {
  assert.deepEqual(readAge(JSON.stringify({ v: 1, year: 1990, month: 4, at: 5 }), day), { v: 1, year: 1990, month: 4, at: 5 });
  assert.deepEqual(readAge(JSON.stringify({ v: 1, skipped: true, at: 5 }), day), { v: 1, skipped: true, at: 5 });
  for (const bad of ['', 'x', '{}', JSON.stringify({ v: 1, year: 1990, month: 13 }), JSON.stringify({ v: 1, year: 2027, month: 1 }), JSON.stringify({ v: 1, year: 2026, month: 12 }), JSON.stringify({ v: 2, year: 1990, month: 1 })]) assert.equal(readAge(bad, day), null, bad);
});

test('the country: SIM and network agree, or one of them; disagreement or nothing is unknown', () => {
  assert.equal(regionOf({ sim: 'us', network: 'us' }), 'US');
  assert.equal(regionOf({ sim: 'gb', network: '' }), 'GB');
  assert.equal(regionOf({ sim: '', network: 'de' }), 'DE');
  assert.equal(regionOf({ sim: 'us', network: 'de' }), null, 'roaming or a mixed answer is not trusted');
  assert.equal(regionOf({ sim: '', network: '' }), null);
  assert.equal(regionOf(null), null);
  assert.equal(regionOf({ sim: 'usa' }), null);
});

test('who may see ads: unknown age and under 13 never; teens only where a rule allows them; adults always', () => {
  const at = (record: AgeRecord | null, region: string | null) => eligibility(record, region, day);
  assert.deepEqual(at(null, 'US'), { ads: false, band: 'unknown', region: 'US', reason: 'age not asked' });
  assert.equal(at({ v: 1, skipped: true, at: 0 }, 'US').ads, false);
  assert.equal(at(born(2015, 1), 'US').ads, false, 'under 13');
  assert.equal(at(born(2015, 1), null).reason, 'under 13');
  // 13–15: the US and the UK (13), not the EEA (16), not a country without a rule, not an unknown country.
  assert.deepEqual(at(born(2012, 1), 'US'), { ads: true, treatment: 'teen', band: '13-15', region: 'US', reason: 'teen 13+ in US' });
  assert.equal(at(born(2012, 1), 'GB').ads, true);
  assert.equal(at(born(2012, 1), 'DE').reason, 'teen under 16 in DE');
  assert.equal(at(born(2012, 1), 'IN').reason, 'teen, no rule for IN');
  assert.equal(at(born(2012, 1), null).reason, 'teen, country unknown');
  // 16–17: every listed country, as a teen; still nothing where no rule is written down.
  for (const region of Object.keys(TEEN_MIN_AGE)) assert.deepEqual([at(born(2009, 1), region).ads, (at(born(2009, 1), region) as { treatment: string }).treatment], [true, 'teen'], region);
  assert.equal(at(born(2009, 1), 'BR').ads, false);
  // Adults: everywhere, the country unknown too (consent decides).
  for (const region of ['US', 'DE', 'IN', 'BR', null]) assert.deepEqual([at(born(1990, 6), region).ads, (at(born(1990, 6), region) as { treatment: string }).treatment], [true, 'adult']);
  assert.equal(at(born(2008, 11), 'US').band, '16-17', 'turns 18 only after the birth month');
});

test('the gate: asked once, skipping can be answered later, an answer is kept; changes are announced', async () => {
  const store = new Map<string, string>(), seen: string[] = [];
  let sim = '';
  const make = () => createAdGate({ read: () => store.get('age') ?? null, write: v => { store.set('age', v); }, region: async () => ({ sim, network: '' }), onChange: e => seen.push(e.reason), now: () => day });
  let gate = make();
  assert.equal(gate.state(), 'ask');
  gate.skip();
  assert.equal(gate.state(), 'skipped');
  assert.equal(make().state(), 'skipped', 'kept across launches');
  gate.answer(2012, 3);
  assert.equal(gate.state(), 'answered');
  gate.answer(1980, 1);
  assert.equal((JSON.parse(store.get('age')!) as { year: number }).year, 2012, 'an answer is not changed');
  assert.equal(gate.eligibility().reason, 'teen, country unknown');
  sim = 'us'; await gate.refreshRegion();
  assert.equal(gate.eligibility().ads, true);
  sim = 'de'; await gate.refreshRegion();
  assert.equal(gate.eligibility().ads, false);
  assert.deepEqual(seen, ['age skipped', 'teen, country unknown', 'teen 13+ in US', 'teen under 16 in DE']);
  gate = make();
  gate.answer(2030, 1);
  assert.equal(gate.state(), 'answered', 'a future month is ignored');
  // QA override: a fixed country, '' = unknown.
  store.clear();
  const qa = createAdGate({ read: () => null, write() {}, region: async () => ({ sim: 'us' }), regionOverride: () => '', now: () => day });
  qa.answer(2012, 1); await qa.refreshRegion();
  assert.equal(qa.eligibility().reason, 'teen, country unknown');
});

/** A consent plugin and AdMob stand-in that record what happened, in order. */
function stand(answer: { ads: boolean; treatment?: 'teen' | 'adult' }) {
  const log: string[] = [];
  let gate = answer;
  const yes = { ok: true, status: 'NOT_REQUIRED', canRequestAds: true, privacyOptions: false };
  const consent: ConsentPlugin = {
    cached: async () => yes, update: async () => { log.push('consent'); return yes; }, showIfRequired: async () => yes, showPrivacyOptions: async () => yes, reset: async () => yes,
    region: async () => ({ sim: 'us', network: 'us' }),
    configure: async ({ treatment }) => { log.push(`configure ${treatment}`); return { ok: true, rating: 'T', treatment: treatment === 'teen' ? 'TEEN' : 'UNSPECIFIED' }; },
  };
  const listeners = new Map<string, (() => void)[]>(), emit = (event: string) => setTimeout(() => (listeners.get(event) ?? []).forEach(fn => fn()), 1);
  const plugin = {
    initialize: async (options?: object) => { log.push(`initialize ${JSON.stringify(options)}`); },
    prepareInterstitial: async () => { log.push('prepare interstitial'); }, showInterstitial: async () => { log.push('show interstitial'); emit('interstitialAdDismissed'); },
    prepareRewardVideoAd: async () => { log.push('prepare rewarded'); }, showRewardVideoAd: async () => { log.push('show rewarded'); emit('onRewardedVideoAdReward'); emit('onRewardedVideoAdDismissed'); return {}; },
    addListener: (event: string, fn: () => void) => { listeners.set(event, [...(listeners.get(event) ?? []), fn]); return { remove() { listeners.set(event, (listeners.get(event) ?? []).filter(f => f !== fn)); } }; },
  };
  const session = createAdMobSession(plugin, consent, true, { gate: () => gate.ads ? { ads: true, treatment: gate.treatment!, band: 'adult', region: 'US', reason: `ok ${gate.treatment}` } : { ads: false, band: 'unknown', region: null, reason: 'no' } });
  return { log, session, plugin, set(next: typeof answer) { gate = next; session.refresh(); } };
}

test('session: nothing starts while the age or country does not allow ads — no consent, no SDK, no load', async () => {
  const s = stand({ ads: false });
  await assert.rejects(s.session.start());
  const interstitial = createAdMobInterstitial(s.plugin as never, 'unit', true, s.session);
  interstitial.preload(); await new Promise(r => setTimeout(r, 10));
  assert.equal(await createAdMobRewarded(s.plugin as never, 'unit', true, s.session).request('coins'), 'unavailable');
  assert.deepEqual(s.log, [], 'not even consent ran');
  assert.equal(s.session.allowed(), false);
});

test('session: a teen gets rating T and the TEEN treatment before the SDK starts, and again after it', async () => {
  const s = stand({ ads: true, treatment: 'teen' });
  await s.session.start();
  assert.deepEqual(s.log, ['consent', 'configure teen', 'initialize {"initializeForTesting":true,"maxAdContentRating":"Teen","tagForUnderAgeOfConsent":true}', 'configure teen']);
  const adult = stand({ ads: true, treatment: 'adult' });
  await adult.session.start();
  assert.deepEqual(adult.log, ['consent', 'configure adult', 'initialize {"initializeForTesting":true,"maxAdContentRating":"Teen"}', 'configure adult']);
});

test('session: a change of answer redoes the setting before the next request and drops what loaded before', async () => {
  const s = stand({ ads: true, treatment: 'teen' });
  const interstitial = createAdMobInterstitial(s.plugin as never, 'unit', true, s.session);
  interstitial.preload(); await new Promise(r => setTimeout(r, 10));
  assert.ok(s.log.includes('prepare interstitial'));
  // Turned 18 (or answered): the loaded one is dropped, a new one loads under the new setting.
  s.set({ ads: true, treatment: 'adult' });
  s.log.length = 0;
  assert.equal(await interstitial.show(), false, 'the old one is not shown');
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(s.log, ['configure adult', 'prepare interstitial']);
  assert.equal(await interstitial.show(), true);
  // The country changed so that ads are not allowed: nothing is shown or loaded.
  s.set({ ads: false });
  s.log.length = 0;
  assert.equal(await interstitial.show(), false);
  assert.equal(await createAdMobRewarded(s.plugin as never, 'unit', true, s.session).request('coins'), 'unavailable');
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(s.log, []);
});
