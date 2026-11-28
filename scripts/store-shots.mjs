/**
 * Google Play phone screenshots (docs/STORE_LISTING.md): 1080×1920 PNGs of the real game in every language — the home
 * screen, the level map, a level in play right after a real clear, a three-star win and the shop. The play shot comes
 * from real moves (the game's own commit, preferring moves that clear lines), not a drawn-up board.
 *   node scripts/store-shots.mjs [--lang en,zh-Hans] [--out .local/store-shots]
 */
import { chromium } from 'playwright';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';
import { LEVELS } from '../src/core/levels.ts';
import { LOCALES } from '../src/i18n/index.ts';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const langs = arg('--lang')?.split(',') ?? LOCALES.map(l => l.code);
const out = arg('--out') ?? '.local/store-shots';
await buildAll();
const server = serve(0); await once(server, 'listening');
const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
// 405×720 logical at 8/3 = 1080×1920, Play's usual phone size (9:16).
const VIEW = { width: 405, height: 720 }, SCALE = 8 / 3;
// A player some way in, now on the first crates level after level 30 (the next one to play, so it is open).
const playIndex = Math.max(30, LEVELS.findIndex((level, i) => i >= 30 && level.mechanic === 'crates')), done = playIndex, playLevel = LEVELS[playIndex];
let count = 0;
try {
  for (const lang of langs) {
    const dir = path.join(out, lang); mkdirSync(dir, { recursive: true });
    const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: SCALE });
    await page.addInitScript(() => localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'));
    await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1&test=off&device=plain&lang=${lang}`);
    await page.waitForFunction(() => window.__game && !window.__game.booting && window.__game.assets?.ready);
    if (['zh-Hans', 'zh-Hant', 'ja', 'ko'].includes(lang)) await page.waitForFunction(() => [...document.fonts].some(f => f.status === 'loaded'), null, { timeout: 8000 }).catch(() => undefined);
    // A player 30 levels in, stars earned, some coins.
    await page.evaluate(ids => {
      const g = window.__game;
      g.saveCampaign({ ...g.campaignProgress, completed: ids });
      g.saveEconomy({ ...g.economy, coins: 1260, levels: Object.fromEntries(ids.map((id, i) => [id, { stars: i % 4 === 3 ? 2 : 3, bestScore: 900 }])) });
    }, LEVELS.slice(0, done).map(l => l.id));
    const shot = async (name, setup) => {
      await page.evaluate(`(${setup})(window.__game)`);
      await page.waitForTimeout(700);
      await page.evaluate(() => { const g = window.__game; g.toast.at = 0; g.draw(); });
      await page.screenshot({ path: path.join(dir, name) });
      count++;
    };
    await shot('1-home.png', g => { g.goHome(); g.overlay = null; g.invalidate(); });
    await shot('2-map.png', g => { g.overlay = null; g.openLevels(); g.invalidate(); });
    // Real play: moves by the game's own rules, preferring ones that clear; stop right after a clear.
    await page.evaluate(id => {
      const g = window.__game; g.overlay = null; g.startLevel(id); g.overlay = null; g.screen = 'game'; window.__playId = id;
      const fits = (board, piece, x, y) => piece.cells.every(c => x + c.x >= 0 && y + c.y >= 0 && x + c.x < 8 && y + c.y < 8 && board[y + c.y][x + c.x] === 0);
      const lines = (board, piece, x, y) => {
        const b = board.map(row => row.slice());
        piece.cells.forEach(c => { b[y + c.y][x + c.x] = 1; });
        let n = 0; for (let r = 0; r < 8; r++) if (b[r].every(v => v)) n++;
        for (let c = 0; c < 8; c++) if (b.every(row => row[c])) n++;
        return n;
      };
      for (let move = 0, cleared = 0; move < 14 && g.state.status === 'playing'; move++) {
        let best = null;
        g.state.pieces.forEach((piece, index) => {
          if (!piece) return;
          for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
            if (!fits(g.state.board, piece, x, y)) continue;
            const score = lines(g.state.board, piece, x, y) * 100 + y * 2 - Math.abs(x - 3);
            if (!best || score > best.score) best = { index, x, y, score };
          }
        });
        if (!best) break;
        g.commit({ index: best.index, x: best.x, y: best.y });
        if (best.score >= 100 && ++cleared >= 2 && move >= 6) break;
      }
    }, playLevel.id);
    // After the clear's effects settle: the board, goals and tray as the player sees them between moves.
    await page.waitForTimeout(1400);
    await page.screenshot({ path: path.join(dir, '3-play.png') }); count++;
    await shot('4-win.png', g => {
      g.overlay = null; g.startLevel(window.__playId); g.overlay = null; g.screen = 'game';
      for (const goal of g.levelDefinition.goals) { if (goal.kind === 'lines') g.state.lines = goal.target; else if (goal.kind === 'crates') g.state.level.crates = goal.target; else if (goal.kind === 'gems') g.state.level.gems = goal.target; }
      g.economy = { ...g.economy, levels: { ...g.economy.levels, [g.levelDefinition.id]: undefined }, claimedRuns: [], doubledRuns: [], pendingDoubles: [] };
      g.state = { ...g.state, score: 4860, status: 'won' }; g.finishCampaignVictory(); g.resultAt = Date.now() - 4000; g.particles = [];
    });
    await shot('5-shop.png', g => { g.goHome(); g.openPage('shop'); g.shopTab = 'boosters'; g.shopScroll = 0; });
    await page.close();
  }
} finally { await browser.close(); server.close(); }
console.log(`${count} screenshots (1080×1920) in ${out}`);
