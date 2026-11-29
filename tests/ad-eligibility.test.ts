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
  // Teens: the UK only (studio standard, user 2026-11-29); not the US, the EEA, a country without a rule or an unknown one.
  assert.deepEqual(Object.keys(TEEN_MIN_AGE), ['GB']);
  assert.deepEqual(at(born(2012, 1), 'GB'), { ads: true, treatment: 'teen', band: '13-15', region: 'GB', reason: 'teen 13+ in GB' });
  assert.equal(at(born(2009, 1), 'GB').ads, true, '16-17 in the UK');
  for (const region of ['US', 'DE', 'FR', 'CA', 'JP', 'KR', 'CH', 'IN', 'BR']) for (const year of [2012, 2009]) assert.equal(at(born(year, 1), region).ads, false, `${region} ${year}`);
  assert.equal(at(born(2012, 1), 'US').reason, 'teen, no rule for US');
  assert.equal(at(born(2012, 1), null).reason, 'teen, country unknown');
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
  sim = 'gb'; await gate.refreshRegion();
  assert.equal(gate.eligibility().ads, true);
  sim = 'de'; await gate.refreshRegion();
  assert.equal(gate.eligibility().ads, false);
  assert.deepEqual(seen, ['age skipped', 'teen, country unknown', 'teen 13+ in GB', 'teen, no rule for DE']);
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
  let gate = answer, held: { rating: string; treatment: string } | null = null, waiting: Promise<void> | null = null;
  const yes = { ok: true, status: 'NOT_REQUIRED', canRequestAds: true, privacyOptions: false };
  const consent: ConsentPlugin = {
    cached: async () => yes, update: async () => { log.push('consent'); if (waiting) await waiting; return yes; }, showIfRequired: async () => yes, showPrivacyOptions: async () => yes, reset: async () => yes,
    region: async () => ({ sim: 'us', network: 'us' }),
    configure: async ({ treatment }) => { log.push(`configure ${treatment}`); return { ok: true, ...(held ?? { rating: treatment === 'teen' ? 'G' : 'T', treatment: treatment === 'teen' ? 'CHILD' : 'UNSPECIFIED' }) }; },
  };
  const listeners = new Map<string, (() => void)[]>(), emit = (event: string) => setTimeout(() => (listeners.get(event) ?? []).forEach(fn => fn()), 1);
  const plugin = {
    initialize: async (options?: object) => { log.push(`initialize ${JSON.stringify(options)}`); },
    prepareInterstitial: async () => { log.push('prepare interstitial'); }, showInterstitial: async () => { log.push('show interstitial'); emit('interstitialAdDismissed'); },
    prepareRewardVideoAd: async () => { log.push('prepare rewarded'); }, showRewardVideoAd: async () => { log.push('show rewarded'); emit('onRewardedVideoAdReward'); emit('onRewardedVideoAdDismissed'); return {}; },
    addListener: (event: string, fn: () => void) => { listeners.set(event, [...(listeners.get(event) ?? []), fn]); return { remove() { listeners.set(event, (listeners.get(event) ?? []).filter(f => f !== fn)); } }; },
  };
  const session = createAdMobSession(plugin, consent, true, { gate: () => gate.ads ? { ads: true, treatment: gate.treatment!, band: 'adult', region: 'US', reason: `ok ${gate.treatment}` } : { ads: false, band: 'unknown', region: null, reason: 'no' } });
  return { log, session, plugin, set(next: typeof answer) { gate = next; session.refresh(); }, wrong(next: { rating: string; treatment: string }) { held = next; },
    /** Consent's update waits until the returned function is called (UMP still answering). */
    holdConsent() { let release = () => {}; waiting = new Promise(resolve => { release = resolve; }); return () => { waiting = null; release(); }; } };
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

test('session: ads no longer allowed while consent was answering: the SDK is never started (Codex review of 0.8.8)', async () => {
  const s = stand({ ads: true, treatment: 'teen' });
  const release = s.holdConsent();
  const started = s.session.start();
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(s.log, ['consent'], 'a UK teen waits on consent');
  s.set({ ads: false });
  release();
  await assert.rejects(started);
  assert.deepEqual(s.log, ['consent'], 'no configure, no initialize');
  assert.equal(await createAdMobRewarded(s.plugin as never, 'unit', true, s.session).request('coins'), 'unavailable');
  assert.ok(!s.log.some(step => step.startsWith('initialize') || step.startsWith('prepare')), 'nothing loaded either');
  assert.equal(s.session.allowed(), false);
});

test('session: a teen is set as a child with rating G before the SDK starts, and again after it; no old child tag', async () => {
  const s = stand({ ads: true, treatment: 'teen' });
  await s.session.start();
  assert.deepEqual(s.log, ['consent', 'configure teen', 'initialize {"initializeForTesting":true,"maxAdContentRating":"General"}', 'configure teen']);
  const adult = stand({ ads: true, treatment: 'adult' });
  await adult.session.start();
  assert.deepEqual(adult.log, ['consent', 'configure adult', 'initialize {"initializeForTesting":true,"maxAdContentRating":"Teen"}', 'configure adult']);
});

test('session: a setting the SDK does not hold as asked (read back) requests nothing', async () => {
  for (const wrong of [{ rating: 'T', treatment: 'CHILD' }, { rating: 'G', treatment: 'TEEN' }, { rating: 'G', treatment: '' }]) {
    const s = stand({ ads: true, treatment: 'teen' });
    s.wrong(wrong);
    await assert.rejects(s.session.start(), undefined, JSON.stringify(wrong));
    assert.ok(!s.log.some(line => line.startsWith('initialize')), `no SDK start with ${JSON.stringify(wrong)}`);
    assert.equal(await createAdMobRewarded(s.plugin as never, 'unit', true, s.session).request('coins'), 'unavailable');
    assert.ok(!s.log.some(line => line.startsWith('prepare')), 'nothing loads');
  }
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
