/**
 * Interstitial ads (store app only, docs/SYSTEMS.md §6): shown when the player leaves a result screen, never during
 * play. Pacing is pure so it can be tested; "No Ads" turns them off entirely.
 */
export const INTERSTITIAL_RULES = Object.freeze({
  /** Only after this many campaign levels are cleared: the first sessions stay ad-free. */
  fromLevel: 8,
  /** Result screens left between two ads (wins, losses and endless game overs alike). */
  every: 3,
  /** Minimum time between ads, and after the session starts or a rewarded video. */
  gapMs: 90_000,
});

export type AdPacing = { breaks: number; lastAt: number };
export interface InterstitialGateway {
  /** Resolves once the ad is closed (true) or when none could be shown (false, the game just continues). */
  show(): Promise<boolean>;
}

export const startPacing = (now: number): AdPacing => ({ breaks: 0, lastAt: now });
/** Counts one result screen left; the caller shows an ad when it is due. */
export function countBreak(p: AdPacing): AdPacing { return { ...p, breaks: p.breaks + 1 }; }
export function interstitialDue(p: AdPacing, cleared: number, now: number, noAds: boolean): boolean {
  return !noAds && cleared >= INTERSTITIAL_RULES.fromLevel && p.breaks >= INTERSTITIAL_RULES.every && now - p.lastAt >= INTERSTITIAL_RULES.gapMs;
}
/** After an interstitial or a rewarded video: the next one waits a full gap and `every` results. */
export const adShown = (now: number): AdPacing => ({ breaks: 0, lastAt: now });
