/**
 * Rewarded video for the store app (Capacitor + @capacitor-community/admob, docs/MOBILE.md).
 * The plugin is reached through the native bridge (`window.Capacitor.Plugins.AdMob`), so web and WeChat bundles carry
 * none of it. Like the WeChat adapter, only a finished video qualifies: the reward event marks it, and the request
 * settles when the ad is dismissed ('completed' when the reward came first, otherwise 'cancelled').
 */
import type { RewardedGateway, RewardPlacement, RewardResult } from './rewarded';
import type { InterstitialGateway } from './interstitial';

const LOAD_TIMEOUT_MS = 30_000;
/** A reward an ad network reports just after the dismissal still counts within this long. */
const LATE_REWARD_MS = 400;

type Handle = { remove(): Promise<void> | void };
type AdMobPlugin = {
  initialize(options?: { initializeForTesting?: boolean }): Promise<void>;
  prepareInterstitial(options: { adId: string; isTesting?: boolean }): Promise<unknown>;
  showInterstitial(): Promise<void>;
  prepareRewardVideoAd(options: { adId: string; isTesting?: boolean }): Promise<unknown>;
  showRewardVideoAd(): Promise<unknown>;
  /**
   * `window.Capacitor.Plugins.AdMob` is the object Android generates for the plugin (JSExport): its addListener returns
   * the handle at once. Through @capacitor/core's proxy it is a promise of the handle. Await it either way.
   */
  addListener(event: string, listener: (info?: unknown) => void): Promise<Handle> | Handle;
};
/** Adds a listener and keeps its handle for removal (Redmi 601: chaining `.then` on the Android handle threw, so only
 * the first listener was added and the dismissal reached none). */
const listen = async (plugin: AdMobPlugin, handles: Handle[], event: string, listener: (info?: unknown) => void) => {
  handles.push(await plugin.addListener(event, listener));
};

export function nativeAdMob(): AdMobPlugin | null {
  const cap = (globalThis as any).Capacitor;
  try { return cap?.isNativePlatform?.() && cap.Plugins?.AdMob ? cap.Plugins.AdMob as AdMobPlugin : null; } catch { return null; }
}

/** Google UMP through the app's own AdConsent plugin (android/.../AdConsentPlugin.java): every call resolves with the SDK's state. */
export type ConsentState = { ok: boolean; error?: number; status: string; canRequestAds: boolean; privacyOptions: boolean };
export type ConsentPlugin = {
  cached(): Promise<ConsentState>;
  update(options?: { debugGeography?: ConsentRegion }): Promise<ConsentState>;
  showIfRequired(): Promise<ConsentState>;
  showPrivacyOptions(): Promise<ConsentState>;
  reset(): Promise<ConsentState>;
};
export function nativeConsent(): ConsentPlugin | null {
  const cap = (globalThis as any).Capacitor;
  try { return cap?.isNativePlatform?.() && cap.Plugins?.AdConsent ? cap.Plugins.AdConsent as ConsentPlugin : null; } catch { return null; }
}
/** Test builds only: UMP's debug region ('' = the real one) and a simulated failure of the update or the form. */
export type ConsentRegion = '' | 'eea' | 'other' | 'us_state';
export type ConsentDebug = { region: ConsentRegion; fail: '' | 'update' | 'form' };

