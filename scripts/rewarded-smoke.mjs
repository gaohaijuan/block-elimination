/**
 * Rewarded videos through the real AdMob gateway and real taps (Redmi 601, 2026-11-26: the +1 slot video was watched
 * to the end, the reward event fired, and the dismissal found "No listeners" — nothing was unlocked). The stand-in
 * plugin is shaped like `window.Capacitor.Plugins.AdMob` on Android: addListener hands back `{ remove }` at once, and
 * an event reaches only listeners still registered (anything else is logged as unheard, like Plugin.notifyListeners).
 * Each entry that shares the video: the level's +1 slot (unlocks, survives a cold start, granted once), the daily task
 * ×3, the Daily Bonus ×2 and the shop's free coins; a video closed early or failing to show grants nothing.
 *   node scripts/rewarded-smoke.mjs
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';
import { LEVELS } from '../src/core/levels.ts';

await buildAll();
await mkdir('.local/qa', { recursive: true });
const server = serve(0); await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}/?debug=1&test=off&device=plain&home=0&stamina=free&unlock=all`;
const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(localChrome) ? localChrome : undefined);
const errors = [];
let browser;

/** Installs the Android-shaped AdMob stand-in and the real gateway; `window.__ad.mode` decides each video's ending. */
const installAds = page => page.evaluate(() => {
  const listeners = new Map(), log = [], unheard = [];
  const emit = (event, data) => { const set = listeners.get(event); if (!set?.size) { unheard.push(event); return; } for (const fn of [...set]) fn(data); };
  const ad = { mode: 'reward', log, unheard, count: () => [...listeners.values()].reduce((n, s) => n + s.size, 0) };
  const plugin = {
    async initialize() { log.push('admob.initialize'); },
    async prepareRewardVideoAd() { log.push('prepare'); },
    showRewardVideoAd() {
      log.push(`show ${ad.mode}`);
      return new Promise((resolve, reject) => setTimeout(() => {
        if (ad.mode === 'fail') { emit('onRewardedVideoAdFailedToShow', {}); reject(new Error('failed to show')); return; }
        if (ad.mode === 'reward') { emit('onRewardedVideoAdReward', { type: 'coins', amount: 1 }); resolve({ type: 'coins', amount: 1 }); }
        // The player closes the ad a moment later.
        setTimeout(() => emit('onRewardedVideoAdDismissed', {}), 60);
      }, 40));
    },
    // JSExport's generated object: the handle comes back at once.
    addListener(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return { remove: async () => { listeners.get(event)?.delete(fn); } };
    },
  };
  const yes = { ok: true, status: 'NOT_REQUIRED', canRequestAds: true, privacyOptions: false };
  const consent = { cached: async () => yes, update: async () => yes, showIfRequired: async () => yes, showPrivacyOptions: async () => yes, reset: async () => yes, region: async () => ({ sim: 'us', network: 'us' }), configure: async ({ treatment }) => { log.push(`configure ${treatment}`); return { ok: true, rating: treatment === 'child' ? 'G' : 'T', treatment: treatment === 'child' ? 'CHILD' : 'UNSPECIFIED' }; }, initialize: async ({ treatment }) => { log.push('initialize'); return { ok: true, rating: treatment === 'child' ? 'G' : 'T', treatment: treatment === 'child' ? 'CHILD' : 'UNSPECIFIED' }; } };
  const { createAdMobRewarded, createAdMobSession } = window.__createAdMob;
  const session = createAdMobSession(plugin, consent, true, { log: step => log.push(step) });
  window.__game.options.rewarded = createAdMobRewarded(plugin, 'unit', true, session, step => log.push(step));
  window.__ad = ad;
});

async function open() {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
  await page.goto(url);
  await page.waitForFunction(() => window.__game && !window.__game.booting && window.__createAdMob);
  await page.waitForTimeout(200);
  return page;
}
const helpers = page => {
  const g = fn => page.evaluate(fn);
  const at = (x, y) => page.evaluate(([x, y]) => {
    const game = window.__game, canvas = document.querySelector('canvas').getBoundingClientRect();
    return { x: canvas.left + game.offsetX + x * game.scale, y: canvas.top + game.offsetY + y * game.scale };
  }, [x, y]);
  const click = async r => { const p = await at(r.x + r.w / 2, r.y + r.h / 2); await page.mouse.click(p.x, p.y); };
  const tap = async id => {
    const r = await page.evaluate(id => [...window.__game.hits].reverse().find(h => h.id === id)?.rect, id);
    assert.ok(r, `no button "${id}" (have: ${(await page.evaluate(() => window.__game.hits.map(h => h.id))).join(', ')})`);
    await click(r); await page.waitForTimeout(80);
  };
  /** Waits until the gateway is idle again (the video settled and the game applied it). */
  const settled = async () => {
    await page.waitForFunction(() => !window.__game.rewardBusy && window.__ad.log.some(l => /^rewarded \S+: (completed|cancelled|error|unavailable)$/.test(l)) , null, { timeout: 5000 });
    await page.waitForTimeout(150);
  };
  const results = () => g(() => window.__ad.log.filter(l => /^rewarded \S+: (completed|cancelled|error)$/.test(l)));
  const fresh = () => g(() => { window.__ad.log.length = 0; window.__ad.unheard.length = 0; });
  const mode = m => page.evaluate(m => { window.__ad.mode = m; }, m);
  const coins = () => g(() => window.__game.economy.coins);
  return { g, click, tap, settled, results, fresh, mode, coins };
};

