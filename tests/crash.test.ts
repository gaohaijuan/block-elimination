import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createCrashReports, describeError, MAX_SCRIPT_ERRORS, stackFrames, type CrashPlan, type CrashPlugin } from '../src/services/crash.ts';

function recorder() {
  const calls: string[] = [];
  const plugin: CrashPlugin = {
    async setEnabled({ enabled }) { calls.push(`enabled ${enabled}`); },
    async deleteUnsentReports() { calls.push('delete unsent'); },
    async recordException({ message, stacktrace }) { calls.push(`nonfatal ${message}${stacktrace ? ` @${stacktrace[0]?.fileName}:${stacktrace[0]?.lineNumber}` : ''}`); },
    async crash({ message }) { calls.push(`crash ${message}`); },
  };
  return { calls, plugin };
}

test('crash reports start off and keep waiting reports while nothing is decided (age or consent not answered)', () => {
  const { calls, plugin } = recorder();
  createCrashReports(plugin, () => ({ on: false, discard: false }));
  assert.deepEqual(calls, ['enabled false']);
});

test('measured players turn collection on once; a later decision against turns it off and deletes waiting reports once', () => {
  const { calls, plugin } = recorder();
  let plan: CrashPlan = { on: true, discard: false };
  const crash = createCrashReports(plugin, () => plan);
  crash.sync();
  assert.deepEqual(calls, ['enabled true']);
  plan = { on: false, discard: true };
  crash.sync(); crash.sync();
  assert.deepEqual(calls, ['enabled true', 'enabled false', 'delete unsent']);
  plan = { on: true, discard: false };
  crash.sync();
  plan = { on: false, discard: true };
  crash.sync();
  assert.deepEqual(calls.slice(3), ['enabled true', 'enabled false', 'delete unsent'], 'switching off again deletes again');
});

test('script errors go up only while on, once per distinct error, at most 20 per launch', () => {
  const { calls, plugin } = recorder();
  let plan: CrashPlan = { on: false, discard: false };
  const crash = createCrashReports(plugin, () => plan);
  crash.recordError(new Error('before'));
  assert.ok(!calls.some(c => c.startsWith('nonfatal')), 'nothing recorded while off');
  plan = { on: true, discard: false }; crash.sync();
  const same = new TypeError('x is undefined');
  crash.recordError(same); crash.recordError(same);
  assert.equal(calls.filter(c => c.startsWith('nonfatal TypeError: x is undefined')).length, 1);
  for (let i = 0; i < 40; i++) crash.recordError(new Error(`e${i}`));
  assert.equal(calls.filter(c => c.startsWith('nonfatal')).length, MAX_SCRIPT_ERRORS);
});

test('a broken plan or plugin never throws into the game', () => {
  const plugin: CrashPlugin = {
    setEnabled() { throw new Error('native'); }, deleteUnsentReports: () => Promise.reject(new Error('x')),
    recordException: () => Promise.reject(new Error('x')), crash: () => Promise.reject(new Error('x')),
  };
  const crash = createCrashReports(plugin, () => { throw new Error('plan'); });
  assert.equal(crash.enabled(), false);
  assert.doesNotThrow(() => { crash.sync(); crash.recordError('text'); crash.testCrash(); });
});

test('stack frames from Chrome and Firefox styles; non-errors still get a message', () => {
  const chrome = 'TypeError: a\n    at GameApp.drawHome (https://localhost/app.js:120:7)\n    at https://localhost/app.js:9:1';
  assert.deepEqual(stackFrames(chrome), [{ functionName: 'GameApp.drawHome', fileName: 'app.js', lineNumber: 120 }, { functionName: '(anonymous)', fileName: 'app.js', lineNumber: 9 }]);
  assert.deepEqual(stackFrames('draw@capacitor://localhost/app.js:5:2'), [{ functionName: 'draw', fileName: 'app.js', lineNumber: 5 }]);
  assert.equal(describeError('plain text').message, 'plain text');
  assert.equal(describeError({ reason: 1 }).message, '[object Object]');
  assert.ok(describeError(new Error('x'.repeat(500))).message.length <= 300);
});

test('the app ships Crashlytics off, with the Gradle plugin applied alongside google-services', async () => {
  const manifest = await readFile(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  assert.match(manifest, /firebase_crashlytics_collection_enabled" android:value="false"/);
  const gradle = await readFile(new URL('../android/app/build.gradle', import.meta.url), 'utf8');
  assert.match(gradle, /apply plugin: 'com\.google\.gms\.google-services'\s+apply plugin: 'com\.google\.firebase\.crashlytics'/);
  const browser = await readFile(new URL('../src/platform/browser.ts', import.meta.url), 'utf8');
  assert.match(browser, /__AD_TESTING__ && crash \? \{ crash:/, 'the test crash button exists in the QA app only');
});
