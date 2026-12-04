/**
 * Studio baseline 61/62 (docs/SYSTEMS.md 新手保护, 连输易化; +1 slot hand): through the real game and the real AdMob
 * gateway with the Android-shaped stand-in (copied from rewarded-smoke):
 *  - levels 1–10 cost no stamina, level 11 costs one; the leave dialog says nothing about stamina there;
 *  - a protected level's revive is free and plays no video; level 11's revive plays one;
 *  - losing a protected level gives one Swap on the next try, once per level;
 *  - 2 and 4 losses in a row ease the level one and two steps (state.level.ease), a win clears it;
 *  - when a candidate stops fitting, a hand taps the locked +1 slot, once a run, and is gone after SLOT_HINT_MS.
 *   node scripts/protection-smoke.mjs
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';

await buildAll();
await mkdir('.local/qa', { recursive: true });
const server = serve(0); await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}/?debug=1&test=off&device=plain&home=0&unlock=all`;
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


try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
  await page.goto(url);
  await page.waitForFunction(() => window.__game && !window.__game.booting && window.__createAdMob);
  await page.waitForTimeout(200);
  await installAds(page);
  const g = fn => page.evaluate(fn);
  const shows = () => g(() => window.__ad.log.filter(l => l.startsWith('show')).length);
  const start = id => page.evaluate(id => { const g = window.__game; g.overlay = null; g.startLevel(id); g.overlay = null; g.draw(); }, id);
  /** The board full of colour blocks but one cell: nothing in the tray fits, the run is lost (revive can clear room). */
  const lose = () => g(() => {
    const g = window.__game, board = g.state.board.map((row, y) => row.map((_, x) => (x + y) % 5 + 1));
    board[0][0] = 0;
    g.state = { ...g.state, board, pieces: g.state.pieces.map(p => p && p.cells.length > 1 ? p : { id: 'smoke-l', cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }], color: 1 }), status: 'lost' };
    g.resultAt = Date.now() - 5000; g.draw(); g.draw();
  });
  const stamina = () => g(() => window.__game.meta.stamina);
  const clickAt = async r => {
    const p = await page.evaluate(r => { const game = window.__game, c = document.querySelector('canvas').getBoundingClientRect();
      return { x: c.left + game.offsetX + (r.x + r.w / 2) * game.scale, y: c.top + game.offsetY + (r.y + r.h / 2) * game.scale }; }, r);
    await page.mouse.click(p.x, p.y); await page.waitForTimeout(120);
  };
  /** One candidate (a domino) has no room on a checkered board; a single cell still fits. */
  const blockOne = () => g(() => {
    const g = window.__game, board = g.state.board.map(row => row.map(() => 0));
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) board[y][x] = 1;
    g.state = { ...g.state, board, pieces: [{ id: 'a', cells: [{ x: 0, y: 0 }], color: 2 }, { id: 'b', cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }], color: 3 }, null, ...(g.state.pieces.length > 3 ? [null] : [])] };
    g.draw();
  });

  // ---- New install: no tools (baseline 61).
  assert.deepEqual(await g(() => window.__game.economy.inventory), { hint: 0, rotate: 0, refresh: 0, bomb: 0, bulldozer: 0 }, 'a new install starts with no tools');

  // ---- Stamina: levels 1–10 free, level 11 costs one.
  let before = await stamina();
  await start('level-01'); assert.equal(await stamina(), before, 'level 1 costs no stamina');
  await start('level-10'); assert.equal(await stamina(), before, 'level 10 costs no stamina');
  await start('level-11'); assert.equal(await stamina(), before - 1, 'level 11 costs one');

  // ---- Leave dialog: the stamina line only outside the protected levels.
  const leaveText = async () => { await g(() => { const g = window.__game; g.overlay = 'settings'; g.leaveConfirm = true; window.__said = []; const t = g.text.bind(g); g.text = (s, ...a) => { window.__said.push(s); return t(s, ...a); }; g.draw(); g.text = t; g.leaveConfirm = false; g.overlay = null; }); return g(() => window.__said.join('|')); };
  assert.match(await leaveText(), /体力/, 'level 11 warns about the stamina paid');
  await start('level-02');
  assert.doesNotMatch(await leaveText(), /体力/, 'level 2 does not');

  // ---- Protected revive: free, no video, once.
  await g(() => { window.__ad.log.length = 0; });
  await lose();
  assert.equal(await g(() => window.__game.campaignProgress.losses?.id + ':' + window.__game.campaignProgress.losses?.count), 'level-02:1', 'the loss is recorded');
  await g(() => window.__game.modalAction(0)); await page.waitForTimeout(300);
  assert.equal(await g(() => window.__game.state.status), 'playing', 'revived');
  assert.equal(await shows(), 0, 'no video for a protected revive');
  assert.equal(await g(() => window.__game.powerUses.revive), 1);
  await lose();
  assert.equal(await g(() => window.__game.campaignProgress.losses.count), 1, 'a revived run that ends again is still one loss');

  // ---- Retry gift: one Swap on the next try, once per level.
  const swaps = await g(() => window.__game.economy.inventory.refresh);
  await g(() => window.__game.modalAction(1)); await page.waitForTimeout(200);
  assert.equal(await g(() => window.__game.economy.inventory.refresh), swaps + 1, 'one Swap given on the retry');
  assert.deepEqual(await g(() => window.__game.campaignProgress.gifted), ['level-02']);
  assert.match(await g(() => window.__game.toast.text), /换块 \+1/);
  await lose(); await g(() => window.__game.modalAction(1)); await page.waitForTimeout(200);
  assert.equal(await g(() => window.__game.economy.inventory.refresh), swaps + 1, 'only once per level');
  assert.equal(await g(() => window.__game.state.level.ease), 1, 'two losses in a row: eased one step');

  // ---- Level 11: the revive plays a video, no gift; easing after 2 and 4 losses; a win clears it.
  await start('level-11'); await g(() => { window.__ad.log.length = 0; });
  assert.equal(await g(() => window.__game.state.level.ease), undefined);
  await lose();
  await g(() => window.__game.modalAction(0));
  await page.waitForFunction(() => !window.__game.rewardBusy && window.__game.state.status === 'playing', null, { timeout: 5000 });
  assert.equal(await shows(), 1, 'level 11 revive plays a video');
  const swaps11 = await g(() => window.__game.economy.inventory.refresh);
  await lose(); await g(() => window.__game.modalAction(1)); await page.waitForTimeout(200);
  assert.equal(await g(() => window.__game.economy.inventory.refresh), swaps11, 'no gift after level 10');
  assert.equal(await g(() => window.__game.state.level.ease), undefined, 'one loss: not eased');
  await lose(); await g(() => window.__game.modalAction(1)); await page.waitForTimeout(200);
  assert.equal(await g(() => window.__game.state.level.ease), 1, 'two losses: one step');
  for (let i = 0; i < 2; i++) { await lose(); await g(() => window.__game.modalAction(1)); await page.waitForTimeout(200); }
  assert.equal(await g(() => window.__game.state.level.ease), 2, 'four losses: two steps');
  await page.reload(); await page.waitForFunction(() => window.__game && !window.__game.booting); await page.waitForTimeout(200);
  assert.equal(await g(() => window.__game.campaignProgress.losses?.count), 4, 'the streak survives a restart');
  assert.equal(await g(() => window.__game.state.level?.ease), 2, 'and the eased run resumes eased');
  await installAds(page);
  await g(() => { const g = window.__game; g.state = { ...g.state, status: 'won' }; g.resultAt = Date.now() - 5000; g.draw(); });
  assert.equal(await g(() => window.__game.campaignProgress.losses), undefined, 'a win ends the streak');

  // ---- Tool unlock gifts: Swap on 3, Rotate on 6, Hint on 10, once each; then the Swap lesson the first time stuck.
  const inv = () => g(() => window.__game.economy.inventory);
  await g(() => { const g = window.__game; g.campaignProgress = { version: 1, completed: [], lessonsSeen: [] }; g.economy = { ...g.economy, inventory: { hint: 0, rotate: 0, refresh: 0, bomb: 0, bulldozer: 0 } }; });
  await start('level-02'); assert.deepEqual(await inv(), { hint: 0, rotate: 0, refresh: 0, bomb: 0, bulldozer: 0 }, 'level 2 gives nothing');
  await start('level-06'); assert.equal((await inv()).rotate, 1, 'level 6 gives a Rotate');
  await start('level-10'); assert.equal((await inv()).hint, 1, 'level 10 gives a Hint');
  await start('level-03'); assert.equal((await inv()).refresh, 1, 'level 3 gives a Swap');
  await g(() => window.__game.reset()); assert.equal((await inv()).refresh, 1, 'once');
  assert.deepEqual(await g(() => window.__game.campaignProgress.unlocked), ['refresh', 'rotate', 'hint'], 'kept in schedule order');
  await g(() => { window.__game.overlay = null; window.__game.draw(); });
  assert.equal(await g(() => window.__game.overlay), null, 'no lesson while everything fits');
  await blockOne();
  assert.equal(await g(() => window.__game.overlay), 'swapLesson', 'stuck for the first time: the Swap lesson');
  await page.waitForTimeout(500); await g(() => window.__game.draw());
  const lesson = await g(() => window.__game.swapLessonGeo);
  const b = lesson.button;
  assert.ok(Math.abs(lesson.tip.x - (b.x + b.w / 2)) < 26 && lesson.tip.y > b.y && lesson.tip.y < b.y + b.h, `fingertip on the Swap button ${JSON.stringify(lesson)}`);
  await page.screenshot({ path: '.local/qa/protection-swap-lesson.png' });
  await clickAt(await g(() => window.__game.slots[0]));
  assert.equal(await g(() => window.__game.overlay), 'swapLesson', 'only Swap is live');
  await clickAt(b);
  assert.equal(await g(() => window.__game.overlay), null);
  assert.equal((await inv()).refresh, 1, 'the lesson Swap is free');
  assert.ok(await g(() => window.__game.state.pieces.filter(Boolean).every(p => p.cells.length === 1)), 'the tray turned into single cells');
  assert.equal(await g(() => window.__game.campaignProgress.swapTaught), true);
  await blockOne();
  assert.equal(await g(() => window.__game.overlay), null, 'taught once');

  // ---- +1 slot hand: shown once a candidate stops fitting, gone after its time, not again this run.
  await start('level-12');
  await g(() => window.__game.draw());
  assert.equal(await g(() => window.__game.slotHintGeo), null, 'no hand while everything fits');
  await g(() => {
    const g = window.__game, board = g.state.board.map(row => row.map(() => 0));
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) board[y][x] = 1;
    g.state = { ...g.state, board, pieces: [{ id: 'a', cells: [{ x: 0, y: 0 }], color: 2 }, { id: 'b', cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }], color: 3 }, null, null] };
    g.draw();
  });
  const geo = await g(() => window.__game.slotHintGeo);
  assert.ok(geo, 'the hand shows once a candidate does not fit');
  const s = geo.slot;
  assert.ok(geo.tip.x > s.x && geo.tip.x < s.x + s.w && geo.tip.y > s.y && geo.tip.y < s.y + s.h + 8, `fingertip on the slot ${JSON.stringify(geo)}`);
  // Half a second in (the hand fades in over 250 ms): the hand is drawn on the slot.
  await page.waitForTimeout(500); await g(() => window.__game.draw());
  await page.screenshot({ path: '.local/qa/protection-slot-hand.png' });
  await g(() => { const g = window.__game; g.slotHintFrom -= 6000; g.draw(); });
  assert.equal(await g(() => window.__game.slotHintGeo), null, 'gone after its time');
  await g(() => window.__game.draw());
  assert.equal(await g(() => window.__game.slotHintGeo), null, 'once a run');
  await g(() => { const g = window.__game; g.economy = { ...g.economy, purchases: { ...g.economy.purchases, noAds: true } }; g.reset(); g.overlay = null; });
  await g(() => { const g = window.__game, board = g.state.board.map(row => row.map(() => 0)); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) board[y][x] = 1; g.state = { ...g.state, board, pieces: [{ id: 'b', cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }], color: 3 }, null, null, null] }; g.draw(); });
  // No Ads: the 4th slot is free to open with a tap; the hand only advertises the video.
  assert.equal(await g(() => window.__game.slotHintGeo), null, 'no hand with No Ads');

  assert.deepEqual(errors, []);
  console.log('protection smoke: stamina, leave text, free revive, retry gift, easing 2/4, +1 slot hand — all passed');
} finally {
  await browser?.close();
  server.close();
}
