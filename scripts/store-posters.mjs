/**
 * Google Play portrait store images (studio baseline 03 §9, 12-01): the subject is a real, high-resolution screen of
 * the game (about 80% of the image) under one big headline, with a little dressing (coins, sparkles from the game's
 * own art). No drawn boards. Step 1 captures the screens from the running game (real moves, a real drag, real clear
 * and blast effects); step 2 lays out each poster in Chrome at 1080×1920.
 *   node scripts/store-posters.mjs [--lang en] [--out .local/store-posters]
 * Headlines per language: scripts/store-poster-text.json. The capture viewport is 405×593 logical at 8/3, so the
 * screen is 1080×1581 and the headline band above it 339 px.
 */
import { chromium } from 'playwright';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';
import { LEVELS } from '../src/core/levels.ts';
import sharp from 'sharp';

const ATLAS = JSON.parse(readFileSync(new URL('../assets/ui/atlas.json', import.meta.url), 'utf8'));
const spriteCache = new Map();
/** One of the game's own sprites (assets/ui atlas) as a data URL. */
async function sprite(name) {
  if (!spriteCache.has(name)) {
    const f = ATLAS.frames[name];
    const png = await sharp(new URL(`../assets/ui/${f.atlas}`, import.meta.url).pathname).extract({ left: f.frame.x, top: f.frame.y, width: f.frame.w, height: f.frame.h }).png().toBuffer();
    spriteCache.set(name, `data:image/png;base64,${png.toString('base64')}`);
  }
  return spriteCache.get(name);
}

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const langs = (arg('--lang') ?? 'en').split(',');
const out = arg('--out') ?? '.local/store-posters';
const only = arg('--only')?.split(',');
const TEXT = JSON.parse(readFileSync(new URL('./store-poster-text.json', import.meta.url), 'utf8'));
const COMBO_FRAMES = [200, 300, 400, 500], COMBO_FRAME = Number(arg('--combo-frame') ?? 200);
const BOOSTER_FRAMES = [200, 240, 280], BOOSTER_FRAME = Number(arg('--booster-frame') ?? 240);
// Store order (owner 12-02, benchmark redo): drag (relax), combo, timed bombs, map, the yard; the booster (4) and the
// three-star win (5) are no longer used.
const ORDER = [2, 1, 6, 3, 7];
const VIEW = { width: 405, height: 593 }, SCALE = 8 / 3, BAND = 1920 - Math.round(593 * SCALE);
await buildAll();
const server = serve(0); await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
// A player some way in (levels 1–93 done, 94 next). Each scene its own level so the five images do not look alike
// (大总管 12-01): the combo on the crates level 94, the drag on 70 (stars: no crates, all five colours), the
// bulldozer on 64 (bombs). Colour-goal levels are avoided: their supply leans to one colour.
const playIndex = LEVELS.findIndex((level, i) => i >= 30 && level.mechanic === 'crates'), playLevel = LEVELS[playIndex];
const dragLevel = LEVELS[69], boosterLevel = LEVELS[63];
// Timed bombs (1.3.0) on level 205: timed bombs only, so they are the subject.
const timerLevel = LEVELS.find(level => level.number === 205);

/** In-page helpers: real moves by the game's own rules (commit), preferring ones that clear or fill. */
const HELPERS = `
window.__fits = (board, piece, x, y) => piece.cells.every(c => x + c.x >= 0 && y + c.y >= 0 && x + c.x < 8 && y + c.y < 8 && board[y + c.y][x + c.x] === 0);
window.__lines = (board, piece, x, y) => {
  const b = board.map(row => row.slice()); piece.cells.forEach(c => { b[y + c.y][x + c.x] = 1; });
  let n = 0; for (let r = 0; r < 8; r++) if (b[r].every(v => v)) n++; for (let c = 0; c < 8; c++) if (b.every(row => row[c])) n++; return n;
};
window.__moves = (wantClear) => {
  const g = window.__game, list = [];
  g.state.pieces.forEach((piece, index) => { if (!piece) return; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (window.__fits(g.state.board, piece, x, y)) list.push({ index, x, y, lines: window.__lines(g.state.board, piece, x, y), cells: piece.cells.length }); });
  return list;
};`;

