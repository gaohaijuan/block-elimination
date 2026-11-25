import { APP_VERSION, createWechatAds, readWechatMeta, readWechatTuner, writeWechatTuner, readWechatSound, readWechatVibration, writeWechatVibration, readWechatRun, writeWechatRun, readWechatLocale, writeWechatLocale, wechatAudio, wechatFeedback, wechatShare, writeWechatMeta, writeWechatSound } from './wechat-shared';
import { GameApp, type AssetPacks } from '../ui/game';
import { createWechatRewarded } from '../services/rewarded';
import { CAMPAIGN_STORAGE_KEY, sanitizeCampaign, type CampaignProgress } from '../services/campaign';
import { ECONOMY_STORAGE_KEY, sanitizeEconomy, type EconomyState } from '../services/economy';
import { createWechatLeaderboard } from '../services/leaderboard';
import { LEADERBOARD_CONFIG } from '../config/leaderboard';
import { isWechatTestUnlock } from '../services/testing';

declare const wx: any;
declare const GameGlobal: any;
declare function requestAnimationFrame(callback: (time: number) => void): number;
declare function cancelAnimationFrame(id: number): void;

const BEST_SCORE_KEY = 'wood-blocks.best.v1';
const TUTORIAL_SEEN_KEY = 'wood-blocks.tutorial-seen.v1';
function readBest() {
  try {
    const raw = wx.getStorageSync?.(BEST_SCORE_KEY);
    const score = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
    return Number.isSafeInteger(score) && score >= 0 ? score : 0;
  } catch { return 0; }
}
function writeBest(score: number) {
  try {
    if (Number.isSafeInteger(score) && score >= 0) wx.setStorageSync?.(BEST_SCORE_KEY, score);
  } catch { /* Storage restrictions must not interrupt play. */ }
}
function readTutorialSeen() {
  try { return wx.getStorageSync?.(TUTORIAL_SEEN_KEY) === true; }
  catch { return false; }
}
function writeTutorialSeen() {
  try { wx.setStorageSync?.(TUTORIAL_SEEN_KEY, true); }
  catch { /* Storage restrictions must not interrupt play. */ }
}
function readCampaign() {
  try { return sanitizeCampaign(wx.getStorageSync?.(CAMPAIGN_STORAGE_KEY)); }
  catch { return sanitizeCampaign(null); }
}
function writeCampaign(progress: CampaignProgress) {
  try { wx.setStorageSync?.(CAMPAIGN_STORAGE_KEY, sanitizeCampaign(progress)); }
  catch { /* Storage restrictions must not interrupt play. */ }
}
function readEconomy() {
  try { return sanitizeEconomy(wx.getStorageSync?.(ECONOMY_STORAGE_KEY)); }
  catch { return sanitizeEconomy(null); }
}
function writeEconomy(economy: EconomyState) {
  try { wx.setStorageSync?.(ECONOMY_STORAGE_KEY, sanitizeEconomy(economy)); }
  catch { /* Storage restrictions must not interrupt play. */ }
}

function metrics() {
  const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
  const safeTop = Math.max(0, info.safeArea?.top || 0, info.statusBarHeight || 0);
  let headerCenterY: number | undefined;
  try {
    const menu = wx.getMenuButtonBoundingClientRect();
    const height = Number.isFinite(menu?.height) && menu.height > 0 ? menu.height : menu?.bottom - menu?.top;
    if (Number.isFinite(menu?.top) && menu.top >= safeTop && Number.isFinite(height) && height > 0 &&
      (!info.screenHeight || menu.top + height <= info.screenHeight)) headerCenterY = menu.top + height / 2;
  } catch { /* Menu geometry is unavailable on some simulator versions. */ }
  return {
    width: info.windowWidth,
    height: info.windowHeight,
    pixelRatio: info.pixelRatio || 1,
    safeTop,
    headerCenterY,
    safeBottom: info.safeArea ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0,
  };
}

/** Page art and word art live in the subpackages art/ and fx/ (game.json); the loading screen fetches them. */
function wechatPacks(): AssetPacks {
  return {
    load: (name, onProgress) => new Promise<boolean>(resolve => {
      // Base libraries without loadSubpackage ship every package up front.
      if (typeof wx.loadSubpackage !== 'function') { resolve(true); return; }
      const task = wx.loadSubpackage({ name, success: () => resolve(true), fail: () => resolve(false) });
      task?.onProgressUpdate?.((update: any) => onProgress((Number(update?.progress) || 0) / 100));
    }),
    base: name => `${name}/`,
  };
}

