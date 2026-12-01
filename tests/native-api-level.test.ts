/**
 * The app's minSdk is 24 (android/variables.gradle), so any native call that needs a newer API must sit behind an
 * SDK_INT check, or Android 7.x throws NoSuchMethodError (Codex review 12-01 #1: hasAmplitudeControl on the first
 * vibration). Each listed API-26+ member must appear only in a statement that checks SDK_INT, or inside a method only
 * reached from such a branch (listed below).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const dir = 'android/app/src/main/java/dev/blockspree/debug';
const API26 = ['hasAmplitudeControl', 'VibrationEffect.create'];

test('minSdk stays 24, which is why the guards below matter', () => {
  assert.match(readFileSync('android/variables.gradle', 'utf8'), /minSdkVersion\s*=\s*24/);
});

test('API 26+ calls in the native plugins are guarded by SDK_INT', () => {
  for (const file of readdirSync(dir).filter(f => f.endsWith('.java'))) {
    const lines = readFileSync(path.join(dir, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      for (const api of API26) {
        if (!line.includes(api)) continue;
        const guarded = /SDK_INT\s*(>=\s*2[6-9]|>=\s*3\d|<\s*26)/.test(line);
        assert.ok(guarded, `${file}:${i + 1} calls ${api} without an SDK_INT >= 26 check on the same line: ${line.trim()}`);
      }
    });
  }
});
