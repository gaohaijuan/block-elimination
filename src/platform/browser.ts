import { App, VERSION } from '../ui/app.ts';
import { placements } from '../core/board.ts';
import { shapeOf } from '../core/game.ts';
import { SHAPE_BY_ID } from '../core/shapes.ts';
import type { Canvas2D, Metrics, Platform } from './types.ts';

/**
 * Desktop / browser preview. By default it imitates a phone: a 44px status bar, a home-indicator
 * inset and a stand-in WeChat capsule, so layout problems near the capsule show up before WeChat.
 * `?device=plain` turns the imitation off.
 */
const params = new URLSearchParams(location.search);
const phone = params.get('device') !== 'plain';
/** `?reset=1` wipes saved progress first (used by testers and automated runs). */
if (params.has('reset')) { try { localStorage.clear(); } catch { /* ignore */ } }
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const holder = canvas.parentElement!;

function metrics(): Metrics {
  const width = holder.clientWidth, height = holder.clientHeight;
  return {
    width, height, dpr: window.devicePixelRatio || 1,
    safeTop: phone ? 44 : 8,
    safeBottom: phone ? 20 : 8,
    capsule: phone ? { x: width - 7 - 87, y: 48, w: 87, h: 32 } : null,
  };
}

const platform: Platform = {
  kind: 'browser',
  canvas: canvas as unknown as Canvas2D,
  metrics,
  createCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c as unknown as Canvas2D; },
  storageGet(key) { try { const v = localStorage.getItem(key); return v === null ? null : JSON.parse(v); } catch { return null; } },
  storageSet(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
  vibrate(kind) { try { navigator.vibrate?.(kind === 'light' ? 10 : kind === 'medium' ? 20 : 35); } catch { /* optional */ } },
  audioContext() {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    try { return Ctor ? new Ctor() : null; } catch { return null; }
  },
  showRewarded: async () => true,
  testMode: true,
  drawsFakeCapsule: phone,
  raf: cb => { requestAnimationFrame(cb); },
};

const app = new App(platform);
const point = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
let active: number | null = null;
canvas.addEventListener('pointerdown', e => {
  if (active !== null || e.button > 0) return;
  e.preventDefault();
  active = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  const p = point(e);
  app.pointerDown(p.x, p.y, e.pointerType !== 'mouse');
});
canvas.addEventListener('pointermove', e => { if (e.pointerId === active) { const p = point(e); app.pointerMove(p.x, p.y); } });
canvas.addEventListener('pointerup', e => { if (e.pointerId !== active) return; active = null; const p = point(e); app.pointerUp(p.x, p.y); });
canvas.addEventListener('pointercancel', e => { if (e.pointerId === active) { active = null; app.pointerCancel(); } });
new ResizeObserver(() => app.resize()).observe(holder);
document.addEventListener('visibilitychange', () => { if (document.hidden) app.hide(); else app.show(); });
window.addEventListener('pagehide', () => app.hide());
/** Test hook for automated play (Playwright); browser build only. */
(window as unknown as { __game: App }).__game = app;
document.title = `方块消除 ${VERSION}`;
(window as unknown as { __core: unknown }).__core = { placements, shapeOf, SHAPE_BY_ID };
