import { GameApp, type FeedbackKind } from '../ui/game';
import { createUnavailableRewarded } from '../services/rewarded';
import { CAMPAIGN_STORAGE_KEY, sanitizeCampaign, type CampaignProgress } from '../services/campaign';
import { ECONOMY_STORAGE_KEY, sanitizeEconomy, type EconomyState } from '../services/economy';
import { createUnavailableLeaderboard } from '../services/leaderboard';
import { isBrowserTestConvenience, isBrowserTestUnlock, STORE_BUILD } from '../services/testing';
import { createAdLog, createAdMobRewarded, createAdMobSession, nativeAdMob, nativeConsent, type AdDiagnostics, type ConsentDebug, type ConsentState } from '../services/admob';
import type { AdUnits } from '../config/store-release';
import { analyticsPlan, consentRegion, createAnalytics, nativeAnalyticsPlugin } from '../services/analytics';
import { crashPlan, createCrashReports, nativeCrashPlugin } from '../services/crash';
import { createPlayBilling, createPreviewBilling, nativePurchases } from '../services/billing';
import { PRODUCTS, type BillingGateway } from '../services/purchases';
import { BEST_SCORE_KEY, createCloudSync, META_KEY, PROGRESS_SAVE_KEYS, RUN_KEY, TUTORIAL_SEEN_KEY, type CloudSync } from '../services/cloud-save';
import { BUNDLED_FONTS, bundledFamily, detectLocale, hasBundledFont, isLocale, LOCALE_STORAGE_KEY, markBundledFont, setLocale, t, type Locale } from '../i18n';
import { LEVELS } from '../core/levels';
import { AGE_KEY, createAdGate } from '../services/ad-eligibility';

/** Preview switches (?lang, ?debug, ?stamina=free, …) exist only outside the store app. */
const SEARCH = STORE_BUILD ? '' : location.search;
/** Cloud save sync (created below, before the game): every progress save that changes something tells it. */
let cloudSync: CloudSync | null = null;
/**
 * A cloud restore has put its saves on the phone and the page is restarting on them: this page (its pause, destroy and
 * timers) writes nothing more, so its level under way cannot go back over the restored one, nor up to the cloud (Codex
 * review 12-01, #2).
 */
let restoring = false;
/** Stores a progress save; only a real change is written and reported to the cloud save. False: it could not be stored. */
function putSave(key: string, value: string | null) {
  if (restoring) return true;
  try {
    if (localStorage.getItem(key) === value) return true;
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  } catch { return false; /* Storage restrictions must not interrupt play. */ }
  cloudSync?.changed();
  return true;
}
function readBest() {
  try {
    const raw = localStorage.getItem(BEST_SCORE_KEY);
    const score = typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
    return Number.isSafeInteger(score) && score >= 0 ? score : 0;
  } catch { return 0; }
}
function writeBest(score: number) {
  if (Number.isSafeInteger(score) && score >= 0) putSave(BEST_SCORE_KEY, String(score));
}
function readTutorialSeen() {
  try { return localStorage.getItem(TUTORIAL_SEEN_KEY) === 'true'; }
  catch { return false; }
}
function writeTutorialSeen() { putSave(TUTORIAL_SEEN_KEY, 'true'); }
function readCampaign() {
  try { return sanitizeCampaign(localStorage.getItem(CAMPAIGN_STORAGE_KEY)); }
  catch { return sanitizeCampaign(null); }
}
function writeCampaign(progress: CampaignProgress) { putSave(CAMPAIGN_STORAGE_KEY, JSON.stringify(sanitizeCampaign(progress))); }
function readEconomy() {
  try { return sanitizeEconomy(localStorage.getItem(ECONOMY_STORAGE_KEY)); }
  catch { return sanitizeEconomy(null); }
}
/** Throws when the wallet could not be stored: a store order is finished only after its grant is on disk (GameApp.deliver). */
function writeEconomy(economy: EconomyState) { if (!putSave(ECONOMY_STORAGE_KEY, JSON.stringify(sanitizeEconomy(economy)))) throw new Error('storage'); }

