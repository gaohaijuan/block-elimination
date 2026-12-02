import test from 'node:test';
import assert from 'node:assert/strict';
import { AGE_BANDS, ageOn, createAdGate, eligibility, readAge, type AgeRecord } from '../src/services/ad-eligibility.ts';
import { createAdMobRewarded, createAdMobSession, type ConsentPlugin, type ConsentState } from '../src/services/admob.ts';

const day = new Date(2026, 10, 28); // 28 November 2026
const band = (b: AgeRecord['band']): AgeRecord => ({ v: 2, band: b, at: 0 });

test('a saved answer: v2 bands; a v1 birth month still reads as its band; a v1 skip or anything broken is no answer', () => {
  assert.deepEqual(readAge(JSON.stringify({ v: 2, band: 'teen', at: 5 }), day), { v: 2, band: 'teen', at: 5 });
  assert.deepEqual(AGE_BANDS.map(b => readAge(JSON.stringify({ v: 2, band: b, at: 1 }), day)?.band), ['under13', 'teen', 'adult']);
  // 1.1.1 and before asked a birth month (the birth month itself counts as the younger age).
  assert.equal(ageOn(2013, 10, day), 13);
  assert.equal(ageOn(2013, 11, day), 12);
  assert.equal(readAge(JSON.stringify({ v: 1, year: 2015, month: 1, at: 5 }), day)?.band, 'under13');
  assert.equal(readAge(JSON.stringify({ v: 1, year: 2013, month: 10, at: 5 }), day)?.band, 'teen');
  assert.equal(readAge(JSON.stringify({ v: 1, year: 2008, month: 11, at: 5 }), day)?.band, 'teen', 'not 18 until the birth month is over');
  assert.equal(readAge(JSON.stringify({ v: 1, year: 1990, month: 4, at: 5 }), day)?.band, 'adult');
  for (const bad of ['', 'x', '{}', JSON.stringify({ v: 1, skipped: true, at: 5 }), JSON.stringify({ v: 1, year: 1990, month: 13 }), JSON.stringify({ v: 1, year: 2027, month: 1 }), JSON.stringify({ v: 2, band: 'kid' }), JSON.stringify({ v: 3, band: 'adult' })]) assert.equal(readAge(bad, day), null, bad);
});

test('who sees what: no answer nothing; under 18 child ads and no analytics, everywhere; 18+ adult ads and analytics', () => {
  assert.deepEqual(eligibility(null), { ads: false, band: null, analytics: false, reason: 'age not asked' });
  assert.deepEqual(eligibility(band('under13')), { ads: true, treatment: 'child', band: 'under13', analytics: false, reason: '12 or under as a child' });
  assert.deepEqual(eligibility(band('teen')), { ads: true, treatment: 'child', band: 'teen', analytics: false, reason: '13-17 as a child' });
  assert.deepEqual(eligibility(band('adult')), { ads: true, treatment: 'adult', band: 'adult', analytics: true, reason: 'adult' });
});

test('the gate: asked once with no skip, an answer is kept and never changed, the change is announced', () => {
  const store = new Map<string, string>(), seen: string[] = [];
  const make = () => createAdGate({ read: () => store.get('age') ?? null, write: v => { store.set('age', v); }, onChange: e => seen.push(e.reason), now: () => day });
  let gate = make();
  assert.equal(gate.state(), 'ask');
  assert.equal(gate.eligibility().ads, false);
  gate.answer('teen');
  assert.equal(gate.state(), 'answered');
  gate.answer('adult');
  assert.deepEqual(JSON.parse(store.get('age')!), { v: 2, band: 'teen', at: day.getTime() }, 'an answer is not changed');
  assert.equal(make().state(), 'answered', 'kept across launches');
  assert.deepEqual(seen, ['13-17 as a child']);
  // An old skip asks again; a bad band is ignored.
  store.set('age', JSON.stringify({ v: 1, skipped: true, at: 1 }));
  gate = make();
  assert.equal(gate.state(), 'ask');
  gate.answer('kid' as never);
  assert.equal(gate.state(), 'ask');
});