async function openGame(lang) {
  const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: SCALE });
  await page.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
  await page.goto(`${base}/?debug=1&test=off&device=plain&ads=off&lang=${lang}`);
  await page.waitForFunction(() => window.__game && !window.__game.booting && window.__game.assets?.ready);
  if (['zh-Hans', 'zh-Hant', 'ja', 'ko'].includes(lang)) await page.waitForFunction(() => [...document.fonts].some(f => f.status === 'loaded'), null, { timeout: 8000 }).catch(() => undefined);
  await page.addScriptTag({ content: HELPERS });
  await page.evaluate(ids => {
    const g = window.__game;
    g.saveCampaign({ ...g.campaignProgress, completed: ids });
    g.saveEconomy({ ...g.economy, coins: 1260, inventory: { hint: 3, rotate: 3, refresh: 3, bomb: 2, bulldozer: 1 }, levels: Object.fromEntries(ids.map((id, i) => [id, { stars: i % 4 === 3 ? 2 : 3, bestScore: 900 }])) });
  }, LEVELS.slice(0, playIndex).map(l => l.id));
  return page;
}
const startPlay = (page, level = playLevel) => page.evaluate(id => { const g = window.__game; g.overlay = null; g.startLevel(id); g.overlay = null; g.screen = 'game'; }, level.id);
/**
 * Real moves that build a full, colourful board without clearing: each move favours rows and columns that are nearly
 * full (so later moves clear several at once) and keeps every piece left in the tray placeable (no grey pieces).
 */
const fill = (page, count) => page.evaluate(count => {
  const g = window.__game;
  const dense = board => { let s = 0; for (let r = 0; r < 8; r++) { const n = board[r].filter(Boolean).length; s += n * n; } for (let c = 0; c < 8; c++) { const n = board.filter(row => row[c]).length; s += n * n; } return s; };
  for (let i = 0; i < count && g.state.status === 'playing'; i++) {
    const moves = window.__moves().filter(m => m.lines === 0);
    if (!moves.length) break;
    let best = null;
    for (const m of moves) {
      const b = g.state.board.map(row => row.slice()); g.state.pieces[m.index].cells.forEach(c => { b[m.y + c.y][m.x + c.x] = 1; });
      const rest = g.state.pieces.filter((p, j) => p && j !== m.index);
      if (!rest.every(p => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (window.__fits(b, p, x, y)) return true; return false; })) continue;
      const score = dense(b) + Math.random() * 24;
      if (!best || score > best.score) best = { ...m, score };
    }
    if (!best) break;
    g.commit(best);
  }
}, count);
/** Every piece in the tray has somewhere to go (none drawn grey). */
const allFit = page => page.evaluate(() => { const g = window.__game; return g.state.pieces.every(p => !p || [...Array(64).keys()].some(k => window.__fits(g.state.board, p, k % 8, Math.floor(k / 8)))); });
const settle = async page => { await page.waitForTimeout(900); await page.evaluate(() => { const g = window.__game; g.toast.at = 0; g.draw(); }); };

