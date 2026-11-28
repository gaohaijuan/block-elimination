/**
 * Cloud save (docs/MOBILE.md「云存档」; user 2026-11-27: uninstalling lost everything). The progress saves go to the
 * player's Google Play Games saved game and come back after a reinstall or on another phone. Here: what a save is
 * worth, what to do when the phone and the cloud differ, and the sync loop over a plugin and the page's storage
 * (src/platform/browser.ts wires them; android CloudSavePlugin.java is the plugin).
 */
import { CAMPAIGN_STORAGE_KEY, sanitizeCampaign } from './campaign.ts';
import { ECONOMY_STORAGE_KEY, sanitizeEconomy } from './economy.ts';

/** The saves that are the player's progress (the free preview sets the same ones aside). Settings are not among them. */
export const BEST_SCORE_KEY = 'wood-blocks.best.v1';
export const TUTORIAL_SEEN_KEY = 'wood-blocks.tutorial-seen.v1';
export const META_KEY = 'wood-blocks.meta.v1';
export const RUN_KEY = 'wood-blocks.run.v1';
export const PROGRESS_SAVE_KEYS = [BEST_SCORE_KEY, TUTORIAL_SEEN_KEY, CAMPAIGN_STORAGE_KEY, ECONOMY_STORAGE_KEY, META_KEY, RUN_KEY] as const;
export type Saves = Partial<Record<string, string | null>>;
/** What the saved game holds. */
export type CloudCopy = { v: 1; at: number; saves: Saves };

const parse = (raw: string | null | undefined) => { try { return raw ? JSON.parse(raw) : null; } catch { return null; } };

/** Levels cleared, then stars, then best score, as one number (Play Games keeps the higher saved game between phones). */
export function progressOf(saves: Saves): number {
  const completed = sanitizeCampaign(saves[CAMPAIGN_STORAGE_KEY] ?? null).completed.length;
  const economy = sanitizeEconomy(saves[ECONOMY_STORAGE_KEY] ?? null);
  const stars = Object.values(economy.levels).reduce((sum, level) => sum + (level.stars ?? 0), 0);
  const best = Number(saves[BEST_SCORE_KEY]) || 0;
  return completed * 10_000_000 + Math.min(9_999, stars) * 1_000 + Math.min(999, Math.floor(best / 100));
}
/**
 * Nothing worth keeping yet: a new install (no levels, stars, best or coins, no super pack). "No ads" does not count: Play
 * hands it back to every install of the account at launch, often before the cloud answers (Redmi, 709 reinstall), and a
 * restore keeps it (the cloud has it, or the next check grants it again). Every other product adds coins.
 */
export function isFresh(saves: Saves): boolean {
  const economy = sanitizeEconomy(saves[ECONOMY_STORAGE_KEY] ?? null);
  return progressOf(saves) === 0 && economy.coins === 0 && !economy.purchases.superPack;
}
/** A saved game's text, or null when it is empty or not ours. */
export function readCopy(data: string): CloudCopy | null {
  const copy = parse(data);
  if (!copy || copy.v !== 1 || !copy.saves || typeof copy.saves !== 'object') return null;
  const saves: Saves = {};
  for (const key of PROGRESS_SAVE_KEYS) { const value = copy.saves[key]; saves[key] = typeof value === 'string' ? value : null; }
  return { v: 1, at: Number(copy.at) || 0, saves };
}
const same = (a: Saves, b: Saves) => PROGRESS_SAVE_KEYS.every(key => (a[key] ?? null) === (b[key] ?? null));

/**
 * The phone's saves against the cloud's: 'restore' a new install from the cloud without asking; 'offer' the cloud when
 * it has got further (the player chooses); 'upload' when the phone is as far or further and differs; else 'none'.
 */
export function decide(local: Saves, cloud: CloudCopy | null): 'restore' | 'offer' | 'upload' | 'none' {
  const fresh = isFresh(local);
  if (!cloud || isFresh(cloud.saves)) return fresh ? 'none' : 'upload';
  if (fresh) return 'restore';
  if (progressOf(cloud.saves) > progressOf(local)) return 'offer';
  return same(local, cloud.saves) ? 'none' : 'upload';
}

