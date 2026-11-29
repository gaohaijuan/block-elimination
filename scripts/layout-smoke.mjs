import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';
import { LEVELS } from '../src/core/levels.ts';
import { TOOL_PRICES } from '../src/services/economy.ts';

// Geometry, actual pointer hit targets, acquisition transactions, and modal
// cancellation belong together: all must work on the same Canvas page.
await buildAll();
await mkdir('.local/qa', { recursive: true });
const server = serve(0);
await once(server, 'listening');
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const kinds = ['hint', 'rotate', 'refresh', 'bomb', 'bulldozer'];
const errors = [];
let browser;

try {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(chrome) ? chrome : undefined),
    headless: true,
  });
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
  await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1&home=0&stamina=free&test=off`);
  await page.waitForFunction(() => typeof window.__game?.dockButtons === 'function' && (window.__game?.assets?.ready && !window.__game.booting));

  const read = () => page.evaluate(() => {
    const g = window.__game;
    const state = structuredClone(g.state); if (state.level) delete state.level.timeRemainingMs;
    return { state, economy: g.economy, overlay: g.overlay, kind: g.acquireKind,
      busy: g.rewardBusy, saved: localStorage.getItem('wood-blocks.economy.v1') };
  });
  const click = async (method, index = 0) => {
    const point = await page.evaluate(({ method, index }) => {
      const g = window.__game, canvas = document.querySelector('canvas').getBoundingClientRect();
      const result = typeof g[method] === 'function' ? g[method]() : g[method];
      const r = Array.isArray(result) ? result[index] : result;
      if (!r) throw new Error(`Missing ${method} ${index}`);
      return { x: canvas.left + g.offsetX + (r.x + r.w / 2) * g.scale,
        y: canvas.top + g.offsetY + (r.y + r.h / 2) * g.scale };
    }, { method, index });
    const viewport = page.viewportSize();
    assert.ok(point.x >= 0 && point.x <= viewport.width && point.y >= 0 && point.y <= viewport.height,
      `${method} ${index} is a visible hit target`);
    await page.mouse.click(point.x, point.y);
    await page.waitForFunction(() => !window.__game.pendingDestruction);
  };
  const drag = async (index, x, y) => {
    const points = await page.evaluate(({ index, x, y }) => {
      const g = window.__game, slot = g.slots[index], piece = g.state.pieces[index];
      const canvas = document.querySelector('canvas').getBoundingClientRect();
      const width = Math.max(...piece.cells.map(cell => cell.x + 1));
      const height = Math.max(...piece.cells.map(cell => cell.y + 1));
      const convert = (x, y) => ({ x: canvas.left + g.offsetX + x * g.scale, y: canvas.top + g.offsetY + y * g.scale });
      return { start: convert(slot.x + slot.w / 2, slot.y + slot.h / 2),
        end: convert(g.board.x + (x + width / 2) * g.cell, g.board.y + (y + height / 2) * g.cell) };
    }, { index, x, y });
    await page.mouse.move(points.start.x, points.start.y); await page.mouse.down();
    await page.mouse.move(points.end.x, points.end.y, { steps: 5 }); await page.mouse.up();
  };
  const fixture = async (coins = 500, inventory = {}) => page.evaluate(({ coins, inventory }) => {
    const g = window.__game;
    g.stopRotation(); g.pointerCancel();
    const board = Array.from({ length: 8 }, () => Array(8).fill(0));
    board[0][0] = 2; board[5][0] = 3; board[6][1] = 4; board[7][2] = 5;
    g.state = { ...g.state, tutorial: false, status: 'playing', board, score: 0, moves: 0,
      pieces: [
        { id: 'layout-L', color: 1, cells: [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }] },
        { id: 'layout-square', color: 3, cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] },
        { id: 'layout-line', color: 4, cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] },
      ] };
    g.economy = { ...g.economy, coins, inventory: { hint: 0, rotate: 0, refresh: 0, bomb: 0, bulldozer: 0, ...inventory } };
    g.overlay = null; g.acquireKind = null; g.resultAt = 0;
    g.clearFx = null; g.placeFx = null; g.particles = []; g.hint = null;
    g.invalidate();
  }, { coins, inventory });
  const drawText = () => page.evaluate(() => {
    const g = window.__game, texts = [], original = g.ctx.fillText;
    g.ctx.fillText = function (text, x, y, ...args) {
      texts.push({ text: String(text), x, y });
      return original.call(this, text, x, y, ...args);
    };
    try { g.draw(); } finally { g.ctx.fillText = original; }
    return { texts, buttons: g.dockButtons() };
  });
  const installDeferred = () => page.evaluate(() => {
    window.__layoutCalls = []; window.__layoutFinish = null;
    window.__game.options.rewarded = {
      request(kind) {
        window.__layoutCalls.push(kind);
        return new Promise(resolve => { window.__layoutFinish = resolve; });
      }, dispose() {},
    };
  });
  const settle = async result => {
    await page.evaluate(result => window.__layoutFinish(result), result);
    await page.waitForFunction(() => !window.__game.rewardBusy);
  };

  for (const mode of ['endless', 'level']) {
    await page.evaluate(({ mode, id }) => {
      const g = window.__game;
      if (mode === 'level') g.startLevel(id);
      else if (g.state.mode === 'level') g.returnToEndless();
      g.overlay = null;
    }, { mode, id: LEVELS[0].id });
    for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await page.waitForFunction(() => window.__game.width === innerWidth && window.__game.height === innerHeight);
      const layout = await page.evaluate(() => {
        const g = window.__game;
        return { board: g.board, slots: g.slots, dock: g.dockButtons(), settings: g.settingsButton(),
          safeTop: g.safeTop, safeBottom: g.safeBottom, height: g.logicalH };
      });
      const label = `${mode} ${viewport.width}x${viewport.height}`;
      assert.equal(layout.dock.length, 5, `${label}: five distinct props`);
      assert.equal(layout.slots.length, mode === 'level' ? 4 : 3, `${label}: three candidates (campaign adds the ad-unlocked 4th)`);
      assert.ok(layout.settings.x < 80 && layout.settings.y + layout.settings.h < layout.board.y,
        `${label}: settings is at the top left`);
      assert.ok(layout.board.y >= layout.safeTop && layout.board.y + layout.board.h < layout.slots[0].y,
        `${label}: candidates follow the board`);
      assert.ok(Math.max(...layout.slots.map(r => r.y + r.h)) < Math.min(...layout.dock.map(r => r.y)),
        `${label}: all five props follow candidates`);
      for (let index = 0; index < layout.dock.length; index++) {
        const button = layout.dock[index];
        assert.ok(button.x >= 0 && button.x + button.w <= 390, `${label}: dock width fits`);
        assert.ok(button.y + button.h <= layout.height - layout.safeBottom, `${label}: dock avoids bottom inset`);
        if (index) assert.ok(layout.dock[index - 1].x + layout.dock[index - 1].w < button.x,
          `${label}: prop hit targets do not overlap`);
      }
      await fixture();
      const before = await read();
      await click('settingsButton'); assert.equal((await read()).overlay, 'settings');
      await click('settingsButtons', 1); const after = await read();
      assert.equal(after.overlay, null); assert.deepEqual(after.state, before.state, `${label}: closing settings preserves the board`);
      await page.screenshot({ path: `.local/qa/layout-${mode}-${viewport.width}.png` });
    }
  }

  // Native metrics are relative to the canvas, just as the adapters pass them.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.__game.resize(390, 844, 2, 47, 34, 60));
  const native = await page.evaluate(() => {
    const g = window.__game;
    return { settings: g.settingsButton(), board: g.board, dock: g.dockButtons(),
      scale: g.scale, height: g.logicalH, bottom: g.safeBottom };
  });
  const gearCenter = (native.settings.y + native.settings.h / 2) * native.scale;
  assert.ok(Math.abs(gearCenter - 60) <= 8, 'native gear aligns with the capsule center');
  assert.ok(native.settings.y * native.scale >= 47 - 8, 'gear does not cross the status-bar area');
  assert.ok(native.dock.every(r => (r.y + r.h) * native.scale <= 844 - 34), 'native dock clears the home indicator');
  await page.screenshot({ path: '.local/qa/layout-native-safe-area.png' });

  await fixture(100, { hint: 2, rotate: 4, refresh: 6 });
  let drawn = await drawText();
  const near = (text, button) => text.x >= button.x - 10 && text.x <= button.x + button.w + 10 &&
    text.y >= button.y - 10 && text.y <= button.y + button.h + 10;
  for (const [index, value] of [2, 4, 6].entries()) {
    assert.ok(drawn.texts.some(text => text.text === String(value) && near(text, drawn.buttons[index])),
      `the ${kinds[index]} inventory badge displays its actual quantity`);
  }
  for (const index of [3, 4]) assert.ok(!drawn.texts.some(text => text.text === '0' && near(text, drawn.buttons[index])),
    `${kinds[index]} has no zero badge`);

  for (const [index, kind] of kinds.entries()) {
    await fixture(); const before = await read();
    await click('dockButtons', index);
    let snapshot = await read();
    assert.equal(snapshot.overlay, 'acquire', `${kind}: empty tool opens acquisition choices`);
    assert.equal(snapshot.kind, kind);
    assert.deepEqual(snapshot.state, before.state); assert.deepEqual(snapshot.economy, before.economy);
    await click('acquireButtons', 2);
    snapshot = await read(); assert.equal(snapshot.overlay, null);
    assert.deepEqual(snapshot.economy, before.economy, `${kind}: closing does not spend currency`);

    await click('dockButtons', index); await click('acquireButtons', 1);
    snapshot = await read();
    assert.equal(snapshot.overlay, null);
    assert.equal(snapshot.economy.coins, before.economy.coins - TOOL_PRICES[kind]);
    assert.equal(snapshot.economy.inventory[kind], 1, `${kind}: one coin purchase gives exactly one tool`);
    assert.deepEqual(snapshot.state, before.state, `${kind}: acquisition does not apply its effect`);
    assert.deepEqual(JSON.parse(snapshot.saved), snapshot.economy, `${kind}: the purchase persists`);
    await page.mouse.up();
    assert.deepEqual((await read()).economy, snapshot.economy, `${kind}: extra pointer-up cannot debit twice`);
  }

  await fixture(0);
  await click('dockButtons', 0); const poor = await read();
  await click('acquireButtons', 1);
  assert.deepEqual((await read()).economy, poor.economy, 'insufficient coins leave economy unchanged');
  assert.equal((await read()).overlay, 'acquire', 'insufficient coins keep the choices visible');
  await click('acquireButtons', 2);

  for (const result of ['cancelled', 'unavailable', 'error', 'busy', 'completed']) {
    await fixture(100); await installDeferred();
    await click('dockButtons', 0); const before = await read();
    await click('acquireButtons', 0); await page.waitForFunction(() => window.__game.rewardBusy);
    assert.deepEqual(await page.evaluate(() => window.__layoutCalls), ['hint']);
    await click('acquireButtons', 1);
    assert.deepEqual((await read()).economy, before.economy, 'coin purchase is blocked while an ad is pending');
    await settle(result); const after = await read();
    assert.deepEqual(after.state, before.state, `${result}: acquiring a tool does not alter gameplay`);
    if (result === 'completed') {
      assert.equal(after.economy.inventory.hint, 1); assert.equal(after.economy.coins, before.economy.coins);
      assert.equal(after.overlay, null);
      await page.evaluate(() => window.__layoutFinish('completed'));
      assert.deepEqual((await read()).economy, after.economy, 'a repeated callback cannot duplicate the reward');
    } else {
      assert.deepEqual(after.economy, before.economy, `${result}: uncompleted ad grants nothing`);
      assert.equal(after.overlay, 'acquire');
      await page.screenshot({ path: `.local/qa/layout-acquire-${result}.png` });
      await click('acquireButtons', 2);
    }
  }

  // A session reset makes any unresolved acquisition stale, even if the SDK
  // eventually reports a complete video for the old dialog.
  await fixture(); await installDeferred(); await click('dockButtons', 0); await click('acquireButtons', 0);
  await page.waitForFunction(() => window.__game.rewardBusy);
  await page.evaluate(() => window.__game.reset()); const reset = await read();
  await settle('completed');
  assert.deepEqual((await read()).economy, reset.economy, 'an old session cannot receive an acquisition reward');

  // Owning a prop uses stock rather than sending the player through acquisition.
  // Both modes share these same five controls and the same saved inventory.
  for (const mode of ['endless', 'level']) {
    await page.evaluate(({ mode, id }) => {
      const g = window.__game;
      if (mode === 'level') g.startLevel(id);
      else if (g.state.mode === 'level') g.returnToEndless();
      g.overlay = null;
    }, { mode, id: LEVELS[0].id });
    await fixture(100, { hint: 1, rotate: 1, refresh: 1, bomb: 1, bulldozer: 1 });
    let before = await read();
    await click('dockButtons', 0); let snapshot = await read();
    assert.equal(snapshot.economy.inventory.hint, 0, `${mode}: a hint consumes one owned prop`);
    assert.deepEqual(snapshot.state, before.state, `${mode}: a hint never places the candidate`);
    assert.ok(await page.evaluate(() => window.__game.hint));
    assert.equal(snapshot.overlay, null);

    await click('dockButtons', 1); await click('slots', 0);
    assert.equal((await read()).economy.inventory.rotate, 1, `${mode}: rotation preview has no charge`);
    await click('dockButtons', 1);
    assert.deepEqual((await read()).state, before.state, `${mode}: cancelling rotation restores candidate orientation`);
    await click('dockButtons', 1); await click('slots', 0); await drag(0, 4, 2);
    snapshot = await read();
    assert.equal(snapshot.economy.inventory.rotate, 0, `${mode}: a placed rotated piece spends exactly one prop`);
    assert.equal(snapshot.state.moves, before.state.moves + 1);

    await fixture(100, { refresh: 1, bomb: 1, bulldozer: 1 });
    before = await read(); await click('dockButtons', 2); snapshot = await read();
    assert.equal(snapshot.economy.inventory.refresh, 0, `${mode}: refresh consumes one prop`);
    assert.ok(snapshot.state.pieces.every(piece => !piece || piece.cells.length === 1));
    assert.equal(snapshot.state.moves, before.state.moves);

    await fixture(100, { bomb: 1, bulldozer: 1 });
    before = await read(); await click('dockButtons', 3); snapshot = await read();
    assert.equal(snapshot.economy.inventory.bomb, 0, `${mode}: an owned bomb consumes one prop`);
    assert.ok(snapshot.state.board.flat().filter(Boolean).length < before.state.board.flat().filter(Boolean).length);
    assert.equal(snapshot.state.moves, before.state.moves);
    assert.equal(snapshot.overlay, null);

    await fixture(100, { bulldozer: 1 });
    before = await read(); await click('dockButtons', 4); snapshot = await read();
    assert.equal(snapshot.economy.inventory.bulldozer, 0, `${mode}: a bulldozer consumes one prop`);
    assert.ok(snapshot.state.board.slice(5).flat().every(value => value === 0));
    assert.deepEqual(snapshot.state.board.slice(0, 5), before.state.board.slice(0, 5));
    assert.equal(snapshot.state.moves, before.state.moves);
  }
  // Screen reader text (605 AAB still read out "30关" and the test entry's all-levels unlock): the page's fallback claims
  // no level count, and the game writes its own words in the player's language with the real count.
  const html = await (await fetch(`http://127.0.0.1:${server.address().port}/index.html`)).text();
  assert.doesNotMatch(html, /\d+\s*关|测试|全部选关/, 'index.html: no level count or test entry');
  for (const [lang, count] of [['zh-Hans', `共 ${LEVELS.length} 关`], ['en', `${LEVELS.length} levels`], ['ja', `全${LEVELS.length}`]]) {
    const reader = await context.newPage();
    reader.on('pageerror', error => errors.push(error.message));
    await reader.goto(`http://127.0.0.1:${server.address().port}/?debug=1&lang=${lang}&test=off`);
    await reader.waitForFunction(() => window.__game && !window.__game.booting);
    const spoken = await reader.evaluate(() => ({ lang: document.documentElement.lang, main: document.querySelector('main').getAttribute('aria-label'), canvas: document.querySelector('#game').getAttribute('aria-label'), text: [...document.querySelectorAll('.sr-only')].map(el => el.textContent).join(' ') }));
    assert.equal(spoken.lang, lang);
    assert.ok(spoken.text.includes(count), `${lang}: ${spoken.text}`);
    assert.doesNotMatch(spoken.text, /测试|全部选关|\b30\b/, `${lang}: ${spoken.text}`);
    assert.equal(spoken.main, spoken.canvas);
    if (lang === 'en') assert.doesNotMatch(spoken.text + spoken.main, /[\u4e00-\u9fff]/, `${lang}: no Chinese left`);
    await reader.close();
  }
  // Bold on a device without a bold face (Redmi 2026-11-26/27: Chinese words came out regular, white ones too). The
  // stand-in font draws every weight regular. Chinese, Japanese and Korean draw with the bundled bold face: real bold
  // ink, nothing stroked. Other scripts fall back to a stroke of the words' own colour, over just the runs without bold.
  const visit = async (lang, thin, force) => {
    const tab = await context.newPage();
    tab.on('pageerror', error => errors.push(error.message));
    await tab.addInitScript(thin => {
      localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
      if (thin) {
        const font = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'font');
        Object.defineProperty(CanvasRenderingContext2D.prototype, 'font', { get: font.get, set(v) { font.set.call(this, String(v).replace(/^\s*(\d{3}|bold)\s+/, '400 ')); } });
      }
    }, thin);
    await tab.goto(`http://127.0.0.1:${server.address().port}/?debug=1&test=off&lang=${lang}`);
    await tab.waitForFunction(() => window.__game && !window.__game.booting);
    if (['zh-Hans', 'zh-Hant', 'ja', 'ko'].includes(lang)) await tab.waitForFunction(() => [...document.fonts].some(f => f.status === 'loaded'), null, { timeout: 5000 });
    const result = await tab.evaluate(([force, sample]) => {
      const g = window.__game, check = g.boldMissing(), stroked = [], proto = CanvasRenderingContext2D.prototype, strokeText = proto.strokeText;
      if (force) g.boldCheck = { ...check, ...force };
      proto.strokeText = function (text, ...rest) { stroked.push({ text, width: this.lineWidth, shadow: this.shadowColor }); return strokeText.call(this, text, ...rest); };
      try { g.overlay = null; g.openLevels(); g.draw(); } finally { proto.strokeText = strokeText; }
      const c = Object.assign(document.createElement('canvas'), { width: 200, height: 80 }).getContext('2d');
      const ink = font => { c.clearRect(0, 0, 200, 80); c.font = font; c.textBaseline = 'middle'; c.fillText(sample, 4, 40); let n = 0; const d = c.getImageData(0, 0, 200, 80).data; for (let i = 3; i < d.length; i += 4) n += d[i]; return n; };
      return { check: { latin: check.latin, other: check.other }, stroked, bundled: check.font.startsWith('"Block Bold'), ratio: ink(`800 40px ${check.font}`) / ink('400 40px system-ui, sans-serif') };
    }, [force, { 'zh-Hans': '国', 'zh-Hant': '國', ja: 'あ', ko: '한', th: 'ก' }[lang] ?? 'H']);
    await tab.close();
    return result;
  };
  for (const lang of ['zh-Hans', 'zh-Hant', 'ja', 'ko']) {
    const bold = await visit(lang, true);
    assert.ok(bold.bundled && bold.ratio > 1.3, `${lang}: the bundled bold face, real bold ink (${bold.ratio.toFixed(2)})`);
    assert.deepEqual(bold.stroked, [], `${lang}: nothing stroked over a real bold`);
  }
  const real = await visit('en', false);
  assert.deepEqual(real.stroked, [], `a font with its own bold is drawn as is (${JSON.stringify(real.check)})`);
  const thin = await visit('th', true);
  assert.deepEqual(thin.check, { latin: true, other: true }, 'no bold face found');
  assert.ok(thin.stroked.some(s => /[฀-๿]/.test(s.text)) && thin.stroked.some(s => /^\d+$/.test(s.text)), 'the button and the level numbers thickened');
  // The stroke is 5.5 % of the type: under 2 px for words, 2.3 px for the 42 px ∞ on the Endless button (dark since 0.8.7).
  assert.ok(thin.stroked.every(s => s.shadow === 'rgba(0, 0, 0, 0)' && s.width > 0 && s.width < 2.5), `a thin stroke without a shadow: ${JSON.stringify(thin.stroked.filter(s => !(s.shadow === 'rgba(0, 0, 0, 0)' && s.width > 0 && s.width < 2.5)).slice(0, 3))}`);
  // Thai without bold, digits with: only the Thai runs get the stroke.
  const mixed = await visit('th', true, { latin: false, other: true });
  assert.ok(mixed.stroked.some(s => /[฀-๿]/.test(s.text)), JSON.stringify(mixed.stroked.map(s => s.text)));
  assert.ok(mixed.stroked.every(s => !/[0-9A-Za-z]/.test(s.text)), `digits keep their own bold: ${mixed.stroked.map(s => s.text).join(' ')}`);
  assert.deepEqual(errors, [], 'the new UI generates no browser errors');
  console.log('Layout smoke passed: five props, compact/native safe areas, settings, inventory badges, coin purchases, ad outcomes, owned prop effects in both modes, screen reader text in the player\'s language with the real level count, Chinese, Japanese and Korean in the bundled bold face, and other bold words thickened where the font has no bold.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