async function capture(lang, dir) {
  const shots = {};
  const page = await openGame(lang);
  const want = n => !only || only.includes(String(n));
  // 2. A piece in the hand over the board, its landing shown and the line it completes lit (a real drag).
  if (want(2)) {
    // Play move by move; the first moment with a fresh tray of three (all placeable), at least 5 moves in, and a piece
    // that completes a line is the one shown in the hand.
    const ready = () => page.evaluate(() => {
      const g = window.__game;
      if (g.state.status !== 'playing' || g.state.pieces.slice(0, 3).filter(Boolean).length < 2) return null;
      if (!g.state.pieces.every(p => !p || [...Array(64).keys()].some(k => window.__fits(g.state.board, p, k % 8, Math.floor(k / 8))))) return null;
      if (g.state.board.flat().filter(Boolean).length < 38) return null;
      const moves = window.__moves().filter(m => m.lines >= 1 && m.cells >= 2);
      if (!moves.length) return null;
      moves.sort((a, b) => b.lines - a.lines || b.cells - a.cells); return moves[0];
    });
    for (let attempt = 0; attempt < 120 && !shots[2]; attempt++) {
      await startPlay(page, dragLevel);
      let target = null;
      for (let step = 0; step < 40 && !target; step++) {
        target = await ready();
        if (!target) {
          const before = await page.evaluate(() => window.__game.state.moves); await fill(page, 1);
          // Nowhere to go without clearing: play a clearing move (as a player would) and carry on.
          if (await page.evaluate(b => window.__game.state.moves === b, before)) {
            const moved = await page.evaluate(() => { const g = window.__game, m = window.__moves(); if (!m.length || g.state.status !== 'playing') return false; g.commit(m[Math.floor(Math.random() * m.length)]); return true; });
            if (!moved) break;
            await page.waitForTimeout(500);
          }
        }
      }
      if (process.env.POSTER_DEBUG) console.error('drag', attempt, JSON.stringify(target), await page.evaluate(() => window.__game.state.board.flat().filter(Boolean).length));
      if (!target) continue;
      await settle(page);
      const geo = await page.evaluate(({ index }) => {
        const g = window.__game, c = document.querySelector('canvas').getBoundingClientRect(), s = g.slots[index], piece = g.state.pieces[index];
        const w = Math.max(...piece.cells.map(p => p.x)) + 1, h = Math.max(...piece.cells.map(p => p.y)) + 1;
        return { left: c.left + g.offsetX, top: c.top + g.offsetY, scale: g.scale, slot: { x: s.x + s.w / 2, y: s.y + s.h / 2 }, board: g.board, cell: g.cell, w, h };
      }, target);
      const px = (x, y) => [geo.left + x * geo.scale, geo.top + y * geo.scale];
      // Mouse drag: the piece's top-left sits where the finger is minus half the piece and a 0.35-cell lift.
      const fx = geo.board.x + (target.x + geo.w / 2) * geo.cell, fy = geo.board.y + (target.y + geo.h / 2 + .35) * geo.cell;
      await page.mouse.move(...px(geo.slot.x, geo.slot.y)); await page.mouse.down();
      await page.mouse.move(...px((geo.slot.x + fx) / 2, (geo.slot.y + fy) / 2), { steps: 6 });
      await page.mouse.move(...px(fx, fy), { steps: 6 });
      const hit = await page.evaluate(t => { const gh = window.__game.ghost; return !!gh && gh.x === t.x && gh.y === t.y && gh.index === t.index; }, target);
      if (hit) { await page.waitForTimeout(450); await page.screenshot({ path: shots[2] = path.join(dir, 'raw-2.png') }); }
      await page.mouse.up(); await page.waitForTimeout(300);
    }
  }
  // 1. The moment a move clears two or more lines at once (the clear burst and praise on screen).
  if (want(1)) {
    for (let attempt = 0; attempt < 40 && !shots[1]; attempt++) {
      await startPlay(page); await fill(page, 6 + attempt % 6); await settle(page);
      for (let step = 0; step < 40 && !shots[1]; step++) {
        const next = await page.evaluate(() => {
          const g = window.__game; if (g.state.status !== 'playing') return 'over';
          const moves = window.__moves(); if (!moves.length) return 'over';
          const multi = moves.filter(m => m.lines >= 2);
          if (multi.length) { window.__realNow = Date.now; window.__t0 = Date.now(); g.commit(multi.sort((a, b) => b.lines - a.lines)[0]); return 'multi'; }
          return 'stuck';
        });
        if (next === 'over') break;
        if (next === 'stuck') {
          const before = await page.evaluate(() => window.__game.state.moves); await fill(page, 1);
          if (await page.evaluate(b => window.__game.state.moves === b, before)) {
            const moved = await page.evaluate(() => { const g = window.__game, m = window.__moves(); if (!m.length || g.state.status !== 'playing') return false; g.commit(m[Math.floor(Math.random() * m.length)]); return true; });
            if (!moved) break;
          }
          await page.waitForTimeout(450); continue;
        }
        if (next === 'multi') {
          // Clock held at fixed moments after the move (as for the bulldozer): the same instant in every language.
          for (const ms of COMBO_FRAMES) {
            await page.evaluate(ms => { Date.now = () => window.__t0 + ms; window.__game.draw(); }, ms);
            await page.screenshot({ path: path.join(dir, `raw-1-${ms}.png`) });
          }
          await page.evaluate(() => { Date.now = window.__realNow; });
          shots[1] = path.join(dir, `raw-1-${COMBO_FRAME}.png`);
        } else await page.waitForTimeout(450);
      }
    }
  }
  // 6. Timed bombs (1.3.0): one on its last placement (red ring flashing), a stone where another went off, and the hand
  // bringing the block that completes its line (a real drag). Placements that clear nothing let the counts run down.
  if (want(6)) {
    // 大总管 12-01: the timed bombs are the subject — two of them, in the middle-lower board with one cell between, the
    // one on its last move flashing; only three stones, together (one bomb that went off) as the contrast.
    // Level 205 must be open; the map scene after this one shows the player at 94 again.
    const progress = ids => page.evaluate(ids => { const g = window.__game; g.saveCampaign({ ...g.campaignProgress, completed: ids }); }, ids);
    await progress(LEVELS.slice(0, timerLevel.number - 1).map(l => l.id));
    // A natural game almost never shows two bombs on the board, one small stone patch and a save for the urgent one at
    // the same moment (300 games: none). So the board is played for real, then arranged in the running game: the two
    // bombs in the middle-lower board one cell apart, three stones together near the top (one bomb gone off), and the
    // urgent bomb's row left open exactly where a block in the tray fits; the drag and the frame are real.
    const stage = () => page.evaluate(() => {
      const g = window.__game, st = g.state, rnd = () => 1 + Math.floor(Math.random() * 5);
      if (st.status !== 'playing') return null;
      const row = 5, timers = [{ x: 2, y: row, left: 1 }, { x: 4, y: row, left: 4 }];
      for (let i = 0; i < 3; i++) {
        const piece = st.pieces[i];
        if (!piece) continue;
        const w = Math.max(...piece.cells.map(c => c.x)) + 1, h = Math.max(...piece.cells.map(c => c.y)) + 1;
        const bottom = piece.cells.filter(c => c.y === h - 1).map(c => c.x);
        if (w > 3 || h > 3 || bottom.length < 2) continue;
        const px = 8 - w, py = row - (h - 1);
        const cells = piece.cells.map(c => ({ x: px + c.x, y: py + c.y }));
        if (cells.some(c => c.x <= 4 && c.y === row)) continue;
        const b = st.board.map(r => r.map(v => (v === 9 ? 0 : v)));
        for (let x = 0; x < 8; x++) b[row][x] = cells.some(c => c.x === x && c.y === row) ? 0 : (b[row][x] >= 1 && b[row][x] <= 5 ? b[row][x] : rnd());
        for (const c of cells) b[c.y][c.x] = 0;
        // No other line may be one block from full by accident, and the piece must not complete anything but the row.
        for (const [x, y] of [[5, 1], [6, 1], [6, 2]]) b[y][x] = 9;
        for (const t of timers) if (!(b[t.y][t.x] >= 1 && b[t.y][t.x] <= 5)) b[t.y][t.x] = rnd();
        st.board = b; st.level.timers = timers.map(t => ({ ...t }));
        return { index: i, x: px, y: py };
      }
      return null;
    });
    for (let attempt = 0; attempt < 40 && !shots[6]; attempt++) {
      // Each restart spends stamina; keep it topped up so every attempt really starts the level.
      await page.evaluate(() => { const g = window.__game; g.meta.stamina = 5; g.state.status = 'lost'; });
      await startPlay(page, timerLevel);
      // Real moves first: a lived-in, colourful board of about 24–30 blocks.
      for (let step = 0; step < 14; step++) {
        if (await page.evaluate(() => window.__game.state.board.flat().filter(Boolean).length >= 26)) break;
        const before = await page.evaluate(() => window.__game.state.moves); await fill(page, 1);
        if (await page.evaluate(b => window.__game.state.moves === b, before)) break;
      }
      await page.waitForTimeout(600);
      const target = await stage();
      const ok = target && await page.evaluate(t => {
        const g = window.__game, st = g.state, piece = st.pieces[t.index];
        if (!window.__fits(st.board, piece, t.x, t.y)) return false;
        const b = st.board.map(r => r.slice()); piece.cells.forEach(c => { b[t.y + c.y][t.x + c.x] = 1; });
        const rows = b.filter(r => r.every(Boolean)).length, cols = [...Array(8).keys()].filter(x => b.every(r => r[x])).length;
        // A colourful board: four colours or more, none over 40%.
        const colours = st.board.flat().filter(v => v >= 1 && v <= 5), counts = [1, 2, 3, 4, 5].map(c => colours.filter(v => v === c).length);
        if (counts.filter(Boolean).length < 4 || Math.max(...counts) > colours.length * .4) return false;
        return rows === 1 && cols === 0 && b[5].every(Boolean) && st.pieces.every(p => !p || [...Array(64).keys()].some(k => window.__fits(st.board, p, k % 8, Math.floor(k / 8))));
      }, target);
      if (process.env.POSTER_DEBUG) console.error('timer', attempt, JSON.stringify(target), ok, await page.evaluate(() => [window.__game.state.level?.id, window.__game.state.status, window.__game.state.board.flat().filter(Boolean).length]));
      if (!ok) continue;
      await page.evaluate(() => { const g = window.__game; g.particles = []; g.invalidate(); g.draw(); });
      await settle(page);
      const geo = await page.evaluate(({ index }) => {
        const g = window.__game, c = document.querySelector('canvas').getBoundingClientRect(), s = g.slots[index], piece = g.state.pieces[index];
        const w = Math.max(...piece.cells.map(p => p.x)) + 1, h = Math.max(...piece.cells.map(p => p.y)) + 1;
        return { left: c.left + g.offsetX, top: c.top + g.offsetY, scale: g.scale, slot: { x: s.x + s.w / 2, y: s.y + s.h / 2 }, board: g.board, cell: g.cell, w, h };
      }, target);
      const px = (x, y) => [geo.left + x * geo.scale, geo.top + y * geo.scale];
      const fx = geo.board.x + (target.x + geo.w / 2) * geo.cell, fy = geo.board.y + (target.y + geo.h / 2 + .35) * geo.cell;
      await page.mouse.move(...px(geo.slot.x, geo.slot.y)); await page.mouse.down();
      await page.mouse.move(...px((geo.slot.x + fx) / 2, (geo.slot.y + fy) / 2), { steps: 6 });
      await page.mouse.move(...px(fx, fy), { steps: 6 });
      const hit = await page.evaluate(t => { const gh = window.__game.ghost; return !!gh && gh.x === t.x && gh.y === t.y && gh.index === t.index; }, target);
      if (hit) {
        await page.waitForTimeout(450);
        // The clock held on a moment of the last-move flash (bright red, digit large) with the tile barely shaken.
        await page.evaluate(() => {
          window.__realNow = Date.now; let t = Math.ceil(Date.now() / 10) * 10;
          while (!(Math.sin(t / 90) > .97 && Math.abs(Math.sin(t / 37)) < .25)) t += 1;
          Date.now = () => t; window.__game.draw();
        });
        await page.screenshot({ path: shots[6] = path.join(dir, 'raw-6.png') });
        await page.evaluate(() => { Date.now = window.__realNow; });
        const [hx, hy] = px(fx, fy);
        shots.hand6 = { x: hx * SCALE, y: hy * SCALE };
      }
      await page.mouse.up(); await page.waitForTimeout(300);
    }
    await progress(LEVELS.slice(0, playIndex).map(l => l.id));
  }
  // 3. The level map, a player some way in.
  if (want(3)) {
    // No level under way (an earlier scene leaves one playing): the map then shows the player's next level (94) and
    // its button says so, instead of continuing the scene before.
    await page.evaluate(() => { const g = window.__game; g.state.status = 'lost'; g.goHome(); g.overlay = null; g.openLevels(); g.invalidate(); });
    await settle(page); await page.screenshot({ path: shots[3] = path.join(dir, 'raw-3.png') });
  }
  // 4. A booster at work: the bulldozer clearing the bottom rows of a crowded board (its toast hidden, 大总管 12-01).
  if (want(4)) {
    for (let attempt = 0; attempt < 40; attempt++) {
      await startPlay(page, boosterLevel); await fill(page, 9 + attempt % 6); await settle(page);
      const ok = await page.evaluate(() => { const g = window.__game, b = g.state.board; return b.slice(5).flat().filter(Boolean).length >= 14 && g.state.pieces.slice(0, 3).filter(Boolean).length >= 2; });
      if (ok && await allFit(page)) break;
    }
    // The game's effects run on Date.now(): the clock is held at fixed moments after the bulldozer starts, so every
    // language gets the same instant (the machine's own screenshot latency no longer decides it).
    await page.evaluate(() => { window.__realNow = Date.now; window.__t0 = Date.now(); window.__game.openPower('bulldozer'); });
    for (const ms of BOOSTER_FRAMES) {
      await page.evaluate(ms => { const g = window.__game; Date.now = () => window.__t0 + ms; g.toast.at = 0; g.powerMessage = ''; g.draw(); }, ms);
      await page.screenshot({ path: path.join(dir, `raw-4-${ms}.png`) });
    }
    await page.evaluate(() => { Date.now = window.__realNow; });
    shots[4] = path.join(dir, `raw-4-${BOOSTER_FRAME}.png`);
  }
  // 5. A three-star win with its coins and the three-star chest.
  if (want(5)) {
    await page.evaluate(id => {
      const g = window.__game; g.overlay = null; g.startLevel(id); g.overlay = null; g.screen = 'game';
      for (const goal of g.levelDefinition.goals) { if (goal.kind === 'lines') g.state.lines = goal.target; else if (goal.kind === 'crates') g.state.level.crates = goal.target; else if (goal.kind === 'gems') g.state.level.gems = goal.target; }
      g.economy = { ...g.economy, levels: { ...g.economy.levels, [g.levelDefinition.id]: undefined }, claimedRuns: [], doubledRuns: [], pendingDoubles: [] };
      g.state = { ...g.state, score: g.levelDefinition.starScores[2] + 120, status: 'won' }; g.finishCampaignVictory(); g.resultAt = Date.now() - 4000; g.particles = [];
    }, playLevel.id);
    await settle(page); await page.screenshot({ path: shots[5] = path.join(dir, 'raw-5.png') });
  }
  // 7. The yard (1.4, docs/YARD.md §8.3): a player's own mix, every spot decorated with the wall set in, the whole yard
  // on the page (its art loads when the yard opens).
  if (want(7)) {
    await page.evaluate(() => {
      const g = window.__game, placed = { rest: 'c', tree: 'a', tea: 'b', flower: 'a', water: 'a', wall: 'b', pavilion: 'b' };
      const yard = { owned: Object.entries(placed).map(([k, v]) => `${k}.${v}`), placed, claimed: [...Object.keys(placed), 'all'] };
      g.saveEconomy({ ...g.economy, coins: 3260, yard }); g.goHome(); g.openYard();
    });
    await page.waitForFunction(() => { const g = window.__game; return g.pageArt.has('yard_plot_wall_b') && g.pageArt.has('yard_piece_pavilion_b') && !g.pageArt.pending; }, null, { timeout: 15000 });
    await settle(page); await page.screenshot({ path: shots[7] = path.join(dir, 'raw-7.png') });
  }
  await page.close();
  return shots;
}

