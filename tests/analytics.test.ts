import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AD_CONSENT_TYPES, createAnalytics, type AnalyticsPlugin } from '../src/services/analytics.ts';

function recorder() {
  const calls: string[] = [];
  const plugin: AnalyticsPlugin = {
    async setEnabled({ enabled }) { calls.push(`enabled ${enabled}`); },
    async setConsent({ type, status }) { calls.push(`consent ${type} ${status}`); },
    async logEvent({ name, params }) { calls.push(`event ${name}${params ? ' ' + JSON.stringify(params) : ''}`); },
  };
  return { calls, plugin };
}

test('nothing is collected while the age answer would not allow ads; events then are dropped, not queued', () => {
  const { calls, plugin } = recorder();
  let allowed = false;
  const analytics = createAnalytics(plugin, () => allowed);
  analytics.log('level_start', { level: 1 });
  assert.deepEqual(calls, ['enabled false']);
  allowed = true;
  analytics.sync();
  analytics.log('level_start', { level: 2 });
  assert.deepEqual(calls.slice(1), [...AD_CONSENT_TYPES.map(t => `consent ${t} DENIED`), 'enabled true', 'event level_start {"level":2}'], 'ad consent denied before collection starts; the earlier event never arrives');
});

test('losing eligibility (a country change, a reset answer) stops collection at once', () => {
  const { calls, plugin } = recorder();
  let allowed = true;
  const analytics = createAnalytics(plugin, () => allowed);
  allowed = false;
  analytics.sync();
  analytics.log('shop_open');
  assert.equal(calls.at(-1), 'enabled false');
  assert.ok(!calls.some(c => c.startsWith('event')));
});

test('sync only calls the plugin when the answer changes; a throwing gate or plugin never reaches play', () => {
  const { calls, plugin } = recorder();
  const analytics = createAnalytics(plugin, () => true);
  const before = calls.length;
  analytics.sync(); analytics.sync();
  assert.equal(calls.length, before);
  const broken = createAnalytics({ setEnabled: () => { throw new Error('x'); }, setConsent: () => Promise.reject(new Error('y')), logEvent: () => { throw new Error('z'); } }, () => { throw new Error('gate'); });
  assert.doesNotThrow(() => { broken.sync(); broken.log('tutorial_complete'); });
  const rejecting = createAnalytics({ setEnabled: () => Promise.reject(new Error('x')), setConsent: () => Promise.reject(new Error('y')), logEvent: () => Promise.reject(new Error('z')) }, () => true);
  assert.doesNotThrow(() => rejecting.log('tutorial_complete'));
});

test('the app ships with collection off and Analytics kept away from ads', async () => {
  const manifest = await readFile(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  for (const [name, value] of [['firebase_analytics_collection_enabled', 'false'], ['google_analytics_adid_collection_enabled', 'false'], ['google_analytics_default_allow_ad_storage', 'false'], ['google_analytics_default_allow_ad_user_data', 'false'], ['google_analytics_default_allow_ad_personalization_signals', 'false']])
    assert.match(manifest, new RegExp(`android:name="${name}" android:value="${value}"`), name);
  const ignore = await readFile(new URL('../android/.gitignore', import.meta.url), 'utf8');
  assert.match(ignore, /^google-services\.json$/m, 'the Firebase config stays out of the public repo');
});
