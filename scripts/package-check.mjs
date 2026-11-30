/**
 * Checks the Android packages handed to the coordinator from the files themselves (605 AAB: its page still read out
 * "30关" and the test entry's all-levels unlock). Prints yes/no lines and counts only, never an ad ID.
 *   node scripts/package-check.mjs <debug.apk> <release.aab>
 * Ad IDs are checked where the game sets them, the page code and the manifest: the AdMob plugin's own classes carry
 * Google's test units as constants, used only when a request asks for testing.
 * AAB: unsigned (no META-INF signature), no Google test ad IDs, no preview hooks, the eight products, this version, and
 * its own page booted in Chrome: screen reader text in Chinese and English with the real level count, the bundled
 * bold CJK fonts (with their licence) present and loaded for Chinese.
 * APK: package and version (aapt2), only Google's test ad IDs, the same page text.
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { serve } from './server.mjs';
import { LEVELS } from '../src/core/levels.ts';
import { PRODUCTS } from '../src/services/purchases.ts';

const [apk, aab] = process.argv.slice(2);
if (!apk || !aab) { console.error('usage: node scripts/package-check.mjs <debug.apk> <release.aab>'); process.exit(2); }
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const code = String(version.split('.').reduce((sum, n, i) => sum + Number(n) * [10000, 100, 1][i], 0));
const TEST_PUBLISHER = 'ca-app-pub-3940256099942544';
const HOOKS = ['__createPlayBilling', '__createAdMob', '__playPlugin', '__cloudPlugin', '__analyticsPlugin'];
let failed = 0;
const line = (label, ok, note = '') => { if (!ok) failed++; console.log(`  ${ok ? 'yes' : 'NO '}  ${label}${note ? ` (${note})` : ''}`); };
const unpack = file => { const dir = mkdtempSync(path.join(tmpdir(), 'pkg-')); execFileSync('unzip', ['-q', '-o', file, '-d', dir]); return dir; };
const files = dir => readdirSync(dir, { recursive: true }).map(name => path.join(dir, name)).filter(f => statSync(f).isFile());
const publishers = text => new Set(text.match(/ca-app-pub-\d{16}/g) ?? []);
// Firebase Analytics (docs/MOBILE.md「数据统计」): each package carries the Firebase app registered for its own package
// name (google-services.json, kept out of the repo), compared and never printed.
const SERVICES = new URL('../android/app/google-services.json', import.meta.url);
const firebaseApp = pkg => { try { return JSON.parse(readFileSync(SERVICES, 'utf8')).client.find(c => c.client_info.android_client_info.package_name === pkg)?.client_info.mobilesdk_app_id ?? ''; } catch { return ''; } };
const POLICY = JSON.parse(readFileSync(new URL('../store-release.json', import.meta.url), 'utf8')).privacyPolicyUrl;
// 1.1.8: both pages on the company site (Chinese players get /zh/), and nothing of the old studio site.
const POLICY_PAGES = ['https://www.tengdagames.com/games/block-spree/privacy/en/', 'https://www.tengdagames.com/games/block-spree/privacy/zh/'];
const companyPolicyOnly = js => POLICY === POLICY_PAGES[0] && POLICY_PAGES.every(url => js.includes(JSON.stringify(url))) && !js.includes('pages.dev');
const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });

/** The packaged page: what its screen reader text says once the game has started, in two languages. */
async function page(publicDir) {
  const html = readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  line('index.html claims no level count, test entry or all-levels unlock', !/\d+\s*关|测试|全部选关/.test(html));
  const fontsDir = path.join(publicDir, 'assets/fonts'), fonts = existsSync(fontsDir) ? readdirSync(fontsDir) : [];
  line('bundled bold CJK fonts and their licence', ['block-cjk-sc.js', 'block-cjk-tc.js', 'block-cjk-jp.js', 'block-cjk-kr.js', 'OFL.txt'].every(f => fonts.includes(f)));
  const server = serve(0, publicDir); await once(server, 'listening');
  try {
    for (const [locale, words] of [['zh-CN', `共 ${LEVELS.length} 关`], ['en-US', `${LEVELS.length} levels`]]) {
      const context = await browser.newContext({ locale, viewport: { width: 390, height: 844 } });
      const tab = await context.newPage();
      const errors = [];
      tab.on('pageerror', error => errors.push(error.message));
      await tab.goto(`http://127.0.0.1:${server.address().port}/`);
      await tab.waitForFunction(() => document.querySelector('#instructions')?.textContent.includes('8×8') && document.documentElement.lang !== 'zh-CN', null, { timeout: 10_000 }).catch(() => undefined);
      await tab.waitForTimeout(500);
      const text = await tab.evaluate(() => [...document.querySelectorAll('.sr-only')].map(el => el.textContent).join(' '));
      line(`booted page (${locale}) reads "${words}"`, text.includes(words) && !/测试|全部选关|\b30\s*关/.test(text), errors.length ? `page errors: ${errors.join(' | ')}` : '');
      if (locale === 'zh-CN') {
        const bold = await tab.waitForFunction(() => [...document.fonts].some(f => f.family.includes('Block Bold zh-Hans') && f.status === 'loaded'), null, { timeout: 10_000 }).then(() => true, () => false);
        line('booted page (zh-CN) draws Chinese in the bundled bold face', bold);
      }
      await context.close();
    }
  } finally { server.close(); }
}