async function compose(lang, dir, shots) {
  const text = TEXT[lang] ?? TEXT.en;
  // Nunito Black (OFL, Google Fonts) for the headline, kept outside the repo in .local/poster-fonts; inlined.
  const fontDir = '.local/poster-fonts';
  // Chinese, Japanese, Korean and Thai headlines: Noto Sans <script> Black cut to the headline's characters (Google Fonts
  // `text=` subset, .local/poster-fonts/<lang>.woff2).
  const own = existsSync(`${fontDir}/${lang}.woff2`) ? `@font-face{font-family:Title;font-weight:900;src:url(data:font/woff2;base64,${readFileSync(`${fontDir}/${lang}.woff2`).toString('base64')})}` : '';
  const fontCss = own + (existsSync(`${fontDir}/nunito.css`) ? readFileSync(`${fontDir}/nunito.css`, 'utf8').replace(/url\((nunito-\d+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${readFileSync(path.join(fontDir, f)).toString('base64')})`) : '');
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  for (const [n, file] of Object.entries(shots).filter(([key]) => /^\d+$/.test(key))) {
    const shot = 'data:image/png;base64,' + readFileSync(file).toString('base64');
    // 12-02 benchmark redo (docs/store/benchmark-block-blast.md): one brand plate behind every poster (mint-teal, clay
    // tiles, a cream wave at the bottom), the real screen a little smaller in a cream frame, a big clay piece breaking
    // out of the frame, a short headline. Kit art from the art_gen round, cut out in $ART_ROOT/brand/bb-redo/kit.
    const pop = POP[n], k = SHOT.w / 1080, hand = shots[`hand${n}`];
    await page.setContent(`<!doctype html><html><head><style>${fontCss}
      html,body{margin:0;width:1080px;height:1920px;overflow:hidden}
      body{background:${KIT.bg ? `url(${KIT.bg}) center/cover` : 'linear-gradient(180deg,#0e6b63 0%,#2fae9b 45%,#57cdb4 100%)'};font-family:Title,Nunito,'Noto Sans CJK SC',sans-serif;position:relative}
      .band{position:absolute;left:0;top:0;width:1080px;height:${SHOT.y}px;display:flex;align-items:center;justify-content:center;padding:0 70px;box-sizing:border-box}
      h1{margin:0;text-align:center;color:#fff;font-weight:900;font-size:${text.size ?? 150}px;line-height:1.02;letter-spacing:.5px;
         -webkit-text-stroke:18px #0a4d47;paint-order:stroke fill;text-shadow:0 9px 0 #073a35,0 16px 26px rgba(4,40,36,.4)}
      .shot{position:absolute;left:${SHOT.x}px;top:${SHOT.y}px;width:${SHOT.w}px;height:${SHOT.h}px;border-radius:44px;overflow:hidden;
            box-shadow:0 0 0 12px #fff4e6,0 0 0 15px rgba(10,77,71,.25),0 30px 50px rgba(4,40,36,.45)}
      .shot img{width:100%;height:100%;display:block}
      .fx{position:absolute;pointer-events:none}
    </style></head><body>
      <div class="band"><h1 data-one="${text.titles[n - 1].includes('<br>') ? '' : text.titles[n - 1].replace(/"/g, '&quot;')}">${twoLines(text.titles[n - 1])}</h1></div>
      <div class="shot"><img src="${shot}"></div>
      ${hand ? `<img class="fx" src="${await sprite('tutorial_hand')}" style="left:${Math.round(SHOT.x + (hand.x - 50) * k)}px;top:${Math.round(SHOT.y + (hand.y - 6) * k)}px;width:${Math.round(150 * k)}px;height:${Math.round(192 * k)}px;filter:drop-shadow(0 8px 8px rgba(4,40,36,.35))">` : ''}
      ${pop?.burst && KIT.burst ? `<img class="fx" src="${KIT.burst}" style="left:${pop.burst.x}px;top:${pop.burst.y}px;width:${pop.burst.w}px;height:${pop.burst.w}px">` : ''}
      ${pop && KIT[pop.piece] ? `<img class="fx" src="${KIT[pop.piece]}" style="left:${pop.x}px;top:${pop.y}px;width:${pop.w}px;height:${pop.w}px;transform:rotate(${pop.r}deg);filter:drop-shadow(0 22px 18px rgba(4,40,36,.45))">` : ''}
      <script>document.body.dataset.ready = '1';</script></body></html>`);
    await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 8000 }).catch(() => undefined);
    await page.evaluate(() => document.fonts.ready);
    // At most two lines inside the band: shrink the headline until it fits (long German, French, Spanish lines).
    await page.evaluate(band => {
      const h = document.querySelector('h1'); let size = parseFloat(getComputedStyle(h).fontSize);
      // A short title (no forced break) stays on one line when it fits at 124 px or more.
      if (h.dataset.one) {
        const two = h.innerHTML; h.innerHTML = `<span style="white-space:nowrap">${h.dataset.one}</span>`;
        const fit = size * 940 / h.firstChild.getBoundingClientRect().width;
        if (fit >= 124) { size = Math.min(size, Math.floor(fit)); h.style.fontSize = size + 'px'; } else h.innerHTML = two;
      }
      while (size > 48 && (h.scrollWidth > 940 || h.getBoundingClientRect().height > Math.min(band - 60, size * 1.02 * 2 + 4))) { size -= 2; h.style.fontSize = size + 'px'; }
    }, SHOT.y);
    const place = ORDER.indexOf(Number(n));
    await page.screenshot({ path: path.join(dir, place >= 0 ? `P${place + 1}_1080x1920.png` : `unused-${n}_1080x1920.png`) });
  }
  await page.close();
}
/** Two headline lines: split at the first comma (Latin ", ", CJK "，"), else at the space nearest the middle; a title
 * with neither (Japanese, some Thai) stays on one line. */
function twoLines(title) {
  if (title.includes('<br>')) return title;
  const comma = title.search(/, |，|、/);
  if (comma > 0) return `${title.slice(0, comma + 1)}<br>${title.slice(comma + (title[comma] === ',' ? 2 : 1))}`;
  const spaces = [...title.matchAll(/ /g)].map(m => m.index);
  // No comma or space (Japanese, Thai): one line, shrunk to fit, never broken inside a word.
  if (!spaces.length) return `<span style="white-space:nowrap">${title}</span>`;
  const mid = spaces.reduce((a, b) => Math.abs(b - title.length / 2) < Math.abs(a - title.length / 2) ? b : a);
  return `${title.slice(0, mid)}<br>${title.slice(mid + 1)}`;
}
/** Where the real screen sits on the 1080 x 1920 poster (the headline above it, the plate's cream wave below). */
const SHOT = { x: 80, y: 400, w: 920, h: Math.round(920 * 1581 / 1080) };
/** The clay piece breaking out of each poster's frame (and the combo's burst behind the screen). */
const POP = {
  // At the left or right edge between the board and the dock, mostly in the plate's margin: they cover only the scenery
  // at the screen's side (x < 225 or > 915 on the poster), never the board, the tray, the dock or a button.
  2: { piece: 'L_red', x: -60, y: 1150, w: 290, r: -14 },
  1: { piece: 'O_yellow', x: 850, y: 1330, w: 250, r: 12, burst: { x: 800, y: 1240, w: 420 } },
  6: { piece: 'T_purple', x: -70, y: 1210, w: 300, r: -10 },
  3: { piece: 'I_blue', x: 880, y: 1100, w: 300, r: 70 },
  7: { piece: 'S_green', x: -70, y: 1180, w: 290, r: -14 },
};
/** The kit's cut-outs as data URLs (missing ones are left out, so the layout can be tried before the art is in). */
const KIT_DIR = path.join(process.env.ART_ROOT || '/home/dev/block-art', 'brand/bb-redo/kit');
const kitFile = name => { const f = path.join(KIT_DIR, `${name}.png`); return existsSync(f) ? `data:image/png;base64,${readFileSync(f).toString('base64')}` : null; };
const KIT = { bg: kitFile('bg'), burst: kitFile('burst'), ...Object.fromEntries(['L_red', 'T_purple', 'I_blue', 'S_green', 'O_yellow'].map(p => [p, kitFile(p)])) };

try {
  for (const lang of langs) {
    const dir = path.join(out, lang); mkdirSync(dir, { recursive: true });
    const shots = await capture(lang, dir);
    await compose(lang, dir, shots);
    writeFileSync(path.join(dir, 'shots.json'), JSON.stringify(shots, null, 1));
    console.log(lang, Object.keys(shots).join(','));
  }
} finally { await browser.close(); server.close(); }