declare const __APP_VERSION__: string;
declare const __ADMOB_UNITS__: AdUnits | undefined;
declare const __STORE_BUILD__: boolean | undefined;
declare const __PRIVACY_POLICY_URL__: string | undefined;
declare const __PRIVACY_POLICY_URL_ZH__: string | undefined;
/** The QA app (Google's test units): the age can be asked again and the UMP test region set. A release build has no such code. */
declare const __AD_TESTING__: boolean | undefined;
const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
const SOUND_KEY = 'wood-blocks.sound.v1';
function readMeta() { try { return localStorage.getItem(META_KEY); } catch { return null; } }
/** Throws when it cannot be stored (the game's storeMeta needs to know, docs/YARD.md §8.3); saveMeta ignores it. */
function writeMeta(meta: unknown) { if (!putSave(META_KEY, JSON.stringify(meta))) throw new Error('storage'); }
const TUNER_KEY = 'wood-blocks.tuner.v1';
function readTuner() { try { return localStorage.getItem(TUNER_KEY); } catch { return null; } }
function writeTuner(state: unknown) { try { localStorage.setItem(TUNER_KEY, JSON.stringify(state)); } catch { /* private mode */ } }
function readSound() { try { return localStorage.getItem(SOUND_KEY) !== 'false'; } catch { return true; } }
function writeSound(on: boolean) { try { localStorage.setItem(SOUND_KEY, String(on)); } catch { /* private mode */ } }
const VIBRATION_KEY = 'wood-blocks.vibration.v1';
function readVibration() { try { return localStorage.getItem(VIBRATION_KEY) !== 'false'; } catch { return true; } }
function writeVibration(on: boolean) { try { localStorage.setItem(VIBRATION_KEY, String(on)); } catch { /* private mode */ } }
/** The campaign level under way (src/services/run.ts), so a cold start continues the same board. */
function readRun() { try { return localStorage.getItem(RUN_KEY); } catch { return null; } }
function writeRun(run: unknown) { putSave(RUN_KEY, run ? JSON.stringify(run) : null); }
/**
 * Free preview of the paid items (GameOptions.paidPreview, docs/SYSTEMS.md §5). Entering keeps a copy of every progress
 * save under PREVIEW_KEY; the game then plays and writes a temporary copy. Leaving reloads the page, and every launch
 * that finds the copy puts it back first, so closing the app during a preview also ends it. Settings (sound, language)
 * are not part of it.
 */
const PREVIEW_KEY = 'wood-blocks.paid-preview.v1';
const PREVIEW_SAVES = PROGRESS_SAVE_KEYS;
const previewEnded = (() => {
  try {
    const raw = localStorage.getItem(PREVIEW_KEY);
    if (raw === null) return false;
    localStorage.removeItem(PREVIEW_KEY);
    const saves = (JSON.parse(raw) as { saves?: Record<string, unknown> })?.saves ?? {};
    for (const key of PREVIEW_SAVES) { const value = saves[key]; if (typeof value === 'string') localStorage.setItem(key, value); else localStorage.removeItem(key); }
    return true;
  } catch { return false; }
})();
let previewOn = false;
const paidPreview = {
  active: () => previewOn,
  enter() {
    if (previewOn) return;
    localStorage.setItem(PREVIEW_KEY, JSON.stringify({ at: Date.now(), saves: Object.fromEntries(PREVIEW_SAVES.map(key => [key, localStorage.getItem(key)])) }));
    previewOn = true;
  },
  exit() { location.reload(); },
  ended: previewEnded,
};
/** In the preview a purchase is granted at once and never reaches Play; Play's own orders wait for the real save. */
function withPaidPreview(real: BillingGateway): BillingGateway {
  let next = 0;
  // Play's prices when it answers within 3 s (a test install gets none), else the default dollar prices.
  const fallback = () => Object.fromEntries(PRODUCTS.map(p => [p.id, { price: `US$${p.usd.toFixed(2)}`, amount: p.usd }]));
  const quick = () => Promise.race([real.prices().catch(() => ({})), new Promise<Record<string, never>>(resolve => setTimeout(() => resolve({}), 3000))]);
  return {
    prices: () => previewOn ? quick().then(prices => ({ ...fallback(), ...prices })) : real.prices(),
    buy: id => previewOn ? Promise.resolve({ status: 'purchased' as const, purchase: { productId: id, token: `preview-${Date.now()}-${next++}`, state: 'purchased' as const, acknowledged: false } }) : real.buy(id),
    // The preview lists nothing, so it never counts as Play having taken No Ads back (purchases.ts checkNoAds).
    get authoritative() { return !previewOn && real.authoritative === true; },
    owned: () => previewOn ? Promise.resolve([]) : real.owned(),
    finish: purchase => previewOn ? Promise.resolve() : real.finish(purchase),
    foreground: active => { if (!previewOn) real.foreground?.(active); },
  };
}
function browserAudio(): AudioContext | null {
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  try { return Ctor ? new Ctor() : null; } catch { return null; }
}
/** `?lang=en` (tests) beats the saved choice, which beats the browser language (docs/I18N.md). */
function readLocale(): Locale {
  const asked = new URLSearchParams(SEARCH).get('lang');
  if (isLocale(asked)) return asked;
  try { const saved = localStorage.getItem(LOCALE_STORAGE_KEY); if (isLocale(saved)) return saved; } catch { /* private mode */ }
  return detectLocale(navigator.language);
}
function writeLocale(locale: Locale) { try { localStorage.setItem(LOCALE_STORAGE_KEY, locale); } catch { /* private mode */ } describePage(locale); loadBundledFont(locale); }
/**
 * The bundled bold face for Chinese, Japanese or Korean (scripts/fonts-build.mjs; Redmi 2026-11-27: the system font has
 * no bold, so words came out regular). It comes as a script (assets/fonts/<name>.js hands over the bytes), which a page
 * opened from a file can load too; once added, the game draws again with it.
 */
