/** Local campaign progress contains completed levels and one-time lesson notices. */
export type CampaignProgress = {
  version: 1; completed: string[]; lessonsSeen: string[];
  /** Studio baseline 61: losses in a row on one level (a win there or a loss elsewhere restarts it); absent = none. */
  losses?: { id: string; count: number };
  /** Protected levels where the retry gift was already given (once per level); absent = none. */
  gifted?: string[];
  /** Tools whose unlock gift was given (TOOL_UNLOCKS); absent = none. */
  unlocked?: string[];
  /** The Swap lesson (dimmed screen, one free Swap the first time stuck) was shown. */
  swapTaught?: true;
};

export const CAMPAIGN_STORAGE_KEY = 'wood-blocks.campaign.v1';
/** 230 campaign levels (docs/CAMPAIGN.md); level-01 … level-99, level-100 … level-230 (201–230 in 1.3.0). */
export const CAMPAIGN_LEVEL_COUNT = 230;
export const CAMPAIGN_LEVEL_IDS: readonly string[] = Array.from({ length: CAMPAIGN_LEVEL_COUNT }, (_, index) => `level-${String(index + 1).padStart(2, '0')}`);
const lessonIds = (ids: readonly string[]) => ids;

/** Unknown versions and damaged saves start clean; valid entries remain in level order. */
export function sanitizeCampaign(value: unknown, ids: readonly string[] = CAMPAIGN_LEVEL_IDS): CampaignProgress {
  const empty = (): CampaignProgress => ({ version: 1, completed: [], lessonsSeen: [] });
  try {
    const source = typeof value === 'string' ? JSON.parse(value) : value;
    if (!source || typeof source !== 'object' || Array.isArray(source) || source.version !== 1) return empty();
    const clean = (entries: unknown) => {
      const valid = new Set(Array.isArray(entries) ? entries.filter(entry => typeof entry === 'string') : []);
      return [...new Set(ids)].filter(id => valid.has(id));
    };
    const noticed = new Set(Array.isArray(source.lessonsSeen) ? source.lessonsSeen.filter((entry: unknown) => typeof entry === 'string') : []);
    const progress: CampaignProgress = { version: 1, completed: clean(source.completed), lessonsSeen: lessonIds(ids).filter(id => noticed.has(id)) };
    const losses = source.losses;
    if (losses && typeof losses === 'object' && ids.includes(losses.id) && Number.isSafeInteger(losses.count) && losses.count > 0)
      progress.losses = { id: losses.id, count: Math.min(losses.count, 99) };
    const gifted = clean(source.gifted);
    if (gifted.length) progress.gifted = gifted;
    const unlocked = Array.isArray(source.unlocked) ? TOOL_UNLOCKS.map(u => u.kind).filter(kind => source.unlocked.includes(kind)) : [];
    if (unlocked.length) progress.unlocked = unlocked;
    if (source.swapTaught === true) progress.swapTaught = true;
    return progress;
  } catch { return empty(); }
}

/** A later completion cannot unlock a level while an earlier prerequisite is missing. */
export function isLevelUnlocked(progress: CampaignProgress, index: number, ids: readonly string[] = CAMPAIGN_LEVEL_IDS): boolean {
  if (!Number.isInteger(index) || index < 0 || index >= ids.length) return false;
  const completed = new Set(sanitizeCampaign(progress, ids).completed);
  return ids.slice(0, index).every(id => completed.has(id));
}

/** Returns the earliest unfinished level; an all-complete campaign points to its finale. */
export function getNextLevelIndex(progress: CampaignProgress, ids: readonly string[] = CAMPAIGN_LEVEL_IDS): number {
  const completed = new Set(sanitizeCampaign(progress, ids).completed);
  const index = ids.findIndex(id => !completed.has(id));
  return index < 0 ? Math.max(0, ids.length - 1) : index;
}

