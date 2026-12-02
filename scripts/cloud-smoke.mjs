/**
 * Cloud save through the real sync and the real pages (user 2026-11-27: uninstalling lost everything), over a stand-in
 * for the Play Games plugin whose saved game outlives reloads (sessionStorage, like the cloud outliving a reinstall).
 * A new install gets the cloud's progress back; a phone with progress uploads it, several saves making one upload; a
 * cloud further along is offered (keep this phone, or restore); the settings row signs in and syncs; the free preview's
 * temporary copy is never uploaded; with no Play Games the row is not there.
 *   node scripts/cloud-smoke.mjs
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';
import { LEVELS } from '../src/core/levels.ts';

await buildAll();
const server = serve(0); await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}/?debug=1&cloudDelay=150`;
const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(localChrome) ? localChrome : undefined);
const ids = n => LEVELS.slice(0, n).map(level => level.id);
const errors = [];
let browser;

/** Saves for n cleared levels and some coins, as the game keeps them. */
const saves = (n, coins) => ({
  'wood-blocks.campaign.v1': JSON.stringify({ version: 1, completed: ids(n) }),
  'wood-blocks.economy.v1': JSON.stringify({ version: 1, coins, inventory: { hint: 3, rotate: 3, refresh: 3, bomb: 0, bulldozer: 0 }, levels: Object.fromEntries(ids(n).map(id => [id, { stars: 2, bestScore: 100 }])), claimedRuns: [], doubledRuns: [], pendingDoubles: [], purchases: { tokens: [], noAds: false, superPack: false } }),
  'wood-blocks.tutorial-seen.v1': 'true',
});

/** A page whose phone holds `local` and whose cloud holds `cloud` (null: empty) for a player signed in or not. */
async function open({ local = {}, cloud = null, signedIn = true, available = true, query = '' } = {}) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(([local, cloud, signedIn, available]) => {
    // Set up once per tab: later reloads keep the phone's storage and the cloud.
    if (!sessionStorage.getItem('cloud-test')) {
      sessionStorage.setItem('cloud-test', JSON.stringify({ data: cloud ? JSON.stringify({ v: 1, at: 1, saves: cloud }) : '', signedIn, writes: 0, signIns: 0 }));
      localStorage.clear();
      for (const [key, value] of Object.entries(local)) localStorage.setItem(key, value);
      localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
    }
    const load = () => JSON.parse(sessionStorage.getItem('cloud-test')), save = s => sessionStorage.setItem('cloud-test', JSON.stringify(s));
    window.__cloud = { load };
    window.__cloudPlugin = {
      status: async () => ({ available, signedIn: load().signedIn }),
      signIn: async () => { const s = load(); s.signedIn = true; s.signIns++; save(s); return { signedIn: true }; },
      read: async () => ({ data: load().data }),
      write: async ({ data, progress }) => { const s = load(); s.data = data; s.writes++; s.progress = progress; save(s); },
    };
  }, [local, cloud, signedIn, available]);
  await page.goto(`${base}${query}`);
  await page.waitForFunction(() => window.__game && !window.__game.booting);
  return page;
}
const tap = async (page, id) => {
  const point = await page.evaluate(id => {
    const g = window.__game, hit = [...g.hits].reverse().find(h => h.id === id), canvas = document.querySelector('canvas').getBoundingClientRect();
    return hit ? { x: canvas.left + g.offsetX + (hit.rect.x + hit.rect.w / 2) * g.scale, y: canvas.top + g.offsetY + (hit.rect.y + hit.rect.h / 2) * g.scale } : null;
  }, id);
  assert.ok(point, `no "${id}" (have: ${(await page.evaluate(() => window.__game.hits.map(h => h.id))).join(', ')})`);
  await page.mouse.click(point.x, point.y); await page.waitForTimeout(150);
};
const progress = page => page.evaluate(() => ({ levels: window.__game.campaignProgress.completed.length, coins: window.__game.economy.coins }));
const cloudOf = page => page.evaluate(() => window.__cloud.load());