const fontWaits = new Set<Locale>();
function loadBundledFont(locale: Locale) {
  const name = BUNDLED_FONTS[locale];
  if (!name || hasBundledFont(locale) || fontWaits.has(locale) || typeof FontFace !== 'function' || !document.fonts) return;
  fontWaits.add(locale);
  const script = Object.assign(document.createElement('script'), { src: `./assets/fonts/${name}.js`, async: true });
  script.onerror = () => { fontWaits.delete(locale); script.remove(); };
  document.head.appendChild(script);
}
(window as any).__blockFont = (locale: Locale, base64: string) => {
  if (!isLocale(locale) || hasBundledFont(locale)) return;
  try {
    const bytes = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0));
    const face = new FontFace(bundledFamily(locale), bytes, { weight: '600 900' });
    face.load().then(() => {
      document.fonts.add(face); markBundledFont(locale);
      (window as any).__blockFontLoaded?.(locale);
    }, () => fontWaits.delete(locale));
  } catch { fontWaits.delete(locale); }
};
/** Title and screen reader text in the game's language; web/index.html holds a short Simplified Chinese fallback. */
function describePage(locale: Locale) {
  document.documentElement.lang = locale;
  document.title = `${t('方块消除')} ${APP_VERSION}`;
  for (const el of document.querySelectorAll('main, #game')) el.setAttribute('aria-label', t('方块消除'));
  const set = (selector: string, text: string) => { const el = document.querySelector(selector); if (el) el.textContent = text; };
  set('h1', t('方块消除'));
  set('#instructions', t('把下方的方块拖到 8×8 棋盘上，填满整行或整列即可消除。无尽挑战玩到无处可放为止；闯关模式共 {0} 关，过关解锁下一关。', LEVELS.length));
  set('#keys', t('键盘：数字键选方块，方向键移动，Enter 放下，T 旋转，X 换块，L 关卡地图，Esc 取消。'));
}
const LOCALE = readLocale();
setLocale(LOCALE);
describePage(LOCALE);
loadBundledFont(LOCALE);
/** The desktop test build is opened from file://; treat it like a local preview (test conveniences on). */
const LOCAL_HOST = location.protocol === 'file:' ? 'localhost' : location.hostname;
/**
 * Phone imitation (default; `?device=plain` turns it off): a 44px status bar and the home-indicator inset of an
 * Android phone, the store app's layout (the game does not ship as a WeChat mini program, so no capsule corner).
 */
