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
export function writeWechatSound(on: boolean) {
  try { wx.setStorageSync?.(SOUND_KEY, on); } catch { /* Storage restrictions must not interrupt play. */ }
}
