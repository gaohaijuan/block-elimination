/**
 * Cloud save (docs/MOBILE.md「云存档」; user 2026-11-27: uninstalling lost everything). The progress saves go to the
 * player's Google Play Games saved game and come back after a reinstall or on another phone. Here: what a save is
 * worth, what to do when the phone and the cloud differ, and the sync loop over a plugin and the page's storage
 * (src/platform/browser.ts wires them; android CloudSavePlugin.java is the plugin).
 */
import { CAMPAIGN_STORAGE_KEY, sanitizeCampaign } from './campaign.ts';
import { ECONOMY_STORAGE_KEY, ledgerProducts, mayHaveTrimmed, sanitizeEconomy, trimLedger } from './economy.ts';
import { closePurchase, grantPurchase } from './purchases.ts';
import { sanitizeRun } from './run.ts';

/** The saves that are the player's progress (the free preview sets the same ones aside). Settings are not among them. */
export const BEST_SCORE_KEY = 'wood-blocks.best.v1';
export const TUTORIAL_SEEN_KEY = 'wood-blocks.tutorial-seen.v1';
export const META_KEY = 'wood-blocks.meta.v1';
export const RUN_KEY = 'wood-blocks.run.v1';
export const PROGRESS_SAVE_KEYS = [BEST_SCORE_KEY, TUTORIAL_SEEN_KEY, CAMPAIGN_STORAGE_KEY, ECONOMY_STORAGE_KEY, META_KEY, RUN_KEY] as const;
export type Saves = Partial<Record<string, string | null>>;
/**
 * What the saved game holds; `dev` names the install that wrote it (absent before 0.9.1); `ledger: 2` marks a copy whose
 * purchase ledger never drops an open order (written by 0.9.9 and later; see withLedger).
 */
export type CloudCopy = { v: 1; at: number; dev?: string; ledger?: 2; saves: Saves };

const parse = (raw: string | null | undefined) => { try { return raw ? JSON.parse(raw) : null; } catch { return null; } };

/** The level under way in a save (src/services/run.ts), or null. */
const runOf = (saves: Saves) => sanitizeRun(saves[RUN_KEY] ?? null);
const levelsOf = (saves: Saves) => sanitizeCampaign(saves[CAMPAIGN_STORAGE_KEY] ?? null).completed.length;
/**
 * Levels cleared, then stars, then best score, then the moves of the level under way, as one number (Play Games keeps
 * it as the saved game's progress). The level under way counts (Codex review 12-01, #8: a phone with no board wrote over
 * another phone's level 2 in progress without asking).
 */
export function progressOf(saves: Saves): number {
  const completed = levelsOf(saves);
  const economy = sanitizeEconomy(saves[ECONOMY_STORAGE_KEY] ?? null);
  const stars = Object.values(economy.levels).reduce((sum, level) => sum + (level.stars ?? 0), 0);
  const best = Number(saves[BEST_SCORE_KEY]) || 0;
  const moves = runOf(saves)?.state.moves ?? 0;
  return completed * 10_000_000_000 + Math.min(9_999, stars) * 1_000_000 + Math.min(999, Math.floor(best / 100)) * 1_000 + Math.min(999, Math.max(0, moves));
}
/** A new install's tools (economy.ts initialEconomy). */
// Tools play alone gives at the start: installs before 1.5.3 began with three of each; since 1.5.3 (studio baseline 61)
// they begin with none and levels 3, 6 and 10 give one each. Up to this many is still "nothing to keep".
const STARTING_TOOLS = { ...sanitizeEconomy(null).inventory, hint: 3, rotate: 3, refresh: 3 };
/**
 * Nothing worth keeping yet: a new install — no levels, stars, best or coins, no more of any tool than a new install
 * starts with, no store order on record, no super pack. "No ads" does not count: Play hands it back to every install of
 * the account at launch, often before the cloud answers (Redmi, 709 reinstall), so its one order may be on record; a
 * restore keeps it (the cloud has it, or the next check grants it again). Coins bought and spent on tools are not
 * fresh (Codex retest of 0.9.6: 600 coins spent on hints were overwritten by a restore).
 */
