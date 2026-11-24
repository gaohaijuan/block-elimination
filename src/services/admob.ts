/**
 * Rewarded video for the store app (Capacitor + @capacitor-community/admob, docs/MOBILE.md).
 * The plugin is reached through the native bridge (`window.Capacitor.Plugins.AdMob`), so web and WeChat bundles carry
 * none of it. Like the WeChat adapter, only a finished video qualifies: the reward event marks it, and the request
 * settles when the ad is dismissed ('completed' when the reward came first, otherwise 'cancelled').
 */
import type { RewardedGateway, RewardPlacement, RewardResult } from './rewarded';
import type { InterstitialGateway } from './interstitial';

/** Google's published test units: debug builds never show live ads. */
export const ADMOB_TEST_REWARDED = 'ca-app-pub-3940256099942544/5224354917';
export const ADMOB_TEST_INTERSTITIAL = 'ca-app-pub-3940256099942544/1033173712';
const LOAD_TIMEOUT_MS = 30_000;

type Handle = { remove(): Promise<void> | void };
type ConsentInfo = { status: string; isConsentFormAvailable?: boolean; canRequestAds: boolean; privacyOptionsRequirementStatus: string };
type AdMobPlugin = {
  initialize(options?: { initializeForTesting?: boolean }): Promise<void>;
  requestConsentInfo(options?: object): Promise<ConsentInfo>;
  showConsentForm(): Promise<ConsentInfo>;
  showPrivacyOptionsForm(): Promise<void>;
  prepareInterstitial(options: { adId: string; isTesting?: boolean }): Promise<unknown>;
  showInterstitial(): Promise<void>;
  prepareRewardVideoAd(options: { adId: string; isTesting?: boolean }): Promise<unknown>;
  showRewardVideoAd(): Promise<unknown>;
  addListener(event: string, listener: (info?: unknown) => void): Promise<Handle>;
};

export function nativeAdMob(): AdMobPlugin | null {
  const cap = (globalThis as any).Capacitor;
  try { return cap?.isNativePlatform?.() && cap.Plugins?.AdMob ? cap.Plugins.AdMob as AdMobPlugin : null; } catch { return null; }
}

export type AdMobSession = {
  /** Consent (Google UMP: asked in the EEA, UK and Switzerland) then SDK start, once; rejects while ads can't be requested. */
  start(): Promise<void>;
  /** The settings page offers "Privacy options" only when UMP says the region needs it. */
  privacyRequired(): boolean;
  showPrivacyOptions(): Promise<void>;
};
export function createAdMobSession(plugin: AdMobPlugin, testing: boolean): AdMobSession {
  let ready: Promise<void> | null = null, privacy = false;
  const start = () => ready ??= (async () => {
    let canRequest = true;
    try {
      let info = await plugin.requestConsentInfo();
      if (info.status === 'REQUIRED' && info.isConsentFormAvailable) info = await plugin.showConsentForm();
      privacy = info.privacyOptionsRequirementStatus === 'REQUIRED';
      canRequest = info.canRequestAds;
    } catch { /* Consent service unreachable: the SDK applies the choice stored last time. */ }
    if (!canRequest) throw new Error('consent');
    await plugin.initialize({ initializeForTesting: testing });
  })().catch(error => { ready = null; throw error; });
  return { start, privacyRequired: () => privacy, showPrivacyOptions: () => plugin.showPrivacyOptionsForm() };
}

export function createAdMobRewarded(plugin: AdMobPlugin, unitId: string, testing: boolean, session = createAdMobSession(plugin, testing)): RewardedGateway {
  let active = false, disposed = false;
  const init = session.start;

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

/** Kept loaded in the background; show() never waits for a network load (no ad ready = the game just continues). */
export function createAdMobInterstitial(plugin: AdMobPlugin, unitId: string, testing: boolean, session: AdMobSession): InterstitialGateway & { preload(): void } {
  let loaded = false, loading: Promise<void> | null = null, active = false;
  const preload = () => {
    if (loaded || loading) return;
    loading = session.start().then(() => plugin.prepareInterstitial({ adId: unitId, isTesting: testing })).then(() => { loaded = true; }, () => undefined)
      .finally(() => { loading = null; });
  };
  async function show(): Promise<boolean> {
    if (active) return false;
    if (!loaded) { preload(); return false; }
    active = true; loaded = false;
    const handles: Handle[] = [];
    try {
      return await new Promise<boolean>(resolve => {
        const on = (event: string, listener: () => void) => plugin.addListener(event, listener).then(h => { handles.push(h); });
        Promise.all([on('interstitialAdDismissed', () => resolve(true)), on('interstitialAdFailedToShow', () => resolve(false))])
          .then(() => plugin.showInterstitial()).catch(() => resolve(false));
      });
    } finally {
      active = false;
      for (const handle of handles) try { await handle.remove(); } catch { /* best effort */ }
      preload();
    }
  }
  return { show, preload };
}