const PHONE_MODE = !STORE_BUILD && new URLSearchParams(SEARCH).get('device') !== 'plain';
/** The store app uses the device's real safe areas (CSS env insets, read once at start). */
function deviceInsets() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
  document.body.appendChild(probe);
  const style = getComputedStyle(probe), top = parseFloat(style.paddingTop) || 0, bottom = parseFloat(style.paddingBottom) || 0;
  probe.remove();
  return { safeTop: Math.max(12, top), safeBottom: Math.max(12, bottom), headerCenterY: undefined };
}
const PHONE = PHONE_MODE ? { safeTop: 44, safeBottom: 20, headerCenterY: undefined } : STORE_BUILD ? deviceInsets() : { safeTop: 12, safeBottom: 12, headerCenterY: undefined };
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const holder = canvas.parentElement!;
const previewParams = new URLSearchParams(SEARCH);
// Store app: rewarded video through AdMob; elsewhere no ads. The units are compiled in by scripts/build.mjs: Google's
// test units, or the company's in `npm run build:release` (src/config/store-release.ts).
const AD_UNITS = typeof __ADMOB_UNITS__ !== 'undefined' ? __ADMOB_UNITS__ : null;
const admob = STORE_BUILD && AD_UNITS ? nativeAdMob() : null;
// Test builds (Google's test units) log consent and ad steps and may pick a UMP debug region; a release has neither.
const adLog = admob && AD_UNITS?.testing ? createAdLog() : null;
// Store app: the privacy policy page from store-release.json; Capacitor hands an address outside the app to the
// phone's browser, so the game itself never leaves.
const POLICY_URL = typeof __PRIVACY_POLICY_URL__ === 'string' ? __PRIVACY_POLICY_URL__ : '';
const POLICY_URL_ZH = typeof __PRIVACY_POLICY_URL_ZH__ === 'string' ? __PRIVACY_POLICY_URL_ZH__ : '';
const openUrl = (url: string) => { if ((window as any).Capacitor?.isNativePlatform?.()) location.href = url; else window.open(url, '_blank', 'noopener'); };
const CONSENT_DEBUG_KEY = 'wood-blocks.consent-debug.v1';
function readConsentDebug(): ConsentDebug {
  try {
    const saved = JSON.parse(localStorage.getItem(CONSENT_DEBUG_KEY) ?? '{}') as Partial<ConsentDebug>;
    return { region: (['eea', 'other', 'us_state'] as const).find(r => r === saved.region) ?? '', fail: saved.fail === 'update' || saved.fail === 'form' ? saved.fail : '' };
  } catch { return { region: '', fail: '' }; }
}
/**
 * Who may see ads, by age only (studio rule 2026-11-29; docs/ADS_AGE.md, src/services/ad-eligibility.ts): the store app
 * asks the age band once, before the tutorial, with no skip. Under 18 = CHILD treatment + content rating G in every
 * region, no analytics, no crash reports; 18 and over = consent decides, rating T. No country, SIM or network is read.
 * Until the answer, the SDK is not started and nothing loads. Preview builds turn the question on with ?agegate=1.
 */