export function isFresh(saves: Saves): boolean {
  const economy = sanitizeEconomy(saves[ECONOMY_STORAGE_KEY] ?? null), bought = economy.purchases;
  const tools = (Object.keys(STARTING_TOOLS) as (keyof typeof STARTING_TOOLS)[]).some(kind => economy.inventory[kind] > STARTING_TOOLS[kind]);
  const orders = new Set([...bought.tokens, ...(bought.open ?? [])]).size;
  return progressOf(saves) === 0 && economy.coins === 0 && !tools && !bought.superPack && orders <= (bought.noAds ? 1 : 0);
}
/**
 * The cloud holds a level under way that uploading would throw away: another install's copy (or one from before installs
 * signed their copies) at the same number of levels cleared, whose board is not this phone's (another run, or none here).
 * The player chooses (review #8). A board from fewer levels cleared is an old one; this phone's own copy is its history.
 */
export function runConflict(local: Saves, cloud: CloudCopy, device?: string): boolean {
  if (device && cloud.dev === device) return false;
  const theirs = runOf(cloud.saves);
  if (!theirs || levelsOf(local) !== levelsOf(cloud.saves)) return false;
  return runOf(local)?.runId !== theirs.runId;
}
/**
 * The cloud copy's saves to put on this phone, keeping this phone's purchase ledger too, so a restore can never let Play's
 * report of an order pay it a second time, nor take a paid order's coins away while keeping it on record (Codex retests
 * of 0.9.6, 0.9.9 and 1.0.1). The rest of the wallet is the cloud's; one-time unlocks stay on if either side has them.
 * For each order this phone has on record that the copy lacks:
 * - Did the copy never have it? A grant saves its coins and its token together, and a token leaves a ledger only by
 *   trimming, so a copy that cannot have cut it never had it, nor its coins: one whose ledger never held as many as the
 *   trim limit (economy.ts mayHaveTrimmed), or, for an order still open, one marked `ledger: 2` (0.9.9 on: open orders
 *   are never cut).
 * - Never had it, and the product is on record (granted from 1.0.3 on): granted again onto the restored wallet, once,
 *   with its token (open or finished as on this phone), so a later report of it pays nothing. Real money the player
 *   paid is never undone by going back to an older copy; what they spent it on is (the copy's tools are kept).
 * - Never had it, product unknown: still open, left off, so Play's next report pays it; finished (granted before
 *   1.0.3), kept on record and its coins go with this phone's wallet (nothing says what it was).
 * - The copy may have cut it (its coins may be inside): kept on record, never paid again.
 */