try {
  console.log(`AAB ${path.basename(aab)}`);
  const entries = execFileSync('unzip', ['-Z1', aab], { encoding: 'utf8' }).split('\n');
  line('unsigned: no META-INF signature', !entries.some(e => /^META-INF\/.*\.(RSA|DSA|EC|SF)$/i.test(e)));
  const release = unpack(aab), releasePublic = path.join(release, 'base/assets/public');
  const releaseJs = readFileSync(path.join(releasePublic, 'app.js'), 'utf8');
  const releaseIds = publishers(releaseJs + readFileSync(path.join(release, 'base/manifest/AndroidManifest.xml'), 'latin1'));
  line('no Google test ad IDs in the page code or manifest', releaseIds.size > 0 && !releaseIds.has(TEST_PUBLISHER), `${releaseIds.size} publisher`);
  line('no preview hooks', HOOKS.every(h => !releaseJs.includes(h)));
  line(`all ${PRODUCTS.length} products`, PRODUCTS.every(p => releaseJs.includes(`"${p.id}"`)));
  line(`version ${version}`, releaseJs.includes(`"${version}"`));
  // Ads by age band (docs/ADS_AGE.md): the three-band age gate is in; the QA app's age reset is not; the ads
  // SDK carries the age treatment (play-services-ads 25.3.0 or later) and the app sets it (teens: CHILD, rating G).
  line('age gate (three bands) before any ad', releaseJs.includes('wood-blocks.age.v1') && releaseJs.includes('underAgeOfConsent'));
  line('no QA age reset', !releaseJs.includes('清除年龄，重新询问'));
  const dex = readdirSync(path.join(release, 'base/dex')).map(f => readFileSync(path.join(release, 'base/dex', f), 'latin1')).join('');
  line('ads SDK with the age treatment, set by the app', dex.includes('setAgeRestrictedTreatment') && dex.includes('AdConsentPlugin'));
  // Cloud save (docs/MOBILE.md「云存档」): the release carries store-release.json's Play Games project (compared, not printed).
  const games = JSON.parse(readFileSync(new URL('../store-release.json', import.meta.url), 'utf8')).playGamesProjectId;
  line('Play Games project for the cloud save', !!games && readFileSync(path.join(release, 'base/resources.pb'), 'latin1').includes(String(games)));
  const releasePkg = JSON.parse(readFileSync(new URL('../store-release.json', import.meta.url), 'utf8')).packageName, releaseApp = firebaseApp(releasePkg);
  const manifestPb = readFileSync(path.join(release, 'base/manifest/AndroidManifest.xml'), 'latin1');
  line('Firebase Analytics for this package, off until the age answer allows it', !!releaseApp && readFileSync(path.join(release, 'base/resources.pb'), 'latin1').includes(releaseApp) && dex.includes('FirebaseAnalyticsPlugin') && ['firebase_analytics_collection_enabled', 'google_analytics_adid_collection_enabled', 'google_analytics_default_allow_analytics_storage', 'google_analytics_default_allow_ad_personalization_signals'].every(k => manifestPb.includes(k)));
  // Crashlytics (src/services/crash.ts): the plugin, off in the manifest, and the build id the Gradle plugin writes
  // (without it Crashlytics stops the app at start). The test crash button is QA-only.
  const resPb = readFileSync(path.join(release, 'base/resources.pb'), 'latin1');
  line('Crashlytics in the app, off until the age answer allows it, with its build id', dex.includes('FirebaseCrashlyticsPlugin') && manifestPb.includes('firebase_crashlytics_collection_enabled') && /crashlytics[._]mapping_file_id|crashlytics[._]android[._]build_id/.test(resPb));
  line('no QA test crash', !releaseJs.includes('测试崩溃'));
  // Nothing of the ads SDK at launch and no Privacy Sandbox ad permissions (studio checklist, 2026-11-29).
  line('no ads SDK init provider, no ad services permissions', !manifestPb.includes('MobileAdsInitProvider') && !manifestPb.includes('ACCESS_ADSERVICES_'));
  // Privacy policy (Play 应用内容 requires it): the settings row links to store-release.json's page.
  line('settings links the privacy policy page', !!POLICY && releaseJs.includes(JSON.stringify(POLICY)));
  line('policy pages /en/ and /zh/ on www.tengdagames.com, no old studio site', companyPolicyOnly(releaseJs));
  await page(releasePublic);
  rmSync(release, { recursive: true, force: true });

  console.log(`APK ${path.basename(apk)}`);
  const aapt = ['36.0.0', '35.0.0', '34.0.0'].map(v => path.join(process.env.ANDROID_HOME ?? '', 'build-tools', v, 'aapt2')).find(existsSync);
  const badging = aapt ? execFileSync(aapt, ['dump', 'badging', apk], { encoding: 'utf8' }) : '';
  const pkg = badging.match(/package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/);
  line(`version ${version} (${code})`, !!pkg && pkg[2] === code && pkg[3] === version, pkg ? `${pkg[1]} ${pkg[2]} ${pkg[3]}` : 'aapt2 not found');
  const debug = unpack(apk);
  const ids = publishers(readFileSync(path.join(debug, 'assets/public/app.js'), 'utf8') + (aapt ? execFileSync(aapt, ['dump', 'xmltree', '--file', 'AndroidManifest.xml', apk], { encoding: 'utf8' }) : ''));
  line('only Google test ad IDs in the page code and manifest', ids.size > 0 && [...ids].every(id => id === TEST_PUBLISHER), `${ids.size} publisher`);
  const debugManifest = aapt ? execFileSync(aapt, ['dump', 'xmltree', '--file', 'AndroidManifest.xml', apk], { encoding: 'utf8' }) : '';
  line('no ads SDK init provider, no ad services permissions', !!debugManifest && !debugManifest.includes('MobileAdsInitProvider') && !debugManifest.includes('ACCESS_ADSERVICES_'));
  // The QA app's package is not the Play Games project's: it carries no project, so its cloud save row stays hidden.
  const gamesId = JSON.parse(readFileSync(new URL('../store-release.json', import.meta.url), 'utf8')).playGamesProjectId;
  line('no Play Games project (debug package cannot sign in)', !gamesId || !readFileSync(apk, 'latin1').includes(String(gamesId)));
  line('QA age reset (diagnostics page)', readFileSync(path.join(debug, 'assets/public/app.js'), 'utf8').includes('清除年龄，重新询问'));
  line('QA test crash (diagnostics page)', readFileSync(path.join(debug, 'assets/public/app.js'), 'utf8').includes('测试崩溃'));
  const debugApp = firebaseApp(pkg?.[1] ?? '');
  line('Firebase Analytics on the QA app\'s own Firebase app', !!debugApp && readFileSync(apk, 'latin1').includes(debugApp));
  line('settings links the privacy policy page', !!POLICY && readFileSync(path.join(debug, 'assets/public/app.js'), 'utf8').includes(JSON.stringify(POLICY)));
  line('policy pages /en/ and /zh/ on www.tengdagames.com, no old studio site', companyPolicyOnly(readFileSync(path.join(debug, 'assets/public/app.js'), 'utf8')));
  await page(path.join(debug, 'assets/public'));
  rmSync(debug, { recursive: true, force: true });
} finally { await browser.close(); }
console.log(failed ? `${failed} check(s) failed` : 'All package checks passed.');
process.exit(failed ? 1 : 0);
