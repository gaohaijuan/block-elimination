import { App } from '../ui/app.ts';
import type { Canvas2D, Metrics, Platform } from './types.ts';

declare const wx: any;
declare function requestAnimationFrame(cb: (t: number) => void): number;

/** Ad unit ids are filled in after the AppID is registered (docs/DEVELOPMENT.md §5). */
const AD_UNITS = { revive: '' };

function metrics(): Metrics {
  const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
  const safeTop = Math.max(info.safeArea?.top || 0, info.statusBarHeight || 0);
  let capsule: Metrics['capsule'] = null;
  try {
    const m = wx.getMenuButtonBoundingClientRect();
    if (m && m.width > 0 && m.height > 0) capsule = { x: m.left, y: m.top, w: m.width, h: m.height };
  } catch { /* Some simulator versions lack it; fall back below. */ }
  // Never trust a missing capsule: reserve the standard spot (iPhone-like) instead.
  if (!capsule) capsule = { x: info.windowWidth - 7 - 87, y: safeTop + 4, w: 87, h: 32 };
  return {
    width: info.windowWidth,
    height: info.windowHeight,
    dpr: info.pixelRatio || 2,
    safeTop,
    safeBottom: info.safeArea ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0,
    capsule,
  };
}

function isTrial() {
  try { return wx.getAccountInfoSync().miniProgram.envVersion !== 'release'; } catch { return false; }
}

let rewarded: any = null;
function showRewarded(slot: 'revive'): Promise<boolean> {
  const id = AD_UNITS[slot];
  if (!id || !wx.createRewardedVideoAd) return Promise.resolve(false);
  return new Promise(resolve => {
    rewarded = rewarded || wx.createRewardedVideoAd({ adUnitId: id });
    const onClose = (res: { isEnded?: boolean }) => { rewarded.offClose(onClose); resolve(!!res?.isEnded); };
    rewarded.onClose(onClose);
    rewarded.show().catch(() => rewarded.load().then(() => rewarded.show()).catch(() => { rewarded.offClose(onClose); resolve(false); }));
  });
}

const canvas = wx.createCanvas();
const platform: Platform = {
  kind: 'wechat',
  canvas: canvas as Canvas2D,
  metrics,
  createCanvas(w, h) { const c = wx.createCanvas(); c.width = w; c.height = h; return c; },
  storageGet(key) { try { const v = wx.getStorageSync(key); return v === '' ? null : v; } catch { return null; } },
  storageSet(key, value) { try { wx.setStorageSync(key, value); } catch { /* quota */ } },
  vibrate(kind) { try { wx.vibrateShort({ type: kind, fail() {} }); } catch { /* optional */ } },
  audioContext() { try { return wx.createWebAudioContext ? wx.createWebAudioContext() : null; } catch { return null; } },
  showRewarded,
  testMode: isTrial(),
  drawsFakeCapsule: false,
  raf: cb => { requestAnimationFrame(cb); },
};

const app = new App(platform);
let touchId: number | null = null;
wx.onTouchStart((e: any) => {
  if (touchId !== null) return;
  const t = e.changedTouches[0];
  touchId = t.identifier;
  app.pointerDown(t.clientX, t.clientY, true);
});
wx.onTouchMove((e: any) => {
  const t = [...e.touches].find((v: any) => v.identifier === touchId);
  if (t) app.pointerMove(t.clientX, t.clientY);
});
wx.onTouchEnd((e: any) => {
  const t = [...e.changedTouches].find((v: any) => v.identifier === touchId);
  if (!t) return;
  touchId = null;
  app.pointerUp(t.clientX, t.clientY);
});
wx.onTouchCancel(() => { touchId = null; app.pointerCancel(); });
wx.onHide(() => app.hide());
wx.onShow(() => app.show());
wx.onWindowResize?.(() => app.resize());
wx.showShareMenu?.({ menus: ['shareAppMessage', 'shareTimeline'] });