export function withLedger(copy: CloudCopy, local: Saves): Saves {
  const cloud = copy.saves;
  if (local[ECONOMY_STORAGE_KEY] == null) return cloud;
  const theirs = sanitizeEconomy(cloud[ECONOMY_STORAGE_KEY] ?? null), mine = sanitizeEconomy(local[ECONOMY_STORAGE_KEY]).purchases;
  const known = new Set(theirs.purchases.tokens), mineOpen = new Set(mine.open ?? []), trimmed = mayHaveTrimmed(theirs.purchases);
  let wallet = theirs;
  const carried: string[] = [];
  for (const token of mine.tokens) {
    const open = mineOpen.has(token);
    if (known.has(token) || (open ? trimmed && copy.ledger !== 2 : trimmed)) { carried.push(token); continue; }
    const product = mine.products?.[token];
    const granted = product ? grantPurchase(wallet, { productId: product, token, state: 'purchased', acknowledged: true }) : null;
    if (granted) { wallet = open ? granted : closePurchase(granted, token) ?? granted; continue; }
    if (!open) carried.push(token);
  }
  const tokens = [...new Set([...wallet.purchases.tokens, ...carried])];
  const open = [...new Set([...(wallet.purchases.open ?? []), ...(mine.open ?? [])])].filter(token => tokens.includes(token));
  const kept = trimLedger(tokens, open), products = ledgerProducts({ ...mine.products, ...wallet.purchases.products }, kept);
  const purchases = { tokens: kept, ...(open.length ? { open } : {}), ...(products ? { products } : {}), noAds: wallet.purchases.noAds || mine.noAds, superPack: wallet.purchases.superPack || mine.superPack };
  if (wallet === theirs && JSON.stringify(purchases) === JSON.stringify(theirs.purchases)) return cloud;
  return { ...cloud, [ECONOMY_STORAGE_KEY]: JSON.stringify({ ...wallet, purchases }) };
}
/** A saved game's text, or null when it is empty or not ours. */
export function readCopy(data: string): CloudCopy | null {
  const copy = parse(data);
  if (!copy || copy.v !== 1 || !copy.saves || typeof copy.saves !== 'object') return null;
  const saves: Saves = {};
  for (const key of PROGRESS_SAVE_KEYS) { const value = copy.saves[key]; saves[key] = typeof value === 'string' ? value : null; }
  return { v: 1, at: Number(copy.at) || 0, ...(typeof copy.dev === 'string' && copy.dev ? { dev: copy.dev } : {}), ...(copy.ledger === 2 ? { ledger: 2 as const } : {}), saves };
}
const same = (a: Saves, b: Saves) => PROGRESS_SAVE_KEYS.every(key => (a[key] ?? null) === (b[key] ?? null));
const walletOf = (saves: Saves) => sanitizeEconomy(saves[ECONOMY_STORAGE_KEY] ?? null);
/**
 * Uploading would throw away a wallet the player may want: a store order the phone never recorded (bought on another
 * phone), or — when another install wrote the cloud, or one from before installs signed their copies — any difference
 * at all in coins or items. Another phone's copy with fewer coins may hold a legitimate spend there (Codex retest of
 * 1.0.4: B spent 600, A wrote its 650 back over it unasked), so the player chooses. This phone's own earlier copy is
 * only its history: it may differ freely.
 */
export function walletConflict(local: Saves, cloud: CloudCopy, device?: string): boolean {
  const mine = walletOf(local), theirs = walletOf(cloud.saves), ledger = new Set(mine.purchases.tokens);
  if (theirs.purchases.tokens.some(token => !ledger.has(token))) return true;
  if (device && cloud.dev === device) return false;
  // Yard pieces bought there count as wallet too (docs/YARD.md §5): a new phone must not cover furniture paid for elsewhere.
  const pieces = (w: typeof mine) => [...(w.yard?.owned ?? [])].sort().join(',');
  return theirs.coins !== mine.coins || pieces(theirs) !== pieces(mine) || (Object.keys(theirs.inventory) as (keyof typeof theirs.inventory)[]).some(kind => theirs.inventory[kind] !== mine.inventory[kind]);
}

/**
 * The phone's saves against the cloud's: 'restore' a new install from the cloud without asking; 'offer' the cloud when
 * it has got further (a level under way counts), or its wallet or another phone's level under way would be lost
 * (walletConflict, runConflict: the player sees both and chooses); 'upload' when the
 * phone is as far or further and differs; else 'none'. `device`: this install's name (CloudCopy.dev).
 */
export function decide(local: Saves, cloud: CloudCopy | null, device?: string): 'restore' | 'offer' | 'upload' | 'none' {
  const fresh = isFresh(local);
  if (!cloud || isFresh(cloud.saves)) return fresh ? 'none' : 'upload';
  if (fresh) return 'restore';
  if (same(local, cloud.saves)) return 'none';
  return progressOf(cloud.saves) > progressOf(local) || walletConflict(local, cloud, device) || runConflict(local, cloud, device) ? 'offer' : 'upload';
}