const consentPlugin = admob ? nativeConsent() : null;
const agePreview = typeof __STORE_BUILD__ === 'undefined' && previewParams.get('agegate') === '1';
const ageListeners: (() => void)[] = [];
const adGate = admob || agePreview ? createAdGate({
  read: () => { try { return localStorage.getItem(AGE_KEY); } catch { return null; } },
  write: value => localStorage.setItem(AGE_KEY, value),
  onChange: () => { for (const listener of ageListeners) try { listener(); } catch { /* next */ } },
}) : null;
// Store app: Firebase Analytics (studio rule 08 §2, src/services/analytics.ts analyticsPlan): only players who answered 18
// or over and left「数据统计」on in settings; in the EEA, UK and Switzerland only with UMP consent, read from the
// state the ad session keeps. Firebase starts with the app (its init provider), before UMP. Analytics smoke: stand-in
// plugin and consent state in preview builds.
const ANALYTICS_KEY = 'wood-blocks.analytics.v1';
function readAnalyticsSetting(): boolean {
  try { return (JSON.parse(localStorage.getItem(ANALYTICS_KEY) ?? '{}') as { on?: unknown }).on !== false; } catch { return true; }
}
let analyticsSetting = readAnalyticsSetting();
const previewAnalytics = typeof __STORE_BUILD__ === 'undefined' && previewParams.has('debug');
let consentState: () => ConsentState | null = () => previewAnalytics ? (window as any).__consentState ?? { ok: true, status: 'NOT_REQUIRED', canRequestAds: true, privacyOptions: false, gdprApplies: 0 } : null;
const analyticsPlugin = STORE_BUILD ? nativeAnalyticsPlugin() : previewAnalytics ? (window as any).__analyticsPlugin ?? null : null;
const analytics = analyticsPlugin ? createAnalytics(analyticsPlugin, () => analyticsPlan(adGate?.eligibility().analytics ?? false, analyticsSetting, consentRegion(consentState()))) : undefined;
// Crash reports (src/services/crash.ts): on exactly when Analytics is; an answer under 18 or the setting switched off
// also deletes reports still waiting on the phone. Preview builds take a stand-in plugin (analytics smoke).
const crashPlugin = STORE_BUILD ? nativeCrashPlugin() : previewAnalytics ? (window as any).__crashPlugin ?? null : null;
const crash = crashPlugin ? createCrashReports(crashPlugin, () => crashPlan(adGate?.eligibility().band ?? null, analyticsPlan(adGate?.eligibility().analytics ?? false, analyticsSetting, consentRegion(consentState())).mode, analyticsSetting)) : undefined;
const syncMeasurement = () => { analytics?.sync(); crash?.sync(); };
if (analytics || crash) ageListeners.push(syncMeasurement);
if ((analytics || crash) && previewAnalytics) (window as any).__analyticsSync = syncMeasurement;
if (crash) {
  window.addEventListener('error', e => crash.recordError(e.error ?? e.message));
  window.addEventListener('unhandledrejection', e => crash.recordError(e.reason));
}
// Store app: the age answer first, then consent (UMP, every launch), then the SDK only if canRequestAds. Rewarded
// videos only (user 2026-11-29: no interstitials; 0.5.0–1.1.0 kept one preloaded).
const adSession = admob && AD_UNITS ? createAdMobSession(admob, consentPlugin, AD_UNITS.testing, { log: adLog?.add, debug: readConsentDebug, onConsent: syncMeasurement, ...(adGate ? { gate: adGate.eligibility } : {}) }) : null;
if (adSession) consentState = adSession.state;
const adDiagnostics: AdDiagnostics | undefined = adLog && adSession ? {
  lines: adLog.lines, state: adSession.state, allowed: adSession.allowed, blocked: adSession.blocked, debug: readConsentDebug,
  setDebug(debug) { try { localStorage.setItem(CONSENT_DEBUG_KEY, JSON.stringify(debug)); } catch { /* private mode */ } },
  recheck: reset => adSession.restart(reset),
  privacyOptions: adSession.showPrivacyOptions,
  ...(typeof __AD_TESTING__ !== 'undefined' && __AD_TESTING__ && adGate ? { age: {
    summary: () => { const e = adGate.eligibility(); return `${adGate.state()} · ${e.band ?? '—'} · ${e.ads ? `放行 ${e.treatment}` : '不请求'} · 统计${(() => { const p = analyticsPlan(e.analytics, analyticsSetting, consentRegion(consentState())); return `${p.mode === 'off' ? '关' : p.mode === 'on' ? '开' : '开(按同意)'} 地区${p.region}${analyticsSetting ? '' : ' 设置已关'}`; })()}（${e.reason}）`; },
    resetAge() { try { localStorage.removeItem(AGE_KEY); } catch { /* private mode */ } location.reload(); },
    resetLabel: '清除年龄，重新询问',
  } } : {}),
  ...(typeof __AD_TESTING__ !== 'undefined' && __AD_TESTING__ && crash ? { crash: {
    summary: () => `崩溃上报：${crash.enabled() ? '开' : '关'}（和统计同开同关）`,
    test: () => crash.testCrash(),
    testLabel: '测试崩溃',
  } } : {}),
} : undefined;
// Store app: Google Play Billing. Local preview: instant fake purchases, or (store smoke) the real gateway over a Play
// stand-in placed before boot, as for an order redeemed in the Play Store while the game was closed. Plain web: coins-only shop.
const playBilling = STORE_BUILD ? nativePurchases() : typeof __STORE_BUILD__ === 'undefined' && previewParams.has('debug') ? (window as any).__playPlugin ?? null : null;
const storeBilling = playBilling ? createPlayBilling(playBilling) : !STORE_BUILD && isBrowserTestConvenience(LOCAL_HOST, SEARCH) ? createPreviewBilling() : undefined;
const billing = storeBilling && withPaidPreview(storeBilling);
/**
 * Screen reader line (an aria-live output). The same words twice in a row are cleared first and set again a moment
 * later, or the reader stays silent (back from the pause menu or the background repeats where play stands).
 */
