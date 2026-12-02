/**
 * Firebase Analytics by age band (studio rule 2026-11-29; docs/MOBILE.md「数据统计」, docs/ADS_AGE.md): the real age
 * screen, the real gate and the real game over a stand-in FirebaseAnalytics plugin placed before boot, recording every
 * call. Before an answer and under 18 (12 or under, 13–17) nothing is collected and game events are dropped; 18 and
 * over is measured with ad consent denied first; an answer survives a restart. A new install is asked before the
 * tutorial, which begins once answered.
 *   node scripts/analytics-smoke.mjs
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
const DENIED = ['consent AD_STORAGE DENIED', 'consent AD_USER_DATA DENIED', 'consent AD_PERSONALIZATION DENIED'];
/** Off outside the EEA (the preview's stand-in UMP answers 'GDPR does not apply'): collection off, storage denied. */
const OFF = ['enabled false', 'consent ANALYTICS_STORAGE DENIED'];
const ON = [...DENIED, 'consent ANALYTICS_STORAGE GRANTED', 'enabled true'];
let browser;

/** A fresh phone; the stand-in plugin is there before the game boots, as in the store app. */
async function open({ tutorial = false, age = null, consent = null } = {}) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(opts => {
    if (!sessionStorage.getItem('analytics-test')) {
      sessionStorage.setItem('analytics-test', '1');
      localStorage.clear();
      if (!opts.tutorial) localStorage.setItem('wood-blocks.tutorial-seen.v1', 'true');
      if (opts.age) localStorage.setItem('wood-blocks.age.v1', JSON.stringify({ v: 2, band: opts.age, at: Date.now() }));
    }
    if (opts.consent) window.__consentState = opts.consent;
    const calls = window.__analyticsCalls = [];
    window.__analyticsPlugin = {
      async setEnabled({ enabled }) { calls.push(`enabled ${enabled}`); },
      async setConsent({ type, status }) { calls.push(`consent ${type} ${status}`); },
      async logEvent({ name, params }) { calls.push(`event ${name}${params ? ' ' + JSON.stringify(params) : ''}`); },
    };
    const crashes = window.__crashCalls = [];
    window.__crashPlugin = {
      async setEnabled({ enabled }) { crashes.push(`enabled ${enabled}`); },
      async deleteUnsentReports() { crashes.push('delete unsent'); },
      async recordException({ message }) { crashes.push(`nonfatal ${message}`); },
      async crash({ message }) { crashes.push(`crash ${message}`); },
    };
  }, { tutorial, age, consent });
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
async function answer(page, band) { await tap(page, `age:${band}`); await page.waitForTimeout(100); }

