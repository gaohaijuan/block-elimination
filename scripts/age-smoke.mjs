/**
 * Ads by age and country (coordinator #26; docs/ADS_AGE.md), through the real birth-month screen, the real gate and
 * the real AdMob session over stand-in plugins that record every call. A new install (or an old save) is asked once
 * and may skip; skipped or under 13 means no consent, no SDK, no load and no ad entries, while No Ads stays free; a
 * teen in a country with a rule (the UK) is set as a child with rating G before the SDK starts, a teen in the US gets no ads; a teen whose country
 * changes (back from the background) loses ads at once; an adult gets ads with rating T.
 *   node scripts/age-smoke.mjs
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
const base = `http://127.0.0.1:${server.address().port}/?debug=1&agegate=1&test=off&device=plain&stamina=free`;
const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(localChrome) ? localChrome : undefined);
const errors = [];
let browser;

/** A phone holding `local` saves, in `country` (its SIM), with the stand-in ad plugins wired to the real session. */
async function open({ local = {}, country = 'us' } = {}) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(([local, country]) => {
    if (!sessionStorage.getItem('age-test')) {
      sessionStorage.setItem('age-test', '1');
      localStorage.clear();
      for (const [key, value] of Object.entries(local)) localStorage.setItem(key, value);
      localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
    }
    window.__country = country;
    window.__regionStub = { get sim() { return window.__country; }, network: '' };
  }, [local, country]);
  await page.goto(base);
  await page.waitForFunction(() => window.__game && !window.__game.booting && window.__adGate);
  await page.evaluate(() => {
    const calls = [], yes = { ok: true, status: 'NOT_REQUIRED', canRequestAds: true, privacyOptions: false };
    const listeners = new Map(), emit = event => setTimeout(() => (listeners.get(event) ?? []).forEach(fn => fn({})), 5);
    const plugin = {
      async initialize(options) { calls.push(`initialize ${options.maxAdContentRating}${options.tagForUnderAgeOfConsent ? ' TFUA' : ''}`); },
      async prepareRewardVideoAd() { calls.push('load rewarded'); },
      showRewardVideoAd() { calls.push('show rewarded'); emit('onRewardedVideoAdReward'); emit('onRewardedVideoAdDismissed'); return Promise.resolve({}); },
      async prepareInterstitial() { calls.push('load interstitial'); }, async showInterstitial() { calls.push('show interstitial'); emit('interstitialAdDismissed'); },
      addListener(event, fn) { listeners.set(event, [...(listeners.get(event) ?? []), fn]); return { remove: async () => listeners.set(event, (listeners.get(event) ?? []).filter(f => f !== fn)) }; },
    };
    const consent = {
      cached: async () => yes, update: async () => { calls.push('consent'); return yes; }, showIfRequired: async () => yes, showPrivacyOptions: async () => yes, reset: async () => yes,
      region: async () => ({ sim: window.__country, network: '' }),
      configure: async ({ treatment }) => { calls.push(`configure ${treatment}`); return { ok: true, rating: treatment === 'teen' ? 'G' : 'T', treatment: treatment === 'teen' ? 'CHILD' : 'UNSPECIFIED' }; },
    };
    const { createAdMobRewarded, createAdMobSession, createAdMobInterstitial } = window.__createAdMob, { gate, listen } = window.__adGate;
    const session = createAdMobSession(plugin, consent, true, { gate: gate.eligibility });
    const g = window.__game, interstitial = createAdMobInterstitial(plugin, 'unit', true, session);
    g.options.rewarded = createAdMobRewarded(plugin, 'unit', true, session);
    g.options.interstitial = interstitial;
    listen(() => { session.refresh(); interstitial.preload(); });
    interstitial.preload();
    window.__ads = { calls, gate, session };
  });
  await page.waitForTimeout(100);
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
const ids = page => page.evaluate(() => window.__game.hits.map(h => h.id));
const calls = page => page.evaluate(() => window.__ads.calls.slice());
const adsOn = page => page.evaluate(() => window.__game.adsOn);
const request = page => page.evaluate(() => window.__game.options.rewarded.request('coins'));
/** Pick a birth month on the screen: decade, year, month, confirm. */
async function answer(page, year, month) {
  await tap(page, `age:d:${Math.floor(year / 10) * 10}`);
  await tap(page, `age:y:${year}`);
  await tap(page, `age:m:${month}`);
  await tap(page, 'ageOk');
}
const thisYear = new Date().getFullYear();

