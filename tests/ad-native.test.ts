import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the SDK starts with the CHILD + G setting in place: our bridge sets it and initializes in one call; the AdMob plugin\'s initialize is never called (Codex review 12-01, #6)', () => {
  const bridge = read('android/app/src/main/java/dev/blockspree/debug/AdConsentPlugin.java');
  const start = bridge.indexOf('public void initialize(PluginCall call)');
  assert.ok(start >= 0, 'AdConsentPlugin.initialize');
  const body = bridge.slice(start, bridge.indexOf('\n    }\n', start));
  const set = body.indexOf('apply('), init = body.indexOf('MobileAds.initialize(');
  assert.ok(set >= 0 && init > set, 'the setting goes in before MobileAds.initialize, in the same call');
  assert.match(body, /held\(/, 'answers what the SDK holds after');
  // The session code never reaches the AdMob plugin's initialize (it rebuilds the setting without CHILD first).
  const session = read('src/services/admob.ts');
  assert.doesNotMatch(session, /plugin\.initialize\(/);
  assert.match(session, /consent\.initialize\(/);
});