/** A consent plugin and AdMob stand-in that record what happened, in order. */
function stand(answer: { ads: boolean; treatment?: 'child' | 'adult' }) {
  const log: string[] = [];
  let gate = answer, held: { rating: string; treatment: string } | null = null, waiting: Promise<void> | null = null;
  const yes = { ok: true, status: 'NOT_REQUIRED', canRequestAds: true, privacyOptions: false };
  const consent: ConsentPlugin = {
    cached: async () => yes, update: async () => { log.push('consent'); if (waiting) await waiting; return yes; }, showIfRequired: async () => yes, showPrivacyOptions: async () => yes, reset: async () => yes,
    region: async () => ({ sim: 'us', network: 'us' }),
    configure: async ({ treatment }) => { log.push(`configure ${treatment}`); return { ok: true, ...(held ?? { rating: treatment === 'child' ? 'G' : 'T', treatment: treatment === 'child' ? 'CHILD' : 'UNSPECIFIED' }) }; },
    // AdConsentPlugin.initialize: the same setting and MobileAds.initialize in one native call.
    initialize: async ({ treatment }) => { log.push(`initialize ${treatment}`); return { ok: true, ...(held ?? { rating: treatment === 'child' ? 'G' : 'T', treatment: treatment === 'child' ? 'CHILD' : 'UNSPECIFIED' }) }; },
  };
  const listeners = new Map<string, (() => void)[]>(), emit = (event: string) => setTimeout(() => (listeners.get(event) ?? []).forEach(fn => fn()), 1);
  const plugin = {
    initialize: async (options?: object) => { log.push(`admob.initialize ${JSON.stringify(options)}`); },
    prepareRewardVideoAd: async () => { log.push('prepare rewarded'); }, showRewardVideoAd: async () => { log.push('show rewarded'); emit('onRewardedVideoAdReward'); emit('onRewardedVideoAdDismissed'); return {}; },
    addListener: (event: string, fn: () => void) => { listeners.set(event, [...(listeners.get(event) ?? []), fn]); return { remove() { listeners.set(event, (listeners.get(event) ?? []).filter(f => f !== fn)); } }; },
  };
  const session = createAdMobSession(plugin, consent, true, { gate: () => gate.ads ? { ads: true, treatment: gate.treatment!, band: gate.treatment === 'child' ? 'teen' : 'adult', analytics: gate.treatment === 'adult', reason: `ok ${gate.treatment}` } : { ads: false, band: null, analytics: false, reason: 'no' } });
  return { log, session, plugin, set(next: typeof answer) { gate = next; session.refresh(); }, wrong(next: { rating: string; treatment: string }) { held = next; },
    /** Consent's update waits until the returned function is called (UMP still answering). */
    holdConsent() { let release = () => {}; waiting = new Promise(resolve => { release = resolve; }); return () => { waiting = null; release(); }; } };
}

test('session: nothing starts while the age or country does not allow ads — no consent, no SDK, no load', async () => {
  const s = stand({ ads: false });
  await assert.rejects(s.session.start());
  assert.equal(await createAdMobRewarded(s.plugin as never, 'unit', true, s.session).request('coins'), 'unavailable');
  assert.deepEqual(s.log, [], 'not even consent ran');
  assert.equal(s.session.allowed(), false);
});

