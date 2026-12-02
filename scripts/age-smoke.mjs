/**
 * Ads by age band (studio rule 2026-11-29; docs/ADS_AGE.md), through the real age screen, the real gate and the real
 * AdMob session over stand-in plugins that record every call. A new install (or an old save) is asked once, with three
 * equal buttons and no skip (back does nothing); before an answer nothing ad-related runs. 12 or under and 13–17 get
 * ads as children: consent tagged under age (no form), CHILD treatment and rating G before the SDK starts, wherever the
 * phone is; 18 and over get consent, then rating T. No Ads stays free.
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

/** A phone holding `local` saves, with the stand-in ad plugins wired to the real session. */
async function open({ local = {}, tutorialSeen = true } = {}) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(([local, tutorialSeen]) => {
    if (!sessionStorage.getItem('age-test')) {
      sessionStorage.setItem('age-test', '1');
      localStorage.clear();
      for (const [key, value] of Object.entries(local)) localStorage.setItem(key, value);
      if (tutorialSeen) localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
    }
  }, [local, tutorialSeen]);
  await page.goto(base);
  await page.waitForFunction(() => window.__game && !window.__game.booting && window.__adGate);
  await page.evaluate(() => {
    const calls = [], yes = { ok: true, status: 'NOT_REQUIRED', canRequestAds: true, privacyOptions: false };
    const listeners = new Map(), emit = event => setTimeout(() => (listeners.get(event) ?? []).forEach(fn => fn({})), 5);
    const plugin = {
      // The AdMob plugin's initialize replaces the setting (no CHILD) before starting the SDK: never used (review #6).
      async initialize() { calls.push('admob.initialize'); },
      async prepareRewardVideoAd() { calls.push('load rewarded'); },
      showRewardVideoAd() { calls.push('show rewarded'); emit('onRewardedVideoAdReward'); emit('onRewardedVideoAdDismissed'); return Promise.resolve({}); },
      addListener(event, fn) { listeners.set(event, [...(listeners.get(event) ?? []), fn]); return { remove: async () => listeners.set(event, (listeners.get(event) ?? []).filter(f => f !== fn)) }; },
    };
    const consent = {
      cached: async () => yes, update: async options => { calls.push(options?.underAgeOfConsent ? 'consent underAge' : 'consent'); return yes; }, showIfRequired: async () => { calls.push('form'); return yes; }, showPrivacyOptions: async () => yes, reset: async () => yes,
      configure: async ({ treatment }) => { calls.push(`configure ${treatment}`); return { ok: true, rating: treatment === 'child' ? 'G' : 'T', treatment: treatment === 'child' ? 'CHILD' : 'UNSPECIFIED' }; },
      initialize: async ({ treatment }) => { calls.push(`initialize ${treatment}`); return { ok: true, rating: treatment === 'child' ? 'G' : 'T', treatment: treatment === 'child' ? 'CHILD' : 'UNSPECIFIED' }; },
    };
    const { createAdMobRewarded, createAdMobSession } = window.__createAdMob, { gate, listen } = window.__adGate;
    const session = createAdMobSession(plugin, consent, true, { gate: gate.eligibility });
    const g = window.__game;
    g.options.rewarded = createAdMobRewarded(plugin, 'unit', true, session);
    listen(() => session.refresh());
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
const BANDS = ['age:under13', 'age:teen', 'age:adult'];

try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

  // A new install that leaves at the age question, before playing the tutorial, gets the tutorial next time (Codex review
  // 12-01, #15: the flag was stored when the tutorial opened, so it was skipped for good).
  {
    const page = await open({ tutorialSeen: false });
    assert.equal(await page.evaluate(() => window.__game.state.tutorial), true, 'a new install starts in the tutorial');
    assert.equal(await page.evaluate(() => localStorage.getItem('wood-blocks.tutorial-seen.v1')), null, 'not seen before its piece is placed');
    await page.reload(); await page.waitForFunction(() => window.__game && !window.__game.booting);
    assert.equal(await page.evaluate(() => window.__game.state.tutorial), true, 'still the tutorial after leaving at the age question');
    await page.close();
  }

  // 1. A new install is asked first: three equal buttons, none picked, no skip; back does nothing; nothing ad-related
  // happens before an answer.
  let page = await open();
  assert.deepEqual((await ids(page)).filter(id => id.startsWith('age')), BANDS, 'three buttons and nothing else');
  const sizes = await page.evaluate(() => window.__game.hits.filter(h => h.id.startsWith('age:')).map(h => [h.rect.w, h.rect.h]));
  assert.ok(sizes.every(([w, h]) => w === sizes[0][0] && h === sizes[0][1]), `same size: ${JSON.stringify(sizes)}`);
  assert.equal(await adsOn(page), false);
  assert.equal(await page.evaluate(() => window.__game.back()), true);
  assert.deepEqual((await ids(page)).filter(id => id.startsWith('age')), BANDS, 'back does not skip it');
  assert.equal(await request(page), 'unavailable');
  assert.deepEqual(await calls(page), [], 'no consent, no SDK, no load');
  await page.reload(); await page.waitForFunction(() => window.__game && !window.__game.booting);
  // The sheet's buttons exist once a frame is drawn: wait for it rather than read the first frame's hits.
  assert.ok(await page.waitForFunction(() => window.__game.ageAsk && window.__game.hits.some(h => h.id === 'age:teen'), null, { timeout: 3000 }).then(() => true, () => false), 'still asked after a restart until answered');
  await page.close();

  // 2. Under 18 (12 or under, and 13–17): children's ads — consent tagged under age with no form, CHILD + G before the
  // SDK starts. No settings entry to change it, nothing said about what the answer leads to.
  for (const band of ['age:under13', 'age:teen']) {
    page = await open();
    await tap(page, band);
    assert.equal(await page.evaluate(() => window.__ads.gate.state()), 'answered');
    await page.waitForTimeout(150);
    assert.equal(await adsOn(page), true, band);
    assert.equal(await page.evaluate(() => window.__game.toast.text || ''), '', 'nothing said about what the age leads to');
    assert.equal(await request(page), 'completed', band);
    const child = await calls(page);
    assert.deepEqual(child.slice(0, 3), ['consent underAge', 'configure child', 'initialize child'], `${band}: ${child.join(' | ')}`);
    assert.ok(!child.includes('admob.initialize'), `${band}: the SDK starts with CHILD in place`);
    assert.ok(!child.includes('form'), 'no consent form');
    assert.ok(child.indexOf('load rewarded') > child.lastIndexOf('configure child'));
    await page.evaluate(() => { window.__game.openPage('homeSettings'); window.__game.draw(); });
    assert.ok(!(await ids(page)).some(id => id.startsWith('age')), 'no way to change the answer in settings');
    await page.close();
  }

  // 3. 18 and over: consent (form when required), then rating T and no age treatment.
  page = await open();
  await tap(page, 'age:adult');
  await page.waitForTimeout(150);
  assert.equal(await adsOn(page), true);
  assert.equal(await request(page), 'completed');
  assert.deepEqual((await calls(page)).slice(0, 4), ['consent', 'form', 'configure adult', 'initialize adult']);
  await page.close();

  // 4. An old save: a birth month answered before 1.1.2 counts as its band, not asked again; a skip is asked again.
  page = await open({ local: { 'wood-blocks.age.v1': JSON.stringify({ v: 1, year: 1990, month: 6, at: 1 }) } });
  assert.ok(!(await ids(page)).some(id => id.startsWith('age')), 'an old answer stands');
  assert.equal(await page.evaluate(() => window.__ads.gate.eligibility().treatment), 'adult');
  await page.close();
  const ids10 = LEVELS.slice(0, 10).map(level => level.id);
  page = await open({ local: {
    'wood-blocks.age.v1': JSON.stringify({ v: 1, skipped: true, at: 1 }),
    'wood-blocks.campaign.v1': JSON.stringify({ version: 1, completed: ids10 }),
    'wood-blocks.economy.v1': JSON.stringify({ version: 1, coins: 500, inventory: { hint: 1, rotate: 1, refresh: 1, bomb: 0, bulldozer: 0 }, levels: {}, claimedRuns: [], doubledRuns: [], pendingDoubles: [], purchases: { tokens: ['t1'], noAds: true, superPack: false } }),
  } });
  assert.ok((await ids(page)).includes('age:teen'), 'an old skip is asked again');
  assert.equal(await page.evaluate(() => window.__game.campaignProgress.completed.length), 10, 'the save is kept');
  assert.equal(await adsOn(page), true, 'No Ads entries stay (free)');
  assert.equal(await page.evaluate(() => window.__game.requestReward('doubleCoins')), 'completed', 'a No Ads reward needs no video');
  assert.deepEqual(await calls(page), [], 'and no ad SDK');
  await page.close();

  assert.deepEqual(errors, []);
  console.log('Age smoke passed: asked once with three equal buttons and no skip (back does nothing), nothing before an answer; 12 or under and 13-17 get children\'s ads (consent under age, no form, CHILD + G before the SDK) with no settings entry; adults get consent then rating T; an old birth month stands, an old skip is asked again; No Ads stays free.');
} finally {
  await browser?.close();
  server.close();
}