export type AdMobSession = {
  /**
   * Once per launch: update consent info, show the form only when UMP requires it, then start the SDK if and only if
   * canRequestAds. After a failed update or form only the eligibility the SDK has stored counts; unknown means no ads.
   * Rejects while ads can't be requested (a failure is retried on the next ad; a clean "no" waits for privacy options).
   */
  start(): Promise<void>;
  /** True once ads may be requested; false while unknown or refused. */
  allowed(): boolean;
  /** A successful update said no: ad entries hide. */
  blocked(): boolean;
  /** The settings page offers "Privacy options" only when UMP says the region needs it. */
  privacyRequired(): boolean;
  showPrivacyOptions(): Promise<void>;
  /** Test builds: forget the stored choice (optionally) and run the flow again. */
  restart(reset?: boolean): Promise<void>;
  /** Last known UMP state, for the test build's diagnostics page. */
  state(): ConsentState | null;
};
export function createAdMobSession(plugin: AdMobPlugin, consent: ConsentPlugin | null, testing: boolean, options: { log?: (step: string) => void; debug?: () => ConsentDebug } = {}): AdMobSession {
  const log = options.log ?? (() => undefined);
  let ready: Promise<void> | null = null, initialized: Promise<void> | null = null, last: ConsentState | null = null, refused = false;
  const describe = (s: ConsentState) => `${s.ok ? 'ok' : `failed${s.error !== undefined ? ` error=${s.error}` : ''}`} status=${s.status} canRequestAds=${s.canRequestAds} privacyOptions=${s.privacyOptions}`;
  /** The SDK's stored state; null when even that can't be read. */
  const stored = async (): Promise<ConsentState | null> => {
    try { return { ...(await consent!.cached()), ok: false }; } catch { return null; }
  };
  const step = async (name: string, call: () => Promise<ConsentState>, simulateFailure: boolean) => {
    log(name + (simulateFailure ? ' (simulated failure)' : ''));
    const s = simulateFailure ? await stored() : await call().catch(() => stored());
    if (s) log(`${name} -> ${describe(s)}`); else log(`${name} -> no state`);
    return s;
  };
  const begin = async () => {
    if (!consent) { log('consent unavailable -> no ad requests'); throw new Error('consent'); }
    const debug = testing ? options.debug?.() : undefined;
    const region = debug?.region ?? '';
    let s = await step(`consent.update${region ? ` region=${region}` : ''}`, () => consent.update(region ? { debugGeography: region } : {}), debug?.fail === 'update');
    if (s?.ok) s = await step('consent.form', () => consent.showIfRequired(), debug?.fail === 'form');
    last = s;
    if (!s?.canRequestAds) {
      refused = !!s?.ok;
      log(refused ? 'ads blocked: consent refused' : 'ads blocked: consent unknown');
      throw new Error('consent');
    }
    refused = false;
    await sdk();
  };
  const sdk = () => {
    if (!initialized) {
      log('ads.initialize');
      initialized = plugin.initialize({ initializeForTesting: testing }).catch(error => { initialized = null; throw error; });
    }
    return initialized;
  };
  // A refusal after a successful update stays until privacy options change it; a failure retries on the next ad.
  const start = () => ready ??= begin().catch(error => { if (!refused) ready = null; throw error; });
  /** Privacy options just answered with the SDK's fresh state: follow it without another update. */
  const after = (s: ConsentState | null) => {
    if (!s) return;
    last = s; refused = !s.canRequestAds && s.ok;
    ready = s.canRequestAds ? sdk().catch(error => { ready = null; throw error; }) : refused ? Promise.reject(new Error('consent')) : null;
    ready?.catch(() => undefined);
  };
  return {
    start,
    allowed: () => !!last?.canRequestAds && !refused,
    blocked: () => refused,
    privacyRequired: () => !!last?.privacyOptions,
    async showPrivacyOptions() {
      if (!consent) return;
      after(await step('consent.privacyOptions', () => consent.showPrivacyOptions(), false));
    },
    async restart(reset = false) {
      if (!testing || !consent) return;
      if (reset) await step('consent.reset', () => consent.reset(), false);
      ready = null; refused = false; last = null;
      await start().catch(() => undefined);
    },
    state: () => last,
  };
}

