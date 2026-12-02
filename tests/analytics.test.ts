import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AD_CONSENT_TYPES, analyticsPlan, consentRegion, createAnalytics, type AnalyticsPlan, type AnalyticsPlugin } from '../src/services/analytics.ts';

function recorder() {
  const calls: string[] = [];
  const plugin: AnalyticsPlugin = {
    async setEnabled({ enabled }) { calls.push(`enabled ${enabled}`); },
    async setConsent({ type, status }) { calls.push(`consent ${type} ${status}`); },
    async logEvent({ name, params }) { calls.push(`event ${name}${params ? ' ' + JSON.stringify(params) : ''}`); },
  };
  return { calls, plugin };
}
const AD_DENIED = AD_CONSENT_TYPES.map(t => `consent ${t} DENIED`);
const OTHER = consentRegion({ ok: true, gdprApplies: 0 }), EEA_YES = consentRegion({ ok: true, gdprApplies: 1, storageConsent: true }), EEA_NO = consentRegion({ ok: true, gdprApplies: 1, storageConsent: false });

test('the region comes from the TCF keys UMP writes; unknown until UMP answers or something is stored', () => {
  assert.deepEqual(consentRegion(null), { region: 'unknown', storage: false });
  assert.deepEqual(consentRegion({ ok: false, gdprApplies: -1 }), { region: 'unknown', storage: false }, 'failed update, nothing stored');
  assert.deepEqual(consentRegion({ ok: false, gdprApplies: 1, storageConsent: true }), { region: 'eea', storage: true }, 'failed update, stored EEA answer still counts');
  assert.deepEqual(consentRegion({ ok: true, status: 'NOT_REQUIRED', gdprApplies: -1 }), { region: 'other', storage: false }, 'UMP answered no consent needed and wrote no GDPR flag');
  // A form required (or answered) with the flag not written yet is not grounds for outside the EEA (Codex review 12-01, #7).
  for (const status of ['REQUIRED', 'OBTAINED', 'UNKNOWN', undefined])
    assert.deepEqual(consentRegion({ ok: true, status, gdprApplies: -1 }), { region: 'unknown', storage: false }, `ok, ${status}, no flag`);
  assert.deepEqual(EEA_NO, { region: 'eea', storage: false });
});

test('who is measured (08 §2): 18+ with the setting on; outside the EEA on, inside only with storage consent', () => {
  assert.deepEqual(analyticsPlan(false, true, OTHER), { mode: 'off', region: 'other' }, 'under 18 or no answer');
  assert.deepEqual(analyticsPlan(true, false, OTHER), { mode: 'off', region: 'other' }, 'setting off');
  assert.deepEqual(analyticsPlan(true, true, consentRegion(null)), { mode: 'off', region: 'unknown' }, 'region not known yet');
  assert.deepEqual(analyticsPlan(true, true, OTHER), { mode: 'on', region: 'other' });
  assert.deepEqual(analyticsPlan(true, true, EEA_YES), { mode: 'consent', region: 'eea' });
  assert.deepEqual(analyticsPlan(true, true, EEA_NO), { mode: 'off', region: 'eea' }, 'purpose 1 refused');
});

test('outside the EEA: ad consent denied, analytics storage granted, then on; events before that are dropped', () => {
  const { calls, plugin } = recorder();
  let plan: AnalyticsPlan = { mode: 'off', region: 'unknown' };
  const analytics = createAnalytics(plugin, () => plan);
  analytics.log('level_start', { level: 1 });
  assert.deepEqual(calls, ['enabled false'], 'off; region unknown: consent untouched');
  plan = { mode: 'on', region: 'other' };
  analytics.sync();
  analytics.log('level_start', { level: 2 });
  assert.deepEqual(calls.slice(1), [...AD_DENIED, 'consent ANALYTICS_STORAGE GRANTED', 'enabled true', 'event level_start {"level":2}']);
});

test('withdrawing outside the EEA (settings switch) turns collection off and denies storage again', () => {
  const { calls, plugin } = recorder();
  let plan: AnalyticsPlan = { mode: 'on', region: 'other' };
  const analytics = createAnalytics(plugin, () => plan);
  calls.length = 0;
  plan = { mode: 'off', region: 'other' };
  analytics.sync();
  analytics.log('shop_open');
  assert.deepEqual(calls, ['enabled false', 'consent ANALYTICS_STORAGE DENIED']);
});