try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const page = await open();
  const h = helpers(page);
  await installAds(page);

  // ---- The level's +1 slot (P03): tap the locked 4th tray.
  const level = LEVELS[1];
  await h.g(() => { window.__game.overlay = null; });
  await page.evaluate(id => { const g = window.__game; g.startLevel(id); g.overlay = null; g.draw(); }, level.id);
  const slot = () => h.g(() => window.__game.slots[3]);
  const extra = () => h.g(() => window.__game.state.extraSlot);
  assert.equal((await h.g(() => window.__game.slots.length)), 4, 'four trays while ads are on');
  assert.equal(await extra(), undefined, 'the 4th tray starts locked');

  for (const ending of ['close', 'fail']) {
    await h.fresh(); await h.mode(ending);
    await h.click(await slot()); await h.settled();
    assert.equal(await extra(), undefined, `${ending}: nothing unlocked`);
    assert.deepEqual(await h.results(), [`rewarded extraSlot: ${ending === 'close' ? 'cancelled' : 'error'}`]);
    assert.match(await h.g(() => window.__game.toast.text), ending === 'close' ? /视频未看完/ : /视频暂不可用|视频未看完/);
    assert.equal(await h.g(() => window.__ad.count()), 0, 'listeners removed');
  }
  await h.fresh(); await h.mode('reward');
  await h.click(await slot()); await h.settled();
  assert.deepEqual(await h.results(), ['rewarded extraSlot: completed']);
  assert.deepEqual(await h.g(() => window.__ad.unheard), [], 'the reward and the dismissal were both heard');
  assert.notEqual(await extra(), undefined, 'watched to the end: the 4th tray is open');
  assert.ok(await h.g(() => !!window.__game.state.pieces[3]), 'with its straight piece');
  assert.equal(await h.g(() => window.__ad.count()), 0);
  await page.screenshot({ path: '.local/qa/rewarded-extra-slot.png' });
  // Granted once: tapping the open tray asks for no other video.
  const shows = await h.g(() => window.__ad.log.filter(l => l.startsWith('show')).length);
  await h.click(await slot()); await page.waitForTimeout(300);
  assert.equal(await h.g(() => window.__ad.log.filter(l => l.startsWith('show')).length), shows, 'no second video for an open tray');
  // Saved at once: a cold start before any move keeps the open tray.
  const piece = await h.g(() => JSON.stringify(window.__game.state.pieces[3]));
  await page.reload();
  await page.waitForFunction(() => window.__game && !window.__game.booting);
  await page.waitForTimeout(200);
  const resumed = await h.g(() => ({ id: window.__game.state.level?.id, extra: window.__game.state.extraSlot, piece: JSON.stringify(window.__game.state.pieces[3]), moves: window.__game.state.moves }));
  assert.equal(resumed.id, level.id, 'the level resumes after a cold start');
  assert.notEqual(resumed.extra, undefined, 'with the 4th tray still open');
  assert.equal(resumed.piece, piece);
  await installAds(page);

  // ---- Daily task ×3 (0.6.2).
  await h.g(() => { const g = window.__game; g.noteTask(g.tasksToday().kinds[0], 9999); g.goHome(); g.overlay = null; g.openPage('tasks'); g.draw(); });
  let before = await h.coins();
  await h.fresh(); await h.mode('close');
  await h.tap('taskTriple:0'); await h.settled();
  assert.equal(await h.coins(), before, 'task ×3: closed early, nothing paid');
  assert.equal(await h.g(() => window.__game.meta.tasks.claimed[0]), false);
  await h.fresh(); await h.mode('reward');
  await h.tap('taskTriple:0'); await h.settled();
  assert.equal(await h.coins(), before + 60, 'task ×3: watched, 60 (20 a task since 0.8.8)');
  assert.deepEqual(await h.results(), ['rewarded taskTriple: completed']);

  // ---- Daily Bonus ×2.
  await h.g(() => { const g = window.__game; g.overlay = null; g.openPage('checkin'); g.draw(); });
  before = await h.coins();
  await h.fresh(); await h.mode('close');
  await h.tap('claimDouble'); await h.settled();
  assert.equal(await h.coins(), before, 'Daily Bonus ×2: closed early, nothing paid');
  assert.ok(await h.g(() => window.__game.hits.some(x => x.id === 'claimDouble')), 'still to claim');
  await h.fresh(); await h.mode('reward');
  await h.tap('claimDouble'); await h.settled();
  assert.equal(await h.coins(), before + 100, 'Daily Bonus ×2: watched, day 1 doubled to 100');

  // ---- Shop free coins.
  await h.g(() => { const g = window.__game; g.overlay = null; g.openPage('shop'); g.shopTab = 'coins'; g.draw(); });
  before = await h.coins();
  await h.fresh(); await h.mode('fail');
  await h.tap('free'); await h.settled();
  assert.equal(await h.coins(), before, 'free coins: failed to show, nothing paid');
  await h.fresh(); await h.mode('reward');
  await h.tap('free'); await h.settled();
  assert.equal(await h.coins(), before + 50, 'free coins: watched, 50');
  assert.equal(await h.g(() => window.__ad.count()), 0, 'no listener left behind after every video');
  await page.close();

  assert.deepEqual(errors, []);
  console.log('Rewarded smoke passed: Android-shaped AdMob plugin through the real gateway; +1 slot unlocks on a full watch, survives a cold start and is granted once; early close and failure grant nothing; task ×3, Daily Bonus ×2 and free coins pay only for a watched video; no listener left behind.');
} finally {
  await browser?.close();
  server.close();
}
