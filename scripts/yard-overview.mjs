/**
 * Every yard piece as the game draws it (docs/YARD.md §6): all 24 places in style 1, then 2, then 3, each area framed
 * as on the yard page, plus a check that all 72 piece sprites load. Saves the pictures and one overview sheet.
 *   node scripts/yard-overview.mjs <out dir>
 */
import { chromium } from 'playwright';
import sharp from 'sharp';
import { existsSync, mkdirSync } from 'node:fs';
import { once } from 'node:events';
import path from 'node:path';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';
import { ALL_PLACES, YARD_AREAS, YARD_STYLES, pieceSprite } from '../src/config/yard.ts';

const out = process.argv[2] ?? 'yard-overview'; mkdirSync(out, { recursive: true });
await buildAll();
const server = serve(0); await once(server, 'listening');
const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
const errors = [];
try {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { localStorage.clear(); localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true'); });
  await page.goto(`http://127.0.0.1:${server.address().port}/?debug=1&device=plain&stamina=free`);
  await page.waitForFunction(() => window.__game && !window.__game.booting);
  await page.evaluate(() => { const g = window.__game; g.goHome(); g.overlay = null; g.draw(); });
  // In by real taps, as a tester would: settings → 装修小院（预览）; this is what loads the yard's art.
  const tap = async id => {
    const pt = await page.evaluate(id => { const g = window.__game, h = [...g.hits].reverse().find(h => h.id === id), c = document.querySelector('canvas').getBoundingClientRect();
      return h && { x: c.left + g.offsetX + (h.rect.x + h.rect.w / 2) * g.scale, y: c.top + g.offsetY + (h.rect.y + h.rect.h / 2) * g.scale }; }, id);
    if (!pt) throw new Error('no ' + id); await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(200);
  };
  await tap('homeSettings'); await tap('yard');
  await page.waitForFunction(() => window.__game.pageArt.has('yard_base'), null, { timeout: 15000 });
  const sprites = ALL_PLACES.flatMap(p => YARD_STYLES.map(s => pieceSprite(p, s)));
  await page.waitForFunction(names => names.every(n => window.__game.pageArt.has(n)), sprites, { timeout: 20000 }).catch(() => {});
  const missing = await page.evaluate(names => names.filter(n => !window.__game.pageArt.has(n)), sprites);
  const sizes = await page.evaluate(names => names.map(n => { const i = window.__game.pageArt.get?.(n); return [n, i?.width ?? 0, i?.height ?? 0]; }), sprites);
  const files = [];
  for (const style of YARD_STYLES) {
    for (const area of YARD_AREAS.map(a => a.id)) {
      await page.evaluate(([style, area, places]) => {
        const g = window.__game, y = g.yardPage;
        g.economy = { ...g.economy, coins: 2000, yard: { owned: places.flatMap(p => [1, 2, 3].map(s => `${p}.${s}`)), placed: Object.fromEntries(places.map(p => [p, style])), claimed: ['gate', 'garden', 'pond', 'pavilion'] } };
        y.bind(g.economy.yard, g.economy.coins);
        y.place = null; y.preview = null; y.drop = null; y.parting = null; y.area = area; y.cam = null; g.draw();
      }, [style, area, ALL_PLACES]);
      await page.waitForTimeout(900);
      await page.evaluate(() => window.__game.draw());
      const file = path.join(out, `style${style}-${area}.png`); await page.screenshot({ path: file }); files.push(file);
    }
  }
  // Overview: 3 rows (styles) × 4 columns (areas), each shot at half size.
  const w = 390, h = 844, pad = 8;
  const tiles = await Promise.all(files.map(f => sharp(f).resize(w, h).toBuffer()));
  await sharp({ create: { width: 4 * w + 5 * pad, height: 3 * h + 4 * pad, channels: 3, background: '#ffffff' } })
    .composite(tiles.map((input, i) => ({ input, left: pad + (i % 4) * (w + pad), top: pad + Math.floor(i / 4) * (h + pad) })))
    .jpeg({ quality: 88 }).toFile(path.join(out, 'overview.jpg'));
  console.log(JSON.stringify({ sprites: sprites.length, missing, errors, sizes }));
} finally { await browser.close(); server.close(); }
