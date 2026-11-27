import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';
import { LEVELS } from '../src/core/levels.ts';
import { TOOL_PRICES } from '../src/services/economy.ts';

// Explicit visual-state fixtures complement the genuine pointer/reward runs.
// All fixture names and scores remain inside this isolated test browser.
await buildAll();
await mkdir('.local/qa/design-states', { recursive: true });
const server = serve(0); await once(server, 'listening');
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const kinds = ['hint', 'rotate', 'refresh', 'bomb', 'bulldozer'];
const errors = [], captures = [];
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(chrome) ? chrome : undefined), headless: true });
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(`HTTP ${response.status()}: ${response.url()}`); });
  await page.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
  // layers=off: every drawing goes straight to the screen canvas, where this smoke records it (src/ui/bake.ts caches some off-screen).
  await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1&home=0&stamina=free&unlock=all&test=off&layers=off`);
  await page.waitForFunction(() => (window.__game?.assets?.ready && !window.__game.booting));
  const read = () => page.evaluate(() => {
    const g = window.__game;
    const state = structuredClone(g.state); if (state.level) delete state.level.timeRemainingMs;
    return { state, remainingMs: g.state.level?.timeRemainingMs, overlay: g.overlay, kind: g.acquireKind, economy: g.economy,
      settlement: g.settlement, vibration: g.feedbackEnabled, loading: g.rankingLoading, ranking: g.rankingResult };
  });
  const text = () => page.evaluate(() => {
    const g = window.__game, values = [], original = g.ctx.fillText;
    g.ctx.fillText = function (value, ...args) { values.push(String(value)); return original.call(this, value, ...args); };
    try { g.draw(); } finally { g.ctx.fillText = original; }
    return values;
  });
  const click = async (method, index = 0) => {
    const point = await page.evaluate(({ method, index }) => {
      const g = window.__game, bounds = document.querySelector('canvas').getBoundingClientRect();
      const value = g[method](), r = Array.isArray(value) ? value[index] : value;
      if (!r) throw new Error(`Missing ${method}[${index}]`);
      return { x: bounds.left + g.offsetX + (r.x + r.w / 2) * g.scale,
        y: bounds.top + (r.y + r.h / 2) * g.scale };
    }, { method, index });
    assert.ok(point.x >= 0 && point.x <= 390 && point.y >= 0 && point.y <= 844, `${method} is visible`);
    await page.mouse.click(point.x, point.y);
  };
  const capture = async name => {
    await page.evaluate(() => { const g = window.__game; g.toast.at = 0; g.draw(); });
    const file = `.local/qa/design-states/${name}.png`;
    await page.screenshot({ path: file }); captures.push({ name, file, state: await read() });
  };
  const start = async definition => {
    await page.evaluate(id => {
      const g = window.__game; g.overlay = null; g.startLevel(id); g.overlay = null; g.toast.at = 0; g.draw();
    }, definition.id);
    assert.equal((await read()).state.level.id, definition.id);
  };
  const assertGameplay = async (endless = false) => {
    await page.evaluate(() => {
      const g = window.__game; g.state.score = 12340; g.economy.coins = 56780;
      g.particles = []; g.clearFx = null; g.placeFx = null; g.gainFx = null; g.toast.at = 0; g.draw();
    });
    const values = await text();
    if (endless) {
      // Endless shows score and best (user decision 2026-11-17; B P04: the score plate and "最高分 N" beside it); balances and ratings stay hidden.
      assert.ok(values.some(value => /^\d+$/.test(value)) && values.some(value => value.startsWith('最高分 ')), 'endless header shows score and best');
      assert.ok(!values.some(value => /金币|评级/.test(value)), 'endless hides balances and ratings');
      assert.ok(!values.some(value => /56780/.test(value.replaceAll(',', ''))), 'coin balance is not drawn');
      return;
    }
    assert.ok(!values.some(value => /分数|最高分|金币|评级/.test(value)), 'campaign gameplay hides scoring and balances');
    assert.ok(!values.some(value => /12340|56780/.test(value.replaceAll(',', ''))), 'hidden score and balance are not drawn as bare numbers');
  };
  await assertGameplay(true); await capture('endless-playing');
  for (const mechanic of ['lines', 'bombs', 'crates', 'gems', 'steel', 'colors', 'combo', 'mixed']) {
    const definition = LEVELS.find(level => level.mechanic === mechanic);
    await start(definition); await assertGameplay(); await capture(`campaign-${mechanic}`);
    await page.evaluate(() => { const g = window.__game; g.overlay = 'lesson'; g.draw(); });
    await capture(`lesson-${mechanic}`);
    const before = (await read()).state;
    await click('lessonButton');
    assert.equal((await read()).overlay, null); assert.deepEqual((await read()).state, before);
  }
  let before = await read();
  await click('settingsButton'); await capture('settings-vibration-on');
  await click('settingsButtons', 0); assert.equal((await read()).vibration, !before.vibration);
  await capture('settings-vibration-off'); await click('settingsButtons', 1);
  assert.deepEqual((await read()).state, before.state, 'settings preserve the real board');
  for (const [index, kind] of kinds.entries()) {
    await page.evaluate(() => {
      const g = window.__game; g.economy.coins = 100; g.economy.inventory = { hint: 0, rotate: 0, refresh: 0, bomb: 0, bulldozer: 0 };
    });
    await click('dockButtons', index);
    assert.equal((await read()).kind, kind); assert.equal((await read()).overlay, 'acquire');
    assert.ok((await text()).some(value => value.includes(String(TOOL_PRICES[kind]))), `${kind} price is real config`);
    await capture(`acquire-${kind}`); await click('acquireButtons', 2);
  }
  await page.evaluate(() => { window.__game.economy.coins = 0; });
  await click('dockButtons'); before = await read(); await click('acquireButtons', 1);
  assert.deepEqual((await read()).economy, before.economy); assert.equal((await read()).overlay, 'acquire');
  await capture('acquire-insufficient'); await click('acquireButtons', 2);
  await page.evaluate(() => {
    window.__game.leaderboard = { load: () => new Promise(resolve => { window.__designRankFinish = resolve; }), submit: async () => ({ status: 'ready', entries: [] }) };
  });
  await page.evaluate(() => window.__game.openRanking());
  assert.equal((await read()).loading, true); await capture('ranking-loading');
  await page.evaluate(() => window.__designRankFinish({ status: 'ready', entries: [] }));
  await page.waitForFunction(() => !window.__game.rankingLoading); await capture('ranking-empty');
  for (const status of ['unconfigured', 'error', 'unsupported', 'ready']) {
    await page.evaluate(status => {
      const g = window.__game;
      g.leaderboard = { load: async () => ({ status, entries: status === 'ready' ? [
        { rank: 1, nickname: '测试玩家甲', score: 4321 }, { rank: 2, nickname: '测试玩家乙', score: 3210, isSelf: true },
      ] : [], message: `测试状态：${status}` }), submit: async () => ({ status: 'ready', entries: [] }) };
      void g.loadRanking();
    }, status);
    await page.waitForFunction(() => !window.__game.rankingLoading); await capture(`ranking-${status}`);
  }
  await click('rankingTabs', 1); await page.waitForFunction(() => !window.__game.rankingLoading);
  assert.ok((await text()).includes('好友榜')); await capture('ranking-friends'); await click('rankingButtons', 0);
  await page.evaluate(() => window.__game.openLevels());
  // The grass reaches every pixel of the screen at any scroll (user 2026-11-26: a strip of page showed below the tiles).
  const gaps = await page.evaluate(() => {
    const g = window.__game, art = g.pageArt, draw = art.draw, found = [];
    const top = g.clampMapScroll(1e9);
    for (let scroll = 0; scroll <= top; scroll += 23) {
      g.mapScroll = scroll; const tiles = [];
      art.draw = function (c, name, x, y, w, h) { if (name === 'map_tile') tiles.push([y, y + h]); return draw.apply(this, arguments); };
      try { g.draw(); } finally { art.draw = draw; }
      tiles.sort((a, b) => a[0] - b[0]);
      let reach = 0;
      for (const [from, to] of tiles) { if (from > reach + .5) break; reach = Math.max(reach, to); }
      if (reach < g.logicalH - .5) found.push({ scroll, reach });
    }
    return found;
  });
  assert.deepEqual(gaps, [], 'map tiles cover the whole screen at every scroll');
  // Numbers on the middle of their stone disc, locked or not (user 2026-11-26: locked ones sat left of centre for the
  // lock), and no progress sign over the map.
  const marks = await page.evaluate(() => {
    const g = window.__game, text = g.text, drawn = [], unlockAll = g.testUnlockAll;
    g.scrollMapTo(0);
    const read = () => { const words = []; g.text = function (w, x, y, ...rest) { words.push({ w: String(w), x, y }); return text.call(this, w, x, y, ...rest); }; try { g.draw(); } finally { delete g.text; } return words; };
    drawn.push(...read());
    g.testUnlockAll = false; drawn.push(...read().map(d => ({ ...d, locked: true }))); g.testUnlockAll = unlockAll; g.draw();
    return { drawn, rects: g.levelButtons().slice(0, 6) };
  });
  for (const locked of [false, true]) marks.rects.forEach((r, i) => {
    const number = marks.drawn.find(d => !!d.locked === locked && d.w === String(i + 1) && d.y > r.y && d.y < r.y + r.h);
    assert.ok(number && Math.abs(number.x - (r.x + r.w / 2)) < .5, `level ${i + 1}${locked ? ' (locked)' : ''}: number centred (${JSON.stringify(number)})`);
  });
  assert.ok(!marks.drawn.some(d => /已通关|\/600/.test(d.w)), 'no progress sign');
  // Nodes (user 2026-11-27): big stars across the rim instead of tiny ones, larger tags beside the disc, hard and boss
  // discs in their own colour, and a glow rather than a little flag on the current level (real progress, no test unlock).
  const nodeMarks = done => page.evaluate(([ids, done]) => {
    const g = window.__game, art = g.pageArt, fit = art.fit, tinted = g.tintedNode, text = g.text, proto = CanvasRenderingContext2D.prototype, radial = proto.createRadialGradient;
    const saved = { campaignProgress: g.campaignProgress, economy: g.economy, testUnlockAll: g.testUnlockAll, state: g.state }, fits = [], tints = [], words = [];
    let glows = 0;
    g.campaignProgress = { ...g.campaignProgress, completed: ids.slice(0, done) };
    g.economy = { ...g.economy, levels: Object.fromEntries(ids.slice(0, done).map((id, i) => [id, { stars: 1 + i % 3 }])) };
    g.testUnlockAll = false; g.state = { ...g.state, status: 'won' }; g.scrollMapTo(done);
    art.fit = function (c, name, x, y, w, h) { fits.push({ name, w, h }); return fit.apply(this, arguments); };
    g.tintedNode = function (sprite, tint, ...rest) { tints.push({ sprite, tint }); return tinted.call(this, sprite, tint, ...rest); };
    g.text = function (w, x, y, size, ...rest) { words.push({ w: String(w), x, y, size }); return text.call(this, w, x, y, size, ...rest); };
    proto.createRadialGradient = function () { glows++; return radial.apply(this, arguments); };
    try { g.draw(); } finally { art.fit = fit; delete g.tintedNode; delete g.text; proto.createRadialGradient = radial; Object.assign(g, saved); g.draw(); }
    return { fits, tints, words, glows, rects: g.levelButtons() };
  }, [LEVELS.map(level => level.id), done]);
  const at17 = await nodeMarks(16);
  const named = (m, name) => m.fits.filter(f => f.name === name);
  assert.ok(!named(at17, 'flag_current').length && at17.glows === 1, `the current level glows, no flag (${at17.glows} glows, ${named(at17, 'flag_current').length} flags)`);
  assert.ok(!named(at17, 'icon_star_on').length && !named(at17, 'icon_star_off').length, 'no tiny map stars');
  const stars = [...named(at17, 'star_on'), ...named(at17, 'star_off')];
  assert.ok(stars.length >= 9 && stars.every(f => f.w >= 20), `big stars: ${stars.map(f => f.w.toFixed(1)).join(' ')}`);
  assert.ok(named(at17, 'tag_hard').length && named(at17, 'tag_hard').every(f => f.w >= 100), 'larger hard tags');
  // The tag's words sit in the middle below their disc (centred on it, under its middle).
  const tagWords = at17.words.filter(w => w.w === '困难');
  assert.ok(tagWords.length && tagWords.every(w => w.size === 17 && at17.rects.some(r => Math.abs(w.x - (r.x + r.w / 2)) < .5 && w.y > r.y + r.h * .6 && w.y < r.y + r.h * 1.1)), `tags under the middle of their disc: ${JSON.stringify(tagWords)}`);
  assert.ok(at17.tints.some(t => t.sprite === 'node_hard' && t.tint === '#f7a07c') && at17.tints.some(t => t.sprite === 'node_hard_locked'), 'hard discs tinted, played or locked');
  // Opening the map (real progress): the current level in the middle of the view and no scrolling past it; level 1
  // keeps the map's foot, not the middle (user 2026-11-27, Sweet Triple's rule).
  for (const done of [16, 0]) {
    const opened = await page.evaluate(([ids, done]) => {
      const g = window.__game, saved = { campaignProgress: g.campaignProgress, testUnlockAll: g.testUnlockAll, state: g.state, overlay: g.overlay };
      g.campaignProgress = { ...g.campaignProgress, completed: ids.slice(0, done) }; g.testUnlockAll = false; g.state = { ...g.state, status: 'won' };
      g.overlay = null; g.openLevels();
      const view = g.mapView(), node = g.levelButtons()[done], result = { scroll: g.mapScroll, top: g.clampMapScroll(1e9), centre: node.y + node.h / 2, middle: view.y + view.h / 2 };
      g.scrollMapTo(done + 20); result.after = g.mapScroll;
      Object.assign(g, saved); g.draw();
      return result;
    }, [LEVELS.map(level => level.id), done]);
    assert.equal(opened.scroll, opened.top, `${done} done: opens at the furthest it goes`);
    assert.equal(opened.after, opened.top, `${done} done: no scrolling past the current level`);
    if (done) assert.ok(Math.abs(opened.centre - opened.middle) < .5, `the current level in the middle (${JSON.stringify(opened)})`);
    else assert.equal(opened.scroll, 0, 'level 1 keeps the foot of the map');
  }
  const atBoss = await nodeMarks(62);
  assert.ok(atBoss.tints.some(t => t.sprite === 'node_boss' && t.tint === '#c39be6') && atBoss.glows === 1, 'the boss disc in its own colour, glowing as the current level');
  assert.ok(named(atBoss, 'tag_boss').length && named(atBoss, 'tag_boss').every(f => f.w >= 108) && named(atBoss, 'crown').length, 'boss tag and crown');
  for (const index of [0, 62, 99]) {
    await page.evaluate(i => window.__game.scrollMapTo(i), index);
    await capture(`map-level-${index + 1}`);
  }
  const definition = LEVELS[0];
  for (const stars of [1, 2, 3]) {
    await start(definition);
    await page.evaluate(({ score }) => {
      const g = window.__game;
      g.economy = { ...g.economy, levels: {}, claimedRuns: [], doubledRuns: [], pendingDoubles: [] };
      for (const goal of g.levelDefinition.goals) {
        if (goal.kind === 'lines') g.state.lines = goal.target;
        else if (goal.kind === 'gems') g.state.level.collectedGems = goal.target;
        else if (goal.kind === 'color') g.state.level.clearedColors[goal.color] = goal.target;
      }
      g.state = { ...g.state, score, status: 'won' }; g.finishCampaignVictory();
      g.resultAt = Date.now() - 2000; g.particles = []; g.draw();
    }, { score: stars === 1 ? 0 : definition.starScores[stars - 1] });
    assert.equal((await read()).settlement.stars, stars); await capture(`campaign-win-${stars}-stars`);
  }
  // A win lists no goals (user 2026-11-27): the reward card follows the score plate, and the title sits on the middle
  // of the ribbon's band (its face, src/ui/page-faces.ts). A loss still lists them.
  const sheetParts = () => page.evaluate(() => {
    const g = window.__game, words = [], plates = [], text = g.text, nine = g.pageArt.nine;
    g.text = function (w, x, y, ...rest) { words.push({ w: String(w), x, y }); return text.call(this, w, x, y, ...rest); };
    g.pageArt.nine = function (c, name, x, y, w, h) { plates.push({ name, y, h }); return nine.apply(this, arguments); };
    try { g.draw(); } finally { delete g.text; g.pageArt.nine = nine; }
    // The ribbon's band middle (src/ui/page-faces.ts), where its title belongs.
    const b = g.resultLayout().b, art = g.state.status === 'won' ? 'ribbon_win' : 'ribbon_lose', size = g.pageArt.size(art), k = Math.min(300 / size.w, 84 / size.h);
    const ribbonY = g.pageArt.faceMiddle(art, b.y - 2 - size.h * k / 2, size.w * k, size.h * k, true);
    return { words, plates, b, ribbonY, goals: g.levelDefinition.goals.map(goal => g.goalName(goal.kind, goal.color)) };
  });
  const win = await sheetParts();
  const plateOf = name => win.plates.find(p => p.name === name);
  assert.ok(!plateOf('row_goal') && !win.words.some(w => win.goals.includes(w.w)), 'no goal rows on a win');
  assert.equal(plateOf('card_reward').y, plateOf('plate_score').y + plateOf('plate_score').h + 15, 'reward card right under the score');
  assert.equal(win.b.h, 484);
  assert.ok(Math.abs(win.words.find(w => w.w === '过关啦').y - win.ribbonY) < .5, 'title on the ribbon band');
  const lost = async () => page.evaluate(() => {
    const g = window.__game;
    g.overlay = null; g.state = { ...g.state, status: 'lost', tutorial: false, moves: 3,
      level: { ...g.state.level },
      board: Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => (x + y) % 2)),
      pieces: [{ id: 'blocked-square', color: 0, cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] }, null, null] };
    g.powerUses.revive = 0; g.resultAt = Date.now() - 2000; g.draw();
  });
  await start(definition); await lost(); await capture('campaign-loss-blocked');
  const loss = await sheetParts();
  assert.ok(loss.plates.some(p => p.name === 'row_goal'), 'a loss still lists the goals');
  assert.ok(Math.abs(loss.words.find(w => w.w === '挑战失败').y - loss.ribbonY) < .5, 'loss title on the ribbon band');
  if (!process.argv.includes('--overlays-only')) {
    const labels = await text();
    assert.ok(labels.includes('剩余方块都没有可放位置'), 'campaign failure comes from blocked placement');
    assert.ok(!labels.some(label => /时间|倒计时|步数已用尽/.test(label)), 'failure has no time or move-budget exhaustion message');
  }
  await lost(); await page.evaluate(() => { window.__game.powerUses.revive = 1; }); await capture('campaign-loss-revive-used');
  await page.evaluate(() => {
    const g = window.__game; g.state = { ...g.state, mode: 'endless', level: undefined, score: 4321 };
    g.bestScore = 5555; g.powerUses.revive = 0; g.draw();
  });
  await capture('endless-loss');
  assert.deepEqual(errors, []);
  await writeFile('.local/qa/design-states/results.json', JSON.stringify({ viewport: [390, 844], dpr: 2, captures, errors }, null, 2) + '\n');
  console.log(`Design state smoke passed: ${captures.length} live Canvas captures with real goals, settings, five acquisition dialogs, all ranking states, maps, one/two/three-star settlements and failure states.`);
} finally {
  await browser?.close(); await new Promise(resolve => server.close(resolve));
}