let spoken = '';
function announceStatus(text: string) {
  const status = document.querySelector('#status');
  if (!status) return;
  spoken = text;
  if (status.textContent !== text) { status.textContent = text; return; }
  status.textContent = '';
  setTimeout(() => { if (spoken === text) status.textContent = text; }, 80);
}
/**
 * Cloud save (src/services/cloud-save.ts; android CloudSavePlugin, Google Play Games saved games): the progress saves
 * upload a little after each change and when the app goes to the background, and come back after a reinstall. A
 * restore puts the saves back and reloads the page (marked for the next launch's message). The free preview's
 * temporary copy is never uploaded. Preview builds take a stand-in plugin from the cloud smoke.
 */
const CLOUD_RESTORED_KEY = 'wood-blocks.cloud-restored';
const cloudRestored = (() => { try { const marked = sessionStorage.getItem(CLOUD_RESTORED_KEY) === '1'; sessionStorage.removeItem(CLOUD_RESTORED_KEY); return marked; } catch { return false; } })();
const cloudPlugin = STORE_BUILD ? (globalThis as any).Capacitor?.Plugins?.CloudSave ?? null : typeof __STORE_BUILD__ === 'undefined' && previewParams.has('debug') ? (window as any).__cloudPlugin ?? null : null;
/** This install's name in its cloud copies (CloudCopy.dev): its own earlier copy is told apart from another phone's. */
const CLOUD_DEVICE_KEY = 'wood-blocks.cloud-device.v1';
const cloudDevice = cloudPlugin && (() => {
  try {
    const known = localStorage.getItem(CLOUD_DEVICE_KEY);
    if (known) return known;
    const made = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(CLOUD_DEVICE_KEY, made);
    return made;
  } catch { return undefined; }
})();
/** The cloud's text the last restore came from, until the restarted page's first sync has read the cloud (review #9). */
const CLOUD_RESTORED_FROM_KEY = 'wood-blocks.cloud-restored-from';
const cloudRestoredFrom = (() => { try { return localStorage.getItem(CLOUD_RESTORED_FROM_KEY); } catch { return null; } })();
if (cloudPlugin) cloudSync = createCloudSync(cloudPlugin, {
  read: () => Object.fromEntries(PROGRESS_SAVE_KEYS.map(key => { try { return [key, localStorage.getItem(key)]; } catch { return [key, null]; } })),
  replace(saves, from) {
    restoring = true;
    try {
      for (const key of PROGRESS_SAVE_KEYS) { const value = saves[key]; if (typeof value === 'string') localStorage.setItem(key, value); else localStorage.removeItem(key); }
      try { localStorage.setItem(CLOUD_RESTORED_FROM_KEY, from); } catch { /* Only saves asking again. */ }
      sessionStorage.setItem(CLOUD_RESTORED_KEY, '1');
    } catch { return; }
    location.reload();
  },
}, {
  held: () => paidPreview.active(),
  describe: saves => `${t('第 {0} 关', sanitizeCampaign(saves[CAMPAIGN_STORAGE_KEY] ?? null).completed.length + 1)} · ${t('{0} 金币', sanitizeEconomy(saves[ECONOMY_STORAGE_KEY] ?? null).coins)}`,
  onChange: () => app.cloudChanged(),
  ...(cloudDevice ? { device: cloudDevice } : {}),
  ...(cloudRestoredFrom ? { restoredFrom: cloudRestoredFrom, restoredSettled: () => { try { localStorage.removeItem(CLOUD_RESTORED_FROM_KEY); } catch { /* private mode */ } } } : {}),
  ...(!STORE_BUILD && Number(previewParams.get('cloudDelay')) > 0 ? { delayMs: Number(previewParams.get('cloudDelay')) } : {}),
});
const cloudSave = cloudSync && { state: cloudSync.state, signIn: cloudSync.signIn, syncNow: cloudSync.flush, acceptOffer: cloudSync.acceptOffer, declineOffer: cloudSync.declineOffer, restored: cloudRestored };
/**
 * Vibration (user 2026-11-28: none felt on the phone). In the app the GameHaptics plugin (android HapticsPlugin) drives
 * the vibrator with a length and a strength per kind; elsewhere navigator.vibrate, with lengths long enough to feel.
 */