try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

  // 1. A new install is asked first, with nothing picked; nothing ad-related happens before an answer.
  let page = await open();
  assert.ok((await ids(page)).includes('ageSkip'), 'the birth-month screen is up');
  assert.ok(!(await ids(page)).includes('ageOk'), 'confirm waits for a month');
  assert.equal(await page.evaluate(() => window.__game.hits.filter(h => h.id.startsWith('age:d:')).length), Math.floor(thisYear / 10) - 191, 'every decade from the 1920s on');
  assert.equal(await adsOn(page), false);
  assert.deepEqual(await calls(page), [], 'no consent, no SDK, no load');
  // Skipping: still nothing, and the screen does not come back by itself.
  await tap(page, 'ageSkip');
  assert.equal(await page.evaluate(() => window.__ads.gate.state()), 'skipped');
  assert.equal(await request(page), 'unavailable');
  assert.deepEqual(await calls(page), []);
  await page.reload(); await page.waitForFunction(() => window.__game && !window.__game.booting);
  assert.ok(!(await ids(page)).includes('ageSkip'), 'asked once');
  // Settings let a skipped question be answered: a teen in the UK is set as a child with rating G before the SDK starts.
  await page.evaluate(() => { window.__game.openPage('homeSettings'); window.__game.draw(); });
  await tap(page, 'ageOpen');
  await page.close();

  page = await open({ country: 'gb' });
  await tap(page, 'ageSkip');
  await page.evaluate(() => { window.__game.openPage('homeSettings'); window.__game.draw(); });
  await tap(page, 'ageOpen');
  // "Start over" clears what was picked.
  await tap(page, `age:d:1990`); await tap(page, 'ageBack');
  assert.ok((await ids(page)).includes('age:d:1990'), 'back at the decades');
  await answer(page, thisYear - 14, 1);
  assert.equal(await page.evaluate(() => window.__ads.gate.state()), 'answered');
  assert.ok(!(await ids(page)).includes('ageOpen'), 'an answer is kept, not changed');
  await page.waitForTimeout(150);
  assert.equal(await adsOn(page), true);
  assert.equal(await page.evaluate(() => window.__game.toast.text || ''), '', 'nothing said about what the age leads to');
  assert.equal(await request(page), 'completed');
  const teen = await calls(page);
  assert.deepEqual(teen.slice(0, 4), ['consent', 'configure teen', 'initialize General', 'configure teen'], `set before the SDK: ${teen.join(' | ')}`);
  assert.ok(teen.indexOf('load rewarded') > teen.lastIndexOf('configure teen'));
  // Back from the background in Germany: a 14-year-old there may not see ads; the loaded interstitial is dropped.
  await page.evaluate(() => { window.__country = 'de'; window.__ads.calls.length = 0; Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(150);
  assert.equal(await adsOn(page), false);
  assert.equal(await request(page), 'unavailable');
  assert.equal(await page.evaluate(() => window.__game.options.interstitial.show()), false);
  assert.deepEqual(await calls(page), [], 'nothing loads or shows after the change');
  await page.close();

  // 2. Under 13: never any ads; the screen says nothing about it.
  page = await open({ country: 'us' });
  await answer(page, thisYear - 9, 1);
  await page.waitForTimeout(150);
  assert.equal(await adsOn(page), false);
  assert.equal(await request(page), 'unavailable');
  assert.deepEqual(await calls(page), []);
  assert.equal(await page.evaluate(() => window.__game.toast.text || ''), '');
  await page.close();

  // 3. A teen where no rule is written down (India), and in the US (studio standard 2026-11-29: the UK only): no ads.
  for (const country of ['in', 'us']) for (const age of [14, 17]) {
    page = await open({ country });
    await answer(page, thisYear - age, 1);
    await page.waitForTimeout(150);
    assert.equal(await adsOn(page), false, `${country} ${age}`);
    assert.deepEqual(await calls(page), [], `${country} ${age}`);
    await page.close();
  }

  // 4. An adult: ads with rating T and no TEEN treatment, wherever the phone is.
  page = await open({ country: '' });
  await answer(page, 1990, 6);
  await page.waitForTimeout(150);
  assert.equal(await adsOn(page), true);
  assert.equal(await request(page), 'completed');
  assert.deepEqual((await calls(page)).slice(0, 4), ['consent', 'configure adult', 'initialize Teen', 'configure adult']);
  await page.close();

  // 5. An old save with No Ads: asked too; skipping keeps the save and the free entries, still with no ad SDK.
  const ids10 = LEVELS.slice(0, 10).map(level => level.id);
  page = await open({ local: {
    'wood-blocks.campaign.v1': JSON.stringify({ version: 1, completed: ids10 }),
    'wood-blocks.economy.v1': JSON.stringify({ version: 1, coins: 500, inventory: { hint: 1, rotate: 1, refresh: 1, bomb: 0, bulldozer: 0 }, levels: {}, claimedRuns: [], doubledRuns: [], pendingDoubles: [], purchases: { tokens: ['t1'], noAds: true, superPack: false } }),
  } });
  assert.ok((await ids(page)).includes('ageSkip'), 'an old save is asked once too');
  // Android back on the question skips it, like its skip button.
  assert.equal(await page.evaluate(() => window.__game.back()), true);
  assert.equal(await page.evaluate(() => window.__ads.gate.state()), 'skipped');
  assert.equal(await page.evaluate(() => window.__game.campaignProgress.completed.length), 10, 'the save is kept');
  assert.equal(await adsOn(page), true, 'No Ads entries stay (free)');
  assert.equal(await page.evaluate(() => window.__game.requestReward('doubleCoins')), 'completed', 'a No Ads reward needs no video');
  assert.deepEqual(await calls(page), [], 'and no ad SDK');
  await page.close();

  assert.deepEqual(errors, []);
  console.log('Age smoke passed: asked once (new install and old save) with nothing picked, skip and settings answer, an answer kept; unknown and under 13 start nothing; a teen in the UK is set as a child with rating G before the SDK; teens in the US and India get none; a country change on return drops ads and the loaded interstitial; no rule (IN) means none; adults get rating T; No Ads stays free.');
} finally {
  await browser?.close();
  server.close();
}
