/**
 * Ads and analytics by the player's age band (studio rule, user 2026-11-29: game-studio-pipeline 07 §2–3, 11 §4.4;
 * docs/ADS_AGE.md). The store app asks once, before the tutorial, on a neutral screen with three equal buttons and no
 * skip: 12 or under / 13–17 / 18 or over. Nothing is assumed from the store language, currency, account or country.
 * - Not answered yet: no ad is requested and nothing is measured.
 * - Under 18 (12 or under, and 13–17): ads as a child to AdMob — CHILD treatment and content rating G (no personalised
 *   ads, no advertising ID, no third-party ad services); consent (UMP) is asked as under the age of consent, so no form
 *   shows and a missing consent does not stop these ads. No analytics.
 * - 18 and over: ads as consent allows (UMP decides), capped at content rating T; analytics on.
 * Until 1.1.1 the screen asked a birth month (and could be skipped: no ads), and 13–17 saw ads only in countries listed
 * by the SIM and network; both are gone.
 */

export const AGE_KEY = 'wood-blocks.age.v1';
/** The three answers. */
export type AgeBand = 'under13' | 'teen' | 'adult';
export const AGE_BANDS: readonly AgeBand[] = ['under13', 'teen', 'adult'];
/** What the player answered (v2). A v1 birth month still reads as its band; a v1 skip counts as not answered. */
export type AgeRecord = { v: 2; band: AgeBand; at: number };
/** The SDK setting: under 18 as a child, 18 and over as an adult. */
export type AdTreatment = 'child' | 'adult';
export type Eligibility =
  | { ads: true; treatment: AdTreatment; band: AgeBand; analytics: boolean; reason: string }
  | { ads: false; band: null; analytics: false; reason: string };

/** Whole years on `now` for someone born in that month (v1 records only: the birthday counts as the month's last day). */
export function ageOn(year: number, month: number, now = new Date()): number {
  const months = (now.getFullYear() - year) * 12 + (now.getMonth() + 1 - month);
  return Math.max(0, Math.floor((months - 1) / 12));
}

export function readAge(raw: string | null | undefined, now = new Date()): AgeRecord | null {
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (!v) return null;
    const at = Number(v.at) || 0;
    if (v.v === 2) return AGE_BANDS.includes(v.band) ? { v: 2, band: v.band, at } : null;
    if (v.v !== 1 || v.skipped === true) return null;
    const year = Number(v.year), month = Number(v.month);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12 || year < 1900) return null;
    if (year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth() + 1)) return null;
    const age = ageOn(year, month, now);
    return { v: 2, band: age < 13 ? 'under13' : age < 18 ? 'teen' : 'adult', at };
  } catch { return null; }
}

export function eligibility(record: AgeRecord | null): Eligibility {
  if (!record) return { ads: false, band: null, analytics: false, reason: 'age not asked' };
  if (record.band === 'adult') return { ads: true, treatment: 'adult', band: 'adult', analytics: true, reason: 'adult' };
  return { ads: true, treatment: 'child', band: record.band, analytics: false, reason: record.band === 'teen' ? '13-17 as a child' : '12 or under as a child' };
}

/** Same answer for ads? (A change means the SDK setting is redone and anything loaded is dropped.) */
export function sameEligibility(a: Eligibility, b: Eligibility) {
  return a.ads === b.ads && (!a.ads || !b.ads || a.treatment === b.treatment);
}

/** The age answer for the app; the page's storage keeps it. */
export type AdGate = {
  eligibility(): Eligibility;
  /** 'ask': never answered (a new install, an old save, or a v1 skip) — the screen opens once. */
  state(): 'ask' | 'answered';
  /** The band picked (only while not answered: an answer is kept, never changed). */
  answer(band: AgeBand): void;
};
export function createAdGate(options: {
  read(): string | null; write(value: string): void;
  onChange?: (now: Eligibility) => void;
  now?: () => Date;
}): AdGate {
  const now = options.now ?? (() => new Date());
  let record = readAge(options.read(), now());
  return {
    eligibility: () => eligibility(record),
    state: () => record ? 'answered' : 'ask',
    answer(band) {
      if (record || !AGE_BANDS.includes(band)) return;
      record = { v: 2, band, at: now().getTime() };
      try { options.write(JSON.stringify(record)); } catch { /* kept for this run */ }
      try { options.onChange?.(eligibility(record)); } catch { /* the gate keeps its answer */ }
    },
  };
}
