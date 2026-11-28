import { RemoteAds } from '../services/remote-ads';
import { REWARD_PLACEMENTS, type RewardPlacement } from '../services/rewarded';
import { CLOUD_ENV_ID, REMOTE_ADS_SOURCE } from '../config/cloud';
import { detectLocale, isLocale, LOCALE_STORAGE_KEY, t, type Locale } from '../i18n';

declare const wx: any;
declare const __APP_VERSION__: string;

/** Feedback, audio and sound preference shared by the WeChat mini game and mini program entries. */
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
const SOUND_KEY = 'wood-blocks.sound.v1';

export function wechatFeedback(kind: 'tick' | 'place' | 'clear' | 'big' | 'win') {
  try {
    if (wx.vibrateShort) wx.vibrateShort({ type: kind === 'place' || kind === 'tick' ? 'light' : kind === 'clear' ? 'medium' : 'heavy', fail() {} });
  } catch { /* Haptics are optional. */ }
}
export function wechatAudio(): AudioContext | null {
  try { return wx.createWebAudioContext ? wx.createWebAudioContext() : null; } catch { return null; }
}
export function readWechatSound() {
  try { return wx.getStorageSync?.(SOUND_KEY) !== false; } catch { return true; }
}
const META_KEY = 'wood-blocks.meta.v1';
export function readWechatMeta(): unknown {
  try { return wx.getStorageSync?.(META_KEY); } catch { return null; }
}
export function writeWechatMeta(meta: unknown) {
  try { wx.setStorageSync?.(META_KEY, meta); } catch { /* Storage restrictions must not interrupt play. */ }
}
const TUNER_KEY = 'wood-blocks.tuner.v1';
export function readWechatTuner(): unknown {
  try { return wx.getStorageSync?.(TUNER_KEY); } catch { return null; }
}
export function writeWechatTuner(state: unknown) {
  try { wx.setStorageSync?.(TUNER_KEY, state); } catch { /* Storage restrictions must not interrupt play. */ }
}
export function wechatShare() {
  try { wx.shareAppMessage?.({ title: t('来玩方块消除,看看谁的分数更高!') }); } catch { /* Sharing is optional. */ }
}
/** The saved language, else WeChat's own ('zh_CN', 'zh_TW', 'en' …; docs/I18N.md). */
export function readWechatLocale(): Locale {
  try { const saved = wx.getStorageSync?.(LOCALE_STORAGE_KEY); if (isLocale(saved)) return saved; } catch { /* Fall through to the system language. */ }
  try { return detectLocale((wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync())?.language ?? 'zh_CN'); } catch { return 'zh-Hans'; }
}
export function writeWechatLocale(locale: Locale) {
  try { wx.setStorageSync?.(LOCALE_STORAGE_KEY, locale); } catch { /* Storage restrictions must not interrupt play. */ }
}
export function writeWechatSound(on: boolean) {
  try { wx.setStorageSync?.(SOUND_KEY, on); } catch { /* Storage restrictions must not interrupt play. */ }
}
const VIBRATION_KEY = 'wood-blocks.vibration.v1';
export function readWechatVibration() {
  try { return wx.getStorageSync?.(VIBRATION_KEY) !== false; } catch { return true; }
}
export function writeWechatVibration(on: boolean) {
  try { wx.setStorageSync?.(VIBRATION_KEY, on); } catch { /* Storage restrictions must not interrupt play. */ }
}
/** The campaign level under way (src/services/run.ts), so a cold start continues the same board. */
const RUN_KEY = 'wood-blocks.run.v1';
export function readWechatRun(): unknown {
  try { return wx.getStorageSync?.(RUN_KEY) || null; } catch { return null; }
}
export function writeWechatRun(run: unknown) {
  try { if (run) wx.setStorageSync?.(RUN_KEY, run); else wx.removeStorageSync?.(RUN_KEY); } catch { /* Storage restrictions must not interrupt play. */ }
}

/**
 * The cloud ad switch for one entry (docs/RELEASE.md): every rewarded placement uses the document's one unit ID
 * while it is enabled; otherwise ad entries hide. Logs state changes as [BlockAdsConfig] (never IDs or documents).
 */
export function createWechatAds(isVisible: () => boolean, onChange: () => void) {
  const remote = new RemoteAds(wx, { envId: CLOUD_ENV_ID, ...REMOTE_ADS_SOURCE }, {
    isVisible,
    onChange: config => {
      try { console.info(`[BlockAdsConfig] state=${remote.status().state} revision=${config.revision} enabled=${config.enabled} hasRewarded=${!!config.rewardedUnitId}`); } catch { /* Logging is optional. */ }
      onChange();
    },
  });
  const unit = () => { const config = remote.current(); return config.enabled ? config.rewardedUnitId : ''; };
  return {
    remote,
    available: () => !!unit(),
    units: () => Object.fromEntries(REWARD_PLACEMENTS.map(placement => [placement, unit()])) as Record<RewardPlacement, string>,
  };
}
