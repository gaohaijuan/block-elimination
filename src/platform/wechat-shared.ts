declare const wx: any;
declare const __APP_VERSION__: string;

/** Feedback, audio and sound preference shared by the WeChat mini game and mini program entries. */
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
const SOUND_KEY = 'wood-blocks.sound.v1';

export function wechatFeedback(kind: 'place' | 'clear' | 'win' | 'tick') {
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
  try { wx.shareAppMessage?.({ title: '来玩方块消除,看看谁的分数更高!' }); } catch { /* Sharing is optional. */ }
}
export function writeWechatSound(on: boolean) {
  try { wx.setStorageSync?.(SOUND_KEY, on); } catch { /* Storage restrictions must not interrupt play. */ }
}
