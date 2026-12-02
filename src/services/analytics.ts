/**
 * Play analytics (store app, docs/MOBILE.md, the analytics section): a handful of named events so launch decisions rest on data —
 * retention, level funnel, ad views per player, purchases — sent through @capacitor-firebase/analytics to the Firebase
 * project in google-services.json. Linked to AdMob, the ads SDK adds each ad's impression and revenue (ad_impression).
 * Events never carry personal data; no user ID is set.
 *
 * Who is measured: see analyticsPlan (18 and over only; in the EEA, UK and Switzerland only with UMP consent; a
 * settings switch). The app ships with collection off and all four consent types denied (AndroidManifest), so nothing
 * is sent before the plan allows it; Analytics data is never used for ads (ad storage, ad user data and ad
 * personalisation stay denied, no advertising ID).
 */
export type AnalyticsParams = Record<string, string | number>;
/**
 * The studio's common event names (game-studio-pipeline 08 §5; renamed in 1.2.0): level_start / level_end carry
 * level_name and success (1 won, 0 lost: Firebase's SUCCESS is a long), tutorial_begin / tutorial_complete,
 * rewarded_ad_complete / rewarded_ad_skipped / ad_load_fail (how the video went) apart from reward_granted (the reward
 * actually paid, source ad / ad_skip), purchase_granted / purchase_revoked (product_id), shop_open (source), post_score
 * (endless), spend_virtual_currency and select_content (the yard). Impressions come only from the ads SDK (ad_impression).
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

/**
 * Where the player is for consent, from UMP's state (AdConsentPlugin reads the TCF keys UMP writes): `eea` when GDPR
 * applies (EEA, UK, Switzerland); `other` only on clear grounds: the flag says it does not apply, or UMP answered that no
 * consent is needed (NOT_REQUIRED) and wrote no flag (outside the EEA it writes none); `unknown` otherwise — before UMP
 * answers, or while a form is required or showing and the flag is not written yet (Codex review 12-01, #7: an ok update
 * with REQUIRED and no flag read as outside the EEA, so collection started before the form refused it). `storage` is TCF
 * purpose 1, "store and/or access information on a device".
 */
export type ConsentRegionState = { region: 'eea' | 'other' | 'unknown'; storage: boolean };
export function consentRegion(state: { ok: boolean; status?: string; gdprApplies?: number; storageConsent?: boolean } | null | undefined): ConsentRegionState {
  if (!state) return { region: 'unknown', storage: false };
  if (state.gdprApplies === 1) return { region: 'eea', storage: state.storageConsent === true };
  if (state.gdprApplies === 0 || (state.ok && state.status === 'NOT_REQUIRED')) return { region: 'other', storage: false };
  return { region: 'unknown', storage: false };
}

/**
 * Who is measured (studio rule, game-studio-pipeline 08 §2; docs/ADS_AGE.md): only a player who answered 18 or over and
 * has not switched「数据统计」off in settings, and then
 * - outside the EEA, UK and Switzerland: on (`on`: the game grants analytics storage itself);
 * - inside them: only with UMP consent (`consent`): the game never grants analytics storage there, Google's consent
 *   mode writes the player's choice; a refused purpose 1 (store/access information) keeps collection off;
 * - region not known yet (UMP has not answered): off.
 */
export type AnalyticsMode = 'off' | 'on' | 'consent';
export type AnalyticsPlan = { mode: AnalyticsMode; region: ConsentRegionState['region'] };
export function analyticsPlan(adult: boolean, setting: boolean, consent: ConsentRegionState): AnalyticsPlan {
  const region = consent.region;
  if (!adult || !setting || region === 'unknown') return { mode: 'off', region };
  if (region === 'eea') return { mode: consent.storage ? 'consent' : 'off', region };
  return { mode: 'on', region };
}

export interface Analytics extends AnalyticsGateway {
  /** Re-reads the plan and switches collection to match (after the age answer, a consent change or the setting). */
  sync(): void;
}

/**
 * Measurement over `plugin`, following `plan()`. Events logged while it is off are dropped here, so none is queued for
 * later either. Analytics storage is granted only in `on` (outside the EEA); switching off there denies it again
 * (withdrawal = collection off + consent denied). In the EEA the game only turns collection on or off and leaves the
 * consent to UMP, except that a grant of its own from earlier (a player who moved into the EEA) is taken back.
 */
export function createAnalytics(plugin: AnalyticsPlugin, plan: () => AnalyticsPlan): Analytics {
  let enabled: boolean | null = null, storage: 'GRANTED' | 'DENIED' | null = null, adDenied = false;
  const quiet = (call: () => Promise<unknown> | undefined) => { try { void call()?.catch(() => undefined); } catch { /* Analytics never affects play. */ } };
  const setStorage = (status: 'GRANTED' | 'DENIED') => { if (storage === status) return; storage = status; quiet(() => plugin.setConsent({ type: 'ANALYTICS_STORAGE', status })); };
  const sync = () => {
    let next: AnalyticsPlan = { mode: 'off', region: 'unknown' };
    try { next = plan(); } catch { next = { mode: 'off', region: 'unknown' }; }
    const on = next.mode !== 'off';
    if (on) {
      if (!adDenied) { adDenied = true; for (const type of AD_CONSENT_TYPES) quiet(() => plugin.setConsent({ type, status: 'DENIED' })); }
      if (next.mode === 'on') setStorage('GRANTED'); else if (storage === 'GRANTED') setStorage('DENIED');
      if (enabled !== true) { enabled = true; quiet(() => plugin.setEnabled({ enabled: true })); }
    } else {
      if (enabled !== false) { enabled = false; quiet(() => plugin.setEnabled({ enabled: false })); }
      if (next.region === 'other' || storage === 'GRANTED') setStorage('DENIED');
    }
  };
  sync();
  return {
    sync,
    log(name, params) {
      if (enabled) quiet(() => plugin.logEvent(params ? { name, params } : { name }));
    },
  };
}

/** The store app's Firebase Analytics plugin, when it is in the app. */
export function nativeAnalyticsPlugin(): AnalyticsPlugin | null {
  const cap = (globalThis as any).Capacitor;
  return cap?.isNativePlatform?.() ? cap.Plugins?.FirebaseAnalytics ?? null : null;
}