/**
 * Two copies in conflict (two phones committed from the same copy; Play keeps both until told which one stays): the text
 * the cloud keeps. A copy this install wrote is only its history (its saves are on the phone and are compared next), so
 * the other one stays. Otherwise the one further along (the later on a tie) stays, with every store order only the other
 * copy has granted onto it (withLedger, as a restore does), so neither phone's paid coins are lost — not even for a third
 * phone that sees both, nor after a reinstall changed this install's name (Codex review 12-01, #3: the plugin used to keep
 * the copy further along and drop the other phone's 600-coin order).
 */
export function settleConflict(a: string, b: string, device?: string): string {
  const copyA = readCopy(a), copyB = readCopy(b);
  if (!copyA || !copyB || isFresh(copyB.saves)) return copyA || !copyB ? a : b;
  if (isFresh(copyA.saves)) return b;
  const mineA = !!device && copyA.dev === device, mineB = !!device && copyB.dev === device;
  if (mineA !== mineB) return mineA ? b : a;
  const progressA = progressOf(copyA.saves), progressB = progressOf(copyB.saves);
  const [keep, text, drop] = progressB > progressA || (progressB === progressA && copyB.at > copyA.at) ? [copyB, b, copyA] : [copyA, a, copyB];
  const saves = withLedger(keep, drop.saves);
  return saves === keep.saves ? text : JSON.stringify({ ...keep, saves });
}

/** How long after a write the cloud is read again to confirm it still holds that copy (createCloudSync). */
export const CONFIRM_MS = 15_000;

/** android CloudSavePlugin (window.Capacitor.Plugins.CloudSave). */
export type CloudPlugin = {
  status(): Promise<{ available: boolean; signedIn: boolean }>;
  signIn(): Promise<{ signedIn: boolean }>;
  /**
   * `conflict`: two phones had committed from the same copy. With `conflictId` both copies (`data`, `other`) are still in
   * Play, unresolved: the sync settles them (settleConflict) and calls resolve(). Without it (preview stand-ins, plugins
   * before 1.2.2) the plugin already kept `data` and dropped `other`.
   */
  read(options?: { device?: string }): Promise<{ data: string; progress?: number; modified?: number; conflict?: boolean; conflictId?: string; other?: string }>;
  /** Settles the conflict read() returned with `data` as the one saved game (rejected if it is no longer the open one). */
  resolve?(options: { conflictId: string; data: string; progress: number; description: string }): Promise<void>;
  /** `expected`: the saved game's text as last read or written ("" for none); the write is refused ("changed") if it holds anything else. */
  write(options: { data: string; progress: number; description: string; expected?: string }): Promise<void>;
};
/**
 * The page's storage: the progress saves now, putting saves back (then the page restarts on them). `from`: the cloud's
 * text the saves came from, kept for the restarted page's sync (createCloudSync `restoredFrom`).
 */
export type CloudStore = { read(): Saves; replace(saves: Saves, from: string): void };
/** An offer: the cloud got 'further', or it 'differs' (same or less progress, a wallet that would be lost); both sides shown. */
export type CloudOffer = { kind: 'further' | 'differs'; progress: number; levels: number; coins: number; at: number; local: { levels: number; coins: number } };
export type CloudState = { available: boolean; signedIn: boolean; busy: boolean; syncedAt: number | null; failed: boolean; offer: CloudOffer | null };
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
 * names a save for Play Games' list; `onChange` redraws the settings row and the offer; `device` names this install.
 * Every sync reads the cloud first, and jobs run one at a time, each write carrying the saves as they are when it starts.
 * The phone writes only over the copy it last read or wrote itself (`seen`, also passed to the plugin as `expected`):
 * when the cloud holds anything else — another phone wrote, a write failed or met a conflict, the last read failed — it is
 * compared again (restore, offer or upload) before anything is written.
 */