test('in the EEA the game never grants analytics storage itself; consent mode decides', () => {
  const { calls, plugin } = recorder();
  let plan: AnalyticsPlan = { mode: 'off', region: 'eea' };
  const analytics = createAnalytics(plugin, () => plan);
  assert.deepEqual(calls, ['enabled false'], 'refused: off, no consent call of ours');
  plan = { mode: 'consent', region: 'eea' };
  analytics.sync();
  analytics.log('shop_open');
  assert.deepEqual(calls.slice(1), [...AD_DENIED, 'enabled true', 'event shop_open']);
  assert.ok(!calls.includes('consent ANALYTICS_STORAGE GRANTED'));
  calls.length = 0;
  plan = { mode: 'off', region: 'eea' };
  analytics.sync();
  assert.deepEqual(calls, ['enabled false'], 'withdrawn in the EEA: off; the UMP choice stays with consent mode');
});

test('a grant of our own is taken back when the player turns out to be in the EEA', () => {
  const { calls, plugin } = recorder();
  let plan: AnalyticsPlan = { mode: 'on', region: 'other' };
  const analytics = createAnalytics(plugin, () => plan);
  calls.length = 0;
  plan = { mode: 'consent', region: 'eea' };
  analytics.sync();
  assert.deepEqual(calls, ['consent ANALYTICS_STORAGE DENIED']);
});

test('sync only calls the plugin when something changes; a throwing plan or plugin never reaches play', () => {
  const { calls, plugin } = recorder();
  const analytics = createAnalytics(plugin, () => ({ mode: 'on', region: 'other' }));
  const before = calls.length;
  analytics.sync(); analytics.sync();
  assert.equal(calls.length, before);
  const broken = createAnalytics({ setEnabled: () => { throw new Error('x'); }, setConsent: () => Promise.reject(new Error('y')), logEvent: () => { throw new Error('z'); } }, () => { throw new Error('plan'); });
  assert.doesNotThrow(() => { broken.sync(); broken.log('tutorial_complete'); });
  const rejecting = createAnalytics({ setEnabled: () => Promise.reject(new Error('x')), setConsent: () => Promise.reject(new Error('y')), logEvent: () => Promise.reject(new Error('z')) }, () => ({ mode: 'on', region: 'other' }));
  assert.doesNotThrow(() => rejecting.log('tutorial_complete'));
});

test('the app ships with collection off, all four consent types denied and Analytics kept away from ads', async () => {
  const manifest = await readFile(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  for (const name of ['firebase_analytics_collection_enabled', 'google_analytics_adid_collection_enabled', 'google_analytics_default_allow_analytics_storage', 'google_analytics_default_allow_ad_storage', 'google_analytics_default_allow_ad_user_data', 'google_analytics_default_allow_ad_personalization_signals'])
    assert.match(manifest, new RegExp(`android:name="${name}" android:value="false"`), name);
  const ignore = await readFile(new URL('../android/.gitignore', import.meta.url), 'utf8');
  assert.match(ignore, /^google-services\.json$/m, 'the Firebase config stays out of the public repo');
  const plugin = await readFile(new URL('../android/app/src/main/java/dev/blockspree/debug/AdConsentPlugin.java', import.meta.url), 'utf8');
  assert.match(plugin, /IABTCF_gdprApplies/); assert.match(plugin, /IABTCF_PurposeConsents/);
  assert.doesNotMatch(plugin, /IABTCF_TCString/, 'only the two flags, never the consent string');
});

test('UMP requires the form and has not written the GDPR flag yet: collection stays off until the form answers (Codex review 12-01, #7)', () => {
  const calls: string[] = [];
  const plugin: AnalyticsPlugin = {
    setEnabled: async ({ enabled }) => { calls.push(`enabled ${enabled}`); },
    setConsent: async ({ type, status }) => { calls.push(`consent ${type} ${status}`); },
    logEvent: async ({ name }) => { calls.push(`event ${name}`); },
  };
  let state: { ok: boolean; status: string; gdprApplies: number; storageConsent: boolean } = { ok: true, status: 'REQUIRED', gdprApplies: -1, storageConsent: false };
  const analytics = createAnalytics(plugin, () => analyticsPlan(true, true, consentRegion(state)));
  analytics.log('level_start');
  // The form answers: GDPR applies, storage refused.
  state = { ok: true, status: 'OBTAINED', gdprApplies: 1, storageConsent: false };
  analytics.sync(); analytics.log('level_end');
  assert.ok(!calls.includes('consent ANALYTICS_STORAGE GRANTED'), calls.join(' | '));
  assert.ok(!calls.includes('enabled true'), 'never switched on');
  assert.ok(!calls.some(c => c.startsWith('event')), 'no event reached Firebase');
});