export function mountWechatGame() {
  const scriptAt = Date.now();
  const canvas = wx.createCanvas();
  let visible = true;
  // Read beside start-up (never awaited); the switch only shows or hides ad entries.
  const ads = createWechatAds(() => visible, () => game.adsChanged());
  const game = new GameApp({
    canvas,
    imageFactory: typeof wx.createImage === 'function' ? () => wx.createImage() : undefined,
    assetBasePath: 'assets/ui/',
    assetPacks: wechatPacks(),
    ...metrics(),
    initialBest: readBest(),
    onBest: writeBest,
    tutorialSeen: readTutorialSeen(),
    onTutorialSeen: writeTutorialSeen,
    initialCampaign: readCampaign(),
    onCampaignChange: writeCampaign,
    initialEconomy: readEconomy(),
    onEconomyChange: writeEconomy,
    leaderboard: createWechatLeaderboard(wx, LEADERBOARD_CONFIG, 'minigame'),
    testUnlockAll: isWechatTestUnlock(wx),
    testConvenience: isWechatTestUnlock(wx),
    rewarded: createWechatRewarded(wx, ads.units),
    adsAvailable: ads.available,
    requestFrame: (cb) => requestAnimationFrame(cb),
    cancelFrame: (id) => cancelAnimationFrame(id),
    onFeedback: wechatFeedback,
    // Start-up time for DevTools / device checks (docs/RELEASE.md): script start → loading screen gone.
    onBooted: ms => { try { console.info(`[BlockBoot] ready=${Date.now() - scriptAt}ms app=${ms}ms`); } catch { /* optional */ } },
    audioFactory: wechatAudio, initialSound: readWechatSound(), onSoundChange: writeWechatSound, initialVibration: readWechatVibration(), onVibrationChange: writeWechatVibration, initialRun: readWechatRun(), onRunChange: writeWechatRun, version: APP_VERSION, locale: readWechatLocale(), onLocaleChange: writeWechatLocale,
    initialMeta: readWechatMeta(), onMetaChange: writeWechatMeta, initialTuner: readWechatTuner(), onTunerChange: writeWechatTuner, onShare: wechatShare,
  });
  let touchId: number | null = null;
  const find = (touches: any[]) => touches?.find((touch: any) => touch.identifier === touchId);
  const start = (event: any) => {
    if (touchId !== null) return;
    const touch = event.changedTouches?.[0] || event.touches?.[0];
    if (!touch) return;
    touchId = touch.identifier;
    game.pointerDown(touch.clientX, touch.clientY, true);
  };
  const move = (event: any) => {
    const touch = find(event.touches);
    if (touch) game.pointerMove(touch.clientX, touch.clientY);
  };
  const end = (event: any) => {
    const touch = find(event.changedTouches);
    if (!touch) return;
    touchId = null;
    game.pointerUp(touch.clientX, touch.clientY);
  };
  const cancel = () => { touchId = null; game.pointerCancel(); };
  const hide = () => { visible = false; cancel(); game.pause(); };
  const show = () => { visible = true; game.resume(); ads.remote.refresh(); };
  ads.remote.start();
  // Test builds (develop / trial) expose the app to DevTools automation; release builds never do.
  if (isWechatTestUnlock(wx)) try { (typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis as any).__blockGame = game; } catch { /* optional */ }
  const resize = () => {
    cancel();
    const size = metrics();
    game.resize(size.width, size.height, size.pixelRatio, size.safeTop, size.safeBottom, size.headerCenterY);
  };
  wx.onTouchStart(start);
  wx.onTouchMove(move);
  wx.onTouchEnd(end);
  wx.onTouchCancel(cancel);
  wx.onHide(hide);
  wx.onShow(show);
  wx.onWindowResize(resize);
  return () => {
    ads.remote.dispose();
    wx.offTouchStart?.(start);
    wx.offTouchMove?.(move);
    wx.offTouchEnd?.(end);
    wx.offTouchCancel?.(cancel);
    wx.offHide?.(hide);
    wx.offShow?.(show);
    wx.offWindowResize?.(resize);
    game.destroy();
  };
}

mountWechatGame();
