/**
 * Applies the difficulty tuner's choices (docs/TUNER.md) to the campaign: a chosen version swaps a level's goals,
 * supply pressure and seed, star lines and description in place; null restores the shipped definition.
 * The starting board never changes between versions.
 */
import { LEVELS } from './levels.ts';
import { LEVEL_TARGETS, LEVEL_VARIANTS, type LevelTarget, type LevelVariant } from './level-variants.ts';
import { judgeRate } from '../tuner/model.ts';
import type { LevelDefinition } from './level-types.ts';

type Tunable = Pick<LevelDefinition, 'goals' | 'flow' | 'starScores' | 'description'>;
// Plain JSON data; the WeChat runtime has no structuredClone.
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const shipped = new Map<string, Tunable>();

export function levelVersions(id: string): readonly LevelVariant[] { return LEVEL_VARIANTS[id] ?? []; }
export function shippedVersion(id: string): number { return Math.max(0, levelVersions(id).findIndex(version => version.shipped)); }
export function levelTarget(id: string): LevelTarget | undefined { return LEVEL_TARGETS[id]; }
/** The launch rules (docs/CAMPAIGN.md): casual win rate within ±10 points of the curve and the expert at its floor.
 * A learning level may be easier as long as it is not a sure thing; a lone combo goal (it does not scale) or a level
 * already at the supply-pressure ceiling may be up to 15 points easier. */
export function judgeVersion(id: string, rates: { casual: number; expert: number; goals?: { kind: string }[]; pressure?: number }) {
  const target = LEVEL_TARGETS[id];
  if (!target) return 'ok';
  const verdict = judgeRate(rates.casual, target.casual, .1, rates.expert, target.expert);
  if (verdict !== 'easy') return verdict;
  if (target.role === 'learn') return rates.casual <= .99 ? 'ok' : verdict;
  const capped = !!rates.goals?.every(goal => goal.kind === 'combo') || (rates.pressure ?? 0) >= 1.5;
  return capped && rates.casual <= target.casual + .15 ? 'ok' : verdict;
}

export function applyLevelVersion(id: string, index: number | null) {
  const level = LEVELS.find(item => item.id === id) as LevelDefinition | undefined;
  if (!level) return;
  if (!shipped.has(id)) shipped.set(id, copy({ goals: level.goals, flow: level.flow, starScores: level.starScores, description: level.description }));
  const version = index === null ? undefined : levelVersions(id)[index];
  const base = shipped.get(id)!;
  const next: Tunable = version && !version.shipped
    ? { goals: copy(version.goals), flow: { ...base.flow!, seed: version.seed, pressure: version.pressure }, starScores: version.starScores, description: version.description }
    : copy(base);
  Object.assign(level, next);
}
