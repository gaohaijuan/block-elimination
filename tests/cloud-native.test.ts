import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const plugin = readFileSync(new URL('../android/app/src/main/java/dev/blockspree/debug/CloudSavePlugin.java', import.meta.url), 'utf8');
/** One @PluginMethod's body, from its signature to the next method. */
const method = (name: string) => {
  const start = plugin.indexOf(`public void ${name}(PluginCall call)`);
  assert.ok(start >= 0, `CloudSavePlugin.${name}`);
  const next = plugin.indexOf('@PluginMethod', start);
  return plugin.slice(start, next < 0 ? undefined : next);
};

test('the cloud plugin hands both copies of a conflict to the game and settles it only when told (Codex review 12-01, #3)', () => {
  const read = method('read');
  assert.doesNotMatch(read, /resolveConflict/, 'read() never settles a conflict by itself');
  for (const field of ['"data"', '"other"', '"conflict"', '"conflictId"']) assert.match(read, new RegExp(field), `read() returns ${field}`);
  const resolve = method('resolve');
  assert.match(resolve, /resolveConflict\(/, 'resolve() settles it');
  assert.match(resolve, /getConflictId\(\)/, 'only the conflict the game was shown');
  assert.match(resolve, /writeBytes\(/, 'with the text the game chose');
});