const hapticsPlugin = STORE_BUILD ? (globalThis as any).Capacitor?.Plugins?.GameHaptics ?? null : null;
const VIBRATE_MS: Record<FeedbackKind, number | number[]> = { tick: 20, place: 40, clear: 60, big: 90, win: [70, 80, 120] };
function vibrate(kind: FeedbackKind) {
  try {
    if (hapticsPlugin) { void Promise.resolve(hapticsPlugin.play({ kind })).catch(() => {}); return; }
    navigator.vibrate?.(VIBRATE_MS[kind]);
  } catch { /* Vibration is optional. */ }
}
const app = new GameApp({ canvas, imageFactory: typeof Image === 'function' ? () => new Image() : undefined, assetBasePath: './assets/ui/', width: holder.clientWidth, height: holder.clientHeight, pixelRatio: window.devicePixelRatio || 1, ...PHONE, initialBest: readBest(), onBest: writeBest, tutorialSeen: readTutorialSeen(), onTutorialSeen: writeTutorialSeen, initialCampaign: readCampaign(), onCampaignChange: writeCampaign, initialEconomy: readEconomy(), onEconomyChange: writeEconomy, leaderboard: createUnavailableLeaderboard(), testUnlockAll: isBrowserTestUnlock(LOCAL_HOST, SEARCH), testConvenience: isBrowserTestConvenience(LOCAL_HOST, SEARCH), rewarded: admob && adSession && AD_UNITS ? createAdMobRewarded(admob, AD_UNITS.rewarded, AD_UNITS.testing, adSession, adLog?.add) : createUnavailableRewarded(), billing, ...(billing ? { paidPreview } : {}), ...(cloudSave ? { cloudSave } : {}), adDiagnostics, ...(analytics ? { analytics, analyticsSetting: {
  visible: () => adGate?.eligibility().band === 'adult',
  on: () => analyticsSetting,
  set(on: boolean) { analyticsSetting = on; try { localStorage.setItem(ANALYTICS_KEY, JSON.stringify({ on })); } catch { /* private mode */ } syncMeasurement(); },
} } : {}), ...(adSession ? { privacy: { required: adSession.privacyRequired, show: adSession.showPrivacyOptions } } : {}), ...(STORE_BUILD && POLICY_URL ? { privacyPolicyUrl: POLICY_URL, privacyPolicyUrlZh: POLICY_URL_ZH, openUrl } : {}), ...(STORE_BUILD ? { adsAvailable: () => admob !== null && !adSession?.blocked() && (adGate?.eligibility().ads ?? true) } : {}), ...(agePreview && adGate ? { adsAvailable: () => adGate.eligibility().ads } : {}), ...(adGate ? { ageGate: adGate } : {}), ...(previewParams.get('ads') === 'off' ? { adsAvailable: () => false } : {}), audioFactory: browserAudio, audioLoad: name => fetch(`./assets/audio/${name}.wav`).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }), initialSound: readSound(), onSoundChange: writeSound, initialVibration: readVibration(), onVibrationChange: writeVibration, initialRun: readRun(), onRunChange: writeRun, version: APP_VERSION, locale: LOCALE, onLocaleChange: writeLocale, initialMeta: readMeta(), onMetaChange: writeMeta, initialTuner: readTuner(), onTunerChange: writeTuner, startScreen: previewParams.get('home') === '0' ? 'game' : 'home', staminaFree: previewParams.get('stamina') === 'free', onFeedback: vibrate, createLayer: STORE_BUILD || previewParams.get('layers') !== 'off' ? (width, height) => Object.assign(document.createElement('canvas'), { width, height }) : undefined, frameMeter: !!AD_UNITS?.testing || (!STORE_BUILD && previewParams.get('frames') === '1'), onFrames: line => console.info(`[frames] ${line}`), requestFrame: cb => requestAnimationFrame(cb), cancelFrame: id => cancelAnimationFrame(id), onStatus: announceStatus });
(window as any).__blockFontLoaded = () => app.fontsChanged();
void cloudSync?.start();
// A changed age answer: the session redoes its setting and drops what loaded before; entries follow.
// Allowed now: consent (UMP) and the SDK follow at once, as at launch, so the form comes right after the answer.
ageListeners.push(() => { adSession?.refresh(); app.ageChanged(); if (adSession && adGate?.eligibility().ads) void adSession.start().catch(() => undefined).finally(() => app.adsChanged()); });
// Consent at every launch without holding up play (the tutorial works offline); before an age answer nothing starts.
syncMeasurement();
if (adSession) void adSession.start().catch(() => undefined).finally(() => app.adsChanged());
const point = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
let activePointer: number | null = null;
canvas.addEventListener('pointerdown', e => { if (e.button !== 0 || activePointer !== null) return; e.preventDefault(); activePointer = e.pointerId; canvas.focus(); canvas.setPointerCapture(e.pointerId); const p = point(e); app.pointerDown(p.x, p.y, e.pointerType === 'touch'); });
canvas.addEventListener('pointermove', e => { if (activePointer !== null && e.pointerId !== activePointer) return; const p = point(e); app.pointerMove(p.x, p.y); });
canvas.addEventListener('pointerup', e => { if (e.pointerId !== activePointer) return; activePointer = null; const p = point(e); app.pointerUp(p.x, p.y); if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); });
const cancelPointer = (e: PointerEvent) => { if (e.pointerId !== activePointer) return; activePointer = null; app.pointerCancel(); };
canvas.addEventListener('pointercancel', cancelPointer);
canvas.addEventListener('lostpointercapture', cancelPointer);
canvas.addEventListener('keydown', e => { if (app.keyDown(e.key)) e.preventDefault(); });
const observer = new ResizeObserver(() => app.resize(holder.clientWidth, holder.clientHeight, window.devicePixelRatio || 1, PHONE.safeTop, PHONE.safeBottom, PHONE.headerCenterY));
observer.observe(holder);
// Android back key (store app, @capacitor/app): close the top page; leave the app only from the home screen.
const nativeApp = STORE_BUILD ? (globalThis as any).Capacitor?.Plugins?.App : null;
try { nativeApp?.addListener('backButton', () => { if (!app.back()) void nativeApp.exitApp(); }); } catch { /* Optional plugin. */ }
// Play's purchase screen covers the activity without hiding the page: its pause and resume tell the store when the
// game is in front again (owned purchases are checked then).
try { nativeApp?.addListener('pause', () => { app.foreground(false); void cloudSync?.flush(); }); nativeApp?.addListener('resume', () => app.foreground(true)); } catch { /* Optional plugin. */ }
// Hidden: pause and save; back in front: play resumes where it stood.
document.addEventListener('visibilitychange', () => { if (document.hidden) { activePointer = null; app.pause(); void cloudSync?.flush(); } else app.resume(); });
window.addEventListener('pagehide', e => { activePointer = null; if (e.persisted) app.pause(); else { observer.disconnect(); app.destroy(); } });
window.addEventListener('pageshow', e => { if (e.persisted) app.resume(); });
// Preview diagnostics are opt-in and excluded from the WeChat entry points.
if (previewParams.has('debug')) (window as any).__game = app;
// Store and rewarded smokes: the real Play and AdMob gateways over stand-in plugins. Preview builds only: the store build's constant drops them.
if (typeof __STORE_BUILD__ === 'undefined' && previewParams.has('debug')) Object.assign(window as any, { __createPlayBilling: createPlayBilling, __createAdMob: { createAdMobRewarded, createAdMobSession }, __adGate: adGate && { gate: adGate, listen: (fn: () => void) => ageListeners.push(fn) } });
if (previewParams.get('play') === 'levels') app.keyDown('l');