export function createAdMobRewarded(plugin: AdMobPlugin, unitId: string, testing: boolean, session: AdMobSession, log: (step: string) => void = () => undefined): RewardedGateway {
  let active = false, disposed = false;

  async function request(placement: RewardPlacement): Promise<RewardResult> {
    if (disposed) return 'unavailable';
    if (active) return 'busy';
    active = true;
    const handles: Handle[] = [];
    try {
      // No consent, no request: the player is told the video is unavailable.
      if (!await session.start().then(() => true, () => false)) { log(`rewarded ${placement}: skipped, ads not allowed`); return 'unavailable'; }
      log(`rewarded ${placement}: load`);
      let rewarded = false, dismissed = false, settle: (result: RewardResult) => void = () => {};
      const done = new Promise<RewardResult>(resolve => { settle = resolve; });
      const reward = () => { rewarded = true; if (dismissed) settle('completed'); };
      // All three listen before the ad loads. The dismissal settles a shown ad; without the reward yet it waits a moment
      // for one reported late.
      await Promise.all([
        listen(plugin, handles, 'onRewardedVideoAdReward', reward),
        listen(plugin, handles, 'onRewardedVideoAdDismissed', () => {
          dismissed = true;
          if (rewarded) settle('completed'); else setTimeout(() => settle(rewarded ? 'completed' : 'cancelled'), LATE_REWARD_MS);
        }),
        listen(plugin, handles, 'onRewardedVideoAdFailedToShow', () => settle('error')),
      ]);
      const loaded = await Promise.race([
        plugin.prepareRewardVideoAd({ adId: unitId, isTesting: testing }).then(() => true, () => false),
        new Promise<boolean>(resolve => setTimeout(() => resolve(false), LOAD_TIMEOUT_MS)),
      ]);
      if (!loaded || disposed) { log(`rewarded ${placement}: no fill`); return 'unavailable'; }
      log(`rewarded ${placement}: show`);
      // The show promise resolves on the reward and rejects when the ad cannot open; dismissal settles a shown ad.
      plugin.showRewardVideoAd().then(reward, () => settle('error'));
      const result = await done;
      log(`rewarded ${placement}: ${result}`);
      return result;
    } catch {
      log(`rewarded ${placement}: error`);
      return 'error';
    } finally {
      active = false;
      for (const handle of handles) try { await handle.remove(); } catch { /* best effort */ }
    }
  }
  return { request, dispose() { disposed = true; } };
}

/** Kept loaded in the background; show() never waits for a network load (no ad ready = the game just continues). */
export function createAdMobInterstitial(plugin: AdMobPlugin, unitId: string, testing: boolean, session: AdMobSession, log: (step: string) => void = () => undefined): InterstitialGateway & { preload(): void } {
  let loaded = false, loading: Promise<void> | null = null, active = false;
  const preload = () => {
    if (loaded || loading) return;
    loading = session.start().then(() => {
      log('interstitial: load');
      return plugin.prepareInterstitial({ adId: unitId, isTesting: testing }).then(() => { loaded = true; log('interstitial: loaded'); }, () => log('interstitial: no fill'));
    }, () => log('interstitial: skipped, ads not allowed')).finally(() => { loading = null; });
  };
  async function show(): Promise<boolean> {
    if (active) return false;
    if (!loaded) { preload(); return false; }
    // Privacy options may have withdrawn eligibility since the ad loaded.
    if (!session.allowed()) { log('interstitial: not shown, ads not allowed'); return false; }
    active = true; loaded = false;
    log('interstitial: show');
    const handles: Handle[] = [];
    try {
      const shown = await new Promise<boolean>(resolve => {
        Promise.all([listen(plugin, handles, 'interstitialAdDismissed', () => resolve(true)), listen(plugin, handles, 'interstitialAdFailedToShow', () => resolve(false))])
          .then(() => plugin.showInterstitial()).catch(() => resolve(false));
      });
      log(shown ? 'interstitial: dismissed' : 'interstitial: failed to show');
      return shown;
    } finally {
      active = false;
      for (const handle of handles) try { await handle.remove(); } catch { /* best effort */ }
      preload();
    }
  }
  return { show, preload };
}

/** Test builds: the consent and ad steps in order, timed from launch. Only states and steps, never an ID. */
export function createAdLog(now: () => number = Date.now, max = 80) {
  const start = now(), lines: string[] = [];
  return {
    add(step: string) {
      const line = `+${((now() - start) / 1000).toFixed(1)}s ${step}`;
      lines.push(line);
      if (lines.length > max) lines.shift();
      try { console.info(`[ads] ${line}`); } catch { /* no console */ }
    },
    lines: () => lines.slice(),
  };
}

/** The test build's diagnostics page (src/ui/game.ts): read the log and state, change the debug region, run again. */
export type AdDiagnostics = {
  lines(): string[];
  state(): ConsentState | null;
  allowed(): boolean;
  blocked(): boolean;
  debug(): ConsentDebug;
  setDebug(debug: ConsentDebug): void;
  recheck(reset: boolean): Promise<void>;
  privacyOptions(): Promise<void>;
};