try {
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });

  // 1. A new install: off before any answer, a game event is dropped; no skip.
  let page = await open();
  assert.deepEqual((await page.evaluate(() => window.__game.hits.map(h => h.id))).filter(id => id.startsWith('age')), ['age:under13', 'age:teen', 'age:adult'], 'the age screen is up');
  await shop(page);
  assert.deepEqual(await calls(page), OFF, 'collection off, nothing logged before an answer');
  await page.close();

  // 2. 18 and over: ad consent denied, then on; game events arrive. The answer holds after a restart.
  page = await open();
  await answer(page, 'adult');
  await shop(page);
  const adult = await calls(page);
  assert.deepEqual(adult, [...OFF, ...ON, 'event shop_open'], adult.join(' | '));
  await page.reload(); await page.waitForFunction(() => window.__game && !window.__game.booting); await page.waitForTimeout(200);
  await shop(page);
  const restarted = await calls(page);
  assert.ok(restarted.includes('enabled true') && restarted.at(-1) === 'event shop_open' && !restarted.slice(0, restarted.indexOf('enabled true')).some(c => c.startsWith('event')), `after a restart: ${restarted.join(' | ')}`);
  await page.close();

  // 3. Under 18, 12 or under and 13–17 alike, wherever the phone is: never measured.
  for (const band of ['under13', 'teen']) {
    page = await open();
    await answer(page, band);
    await shop(page);
    assert.deepEqual(await calls(page), OFF, `${band}: off`);
    await page.close();
  }

  // 5. The studio's common events (2026-11-29) through the game's own paths, for a measured adult: level_start / level_end
  // with level_name and success; a rewarded video's ending (rewarded_ad_complete / rewarded_ad_skipped / ad_load_fail)
  // apart from the reward actually paid (reward_granted); a video not finished pays nothing; with No Ads the reward is
  // paid with no video at all (source ad_skip). Endless ends with post_score; the shop says where it was opened.
  // Results are noted by hand here, so lastStatus is set too: the next frame's draw() must not note the same result again.
  page = await open();
  await answer(page, 'adult');
  await page.evaluate(() => { const g = window.__game; g.options.rewarded = { request: async () => window.__adAnswer ?? 'completed', dispose() {} }; });
  await clear(page);
  await page.evaluate(id => window.__game.startLevel(id), LEVELS[0].id);
  await page.waitForTimeout(100);
  let events = (await calls(page)).filter(c => c.startsWith('event '));
  assert.deepEqual(events, ['event level_start {"level":1,"level_name":"level_1"}'], `level_start: ${events.join(' | ')}`);
  await clear(page);
  await page.evaluate(() => { const g = window.__game; g.state = { ...g.state, status: 'won' }; g.noteResultTasks(); g.state = { ...g.state, status: 'lost' }; g.noteResultTasks(); g.lastStatus = 'lost'; });
  await page.waitForTimeout(150);
  events = (await calls(page)).filter(c => /^event level_end/.test(c)).map(c => JSON.parse(c.slice('event level_end '.length)));
  assert.deepEqual(events.map(e => [e.level, e.level_name, e.success, e.result]), [[1, 'level_1', 1, 'won'], [1, 'level_1', 0, 'lost']], JSON.stringify(events));
  const rewardEvents = async () => (await calls(page)).filter(c => /^event (rewarded_ad_complete|rewarded_ad_skipped|ad_load_fail|reward_granted) /.test(c));
  await clear(page);
  await page.evaluate(() => window.__game.pageAction('free'));
  await page.waitForTimeout(100);
  assert.deepEqual(await rewardEvents(), ['event rewarded_ad_complete {"placement":"freeCoins"}', 'event reward_granted {"placement":"freeCoins","source":"ad"}'], 'video watched, then the coins paid');
  await clear(page);
  await page.evaluate(() => { window.__adAnswer = 'cancelled'; return window.__game.pageAction('free'); });
  await page.waitForTimeout(100);
  assert.deepEqual(await rewardEvents(), ['event rewarded_ad_skipped {"placement":"freeCoins"}'], 'not finished: nothing paid');
  await clear(page);
  await page.evaluate(() => { const g = window.__game; g.economy = { ...g.economy, purchases: { ...g.economy.purchases, noAds: true } }; return g.pageAction('staminaAd'); });
  await page.waitForTimeout(100);
  assert.deepEqual(await rewardEvents(), ['event reward_granted {"placement":"stamina","source":"ad_skip"}'], 'No Ads: paid with no video');
  await clear(page);
  await page.evaluate(() => { const g = window.__game; g.economy = { ...g.economy, purchases: { ...g.economy.purchases, noAds: false } }; window.__adAnswer = 'error'; return g.pageAction('free'); });
  await page.waitForTimeout(100);
  assert.deepEqual(await rewardEvents(), ['event ad_load_fail {"format":"rewarded","placement":"freeCoins","reason":"error"}'], 'no video to show: ad_load_fail, nothing paid');
  await clear(page);
  await page.evaluate(() => { const g = window.__game; g.returnToEndless(); g.state = { ...g.state, status: 'lost', score: 420, lines: 7 }; g.noteResultTasks(); g.lastStatus = 'lost'; });
  await page.waitForTimeout(150);
  assert.deepEqual((await calls(page)).filter(c => c.startsWith('event post_score')), ['event post_score {"score":420,"level":"endless","lines":7}'], 'endless: post_score');
  await clear(page);
  await page.evaluate(() => { const g = window.__game; g.screen = 'home'; g.overlay = null; g.openPage('shop'); });
  assert.deepEqual((await calls(page)).filter(c => c.startsWith('event shop_open')), ['event shop_open {"source":"home"}'], 'shop_open says where');
  await page.close();

  // 6. The tutorial (user 2026-11-29): a new install is asked its age first, over the tutorial board, and the tutorial
  // begins once it is answered; nothing is measured before the answer or for a child, an adult's tutorial is.
  page = await open({ tutorial: true });
  let first = await page.evaluate(() => ({ tutorial: window.__game.state.tutorial, screen: window.__game.screen, hits: window.__game.hits.map(h => h.id) }));
  assert.ok(first.tutorial && first.screen === 'game' && first.hits.includes('age:adult'), `asked before the tutorial: ${JSON.stringify(first)}`);
  assert.ok(!first.hits.some(id => !id.startsWith('age')), 'only the age sheet takes taps over the tutorial');
  assert.ok(!(await calls(page)).some(c => c.startsWith('event ')), 'before the age answer: no tutorial event');
  await answer(page, 'adult');
  first = await page.evaluate(() => ({ tutorial: window.__game.state.tutorial, screen: window.__game.screen, asked: !!window.__game.ageAsk, moves: window.__game.state.moves }));
  assert.deepEqual(first, { tutorial: true, screen: 'game', asked: false, moves: 0 }, 'answered: straight into the tutorial');
  assert.deepEqual((await calls(page)).filter(c => c.startsWith('event ')), ['event tutorial_begin'], 'an adult: tutorial_begin once');
  await page.close();
  page = await open({ tutorial: true });
  await answer(page, 'under13');
  assert.ok(await page.evaluate(() => window.__game.state.tutorial && window.__game.screen === 'game' && !window.__game.ageAsk), 'a child: into the tutorial');
  assert.ok(!(await calls(page)).some(c => c.startsWith('event ')), 'a child: nothing measured');
  await page.close();
  page = await open({ tutorial: true, age: 'adult' });
  assert.ok(!(await page.evaluate(() => window.__game.ageAsk)), 'answered before: not asked again');
  assert.ok((await calls(page)).includes('event tutorial_begin'), `answered before: ${(await calls(page)).join(' | ')}`);
  await page.close();

  // 7. Settings「数据统计」(08 §2): only an adult sees it; on by default; off stops collection and denies storage, on
  // again resumes; the choice survives a restart. A child has no such row.
  page = await open({ age: 'adult' });
  await page.evaluate(() => window.__game.openPage('homeSettings'));
  await page.waitForTimeout(150);
  let row = await page.evaluate(() => window.__game.hits.some(h => h.id === 'stats'));
  assert.ok(row, 'adult: 数据统计 row in settings');
  await clear(page);
  await tap(page, 'stats');
  await shop(page);
  assert.deepEqual(await calls(page), OFF, 'switched off: collection off, storage denied, event dropped');
  await clear(page);
  await tap(page, 'stats');
  await shop(page);
  assert.deepEqual(await calls(page), ['consent ANALYTICS_STORAGE GRANTED', 'enabled true', 'event shop_open'], 'switched on again');
  await tap(page, 'stats');
  await page.reload(); await page.waitForFunction(() => window.__game && !window.__game.booting); await page.waitForTimeout(200);
  await shop(page);
  assert.ok(!(await calls(page)).some(c => c.startsWith('event') || c === 'enabled true'), 'off survives a restart');
  await page.close();
  page = await open({ age: 'teen' });
  await page.evaluate(() => window.__game.openPage('homeSettings'));
  await page.waitForTimeout(150);
  assert.ok(!(await page.evaluate(() => window.__game.hits.some(h => h.id === 'stats'))), 'a child: no 数据统计 row');
  await page.close();

  // 8. EEA, UK, Switzerland: an adult follows UMP. Purpose 1 refused: off, and the game sets no analytics consent;
  // accepted: on, still without granting analytics storage itself (consent mode writes it); withdrawn: off again.
  const EEA = storage => ({ ok: true, status: 'OBTAINED', canRequestAds: true, privacyOptions: true, gdprApplies: 1, storageConsent: storage });
  page = await open({ age: 'adult', consent: EEA(false) });
  await shop(page);
  let eea = await calls(page);
  assert.deepEqual(eea, ['enabled false'], `EEA refused: ${eea.join(' | ')}`);
  await clear(page);
  await page.evaluate(s => { window.__consentState = s; window.__analyticsSync(); }, EEA(true));
  await shop(page);
  eea = await calls(page);
  assert.deepEqual(eea, [...DENIED, 'enabled true', 'event shop_open'], `EEA accepted: ${eea.join(' | ')}`);
  await clear(page);
  await page.evaluate(s => { window.__consentState = s; window.__analyticsSync(); }, EEA(false));
  await shop(page);
  assert.deepEqual(await calls(page), ['enabled false'], 'EEA withdrawn in privacy options: off');
  await page.close();
  // Region not known yet (UMP has not answered): an adult is not measured.
  page = await open({ age: 'adult', consent: { ok: false, status: 'UNKNOWN', canRequestAds: false, privacyOptions: false, gdprApplies: -1 } });
  await shop(page);
  assert.deepEqual(await calls(page), ['enabled false'], 'unknown region: off');
  await page.close();

  // 8. Crash reports (Crashlytics) follow the same players: off before an answer (reports keep waiting); an adult turns
  // them on and a page script error goes up once; a child's answer deletes waiting reports; the setting off does too.
  const crashCalls = page => page.evaluate(() => window.__crashCalls.slice());
  page = await open();
  assert.deepEqual(await crashCalls(page), ['enabled false'], 'crash: off and nothing deleted before an answer');
  await answer(page, 'adult');
  assert.deepEqual(await crashCalls(page), ['enabled false', 'enabled true'], 'crash: an adult turns it on');
  await page.evaluate(() => { setTimeout(() => { throw new TypeError('smoke script error'); }); setTimeout(() => { throw new TypeError('smoke script error'); }); });
  await page.waitForTimeout(150);
  assert.equal((await crashCalls(page)).filter(c => c === 'nonfatal TypeError: smoke script error').length, 1, 'one non-fatal per distinct error');
  errors.splice(0, errors.length, ...errors.filter(e => e !== 'smoke script error'));
  await page.evaluate(() => window.__game.options.analyticsSetting.set(false));
  assert.deepEqual((await crashCalls(page)).slice(-2), ['enabled false', 'delete unsent'], 'crash: the setting off deletes waiting reports');
  await page.close();
  page = await open();
  await answer(page, 'teen');
  assert.deepEqual(await crashCalls(page), ['enabled false', 'delete unsent'], 'crash: 13-17 never on, waiting reports deleted');
  await page.close();

  assert.deepEqual(errors, []);
  console.log('Analytics smoke passed: crash reports on and off with the same players (waiting reports deleted for under 18 or the setting off; one non-fatal per script error); a new install asked its age before the tutorial, tutorial_begin once an adult answers (none for a child); level_start / level_end with level_name and success, rewarded_ad_complete / rewarded_ad_skipped / ad_load_fail apart from reward_granted (none when the video is not finished; No Ads paid without a video, source ad_skip), post_score for endless, shop_open with its source; off before an answer (events dropped); 18+ measured with ad consent denied first (outside the EEA the game grants analytics storage); under 18 never measured; an answer survives a restart; settings 数据统计 (adults only) turns it off and on and is kept; in the EEA an adult follows UMP purpose 1 and the game never grants storage itself; unknown region: off.');
} finally {
  await browser?.close();
  server.close();
}
