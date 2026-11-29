import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { Sound, SOUND_FILES } from '../src/ui/sound.ts';

/** An AudioContext stand-in that records what starts: buffers by name, oscillators as 'tone'. */
function fakeContext(played: string[]) {
  const node = () => ({ connect: (next: unknown) => next, gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} } });
  return {
    state: 'running', currentTime: 0, destination: {},
    resume() {}, suspend() {},
    decodeAudioData: (bytes: ArrayBuffer) => Promise.resolve({ name: new TextDecoder().decode(bytes) }),
    createBufferSource() { const source = { ...node(), buffer: null as null | { name: string }, start() { played.push(source.buffer!.name); } }; return source; },
    createGain: node,
    createOscillator() { return { ...node(), type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, start() { played.push('tone'); }, stop() {} }; },
  } as unknown as AudioContext;
}
const settle = () => new Promise(resolve => setTimeout(resolve, 10));

test('every recorded sound is in assets/audio, with its licences', () => {
  const files = readdirSync(new URL('../assets/audio/', import.meta.url));
  for (const name of SOUND_FILES) assert.ok(files.includes(`${name}.wav`), name);
  assert.ok(files.includes('LICENSE-fluidr3.txt') && files.includes('LICENSE-kenney.txt'));
});

test('recorded sounds load on the first tap and play: a random pitch of the pop, then the combo\'s rising note', async () => {
  const played: string[] = [];
  const sound = new Sound(() => fakeContext(played), async name => new TextEncoder().encode(name).buffer as ArrayBuffer);
  sound.unlock(); await settle();
  assert.equal(sound.loaded(), SOUND_FILES.length);
  sound.clear(1, 1);
  assert.match(played[0], /^pop_[0-2]$/); assert.equal(played[1], 'hit_0');
  played.length = 0; sound.clear(1, 4);
  assert.equal(played[1], 'hit_3', 'one step up the scale per combo');
  played.length = 0; sound.clear(3, 20);
  assert.deepEqual(played.slice(1), ['hit_10', 'tier_2'], 'the top note at most; three lines add a swell');
  played.length = 0; sound.place(3); sound.pick(); sound.win(); sound.star(1); sound.coins(); sound.firework(); sound.over(); sound.button();
  assert.match(played[0], /^bowl_[0-2]$/); assert.match(played[1], /^bo_[0-2]$/);
  assert.deepEqual(played.slice(2), ['win', 'star', 'hit_2', 'coins', 'firework', 'lose', 'tap']);
  played.length = 0; sound.enabled = false; sound.clear(1, 1); sound.win();
  assert.deepEqual(played, [], 'muted: nothing');
});

test('without the recorded sounds (WeChat, a failed file) the synthesised tones play', async () => {
  const played: string[] = [];
  const none = new Sound(() => fakeContext(played));
  none.unlock(); none.clear(1, 1); none.win();
  assert.ok(played.length > 0 && played.every(p => p === 'tone'));
  played.length = 0;
  const failing = new Sound(() => fakeContext(played), async name => { if (name.startsWith('pop')) throw new Error('404'); return new TextEncoder().encode(name).buffer as ArrayBuffer; });
  failing.unlock(); await settle();
  assert.equal(failing.loaded(), SOUND_FILES.length - 3);
  failing.clear(1, 1); failing.win();
  assert.ok(played.includes('tone') && played.includes('win'));
});