/**
 * `restoredFrom`: the cloud's text the last restore took its saves from (the page restarted on them). The first sync takes
 * it as seen: still that copy, the phone's saves (the restore, with this phone's paid orders granted onto it) go up over
 * it; a newer one is compared and asked about. Without it the restored wallet differed from the cloud copy and the same
 * offer came back at every launch (Codex review 12-01, #9). `restoredSettled`: the first read is done (the mark can go).
 */
export function createCloudSync(plugin: CloudPlugin, store: CloudStore, options: { held(): boolean; describe(saves: Saves): string; onChange(): void; now?: () => number; delayMs?: number; confirmMs?: number; device?: string; restoredFrom?: string | null; restoredSettled?: () => void }): CloudSync {
  const now = options.now ?? Date.now, delay = options.delayMs ?? 20_000, confirmDelay = options.confirmMs ?? CONFIRM_MS, device = options.device;
  const state: CloudState = { available: false, signedIn: false, busy: false, syncedAt: null, failed: false, offer: null };
  let offered: CloudCopy | null = null, offeredText = '', timer: ReturnType<typeof setTimeout> | null = null, keepPhone = false, cloudProgress = 0;
  /** The cloud's text as this phone last read it (and compared it) or wrote it; null: unknown. */
  let seen: string | null = options.restoredFrom ?? null, restoredPending = !!options.restoredFrom;
  /** The saves were replaced (the page restarts on them): this sync is over; it reads and writes nothing more (review #2). */
  let stopped = false;
  const replace = (saves: Saves, from: string) => {
    stopped = true;
    if (timer) clearTimeout(timer);
    if (check) clearTimeout(check);
    timer = null; check = null;
    store.replace(saves, from);
  };
  const changed = () => { try { options.onChange(); } catch { /* Drawing must not break syncing. */ } };
  /**
   * One sync at a time; one asked for while another waits to start is that same one. `checking`: only read and compare
   * (the check after a write); asked for together with an ordinary sync, it becomes one.
   */
  let chain: Promise<unknown> = Promise.resolve(), waiting: Promise<boolean> | null = null, waitingCheck = false;
  const queue = (checking = false) => {
    if (stopped) return Promise.resolve(false);
    if (waiting) { if (!checking) waitingCheck = false; return waiting; }
    waitingCheck = checking;
    const run = chain.then(() => { waiting = null; return sync(waitingCheck); });
    waiting = run; chain = run.catch(() => undefined);
    return run;
  };
  /**
   * A while after each write, the cloud is read again (Codex retest of 1.0.1). Play has no conditional commit, so another
   * phone can commit over the same copy at the same moment and the cloud may keep only its copy: this phone finds out
   * within seconds, not at its next save, and compares (asks when a wallet would be lost) while its saves are on it. The
   * check never writes and never schedules another check (sync(true)).
   */
  let check: ReturnType<typeof setTimeout> | null = null;
  const checkSoon = () => {
    if (check) clearTimeout(check);
    check = setTimeout(() => { check = null; if (!options.held() && !state.offer) void queue(true); }, confirmDelay);
    (check as { unref?: () => void }).unref?.();
  };
  /** Writes the phone's saves over `over` (the cloud's text just read, which this phone has seen). */
  const write = async (over: string) => {
    if (stopped || !state.signedIn || options.held() || state.offer) return false;
    const saves = store.read(), progress = progressOf(saves);
    // Never wind the cloud back past what it holds, unless the player chose to keep this phone's saves.
    if (isFresh(saves) || (progress < cloudProgress && !keepPhone)) return false;
    const data = JSON.stringify({ v: 1, at: now(), ...(device ? { dev: device } : {}), ledger: 2, saves });
    state.busy = true; changed();
    try {
      await plugin.write({ data, progress, description: options.describe(saves), expected: over });
      seen = data; cloudProgress = Math.max(cloudProgress, progress); state.syncedAt = now(); state.failed = false; checkSoon(); return true;
    } catch {
      // Refused (changed, conflict) or failed: what the cloud holds now is unknown; the next sync compares again.
      seen = null; state.failed = true; return false;
    } finally { state.busy = false; changed(); }
  };
  /**
   * Reads the cloud; writes over it if it is the copy this phone last saw (only checks it is, when `checking`), otherwise
   * compares: restore, offer, upload or nothing.
   */
  async function sync(checking: boolean): Promise<boolean> {
    if (stopped || !state.signedIn) return false;
    state.busy = true; changed();
    let data: string, conflict = false;
    try {
      const answer = await plugin.read(device ? { device } : {});
      data = answer.data ?? ''; conflict = answer.conflict === true;
      // Both copies of a conflict: the one kept (or merged) goes back to Play before anything is compared (review #3).
      if (conflict && answer.conflictId && plugin.resolve) {
        data = settleConflict(data, answer.other ?? '', device);
        const kept = readCopy(data);
        await plugin.resolve({ conflictId: answer.conflictId, data, progress: kept ? progressOf(kept.saves) : 0, description: kept ? options.describe(kept.saves) : '' });
      }
      state.failed = false;
    }
    catch { state.failed = true; state.busy = false; changed(); return false; }
    state.busy = false;
    if (stopped) return false;
    if (restoredPending) { restoredPending = false; try { options.restoredSettled?.(); } catch { /* The mark only saves an offer. */ } }
    const cloud = readCopy(data);
    cloudProgress = cloud && !isFresh(cloud.saves) ? progressOf(cloud.saves) : 0;
    // After a conflict the kept copy is compared even if this phone saw it: the other copy was dropped meanwhile.
    if (data === seen && !conflict) {
      if (!checking) return write(data);
      state.syncedAt = now(); changed(); return true;
    }
    const local = store.read(), action = decide(local, cloud, device);
    // The check after a write only reads (Codex retest of 1.0.4: it wrote again over another phone's spend, and over a
    // stale cache again and again): what an ordinary sync would write or restore is left to the next ordinary sync.
    if (checking && (action === 'upload' || action === 'restore')) { changed(); return false; }
    if (action === 'restore' && cloud) { replace(withLedger(cloud, local), data); return false; }
    seen = data;
    if (action === 'offer' && cloud) {
      offered = cloud; offeredText = data;
      const levels = (saves: Saves) => sanitizeCampaign(saves[CAMPAIGN_STORAGE_KEY] ?? null).completed.length;
      state.offer = { kind: cloudProgress > progressOf(local) ? 'further' : 'differs', progress: cloudProgress, levels: levels(cloud.saves), coins: walletOf(withLedger(cloud, local)).coins, at: cloud.at,
        local: { levels: levels(local), coins: walletOf(local).coins } };
      changed(); return false;
    }
    if (action === 'upload') return write(data);
    state.syncedAt = now(); changed(); return true;
  }
  const upload = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    return queue();
  };
  return {
    state: () => state,
    async start() {
      try { const s = await plugin.status(); state.available = s.available; state.signedIn = s.available && s.signedIn; } catch { state.available = false; }
      changed();
      if (state.signedIn) await queue();
    },
    async signIn() {
      if (!state.available) return false;
      try { state.signedIn = (await plugin.signIn()).signedIn; } catch { state.signedIn = false; }
      changed();
      if (state.signedIn) await queue();
      return state.signedIn;
    },
    changed() {
      if (stopped || !state.signedIn || options.held() || state.offer) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void upload(); }, delay);
    },
    async flush() { return state.signedIn && !state.offer ? upload() : false; },
    acceptOffer() { if (offered && !stopped) replace(withLedger(offered, store.read()), offeredText); },
    // The player chose this phone over the copy offered (`seen`): written over it, unless the cloud changed again since.
    async declineOffer() { state.offer = null; offered = null; keepPhone = true; changed(); return upload(); },
  };
}
