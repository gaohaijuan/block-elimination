/**
 * Difficulty tuner state (docs/TUNER.md). Game-agnostic: a game lists, per level, a few authored versions from
 * easiest to hardest with one marked as shipped; the tuner remembers which version each level uses.
 * Resolution order: a per-level pick, else the global preset (one step easier / shipped / one step harder).
 */
export type TunerPreset = 'easy' | 'standard' | 'hard';
export const TUNER_PRESETS: readonly TunerPreset[] = ['easy', 'standard', 'hard'];
export type TunerState = { preset: TunerPreset; picks: Record<string, number> };
export const EMPTY_TUNER: TunerState = { preset: 'standard', picks: {} };

/** `versions(id)` = how many versions a level has, 0 when unknown. */
export function sanitizeTuner(raw: unknown, versions: (id: string) => number): TunerState {
  const value = raw && typeof raw === 'object' ? raw as Partial<TunerState> : {};
  const preset = TUNER_PRESETS.includes(value.preset as TunerPreset) ? value.preset as TunerPreset : 'standard';
  const picks: Record<string, number> = {};
  for (const [id, pick] of Object.entries(value.picks && typeof value.picks === 'object' ? value.picks : {}))
    if (Number.isInteger(pick) && pick >= 0 && pick < versions(id)) picks[id] = pick;
  return { preset, picks };
}

/** The version index a level plays with. */
export function resolveVersion(state: TunerState, id: string, shipped: number, count: number): number {
  if (id in state.picks) return state.picks[id];
  const shift = state.preset === 'easy' ? -1 : state.preset === 'hard' ? 1 : 0;
  return Math.max(0, Math.min(count - 1, shipped + shift));
}

/** Picking the version the preset already gives clears the pick, so presets keep working for that level. */
export function pickVersion(state: TunerState, id: string, index: number | null, shipped: number, count: number): TunerState {
  const picks = { ...state.picks };
  delete picks[id];
  const next = { ...state, picks };
  if (index !== null && resolveVersion(next, id, shipped, count) !== index) picks[id] = index;
  return next;
}

export function setPreset(state: TunerState, preset: TunerPreset): TunerState {
  return { ...state, preset };
}

/** Levels whose version differs from the shipped one, in level order, for the "已改" summary. */
export function changedLevels(state: TunerState, ids: readonly string[], shipped: (id: string) => number, count: (id: string) => number): string[] {
  return ids.filter(id => count(id) > 0 && resolveVersion(state, id, shipped(id), count(id)) !== shipped(id));
}

/** Met, too easy or too hard: a casual win rate against its target (± band), with the skilled win rate as a floor. */
export function judgeRate(casual: number, target: number, band = .1, expert = 1, expertFloor = 0): 'ok' | 'easy' | 'hard' {
  if (expert < expertFloor || casual < target - band) return 'hard';
  return casual > target + band ? 'easy' : 'ok';
}
