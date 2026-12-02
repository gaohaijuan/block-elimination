/**
 * Rewarded video for the store app (Capacitor + @capacitor-community/admob, docs/MOBILE.md).
 * The plugin is reached through the native bridge (`window.Capacitor.Plugins.AdMob`), so web and WeChat bundles carry
 * none of it. Like the WeChat adapter, only a finished video qualifies: the reward event marks it, and the request
 * settles when the ad is dismissed ('completed' when the reward came first, otherwise 'cancelled').
 */
import type { RewardedGateway, RewardPlacement, RewardResult } from './rewarded';
import type { AdTreatment, Eligibility } from './ad-eligibility';

const LOAD_TIMEOUT_MS = 30_000;
/**
 * A reward an ad network reports just after the dismissal still counts within this long (Codex review 12-01: one came
 * 700 ms after; 400 judged a watched video cancelled).
 */
const LATE_REWARD_MS = 1500;
/** Rewarded but the dismissal never came: settled as completed after this long, not left busy for good. */
const NO_DISMISS_MS = 30_000;

type Handle = { remove(): Promise<void> | void };
type AdMobPlugin = {
  initialize(options?: { initializeForTesting?: boolean; maxAdContentRating?: 'General' | 'ParentalGuidance' | 'Teen' | 'MatureAudience'; tagForUnderAgeOfConsent?: boolean }): Promise<void>;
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
/** `gdprApplies` (1 yes, 0 no, -1 not stored) and `storageConsent` (TCF purpose 1) come from the TCF keys UMP writes. */
export type ConsentState = { ok: boolean; error?: number; status: string; canRequestAds: boolean; privacyOptions: boolean; gdprApplies?: number; storageConsent?: boolean };
export type ConsentPlugin = {
  cached(): Promise<ConsentState>;
  /** `underAgeOfConsent`: the player is under 18 (TFUA): UMP asks nothing and shows no form. */
  update(options?: { debugGeography?: ConsentRegion; underAgeOfConsent?: boolean }): Promise<ConsentState>;
  showIfRequired(): Promise<ConsentState>;
  showPrivacyOptions(): Promise<ConsentState>;
  reset(): Promise<ConsentState>;
  /**
   * The SDK's request setting for every later request: for a player under 18 the CHILD treatment and content rating G,
   * for an adult no treatment and rating T (keeps what else is set). Answers what the SDK now holds.
   */
  configure(options: { treatment: AdTreatment }): Promise<{ ok: boolean; rating: string; treatment: string }>;
  /**
   * The same setting, then MobileAds.initialize with it in place, in one native call; answers what the SDK holds after.
   * The AdMob plugin's own initialize is never used: it replaces the whole setting first, dropping CHILD (review #6).
   */
  initialize(options: { treatment: AdTreatment }): Promise<{ ok: boolean; rating: string; treatment: string }>;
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
  /**
   * The age answer may have changed (answered): when who-may-see-ads changed,
   * the SDK setting is redone before the next request and what was loaded under the old answer is dropped.
   */
  refresh(): void;
  /** Bumps on each such change: an ad loaded under an older generation is never shown. */
  generation(): number;
};
/** What the SDK must hold for each treatment (AdConsentPlugin.configure): under 18 as children with rating G, adults T. */
export const EXPECTED: Record<AdTreatment, { rating: string; treatment: string }> = { child: { rating: 'G', treatment: 'CHILD' }, adult: { rating: 'T', treatment: 'UNSPECIFIED' } };
export function createAdMobSession(plugin: AdMobPlugin, consent: ConsentPlugin | null, testing: boolean, options: { log?: (step: string) => void; debug?: () => ConsentDebug; gate?: () => Eligibility; onConsent?: () => void } = {}): AdMobSession {
  const log = options.log ?? (() => undefined);
  /** Who may see ads now (src/services/ad-eligibility.ts); without a gate (older tests) everyone, as an adult. */
  const gate = (): Eligibility => { try { return options.gate?.() ?? { ads: true, treatment: 'adult', band: 'adult', analytics: true, reason: 'no gate' }; } catch { return { ads: false, band: null, analytics: false, reason: 'gate failed' }; } };
  let ready: Promise<void> | null = null, initialized: Promise<void> | null = null, last: ConsentState | null = null, refused = false;
  /** The treatment the SDK holds (null: not set yet); the answer last seen; the generation of loaded ads. */
  let configured: AdTreatment | null = null, seen = gate(), generation = 0;
  /** A fresh consent state; analytics follows it (src/services/analytics.ts consentRegion). */
  const remember = (s: ConsentState | null) => { last = s; try { options.onConsent?.(); } catch { /* Ads go on regardless. */ } };
  const configure = async (treatment: AdTreatment, starting = false) => {
    if (!consent) return;
    const name = starting ? 'ads.initialize' : 'ads.configure';
    const done = await (starting ? consent.initialize({ treatment }) : consent.configure({ treatment })).catch(() => null);
    if (!done?.ok) { configured = null; throw new Error('configure'); }
    // Read back: the SDK must hold exactly this player's setting, or nothing is requested.
    const want = EXPECTED[treatment];
    if (done.rating !== want.rating || done.treatment !== want.treatment) { configured = null; log(`${name} ${treatment} readback rating=${done.rating} treatment=${done.treatment} -> blocked`); throw new Error('configure'); }
    configured = treatment;
    log(`${name} ${treatment} -> rating=${done.rating} treatment=${done.treatment}`);
  };
  /** Before every request: still allowed, and the SDK set for this player. */
  const fit = async () => {
    const now = gate();
    if (!now.ads) { log(`ads blocked: ${now.reason}`); throw new Error('age'); }
    if (configured !== now.treatment) await configure(now.treatment);
  };
  const describe = (s: ConsentState) => `${s.ok ? 'ok' : `failed${s.error !== undefined ? ` error=${s.error}` : ''}`} status=${s.status} canRequestAds=${s.canRequestAds} privacyOptions=${s.privacyOptions}${s.gdprApplies !== undefined ? ` gdpr=${s.gdprApplies} storage=${s.storageConsent ? 1 : 0}` : ''}`;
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
    // The age first: before an answer nothing reaches consent or the SDK.
    const allowedNow = gate();
    if (!allowedNow.ads) { log(`ads blocked: ${allowedNow.reason}`); throw new Error('age'); }
    if (!consent) { log('consent unavailable -> no ad requests'); throw new Error('consent'); }
    const debug = testing ? options.debug?.() : undefined;
    const region = debug?.region ?? '';
    const child = allowedNow.treatment === 'child';
    let s = await step(`consent.update${region ? ` region=${region}` : ''}${child ? ' underAge' : ''}`, () => consent.update({ ...(region ? { debugGeography: region } : {}), ...(child ? { underAgeOfConsent: true } : {}) }), debug?.fail === 'update');
    remember(s);
    // Under 18: no form, and ads go on without consent (the CHILD treatment keeps them non-personalised; in the EEA
    // Google serves limited ads), as the studio rule says (07 §2–3) — once UMP has answered. An update that failed with
    // nothing stored that allows ads is not an answer: no ads this time, retried on the next ad (Codex review 12-01, #5:
    // both under-18 bands went configure → initialize → load on ok=false, UNKNOWN, canRequestAds=false).
    if (child) {
      refused = false;
      if (!s?.ok && !s?.canRequestAds) { log('ads blocked: under age, consent update failed, nothing stored allows ads'); throw new Error('consent'); }
      log('consent: under age, no form'); await sdk(); return;
    }
    if (s?.ok) s = await step('consent.form', () => consent.showIfRequired(), debug?.fail === 'form');
    remember(s);
    if (!s?.canRequestAds) {
      refused = !!s?.ok;
      log(refused ? 'ads blocked: consent refused' : 'ads blocked: consent unknown');
      throw new Error('consent');
    }
    refused = false;
    await sdk();
  };
  /** Still allowed (consent can take a while, the age answer can change meanwhile): the SDK starts only then. */
  const still = () => {
    const now = gate();
    if (!now.ads) { log(`ads blocked: ${now.reason}`); throw new Error('age'); }
    return now.treatment;
  };
  const sdk = () => {
    if (!initialized) {
      // The setting goes in before the SDK starts, and the SDK starts with it in place in the same native call
      // (AdConsentPlugin.initialize): the AdMob plugin's initialize would replace it with one that has no CHILD treatment
      // at the moment the SDK starts (Codex review 12-01, #6). Read back after, before any ad is requested.
      let treatment: AdTreatment;
      try { treatment = still(); } catch (error) { return Promise.reject(error); }
      log(`ads.initialize ${treatment}`);
      initialized = configure(treatment)
        .then(() => { if (still() !== treatment) throw new Error('age'); })
        .then(() => configure(treatment, true))
        .catch(error => { initialized = null; configured = null; throw error; });
    }
    return initialized;
  };
  // A refusal after a successful update stays until privacy options change it; a failure retries on the next ad.
  const start = () => (ready ??= begin().catch(error => { if (!refused) ready = null; throw error; })).then(fit);
  /** Privacy options just answered with the SDK's fresh state: follow it without another update. */
  const after = (s: ConsentState | null) => {
    if (!s) return;
    remember(s); refused = !s.canRequestAds && s.ok;
    ready = s.canRequestAds ? sdk().catch(error => { ready = null; throw error; }) : refused ? Promise.reject(new Error('consent')) : null;
    ready?.catch(() => undefined);
  };
  return {
    start,
    allowed: () => { const now = gate(); return now.ads && (now.treatment === 'child' ? !!(last?.ok || last?.canRequestAds) : !!last?.canRequestAds && !refused); },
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
    refresh() {
      const now = gate();
      if (now.ads === seen.ads && (!now.ads || !seen.ads || now.treatment === seen.treatment)) return;
      log(`ads eligibility: ${seen.reason} -> ${now.reason}`);
      seen = now; generation++;
      // Not allowed now: the next request starts from the gate again. Allowed with another treatment: set before it.
      if (!now.ads) ready = null;
    },
    generation: () => generation,
  };
}

