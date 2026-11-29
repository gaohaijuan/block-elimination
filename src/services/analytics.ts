/**
 * Play analytics (store app, docs/MOBILE.md, the analytics section): a handful of named events so launch decisions rest on data —
 * retention, level funnel, ad views per player, purchases — sent through @capacitor-firebase/analytics to the Firebase
 * project in google-services.json. Linked to AdMob, the ads SDK adds each ad's impression and revenue (ad_impression).
 * Events never carry personal data; no user ID is set.
 *
 * Who is measured follows who may see ads (src/services/ad-eligibility.ts, docs/ADS_AGE.md): age unknown, under 13,
 * or a teen without a rule for their country means nothing is collected. The app ships with collection off
 * (AndroidManifest firebase_analytics_collection_enabled=false), so nothing is sent before the answer allows it;
 * Analytics data is never used for ads (ad storage, ad user data and ad personalisation stay denied, no advertising ID).
 */
export type AnalyticsParams = Record<string, string | number>;
/**
 * The studio's common event names (2026-11-29, all games before launch): level_start / level_end carry level_name and
 * success (1 won, 0 lost: Firebase's SUCCESS is a long), tutorial_begin / tutorial_complete, ad_rewarded (how the video
 * ended) apart from reward_granted (the reward actually paid). Impressions come only from the ads SDK (ad_impression).
 */
export const levelName = (level: number) => `level_${level}`;
export interface AnalyticsGateway { log(name: string, params?: AnalyticsParams): void }

/** The plugin calls used here (@capacitor-firebase/analytics). */
export interface AnalyticsPlugin {
  setEnabled(options: { enabled: boolean }): Promise<void>;
  setConsent(options: { type: string; status: string }): Promise<void>;
  logEvent(options: { name: string; params?: AnalyticsParams }): Promise<void>;
}

/** Consent types never granted: Analytics here only measures play, it never feeds ads. */
export const AD_CONSENT_TYPES = ['AD_STORAGE', 'AD_USER_DATA', 'AD_PERSONALIZATION'] as const;

export interface Analytics extends AnalyticsGateway {
  /** Re-reads `allowed()` and switches collection to match (call after the age answer or the country changes). */
  sync(): void;
}

/**
 * Measurement over `plugin`, on only while `allowed()` holds. Events logged while it does not are dropped here, so
 * none is queued for later either.
 */
export function createAnalytics(plugin: AnalyticsPlugin, allowed: () => boolean): Analytics {
  let on: boolean | null = null;
  const quiet = (call: () => Promise<unknown> | undefined) => { try { void call()?.catch(() => undefined); } catch { /* Analytics never affects play. */ } };
  const sync = () => {
    let next = false;
    try { next = allowed(); } catch { next = false; }
    if (next === on) return;
    on = next;
    if (next) for (const type of AD_CONSENT_TYPES) quiet(() => plugin.setConsent({ type, status: 'DENIED' }));
    quiet(() => plugin.setEnabled({ enabled: next }));
  };
  sync();
  return {
    sync,
    log(name, params) {
      if (on) quiet(() => plugin.logEvent(params ? { name, params } : { name }));
    },
  };
}

/** The store app's Firebase Analytics plugin, when it is in the app. */
export function nativeAnalyticsPlugin(): AnalyticsPlugin | null {
  const cap = (globalThis as any).Capacitor;
  return cap?.isNativePlatform?.() ? cap.Plugins?.FirebaseAnalytics ?? null : null;
}