/** android CloudSavePlugin (window.Capacitor.Plugins.CloudSave). */
export type CloudPlugin = {
  status(): Promise<{ available: boolean; signedIn: boolean }>;
  signIn(): Promise<{ signedIn: boolean }>;
  read(): Promise<{ data: string; progress?: number; modified?: number }>;
  write(options: { data: string; progress: number; description: string }): Promise<void>;
};
/** The page's storage: the progress saves now, putting saves back (then the page restarts on them). */
export type CloudStore = { read(): Saves; replace(saves: Saves): void };
export type CloudState = { available: boolean; signedIn: boolean; busy: boolean; syncedAt: number | null; failed: boolean; offer: { progress: number; levels: number; coins: number; at: number } | null };
export type CloudSync = {
  state(): CloudState;
  start(): Promise<void>;
  signIn(): Promise<boolean>;
  /** Saved something: upload a little later (several saves in a row make one upload). */
  changed(): void;
  /** Now (going to the background, or the player asks). */
  flush(): Promise<boolean>;
  acceptOffer(): void;
  declineOffer(): Promise<boolean>;
};

/**
 * The sync loop. `held()` is true while uploads must wait (the free preview plays on a temporary copy); `describe`
 * names a save for Play Games' list; `onChange` redraws the settings row and the offer.
 */
export function createCloudSync(plugin: CloudPlugin, store: CloudStore, options: { held(): boolean; describe(saves: Saves): string; onChange(): void; now?: () => number; delayMs?: number }): CloudSync {
  const now = options.now ?? Date.now, delay = options.delayMs ?? 20_000;
  const state: CloudState = { available: false, signedIn: false, busy: false, syncedAt: null, failed: false, offer: null };
  let offered: CloudCopy | null = null, timer: ReturnType<typeof setTimeout> | null = null, keepPhone = false, cloudProgress = 0;
  const changed = () => { try { options.onChange(); } catch { /* Drawing must not break syncing. */ } };
  const upload = async () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!state.signedIn || options.held() || state.offer) return false;
    const saves = store.read(), progress = progressOf(saves);
    // Never wind the cloud back past what it holds, unless the player chose to keep this phone's saves.
    if (isFresh(saves) || (progress < cloudProgress && !keepPhone)) return false;
    state.busy = true; changed();
    try {
      await plugin.write({ data: JSON.stringify({ v: 1, at: now(), saves }), progress, description: options.describe(saves) });
      cloudProgress = Math.max(cloudProgress, progress); state.syncedAt = now(); state.failed = false; return true;
    } catch { state.failed = true; return false; } finally { state.busy = false; changed(); }
  };
  const sync = async () => {
    state.busy = true; changed();
    let cloud: CloudCopy | null;
    try { cloud = readCopy((await plugin.read()).data ?? ''); state.failed = false; }
    catch { state.failed = true; state.busy = false; changed(); return; }
    state.busy = false;
    cloudProgress = cloud && !isFresh(cloud.saves) ? progressOf(cloud.saves) : 0;
    const local = store.read(), action = decide(local, cloud);
    if (action === 'restore' && cloud) { store.replace(cloud.saves); return; }
    if (action === 'offer' && cloud) {
      offered = cloud;
      const economy = sanitizeEconomy(cloud.saves[ECONOMY_STORAGE_KEY] ?? null);
      state.offer = { progress: cloudProgress, levels: sanitizeCampaign(cloud.saves[CAMPAIGN_STORAGE_KEY] ?? null).completed.length, coins: economy.coins, at: cloud.at };
    } else if (action === 'upload') await upload();
    else state.syncedAt = now();
    changed();
  };
  return {
    state: () => state,
    async start() {
      try { const s = await plugin.status(); state.available = s.available; state.signedIn = s.available && s.signedIn; } catch { state.available = false; }
      changed();
      if (state.signedIn) await sync();
    },
    async signIn() {
      if (!state.available) return false;
      try { state.signedIn = (await plugin.signIn()).signedIn; } catch { state.signedIn = false; }
      changed();
      if (state.signedIn) await sync();
      return state.signedIn;
    },
    changed() {
      if (!state.signedIn || options.held() || state.offer) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void upload(); }, delay);
    },
    async flush() { return state.signedIn && !state.offer ? upload() : false; },
    acceptOffer() { if (offered) store.replace(offered.saves); },
    async declineOffer() { state.offer = null; offered = null; keepPhone = true; changed(); return upload(); },
  };
}
