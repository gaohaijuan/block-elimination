/**
 * Firebase Analytics follows who may see ads (docs/MOBILE.md「数据统计」, docs/ADS_AGE.md): the real birth-month screen,
 * the real age gate and the real game over a stand-in FirebaseAnalytics plugin placed before boot, recording every
 * call. Before an answer, after a skip, under 13, and for a teen in a country without a rule nothing is collected and
 * game events are dropped; an adult, or a teen where their country allows (the UK only since 0.8.6), is measured with ad consent denied first;
 * a country change on return switches collection at once; an answer survives a restart.
 *   node scripts/analytics-smoke.mjs
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { buildAll } from './build.mjs';
import { serve } from './server.mjs';

await buildAll();
const server = serve(0); await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}/?debug=1&agegate=1&test=off&device=plain&stamina=free`;
const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(localChrome) ? localChrome : undefined);
const errors = [];
const DENIED = ['consent AD_STORAGE DENIED', 'consent AD_USER_DATA DENIED', 'consent AD_PERSONALIZATION DENIED'];
let browser;

/** A fresh phone in `country` (its SIM); the stand-in plugin is there before the game boots, as in the store app. */
async function open(country = 'us') {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(country => {
    if (!sessionStorage.getItem('analytics-test')) {
      sessionStorage.setItem('analytics-test', '1');
      localStorage.clear();
      localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
    }
    window.__country = window.__country ?? country;
    window.__regionStub = { get sim() { return window.__country; }, network: '' };
    const calls = window.__analyticsCalls = [];
    window.__analyticsPlugin = {
      async setEnabled({ enabled }) { calls.push(`enabled ${enabled}`); },
      async setConsent({ type, status }) { calls.push(`consent ${type} ${status}`); },
      async logEvent({ name, params }) { calls.push(`event ${name}${params ? ' ' + JSON.stringify(params) : ''}`); },
    };
  }, country);
  await page.goto(base);
  await page.waitForFunction(() => window.__game && !window.__game.booting && window.__adGate);
  await page.waitForTimeout(150);
  return page;
}
const tap = async (page, id) => {
  const point = await page.evaluate(id => {
    const g = window.__game, hit = [...g.hits].reverse().find(h => h.id === id), canvas = document.querySelector('canvas').getBoundingClientRect();
    return hit ? { x: canvas.left + g.offsetX + (hit.rect.x + hit.rect.w / 2) * g.scale, y: canvas.top + g.offsetY + (hit.rect.y + hit.rect.h / 2) * g.scale } : null;
  }, id);
  assert.ok(point, `no "${id}" (have: ${(await page.evaluate(() => window.__game.hits.map(h => h.id))).join(', ')})`);
  await page.mouse.click(point.x, point.y); await page.waitForTimeout(120);
};
const calls = page => page.evaluate(() => window.__analyticsCalls.slice());
const clear = page => page.evaluate(() => { window.__analyticsCalls.length = 0; });
/** A game event through the game's own tracker (as opening the shop logs it), wherever the player is. */
const shop = page => page.evaluate(() => window.__game.track('shop_open'));
async function answer(page, year, month) {
  await tap(page, `age:d:${Math.floor(year / 10) * 10}`);
  await tap(page, `age:y:${year}`);
  await tap(page, `age:m:${month}`);
  await tap(page, 'ageOk');
  await page.waitForTimeout(100);
}
async function backInFront(page, country) {
  await page.evaluate(country => { window.__country = country; Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); }, country);
  await page.waitForTimeout(150);
}
const thisYear = new Date().getFullYear();

try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

  // 1. A new install: off before any answer; a game event is dropped. Skipping keeps it off.
  let page = await open('us');
  assert.ok((await page.evaluate(() => window.__game.hits.map(h => h.id))).includes('ageSkip'), 'the birth-month screen is up');
  await shop(page);
  assert.deepEqual(await calls(page), ['enabled false'], 'collection off, nothing logged before an answer');
  await tap(page, 'ageSkip');
  await shop(page);
  assert.deepEqual(await calls(page), ['enabled false'], 'skipped: still off');
  await page.close();

  // 2. An adult in the US: ad consent denied, then on; game events arrive. The answer holds after a restart.
  page = await open('us');
  await answer(page, 1990, 6);
  await shop(page);
  const adult = await calls(page);
  assert.deepEqual(adult, ['enabled false', ...DENIED, 'enabled true', 'event shop_open'], adult.join(' | '));
  await page.reload(); await page.waitForFunction(() => window.__game && !window.__game.booting); await page.waitForTimeout(200);
  await shop(page);
  const restarted = await calls(page);
  assert.ok(restarted.includes('enabled true') && restarted.at(-1) === 'event shop_open' && !restarted.slice(0, restarted.indexOf('enabled true')).some(c => c.startsWith('event')), `after a restart: ${restarted.join(' | ')}`);
  await page.close();

  // 3. A 14-year-old in the UK is measured; back in front in Germany (no rule) it stops at once; in the UK again it resumes.
  page = await open('gb');
  await answer(page, thisYear - 14, 1);
  await clear(page); await shop(page);
  assert.deepEqual(await calls(page), ['event shop_open'], 'teen where the country allows: measured');
  await clear(page); await backInFront(page, 'de'); await shop(page);
  assert.deepEqual(await calls(page), ['enabled false'], 'teen in Germany: off, the event dropped');
  await clear(page); await backInFront(page, 'gb'); await shop(page);
  assert.deepEqual(await calls(page), [...DENIED, 'enabled true', 'event shop_open'], 'back in the UK: on again');
  await page.close();

  // 4. Under 13, and a teen in a country without a rule (India; the US since 0.8.6, the UK only): nothing.
  for (const [country, age] of [['us', 9], ['in', 15], ['us', 15], ['us', 17]]) {
    page = await open(country);
    await answer(page, thisYear - age, 1);
    await shop(page);
    assert.deepEqual(await calls(page), ['enabled false'], `${age} in ${country.toUpperCase()}: off`);
    await page.close();
  }

  assert.deepEqual(errors, []);
  console.log('Analytics smoke passed: off before an answer and after a skip (events dropped); an adult and a UK teen measured; US and Indian teens not with ad consent denied first; a country change on return switches it at once; under 13 and a teen without a country rule never measured; an answer survives a restart.');
} finally {
  await browser?.close();
  server.close();
}