export function markLevelComplete(progress: CampaignProgress, id: string, ids: readonly string[] = CAMPAIGN_LEVEL_IDS, allowTestSkip = false): CampaignProgress {
  const next = sanitizeCampaign(progress, ids);
  const index = ids.indexOf(id);
  if (index < 0 || (!allowTestSkip && !isLevelUnlocked(next, index, ids)) || next.completed.includes(id)) return next;
  next.completed.push(id);
  return sanitizeCampaign(next, ids);
}

export function markLessonSeen(progress: CampaignProgress, id: string, ids: readonly string[] = CAMPAIGN_LEVEL_IDS): CampaignProgress {
  const next = sanitizeCampaign(progress, ids);
  if (!lessonIds(ids).includes(id) || next.lessonsSeen.includes(id)) return next;
  next.lessonsSeen.push(id);
  return sanitizeCampaign(next, ids);
}

/** Studio baseline 61 (docs/SYSTEMS.md, protected levels): levels 1–10 cost no stamina, revive once for free, and a loss there
 * earns one tool on the next try. */
export const PROTECTED_LEVELS = 10;
export const isProtectedLevel = (number: number | undefined) => !!number && number >= 1 && number <= PROTECTED_LEVELS;

/** One loss on a level (a revived run that ends again is still one loss: the caller records it once per run). */
export function recordLoss(progress: CampaignProgress, id: string, ids: readonly string[] = CAMPAIGN_LEVEL_IDS): CampaignProgress {
  const next = sanitizeCampaign(progress, ids);
  if (!ids.includes(id)) return next;
  next.losses = { id, count: next.losses?.id === id ? Math.min(99, next.losses.count + 1) : 1 };
  return next;
}
/** A win on the level ends its losing streak. */
export function clearLosses(progress: CampaignProgress, id: string, ids: readonly string[] = CAMPAIGN_LEVEL_IDS): CampaignProgress {
  const next = sanitizeCampaign(progress, ids);
  if (next.losses?.id === id) delete next.losses;
  return next;
}
export function lossesOn(progress: CampaignProgress, id: string) { return progress.losses?.id === id ? progress.losses.count : 0; }
/** Easing steps for the next try: one after 2 losses in a row, two after 4 (the player is not told). */
export function easeFor(progress: CampaignProgress, id: string) { const n = lossesOn(progress, id); return n >= 4 ? 2 : n >= 2 ? 1 : 0; }
export function markGifted(progress: CampaignProgress, id: string, ids: readonly string[] = CAMPAIGN_LEVEL_IDS): CampaignProgress {
  const next = sanitizeCampaign(progress, ids);
  if (ids.includes(id) && !next.gifted?.includes(id)) next.gifted = [...(next.gifted ?? []), id];
  return sanitizeCampaign(next, ids);
}

/** Studio baseline 61 (docs/SYSTEMS.md 新手道具): a new install starts with no tools; each is given (one) the first time
 * its level is played. Swap, the rescue tool, comes on level 3 and is taught the first time a candidate does not fit. */
export const TOOL_UNLOCKS: readonly { kind: 'refresh' | 'rotate' | 'hint'; level: number }[] = [
  { kind: 'refresh', level: 3 }, { kind: 'rotate', level: 6 }, { kind: 'hint', level: 10 },
];
export const SWAP_LESSON_LEVEL = 3;
export function markUnlocked(progress: CampaignProgress, kind: string, ids: readonly string[] = CAMPAIGN_LEVEL_IDS): CampaignProgress {
  const next = sanitizeCampaign(progress, ids);
  if (TOOL_UNLOCKS.some(u => u.kind === kind) && !next.unlocked?.includes(kind)) next.unlocked = [...(next.unlocked ?? []), kind];
  return sanitizeCampaign(next, ids);
}
export function markSwapTaught(progress: CampaignProgress, ids: readonly string[] = CAMPAIGN_LEVEL_IDS): CampaignProgress {
  return { ...sanitizeCampaign(progress, ids), swapTaught: true };
}
