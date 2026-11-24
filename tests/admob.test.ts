import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdMobRewarded } from '../src/services/admob.ts';

/** A stand-in for the native plugin: `script` decides what happens when the ad is shown. */
function fakePlugin(options: { load?: boolean; show?: 'reward' | 'close' | 'reject' } = {}) {
  const listeners = new Map<string, (info?: unknown) => void>(), calls: string[] = [];
  const emit = (event: string) => listeners.get(event)?.();
  return {
    calls,
    listeners,
    plugin: {
      async initialize() { calls.push('initialize'); },
      async prepareRewardVideoAd(o: { adId: string; isTesting?: boolean }) { calls.push(`prepare ${o.adId} ${o.isTesting}`); if (options.load === false) throw new Error('no fill'); },
      // Like the native plugin: the show promise resolves only when the reward is earned (never on an early close).
      showRewardVideoAd() {
        calls.push('show');
        if (options.show === 'reject') return Promise.reject(new Error('cannot show'));
        return new Promise(resolve => setTimeout(() => {
          if (options.show !== 'close') { emit('onRewardedVideoAdReward'); resolve({ type: 'coins', amount: 1 }); }
          emit('onRewardedVideoAdDismissed');
        }, 5));
      },
      async addListener(event: string, listener: (info?: unknown) => void) { listeners.set(event, listener); return { remove() { listeners.delete(event); } }; },
    },
  };
}

test('a watched video completes, closing early cancels, and listeners are removed afterwards', async () => {
  const watched = fakePlugin({ show: 'reward' });
  assert.equal(await createAdMobRewarded(watched.plugin, 'unit', true).request('revive'), 'completed');
  assert.deepEqual(watched.calls, ['initialize', 'prepare unit true', 'show']);
  assert.equal(watched.listeners.size, 0);
  const closed = fakePlugin({ show: 'close' });
  assert.equal(await createAdMobRewarded(closed.plugin, 'unit', true).request('revive'), 'cancelled');
});

test('no fill is unavailable, a failed show is an error, a second request while one runs is busy', async () => {
  assert.equal(await createAdMobRewarded(fakePlugin({ load: false }).plugin, 'unit', true).request('hint'), 'unavailable');
  assert.equal(await createAdMobRewarded(fakePlugin({ show: 'reject' }).plugin, 'unit', true).request('hint'), 'error');
  const gateway = createAdMobRewarded(fakePlugin({ show: 'reward' }).plugin, 'unit', true);
  const first = gateway.request('hint');
  assert.equal(await gateway.request('bomb'), 'busy');
  assert.equal(await first, 'completed');
  gateway.dispose();
  assert.equal(await gateway.request('hint'), 'unavailable');
});