test('session: ads no longer allowed while consent was answering: the SDK is never started (Codex review of 0.8.8)', async () => {
  const s = stand({ ads: true, treatment: 'child' });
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

test('session: a teen is set as a child with rating G before the SDK starts, and the SDK starts with it in place (Codex review 12-01, #6)', async () => {
  const s = stand({ ads: true, treatment: 'child' });
  await s.session.start();
  // The AdMob plugin's initialize (which replaces the setting with one without CHILD before starting the SDK) is never used.
  assert.deepEqual(s.log, ['consent', 'configure child', 'initialize child']);
  const adult = stand({ ads: true, treatment: 'adult' });
  await adult.session.start();
  assert.deepEqual(adult.log, ['consent', 'configure adult', 'initialize adult']);
  // What the SDK holds once started is read back too: anything else requests nothing.
  const log: string[] = [];
  const yes = { ok: true, status: 'NOT_REQUIRED', canRequestAds: true, privacyOptions: false };
  const consent: ConsentPlugin = { cached: async () => yes, update: async () => yes, showIfRequired: async () => yes, showPrivacyOptions: async () => yes, reset: async () => yes,
    configure: async () => ({ ok: true, rating: 'G', treatment: 'CHILD' }),
    initialize: async () => { log.push('initialize'); return { ok: true, rating: 'G', treatment: 'UNSPECIFIED' }; } };
  const plugin = { initialize: async () => { log.push('admob.initialize'); }, prepareRewardVideoAd: async () => { log.push('prepare'); }, showRewardVideoAd: async () => ({}), addListener: () => ({ remove() {} }) };
  const session = createAdMobSession(plugin as never, consent, true, { gate: () => ({ ads: true, treatment: 'child', band: 'teen', analytics: false, reason: 'teen' }) });
  await assert.rejects(session.start());
  assert.equal(await createAdMobRewarded(plugin as never, 'unit', true, session).request('coins'), 'unavailable');
  assert.deepEqual(log.filter(step => step !== 'initialize'), [], 'CHILD lost at the start: nothing loads, the AdMob plugin never starts it');
});

test('session: a setting the SDK does not hold as asked (read back) requests nothing', async () => {
  for (const wrong of [{ rating: 'T', treatment: 'CHILD' }, { rating: 'G', treatment: 'TEEN' }, { rating: 'G', treatment: '' }]) {
    const s = stand({ ads: true, treatment: 'child' });
    s.wrong(wrong);
    await assert.rejects(s.session.start(), undefined, JSON.stringify(wrong));
    assert.ok(!s.log.some(line => line.startsWith('initialize')), `no SDK start with ${JSON.stringify(wrong)}`);
    assert.equal(await createAdMobRewarded(s.plugin as never, 'unit', true, s.session).request('coins'), 'unavailable');
    assert.ok(!s.log.some(line => line.startsWith('prepare')), 'nothing loads');
  }
});

test('session: a change of answer redoes the setting before the next request; no longer allowed requests nothing', async () => {
  const s = stand({ ads: true, treatment: 'child' });
  const rewarded = createAdMobRewarded(s.plugin as never, 'unit', true, s.session);
  assert.equal(await rewarded.request('coins'), 'completed');
  assert.ok(s.log.includes('configure child') && s.log.includes('prepare rewarded'));
  // Turned 18 (or answered): the next request is set as an adult first.
  s.set({ ads: true, treatment: 'adult' });
  s.log.length = 0;
  assert.equal(await rewarded.request('coins'), 'completed');
  assert.equal(s.log[0], 'configure adult', s.log.join(' | '));
  // The country changed so that ads are not allowed: nothing is set, loaded or shown.
  s.set({ ads: false });
  s.log.length = 0;
  assert.equal(await rewarded.request('coins'), 'unavailable');
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(s.log, []);
});

test('session: under 18 the consent request is tagged under age, no form shows, and ads go on even with consent refused (studio rule 2026-11-29)', async () => {
  for (const treatment of ['child', 'adult'] as const) {
    const log: string[] = [];
    const no = { ok: true, status: 'REQUIRED', canRequestAds: false, privacyOptions: true };
    const consent: ConsentPlugin = {
      cached: async () => no, update: async options => { log.push(`update ${JSON.stringify(options ?? {})}`); return no; }, showIfRequired: async () => { log.push('form'); return no; }, showPrivacyOptions: async () => no, reset: async () => no,
      configure: async ({ treatment: t }) => { log.push(`configure ${t}`); return { ok: true, rating: t === 'child' ? 'G' : 'T', treatment: t === 'child' ? 'CHILD' : 'UNSPECIFIED' }; },
      initialize: async ({ treatment: t }) => { log.push('initialize'); return { ok: true, rating: t === 'child' ? 'G' : 'T', treatment: t === 'child' ? 'CHILD' : 'UNSPECIFIED' }; },
    };
    const plugin = { initialize: async () => { log.push('admob.initialize'); }, prepareRewardVideoAd: async () => {}, showRewardVideoAd: async () => ({}), addListener: () => ({ remove() {} }) };
    const session = createAdMobSession(plugin as never, consent, true, { gate: () => ({ ads: true, treatment, band: treatment === 'child' ? 'under13' : 'adult', analytics: treatment === 'adult', reason: treatment }) });
    if (treatment === 'child') {
      await session.start();
      assert.deepEqual(log, ['update {"underAgeOfConsent":true}', 'configure child', 'initialize'], 'no form; started without consent');
      assert.equal(session.allowed(), true);
      assert.equal(session.blocked(), false);
    } else {
      await assert.rejects(session.start());
      assert.deepEqual(log, ['update {}', 'form'], 'an adult who refuses gets no ads');
      assert.equal(session.allowed(), false);
    }
  }
});

test('session: under 18, a consent update that failed with nothing stored allowing ads starts nothing; it retries and goes on once UMP answers (Codex review 12-01, #5)', async () => {
  for (const band of ['under13', 'teen'] as const) {
    const log: string[] = [];
    const unknown = { ok: false, status: 'UNKNOWN', canRequestAds: false, privacyOptions: false };
    let update: ConsentState | 'throw' = unknown, stored: ConsentState = { ...unknown, ok: true };
    const consent: ConsentPlugin = {
      cached: async () => stored, update: async () => { log.push('update'); if (update === 'throw') throw new Error('bridge'); return update; },
      showIfRequired: async () => { log.push('form'); return stored; }, showPrivacyOptions: async () => stored, reset: async () => stored,
      configure: async ({ treatment: t }) => { log.push(`configure ${t}`); return { ok: true, rating: t === 'child' ? 'G' : 'T', treatment: t === 'child' ? 'CHILD' : 'UNSPECIFIED' }; },
      initialize: async ({ treatment: t }) => { log.push('initialize'); return { ok: true, rating: t === 'child' ? 'G' : 'T', treatment: t === 'child' ? 'CHILD' : 'UNSPECIFIED' }; },
    };
    const plugin = { initialize: async () => { log.push('admob.initialize'); }, prepareRewardVideoAd: async () => { log.push('prepare'); }, showRewardVideoAd: async () => ({}), addListener: () => ({ remove() {} }) };
    const session = createAdMobSession(plugin as never, consent, true, { gate: () => ({ ads: true, treatment: 'child', band, analytics: false, reason: band }) });
    await assert.rejects(session.start());
    assert.equal(await createAdMobRewarded(plugin as never, 'unit', true, session).request('coins'), 'unavailable');
    assert.ok(!log.some(step => /configure|initialize|prepare|form/.test(step)), `${band}: nothing set, started or loaded (${log.join(' | ')})`);
    assert.equal(session.allowed(), false);
    assert.equal(session.blocked(), false, 'not a refusal: retried');
    // The bridge itself failing, and the SDK remembering nothing: the same.
    update = 'throw';
    await assert.rejects(session.start());
    assert.ok(!log.some(step => /initialize/.test(step)));
    // A failed update with a stored state that allows ads (an earlier launch): goes on.
    stored = { ok: true, status: 'NOT_REQUIRED', canRequestAds: true, privacyOptions: false };
    await session.start();
    assert.ok(log.includes('initialize'), `${band}: started on the stored state`);
    assert.equal(session.allowed(), true);
  }
  // A successful update goes on for under-18s even without consent (studio rule), as before.
  const log: string[] = [];
  const no = { ok: true, status: 'REQUIRED', canRequestAds: false, privacyOptions: true };
  const consent: ConsentPlugin = { cached: async () => no, update: async () => no, showIfRequired: async () => no, showPrivacyOptions: async () => no, reset: async () => no,
    configure: async () => { log.push('configure'); return { ok: true, rating: 'G', treatment: 'CHILD' }; },
    initialize: async () => { log.push('initialize'); return { ok: true, rating: 'G', treatment: 'CHILD' }; } };
  const session = createAdMobSession({ initialize: async () => { log.push('admob.initialize'); }, prepareRewardVideoAd: async () => {}, showRewardVideoAd: async () => ({}), addListener: () => ({ remove() {} }) } as never, consent, true, { gate: () => ({ ads: true, treatment: 'child', band: 'teen', analytics: false, reason: 'teen' }) });
  await session.start();
  assert.ok(log.includes('initialize'));
});
