/**
 * Rewarded video for the store app (Capacitor + @capacitor-community/admob, docs/MOBILE.md).
 * The plugin is reached through the native bridge (`window.Capacitor.Plugins.AdMob`), so web and WeChat bundles carry
 * none of it. Like the WeChat adapter, only a finished video qualifies: the reward event marks it, and the request
 * settles when the ad is dismissed ('completed' when the reward came first, otherwise 'cancelled').
 */
import type { RewardedGateway, RewardPlacement, RewardResult } from './rewarded';

/** Google's published test units: debug builds never show live ads. */
export const ADMOB_TEST_REWARDED = 'ca-app-pub-3940256099942544/5224354917';
const LOAD_TIMEOUT_MS = 30_000;

type Handle = { remove(): Promise<void> | void };
type AdMobPlugin = {
  initialize(options?: { initializeForTesting?: boolean }): Promise<void>;
  prepareRewardVideoAd(options: { adId: string; isTesting?: boolean }): Promise<unknown>;
  showRewardVideoAd(): Promise<unknown>;
  addListener(event: string, listener: (info?: unknown) => void): Promise<Handle>;
};

export function nativeAdMob(): AdMobPlugin | null {
  const cap = (globalThis as any).Capacitor;
  try { return cap?.isNativePlatform?.() && cap.Plugins?.AdMob ? cap.Plugins.AdMob as AdMobPlugin : null; } catch { return null; }
}

export function createAdMobRewarded(plugin: AdMobPlugin, unitId: string, testing: boolean): RewardedGateway {
  let ready: Promise<void> | null = null;
  let active = false, disposed = false;
  const init = () => ready ??= plugin.initialize({ initializeForTesting: testing }).catch(error => { ready = null; throw error; });

  async function request(_placement: RewardPlacement): Promise<RewardResult> {
    if (disposed) return 'unavailable';
    if (active) return 'busy';
    active = true;
    const handles: Handle[] = [];
    try {
      await init();
      let rewarded = false, settle: (result: RewardResult) => void = () => {};
      const done = new Promise<RewardResult>(resolve => {
        settle = resolve;
        const on = (event: string, listener: (info?: unknown) => void) => plugin.addListener(event, listener).then(h => { handles.push(h); });
        void on('onRewardedVideoAdReward', () => { rewarded = true; });
        void on('onRewardedVideoAdDismissed', () => resolve(rewarded ? 'completed' : 'cancelled'));
        void on('onRewardedVideoAdFailedToShow', () => resolve('error'));
      });
      const loaded = await Promise.race([
        plugin.prepareRewardVideoAd({ adId: unitId, isTesting: testing }).then(() => true, () => false),
        new Promise<boolean>(resolve => setTimeout(() => resolve(false), LOAD_TIMEOUT_MS)),
      ]);
      if (!loaded || disposed) return 'unavailable';
      // The show promise resolves on the reward and rejects when the ad cannot open; dismissal settles a shown ad.
      plugin.showRewardVideoAd().then(() => { rewarded = true; }, () => settle('error'));
      return await done;
    } catch {
      return 'error';
    } finally {
      active = false;
      for (const handle of handles) try { await handle.remove(); } catch { /* best effort */ }
    }
  }
  return { request, dispose() { disposed = true; } };
}
