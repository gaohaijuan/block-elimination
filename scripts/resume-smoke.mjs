/**
 * Cold start, vibration switch and screen reader after a pause (coordinator's Redmi list, 2026-11-26), with real taps:
 * - a level started from the map costs one stamina; after a move the page is reloaded (a cold start) and the same
 *   board continues from the map without paying again, and again after leaving it for the home page;
 * - the vibration switch in the pause menu stops vibration and is still off after the reload;
 * - closing the pause menu, coming back from the background and re-entering the level from the map (its node or its
 *   "继续 第N关" button) tell the screen reader where play stands, even when the words are the same as last time.
 *   node scripts/resume-smoke.mjs
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';

await buildAll();
const server = serve(0); await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}/?debug=1&test=off&device=plain`;
const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(localChrome) ? localChrome : undefined);
const errors = [];
let browser;
try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' })).newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
    // Levels 1–10 cost no stamina since 1.5.2 (baseline 61): the paid level under test is level 11.
    if (!localStorage.getItem('wood-blocks.campaign.v1')) localStorage.setItem('wood-blocks.campaign.v1', JSON.stringify({ version: 1, completed: Array.from({ length: 10 }, (_, i) => `level-${String(i + 1).padStart(2, '0')}`), lessonsSeen: [] }));
    window.__vibes = []; navigator.vibrate = pattern => { window.__vibes.push(pattern); return true; };
  });
  const boot = async () => {
    await page.waitForFunction(() => window.__game && !window.__game.booting);
    await page.waitForTimeout(300);
    if (await page.evaluate(() => window.__game.overlay) === 'checkin') await tapHit('close');
  };
  const read = () => page.evaluate(() => {
    const g = window.__game;
    return { screen: g.screen, overlay: g.overlay, mode: g.state.mode, level: g.state.level?.id, status: g.state.status, stamina: g.meta.stamina,
      board: JSON.stringify(g.state.board), pieces: JSON.stringify(g.state.pieces), score: g.state.score, moves: g.state.moves,
      vibration: g.feedbackEnabled, saved: localStorage.getItem('wood-blocks.run.v1'), spoken: document.querySelector('#status').textContent };
  });
  const toScreen = (r, at = .5) => page.evaluate(({ r, at }) => {
    const g = window.__game, c = document.querySelector('canvas').getBoundingClientRect();
    return { x: c.left + g.offsetX + (r.x + r.w / 2) * g.scale, y: c.top + g.offsetY + (r.y + r.h * at) * g.scale };
  }, { r, at });
  async function tapHit(id) {
    const r = await page.evaluate(id => [...window.__game.hits].reverse().find(h => h.id === id)?.rect ?? null, id);
    assert.ok(r, `button ${id} on screen`);
    const p = await toScreen(r); await page.mouse.click(p.x, p.y); await page.waitForTimeout(80);
  }
  const click = async (collection, index = 0, at = .5) => {
    const r = await page.evaluate(({ collection, index }) => { const v = window.__game[collection](); return Array.isArray(v) ? v[index] : v; }, { collection, index });
    assert.ok(r, `${collection} ${index}`);
    const p = await toScreen(r, at); await page.mouse.click(p.x, p.y); await page.waitForTimeout(80);
  };
  // Home → map → level 11, like a player: its node on the map, or the map's "继续 第N关" button.
  const openLevelOne = async (via = 'node') => {
    await tapHit('play'); assert.equal((await read()).overlay, 'levels');
    if (via === 'continue') await click('levelMenuButtons', 0);
    else { await page.evaluate(() => window.__game.scrollMapTo(10)); await page.waitForTimeout(60); await click('levelButtons', 10); }
    if ((await read()).overlay === 'lesson') await click('lessonButton');
  };
  // Redmi report (503): back in the level the reader must still speak its goals, not the map's words, 1.2 s later.
  const speaksLevel = async how => {
    await page.waitForTimeout(1200);
    assert.match((await read()).spoken, /^继续游戏 · 第 11 关：打碎木箱 \d+\/7。$/, `${how}: the screen reader hears the level's goals`);
  };
  // Drags the first tray piece that fits onto the first free spot (mouse: the piece rides 0.35 cell above the pointer).
  const move = async () => {
    const path = await page.evaluate(() => {
      const g = window.__game, s = g.state, cell = g.board.w / 8;
      for (const [index, piece] of s.pieces.entries()) {
        if (!piece || index > 2) continue;
        const w = Math.max(...piece.cells.map(c => c.x)) + 1, h = Math.max(...piece.cells.map(c => c.y)) + 1;
        for (let y = 0; y + h <= 8; y++) for (let x = 0; x + w <= 8; x++) {
          if (piece.cells.every(c => !s.board[y + c.y][x + c.x])) {
            const slot = g.slots[index];
            return { from: { x: slot.x + slot.w / 2, y: slot.y + slot.h / 2 }, to: { x: g.board.x + x * cell + w * cell / 2, y: g.board.y + y * cell + h * cell / 2 + .35 * cell } };
          }
        }
      }
      return null;
    });
    assert.ok(path, 'a piece fits');
    const from = await toScreen({ x: path.from.x, y: path.from.y, w: 0, h: 0 }), to = await toScreen({ x: path.to.x, y: path.to.y, w: 0, h: 0 });
    const before = (await read()).moves;
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 10 }); await page.mouse.up();
    await page.waitForTimeout(150);
    assert.equal((await read()).moves, before + 1, 'the drag placed the piece');
  };

  await page.goto(url); await boot();
  const fresh = await read();
  assert.equal(fresh.saved, null, 'nothing under way yet');

  // 1. Level 11 (the first after the protected ten) costs one stamina; a move is saved and vibrates.
  await openLevelOne();
  let now = await read();
  assert.equal(now.level, 'level-11'); assert.equal(now.stamina, fresh.stamina - 1, 'starting a level costs one stamina');
  await move();
  now = await read();
  assert.ok(await page.evaluate(() => window.__vibes.length > 0), 'a move vibrates while the switch is on');
  assert.deepEqual(JSON.parse(now.saved).state.board, JSON.parse(now.board), 'the board is saved after the move');

  // 2. Pause menu: vibration off; "继续" tells the screen reader where play stands.
  await click('settingsButton'); assert.equal((await read()).overlay, 'settings');
  await click('settingsButtons', 0, .75);
  assert.equal((await read()).vibration, false);
  assert.equal(await page.evaluate(() => localStorage.getItem('wood-blocks.vibration.v1')), 'false', 'the switch is saved');
  await click('settingsButtons', 1);
  now = await read();
  assert.equal(now.overlay, null); assert.match(now.spoken, /^继续游戏 · 第 11 关：打碎木箱 \d+\/7。$/, 'closing the pause menu re-reads the board');
  const vibes = await page.evaluate(() => window.__vibes.length);
  await move();
  assert.equal(await page.evaluate(() => window.__vibes.length), vibes, 'no vibration with the switch off');

  // 3. Background and back: the same words are cleared and read again.
  await click('settingsButton'); await click('settingsButtons', 1);
  const resumeWords = (await read()).spoken;
  const flips = await page.evaluate(async () => {
    const status = document.querySelector('#status'), seen = [];
    new MutationObserver(() => seen.push(status.textContent)).observe(status, { childList: true, characterData: true, subtree: true });
    const hidden = value => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => value }); document.dispatchEvent(new Event('visibilitychange')); };
    hidden(true); hidden(false);
    await new Promise(r => setTimeout(r, 200));
    return seen;
  });
  assert.deepEqual(flips, ['', resumeWords], 'back from the background the reader hears the board again');

  // 4. Cold start: the same board continues from the map's "继续" button, free; vibration stays off.
  let kept = await read();
  await page.reload(); await boot();
  now = await read();
  assert.equal(now.screen, 'home'); assert.equal(now.vibration, false, 'vibration switch survives a cold start');
  assert.equal(now.stamina, kept.stamina, 'a cold start pays nothing');
  await openLevelOne('continue');
  now = await read();
  assert.equal(now.screen, 'game'); assert.equal(now.overlay, null);
  for (const key of ['level', 'board', 'pieces', 'score', 'moves']) assert.deepEqual(now[key], kept[key], `cold start keeps ${key}`);
  assert.equal(now.stamina, kept.stamina, 'continuing the level costs no stamina');
  await speaksLevel('cold start → map → 继续');
  // And again through the level's node on the map after another cold start.
  kept = await read();
  await page.reload(); await boot(); await openLevelOne();
  now = await read();
  for (const key of ['board', 'pieces', 'score', 'moves', 'stamina']) assert.deepEqual(now[key], kept[key], `cold start (node) keeps ${key}`);
  await speaksLevel('cold start → map → level node');
  await move();

  // 5. Home and back to the same level from the map: still the same run, still free.
  const beforeHome = await read();
  await click('settingsButton'); await click('settingsButtons', 3); await click('settingsButtons', 1);
  assert.equal((await read()).screen, 'home');
  await openLevelOne();
  now = await read();
  for (const key of ['board', 'pieces', 'score', 'moves', 'stamina']) assert.deepEqual(now[key], beforeHome[key], `home and back keeps ${key}`);
  await speaksLevel('home → map → level node');
  await click('settingsButton'); await click('settingsButtons', 3); await click('settingsButtons', 1);
  await openLevelOne('continue');
  await speaksLevel('home → map → 继续');

  // 6. A finished level leaves nothing to continue.
  await page.evaluate(() => { const g = window.__game; g.state = { ...g.state, status: 'lost' }; g.saveRun(); });
  assert.equal((await read()).saved, null, 'a lost level clears the save');

  // 7. The stamina dialog at 2/5 sitting still: its countdown shows whole seconds, so it is drawn about once a second,
  // not every frame (Codex review #18: 66 draws in 1.1 s).
  const draws = await page.evaluate(async () => {
    const g = window.__game; g.goHome(); g.meta = { ...g.meta, stamina: 2, staminaAt: Date.now() }; g.openPage('stamina');
    await new Promise(r => setTimeout(r, 400));
    let n = 0; const draw = g.draw.bind(g); g.draw = () => { n++; draw(); };
    await new Promise(r => setTimeout(r, 2100));
    g.draw = draw; g.overlay = null; return n;
  });
  assert.ok(draws >= 1 && draws <= 4, `still stamina dialog: ${draws} draws in 2.1 s`);

  assert.deepEqual(errors, []);
  console.log('Resume smoke passed: still stamina dialog redrawn once a second, level start pays 1 stamina, moves saved, cold start and home-and-back continue the same board free (map node and 继续 button), vibration switch saved and obeyed, pause menu, background and map re-entry read the level goals.');
} finally {
  await browser?.close();
  server.close();
}
