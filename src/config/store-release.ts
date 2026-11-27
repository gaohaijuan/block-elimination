/**
 * Store release identity (docs/MOBILE.md「正式包」). The company's values live in store-release.json at the repo root;
 * `npm run build:release` checks them with releaseProblems() and compiles the ad units into dist/mobile, and the
 * Android release build checks the same file (android/app/build.gradle). Every other build gets Google's test ads,
 * so a debug app never shows live ads and a release can never ship test ones.
 * No imports: scripts/build.mjs loads this file directly.
 */
export type StoreRelease = { packageName: string; admobAppId: string; rewardedUnitId: string; interstitialUnitId: string; privacyPolicyUrl?: string; playGamesProjectId?: string };
export type AdUnits = { rewarded: string; interstitial: string; testing: boolean };

/** Google's published test publisher: every ID under it serves test ads only. */
export const GOOGLE_TEST_PUBLISHER = '3940256099942544';
export const ADMOB_TEST_APP_ID = 'ca-app-pub-3940256099942544~3347511713';
export const ADMOB_TEST_UNITS: AdUnits = Object.freeze({
  rewarded: 'ca-app-pub-3940256099942544/5224354917',
  interstitial: 'ca-app-pub-3940256099942544/1033173712',
  testing: true,
});
export const DEBUG_PACKAGE = 'dev.blockspree.debug';

const PACKAGE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const APP_ID = /^ca-app-pub-(\d{16})~\d{10}$/;
const UNIT_ID = /^ca-app-pub-(\d{16})\/\d{10}$/;

/**
 * The public privacy policy page (Play Console 应用内容 › 隐私政策, docs/PLAY_CONSOLE.md): an https address, or '' while
 * none is set. Once set, the settings page links to it and the phone opens it in its browser.
 */
export function privacyPolicyUrl(value: unknown): string {
  const url = value && typeof value === 'object' ? (value as Record<string, unknown>).privacyPolicyUrl : undefined;
  if (typeof url !== 'string') return '';
  try { const parsed = new URL(url); return parsed.protocol === 'https:' && parsed.hostname.includes('.') && !/\s/.test(url) ? url : ''; } catch { return ''; }
}

/** Everything that stops a release build; empty when the file is ready. */
export function releaseProblems(value: unknown): string[] {
  const r = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const text = (key: keyof StoreRelease) => typeof r[key] === 'string' ? r[key] as string : '';
  const problems: string[] = [];
  const pkg = text('packageName');
  if (!PACKAGE.test(pkg)) problems.push('packageName: the Play package name, e.g. com.company.game');
  else if (pkg === DEBUG_PACKAGE || pkg.endsWith('.debug')) problems.push('packageName: the debug package cannot be released');
  const publishers = new Set<string>();
  for (const [key, pattern, shape] of [['admobAppId', APP_ID, 'ca-app-pub-<16 digits>~<10 digits>'], ['rewardedUnitId', UNIT_ID, 'ca-app-pub-<16 digits>/<10 digits>'], ['interstitialUnitId', UNIT_ID, 'ca-app-pub-<16 digits>/<10 digits>']] as const) {
    const match = pattern.exec(text(key));
    if (!match) problems.push(`${key}: expected ${shape}`);
    else if (match[1] === GOOGLE_TEST_PUBLISHER) problems.push(`${key}: Google's test ID cannot be released`);
    else publishers.add(match[1]);
  }
  if (publishers.size > 1) problems.push('admobAppId, rewardedUnitId and interstitialUnitId must come from the same AdMob account');
  if (text('rewardedUnitId') && text('rewardedUnitId') === text('interstitialUnitId')) problems.push('rewardedUnitId and interstitialUnitId must be different ad units');
  if (r.privacyPolicyUrl !== undefined && !privacyPolicyUrl(r)) problems.push('privacyPolicyUrl: the https:// address of the public privacy policy page');
  // The cloud save's Play Games Services project (Play Console › Play Games Services › Configuration), optional.
  if (r.playGamesProjectId !== undefined && !/^\d{6,20}$/.test(String(r.playGamesProjectId))) problems.push('playGamesProjectId: the Play Games Services project ID, digits only');
  return problems;
}

export const releaseAdUnits = (r: StoreRelease): AdUnits => ({ rewarded: r.rewardedUnitId, interstitial: r.interstitialUnitId, testing: false });