export function createAdMobRewarded(plugin: AdMobPlugin, unitId: string, testing: boolean, session: AdMobSession, log: (step: string) => void = () => undefined, timing: { lateMs?: number; noDismissMs?: number } = {}): RewardedGateway {
  const lateMs = timing.lateMs ?? LATE_REWARD_MS, noDismissMs = timing.noDismissMs ?? NO_DISMISS_MS;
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
      let rewarded = false, dismissed = false, shown = false, settle: (result: RewardResult) => void = () => {};
      const timers: ReturnType<typeof setTimeout>[] = [];
      const done = new Promise<RewardResult>(resolve => { settle = resolve; }).finally(() => timers.forEach(clearTimeout));
      // Events count only once this request's ad is shown: the listeners are global, and a reward (or dismissal) reported
      // late for an earlier ad must not pay this one (Codex review 12-01, pending item: B, closed early, was paid A's late
      // reward that arrived while B loaded).
      const reward = () => {
        if (!shown || rewarded) return;
        rewarded = true;
        if (dismissed) settle('completed');
        else timers.push(setTimeout(() => settle('completed'), noDismissMs));
      };
      // All three listen before the ad loads. The dismissal settles a shown ad; without the reward yet it waits a moment
      // for one reported late.
      await Promise.all([
        listen(plugin, handles, 'onRewardedVideoAdReward', reward),
        listen(plugin, handles, 'onRewardedVideoAdDismissed', () => {
          if (!shown || dismissed) return;
          dismissed = true;
          if (rewarded) settle('completed'); else timers.push(setTimeout(() => settle(rewarded ? 'completed' : 'cancelled'), lateMs));
        }),
        listen(plugin, handles, 'onRewardedVideoAdFailedToShow', () => { if (shown) settle('error'); }),
      ]);
      const generation = session.generation();
      const loaded = await Promise.race([
        plugin.prepareRewardVideoAd({ adId: unitId, isTesting: testing }).then(() => true, () => false),
        new Promise<boolean>(resolve => setTimeout(() => resolve(false), LOAD_TIMEOUT_MS)),
      ]);
      if (!loaded || disposed) { log(`rewarded ${placement}: no fill`); return 'unavailable'; }
      // The age answer changed while it loaded: not shown.
      if (generation !== session.generation() || !session.allowed()) { log(`rewarded ${placement}: dropped, eligibility changed`); return 'unavailable'; }
      log(`rewarded ${placement}: show`);
      shown = true;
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
  /** QA app only (browser.ts, compiled out of a release with its label): the age line and the reset button. */
  age?: { summary(): string; resetAge(): void; resetLabel: string };
  /** QA app only: whether crash reports are on, and a real native crash to see the first report arrive (08 §4 step 8). */
  crash?: { summary(): string; test(): void; testLabel: string };
};
