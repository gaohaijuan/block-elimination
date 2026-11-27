import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ADMOB_TEST_UNITS, GOOGLE_TEST_PUBLISHER, privacyPolicyUrl, releaseAdUnits, releaseProblems } from '../src/config/store-release.ts';

const ready = { packageName: 'com.example.blockspree', admobAppId: 'ca-app-pub-1234567890123456~1234567890', rewardedUnitId: 'ca-app-pub-1234567890123456/1111111111', interstitialUnitId: 'ca-app-pub-1234567890123456/2222222222' };

test('a release needs a real package name and one AdMob account\'s live IDs', () => {
  assert.deepEqual(releaseProblems(ready), []);
  assert.deepEqual(releaseAdUnits(ready), { rewarded: ready.rewardedUnitId, interstitial: ready.interstitialUnitId, testing: false });
  assert.equal(releaseProblems(null).length, 4);
  assert.equal(releaseProblems({ ...ready, packageName: 'dev.blockspree.debug' }).length, 1, 'the debug package');
  assert.equal(releaseProblems({ ...ready, packageName: 'BlockSpree' }).length, 1);
  assert.equal(releaseProblems({ ...ready, admobAppId: 'ca-app-pub-3940256099942544~3347511713' }).length, 1, 'Google test App ID');
  assert.equal(releaseProblems({ ...ready, rewardedUnitId: ADMOB_TEST_UNITS.rewarded }).length, 1, 'Google test unit');
  assert.equal(releaseProblems({ ...ready, interstitialUnitId: ' ' + ready.interstitialUnitId }).length, 1, 'stray spaces would reach the SDK');
  assert.equal(releaseProblems({ ...ready, interstitialUnitId: 'ca-app-pub-6543210987654321/2222222222' }).length, 1, 'mixed accounts');
  assert.equal(releaseProblems({ ...ready, interstitialUnitId: ready.rewardedUnitId }).length, 1, 'one unit for both formats');
});

test('the privacy policy address is optional, but a release refuses one that is not a public https page', () => {
  const url = 'https://www.example.com/blockspree/privacy.html';
  assert.equal(privacyPolicyUrl(ready), '', 'not set yet: no settings row');
  assert.equal(privacyPolicyUrl({ ...ready, privacyPolicyUrl: url }), url);
  assert.deepEqual(releaseProblems({ ...ready, privacyPolicyUrl: url }), []);
  for (const bad of ['', 'http://www.example.com/privacy', 'www.example.com/privacy', 'https://localhost/privacy', ' https://www.example.com/privacy', 'javascript:alert(1)', 42]) {
    assert.equal(privacyPolicyUrl({ ...ready, privacyPolicyUrl: bad }), '', String(bad));
    assert.equal(releaseProblems({ ...ready, privacyPolicyUrl: bad }).length, 1, String(bad));
  }
});

test('the repo file holds the four release fields and at most the policy address and the Play Games project', async () => {
  const file = JSON.parse(await readFile(new URL('../store-release.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(file).filter(key => key !== 'privacyPolicyUrl' && key !== 'playGamesProjectId').sort(), ['admobAppId', 'interstitialUnitId', 'packageName', 'rewardedUnitId']);
  assert.ok(Object.values(file).every(v => typeof v === 'string'));
  assert.deepEqual(releaseProblems(file), []);
});

test('the normal build gives the store app Google\'s test units and the web build none', async () => {
  const mobile = await readFile(new URL('../dist/mobile/app.js', import.meta.url), 'utf8');
  const web = await readFile(new URL('../dist/web/app.js', import.meta.url), 'utf8');
  assert.ok(mobile.includes(ADMOB_TEST_UNITS.rewarded) && mobile.includes(ADMOB_TEST_UNITS.interstitial));
  assert.ok(!web.includes(GOOGLE_TEST_PUBLISHER), 'ad units only exist in the store bundle');
});

test('the cloud save\'s Play Games project ID is optional, digits only', () => {
  const base = { packageName: 'com.example.game', admobAppId: 'ca-app-pub-1234567890123456~1234567890', rewardedUnitId: 'ca-app-pub-1234567890123456/1111111111', interstitialUnitId: 'ca-app-pub-1234567890123456/2222222222' };
  assert.deepEqual(releaseProblems(base), []);
  assert.deepEqual(releaseProblems({ ...base, playGamesProjectId: '123456789012' }), []);
  assert.equal(releaseProblems({ ...base, playGamesProjectId: 'abc' }).length, 1);
});
