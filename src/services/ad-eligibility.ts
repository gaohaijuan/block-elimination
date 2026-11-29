/**
 * Who may see ads, by age and country (coordinator #26, 2026-11-27; docs/ADS_AGE.md). The store app asks once for the
 * player's birth year and month on a neutral screen they may skip; nothing is assumed from the store language,
 * currency or account. The country comes from the phone's SIM and mobile network.
 * - Age unknown (skipped, an old save never asked, a broken record) or under 13: no ads at all — the SDK is not
 *   started, nothing preloads, ad entries hide; the game and its basic claims work as with ads switched off.
 * - 13–17: only in a country listed in TEEN_MIN_AGE, at or above its age, treated as a child by AdMob (CHILD treatment,
 *   content rating G: no personalised ads, no advertising ID, no third-party ad services); an unknown country, a country
 *   with no rule here, or a younger age: no ads. Studio standard (game-studio-pipeline 07, user 2026-11-29): the UK only.
 * - 18 and over: ads as consent allows (UMP decides, as before), capped at content rating T.
 */

export const AGE_KEY = 'wood-blocks.age.v1';
/** What the player answered: a birth month, or that they skipped. */
export type AgeRecord = { v: 1; year: number; month: number; at: number } | { v: 1; skipped: true; at: number };
export type AgeBand = 'unknown' | 'under13' | '13-15' | '16-17' | 'adult';
/** The SDK setting for a player who may see ads. */
export type AdTreatment = 'teen' | 'adult';
export type Eligibility =
  | { ads: true; treatment: AdTreatment; band: AgeBand; region: string | null; reason: string }
  | { ads: false; band: AgeBand; region: string | null; reason: string };

/** The earliest birth year the screen offers. */
export const FIRST_BIRTH_YEAR = 1920;

export function readAge(raw: string | null | undefined, now = new Date()): AgeRecord | null {
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (!v || v.v !== 1) return null;
    const at = Number(v.at) || 0;
    if (v.skipped === true) return { v: 1, skipped: true, at };
    const year = Number(v.year), month = Number(v.month);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12 || year < FIRST_BIRTH_YEAR) return null;
    // A birth month still to come is not an answer.
    if (year > now.getFullYear() || (year === now.getFullYear() && month > now.getMonth() + 1)) return null;
    return { v: 1, year, month, at };
  } catch { return null; }
}

/**
 * Whole years on `now` for someone born in that month. Only the month is known, so the birthday is taken as the
 * month's last day: in their birth month a player counts as the younger age (the safe side).
 */
export function ageOn(year: number, month: number, now = new Date()): number {
  const months = (now.getFullYear() - year) * 12 + (now.getMonth() + 1 - month);
  return Math.max(0, Math.floor((months - 1) / 12));
}

export function bandOf(age: number | null): AgeBand {
  if (age === null || !Number.isFinite(age)) return 'unknown';
  if (age < 13) return 'under13';
  if (age < 16) return '13-15';
  if (age < 18) return '16-17';
  return 'adult';
}

/**
 * The youngest age at which a 13–17 player may see ads (as a child to AdMob: CHILD treatment, rating G), per country
 * (ISO 3166 alpha-2). Only countries with a basis written down in docs/ADS_AGE.md; any other country, and an unknown
 * one, is closed to players under 18. User 2026-11-29 (studio standard): the UK only. Until 0.8.5 the US and the UK
 * opened at 13 and the EEA, CH, CA, JP and KR at 16, with the TEEN treatment and rating T.
 */
export const TEEN_MIN_AGE: Readonly<Record<string, number>> = {
  // United Kingdom: Data Protection Act 2018 s.9 sets 13; the Children's Code asks for no profiling by default under
  // 18, which the CHILD treatment keeps.
  GB: 13,
};

/** ISO country from the SIM and the network; null when neither is there or they disagree. */
export function regionOf(signals: { sim?: string | null; network?: string | null } | null): string | null {
  const clean = (v: string | null | undefined) => typeof v === 'string' && /^[a-z]{2}$/i.test(v.trim()) ? v.trim().toUpperCase() : null;
  const sim = clean(signals?.sim), network = clean(signals?.network);
  if (sim && network && sim !== network) return null;
  return sim ?? network;
}

export function eligibility(record: AgeRecord | null, region: string | null, now = new Date(), table = TEEN_MIN_AGE): Eligibility {
  const age = record && !('skipped' in record) ? ageOn(record.year, record.month, now) : null;
  const band = bandOf(age);
  if (age === null) return { ads: false, band, region, reason: record ? 'age skipped' : 'age not asked' };
  if (age < 13) return { ads: false, band, region, reason: 'under 13' };
  if (age >= 18) return { ads: true, treatment: 'adult', band, region, reason: 'adult' };
  if (!region) return { ads: false, band, region, reason: 'teen, country unknown' };
  const min = table[region];
  if (min === undefined) return { ads: false, band, region, reason: `teen, no rule for ${region}` };
  if (age < min) return { ads: false, band, region, reason: `teen under ${min} in ${region}` };
  return { ads: true, treatment: 'teen', band, region, reason: `teen ${min}+ in ${region}` };
}

/** Same answer for ads? (A change means the SDK setting is redone and anything loaded is dropped.) */
export function sameEligibility(a: Eligibility, b: Eligibility) {
  return a.ads === b.ads && (!a.ads || !b.ads || a.treatment === b.treatment);
}

/** The age answer and the country for one app run; the page's storage keeps the answer. */
export type AdGate = {
  eligibility(): Eligibility;
  /** 'ask': never answered (a new install or an old save) — the screen opens once; 'skipped' may answer later in settings. */
  state(): 'ask' | 'answered' | 'skipped';
  /** A birth month (only while not answered yet; an answer is kept, not changed). */
  answer(year: number, month: number): void;
  skip(): void;
  /** Reads the country again (at start, and back from the background). */
  refreshRegion(): Promise<void>;
};
export function createAdGate(options: {
  read(): string | null; write(value: string): void;
  region(): Promise<{ sim?: string | null; network?: string | null } | null>;
  /** QA app only: a fixed country ('' = unknown); undefined = the phone's. */
  regionOverride?: () => string | undefined;
  onChange?: (now: Eligibility) => void;
  now?: () => Date;
}): AdGate {
  const now = options.now ?? (() => new Date());
  let record = readAge(options.read(), now()), region: string | null = null, last = eligibility(record, region, now());
  const save = (next: AgeRecord) => { record = next; try { options.write(JSON.stringify(next)); } catch { /* kept for this run */ } changed(); };
  const changed = () => {
    const next = eligibility(record, region, now());
    if (next.reason === last.reason && sameEligibility(next, last)) return;
    last = next;
    try { options.onChange?.(next); } catch { /* the gate keeps its answer */ }
  };
  return {
    eligibility: () => eligibility(record, region, now()),
    state: () => !record ? 'ask' : 'skipped' in record ? 'skipped' : 'answered',
    answer(year, month) {
      if (record && !('skipped' in record)) return;
      const next = readAge(JSON.stringify({ v: 1, year, month, at: now().getTime() }), now());
      if (next) save(next);
    },
    skip() { if (!record) save({ v: 1, skipped: true, at: now().getTime() }); },
    async refreshRegion() {
      const fixed = options.regionOverride?.();
      region = fixed !== undefined ? regionOf({ sim: fixed }) : regionOf(await options.region().catch(() => null));
      changed();
    },
  };
}