try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

  // 1. A reinstall: nothing on the phone, progress in the cloud: it comes back by itself.
  let page = await open({ cloud: saves(7, 300) });
  await page.waitForFunction(() => window.__game.campaignProgress.completed.length === 7, null, { timeout: 8000 });
  assert.deepEqual(await progress(page), { levels: 7, coins: 300 });
  assert.match(await page.evaluate(() => window.__game.toast.text), /已从云存档恢复进度/);
  // The empty phone never went up over the cloud (what follows the restore is the same progress, plus today's meta).
  const after = JSON.parse((await cloudOf(page)).data).saves;
  assert.equal(JSON.parse(after['wood-blocks.campaign.v1']).completed.length, 7, 'the cloud kept its progress');
  assert.equal(JSON.parse(after['wood-blocks.economy.v1']).coins, 300);
  await page.close();

  // 1b. A reinstall where Play handed "no ads" back before the cloud answered (Redmi, 709): still restored by itself, no offer.
  const empty = JSON.parse(saves(0, 0)['wood-blocks.economy.v1']);
  page = await open({ local: { 'wood-blocks.economy.v1': JSON.stringify({ ...empty, purchases: { tokens: ['play-token'], noAds: true, superPack: false } }) }, cloud: saves(7, 300) });
  await page.waitForFunction(() => window.__game.campaignProgress.completed.length === 7, null, { timeout: 8000 });
  assert.deepEqual(await progress(page), { levels: 7, coins: 300 });
  assert.ok(!(await page.evaluate(() => window.__game.hits.some(h => h.id === 'cloudRestore'))), 'no offer for a fresh install with "no ads"');
  await page.close();

  // 2. Progress on the phone, an empty cloud: uploaded; several saves in a row make one upload.
  page = await open({ local: saves(3, 50) });
  await page.waitForFunction(() => window.__cloud.load().writes === 1);
  assert.ok((await cloudOf(page)).progress > 0);
  await page.evaluate(() => { const g = window.__game; for (let i = 0; i < 4; i++) g.saveEconomy({ ...g.economy, coins: g.economy.coins + 10 }); });
  await page.waitForTimeout(500);
  assert.equal((await cloudOf(page)).writes, 2, 'four saves, one upload');
  assert.equal(JSON.parse(JSON.parse((await cloudOf(page)).data).saves['wood-blocks.economy.v1']).coins, 90);
  // Going to the background uploads at once.
  await page.evaluate(() => { const g = window.__game; g.saveEconomy({ ...g.economy, coins: 91 }); });
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForFunction(() => window.__cloud.load().writes === 3);
  await page.close();

  // 3. The cloud got further: offered on the home page. Keeping this phone overwrites the cloud.
  page = await open({ local: saves(3, 50), cloud: saves(8, 900) });
  await page.waitForFunction(() => window.__game.hits.some(h => h.id === 'cloudKeep'));
  assert.deepEqual((await page.evaluate(() => window.__game.hits.map(h => h.id))).slice(-2).sort(), ['cloudKeep', 'cloudRestore'], 'the sheet takes the taps');
  assert.equal((await cloudOf(page)).writes, 0, 'nothing uploaded while the offer waits');
  await tap(page, 'cloudKeep');
  await page.waitForFunction(() => window.__cloud.load().writes === 1);
  assert.equal(JSON.parse(JSON.parse((await cloudOf(page)).data).saves['wood-blocks.campaign.v1']).completed.length, 3);
  assert.ok(!(await page.evaluate(() => window.__game.hits.some(h => h.id === 'cloudKeep'))), 'the sheet is gone');
  await page.close();
  // …or restoring it brings the cloud's progress to the phone.
  page = await open({ local: saves(3, 50), cloud: saves(8, 900) });
  await page.waitForFunction(() => window.__game.hits.some(h => h.id === 'cloudRestore'));
  await tap(page, 'cloudRestore');
  await page.waitForFunction(() => window.__game?.campaignProgress?.completed.length === 8, null, { timeout: 8000 });
  assert.deepEqual(await progress(page), { levels: 8, coins: 900 });
  // The restarted page read the cloud once and is not asked again (Codex review #9); the restore mark is gone.
  await page.waitForFunction(() => localStorage.getItem('wood-blocks.cloud-restored-from') === null, null, { timeout: 8000 });
  assert.ok(!(await page.evaluate(() => window.__game.hits.some(h => h.id === 'cloudRestore'))), 'no second offer after the restore');
  await page.close();
  // …and a level under way on this phone stays behind: the page leaving for the restore writes nothing back, so the
  // restarted game continues the cloud's (here: no level under way), and the cloud keeps it (Codex review 12-01, #2:
  // the old page's pause/destroy saved its level-1 run over the restored one, and it went up to the cloud).
  page = await open({ local: saves(0, 20), cloud: saves(0, 650) });
  await page.waitForFunction(() => window.__game.hits.some(h => h.id === 'cloudRestore'));
  await page.evaluate(id => { const g = window.__game; g.overlay = null; g.startLevel(id); g.saveRun(); }, LEVELS[0].id);
  assert.ok(await page.evaluate(() => localStorage.getItem('wood-blocks.run.v1')), 'a level under way on the phone');
  await page.evaluate(() => window.__game.options.cloudSave.acceptOffer());
  await page.waitForFunction(() => window.__game?.economy?.coins === 650 && !window.__game.booting, null, { timeout: 8000 });
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => localStorage.getItem('wood-blocks.run.v1')), null, 'the restore did not keep the old level under way');
  assert.equal(JSON.parse((await cloudOf(page)).data).saves['wood-blocks.run.v1'] ?? null, null, 'the cloud kept its copy');
  await page.close();

  // 4. Signed out: the settings row signs in, then syncs on a tap.
  page = await open({ local: saves(2, 20), signedIn: false });
  await page.evaluate(() => { const g = window.__game; g.overlay = null; g.openPage('homeSettings'); g.draw(); });
  assert.ok((await page.evaluate(() => window.__game.hits.map(h => h.id))).includes('cloud'), 'a cloud save row');
  // Every settings row draws its own settings icon; the cloud row's was a cream map cloud, lost on the cream row (Redmi, 709).
  await page.waitForFunction(() => window.__game.pageArt.has?.('icon_cloud_save') ?? true);
  const icons = await page.evaluate(() => {
    const g = window.__game, art = g.pageArt, fit = art.fit, drawn = [];
    art.fit = function (c, name, ...rest) { const out = fit.call(this, c, name, ...rest); drawn.push([name, out?.w ?? 0]); return out; };
    try { g.draw(); } finally { art.fit = fit; }
    return drawn.filter(([name]) => name !== 'icon_chevron' && !/^toggle_|^row_|^btn_|^title|^plaque|^dialog|^panel|^frame|^leaf/.test(name));
  });
  const cloudIcon = icons.find(([name]) => /cloud/.test(name));
  assert.deepEqual(cloudIcon?.[0], 'icon_cloud_save', `settings icons: ${JSON.stringify(icons)}`);
  assert.ok(cloudIcon[1] > 0, 'the cloud save icon is drawn');
  await tap(page, 'cloud');
  await page.waitForFunction(() => window.__cloud.load().signIns === 1 && window.__cloud.load().writes === 1);
  assert.match(await page.evaluate(() => window.__game.toast.text), /云存档已开启/);
  await page.evaluate(() => { const g = window.__game; g.saveEconomy({ ...g.economy, coins: 77 }); });
  await tap(page, 'cloud');
  await page.waitForFunction(() => window.__cloud.load().writes === 2);
  assert.match(await page.evaluate(() => window.__game.toast.text), /已同步到云存档/);
  await page.close();

  // 5. The free preview plays on a temporary copy: nothing of it is uploaded; leaving it uploads nothing either.
  page = await open({ local: saves(2, 20), query: '&stamina=free' });
  await page.waitForFunction(() => window.__cloud.load().writes === 1);
  await page.evaluate(() => { const g = window.__game; g.options.paidPreview.enter(); g.saveEconomy({ ...g.economy, coins: 99999 }); });
  await page.waitForTimeout(500);
  assert.equal((await cloudOf(page)).writes, 1, 'the preview is never uploaded');
  await page.evaluate(() => window.__game.options.paidPreview.exit());
  await page.waitForFunction(() => window.__game && !window.__game.booting && window.__game.economy.coins === 20);
  await page.waitForTimeout(400);
  assert.equal(JSON.parse(JSON.parse((await cloudOf(page)).data).saves['wood-blocks.economy.v1']).coins, 20, 'the cloud never saw the preview');
  await page.close();

  // 6. No Play Games in this build: no row, nothing uploaded.
  page = await open({ local: saves(2, 20), available: false });
  await page.evaluate(() => { const g = window.__game; g.overlay = null; g.openPage('homeSettings'); g.draw(); });
  assert.ok(!(await page.evaluate(() => window.__game.hits.map(h => h.id))).includes('cloud'));
  await page.waitForTimeout(300);
  assert.equal((await cloudOf(page)).writes, 0);
  await page.close();

  assert.deepEqual(errors, []);
  console.log('Cloud smoke passed: a reinstall restored from the cloud (also when Play gave "no ads" back first), progress uploaded (several saves one upload, at once when leaving), a cloud further along offered (keep overwrites, restore replaces), settings row signs in and syncs, the free preview never uploaded, no row without Play Games.');
} finally {
  await browser?.close();
  server.close();
}
