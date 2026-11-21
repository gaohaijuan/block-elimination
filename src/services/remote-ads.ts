/**
 * Cloud-controlled ads (docs/RELEASE.md), the same rules as 甜蜜三连: the client reads one document,
 * runtime_config/ads, through the native wx.cloud database API — data, never code; it never writes.
 *
 *   { _id: 'ads', schema: 1, revision: <positive int, +1 per edit>, enabled: <bool>, rewardedUnitId: 'adunit-…' | '', interstitialUnitId: … }
 *
 * Every read waits at most 3 s and runs beside start-up, never in front of it; while the game is visible it
 * re-reads every 60 s. An accepted document is good for 5 minutes; failures never extend it, and with no valid
 * document ads are off (entries hidden, never turned into free rewards). Within a session a lower revision, or the
 * same revision with different ad fields, is refused.
 */
export type AdsConfig = { schema: 1; revision: number; enabled: boolean; rewardedUnitId: string; interstitialUnitId: string };
export type AdsSource = { envId: string; collection: string; document: string };
export type AdsStatus = { state: 'idle' | 'loading' | 'ready' | 'error' | 'expired' | 'unsupported' | 'disposed'; revision: number; lastError: string | null };

const TIMEOUT_MS = 3000, REFRESH_MS = 60_000, LEASE_MS = 300_000;
const FIELDS = ['schema', 'revision', 'enabled', 'rewardedUnitId', 'interstitialUnitId'] as const;
const UNIT = /^adunit-[A-Za-z0-9]+$/;
const off = (revision = 0): AdsConfig => ({ schema: 1, revision, enabled: false, rewardedUnitId: '', interstitialUnitId: '' });
const sameAds = (a: AdsConfig, b: AdsConfig) => a.enabled === b.enabled && a.rewardedUnitId === b.rewardedUnitId && a.interstitialUnitId === b.interstitialUnitId;

/** The document's fields exactly, or null. `_id`, when present, must be the document's own. */
export function parseAdsDocument(data: unknown, document: string): AdsConfig | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  if ('_id' in record && record._id !== document) return null;
  const keys = Object.keys(record).filter(key => key !== '_id');
  if (keys.length !== FIELDS.length || !FIELDS.every(key => keys.includes(key))) return null;
  const { schema, revision, enabled, rewardedUnitId, interstitialUnitId } = record;
  if (schema !== 1 || !Number.isSafeInteger(revision) || (revision as number) < 1 || typeof enabled !== 'boolean') return null;
  for (const id of [rewardedUnitId, interstitialUnitId]) if (typeof id !== 'string' || (id !== '' && !UNIT.test(id))) return null;
  return { schema: 1, revision: revision as number, enabled, rewardedUnitId: rewardedUnitId as string, interstitialUnitId: interstitialUnitId as string };
}

type Timers = { now(): number; setTimeout(fn: () => void, ms: number): unknown; clearTimeout(id: unknown): void; setInterval(fn: () => void, ms: number): unknown; clearInterval(id: unknown): void };
// unref: a pending read or refresh never keeps a host (or a test run) alive on its own.
const unref = <T,>(timer: T) => { (timer as { unref?: () => void })?.unref?.(); return timer; };
// A host without setInterval still reads on start and on every return to the foreground.
const realTimers: Timers = {
  now: () => Date.now(), setTimeout: (fn, ms) => unref(setTimeout(fn, ms)), clearTimeout: id => clearTimeout(id as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => typeof setInterval === 'function' ? unref(setInterval(fn, ms)) : null,
  clearInterval: id => { if (id !== null && typeof clearInterval === 'function') clearInterval(id as ReturnType<typeof setInterval>); },
};

export class RemoteAds {
  private config = off();
  private accepted: AdsConfig | null = null;
  private expiresAt: number | null = null;
  private pending: { deadline: number; timer: unknown } | null = null;
  private interval: unknown = null;
  private lease: unknown = null;
  private cloudReady = false;
  private started = false;
  private state: AdsStatus['state'] = 'idle';
  private lastError: string | null = null;

  private wxApi: any;
  private source: AdsSource;
  private options: { isVisible?: () => boolean; onChange?: (config: AdsConfig) => void; timers?: Timers };

  constructor(wxApi: any, source: AdsSource, options: RemoteAds['options'] = {}) {
    this.wxApi = wxApi; this.source = source; this.options = options;
  }

  private get timers() { return this.options.timers ?? realTimers; }

  /** Starts reading; returns at once (start-up never waits for the cloud). */
  start() {
    if (this.started || this.state === 'disposed') return;
    this.started = true;
    this.interval = this.timers.setInterval(() => { this.expire(); if (this.visible()) this.refresh(); }, REFRESH_MS);
    this.refresh();
  }

  /** Current ads: off unless a valid document was accepted in the last 5 minutes. */
  current(): AdsConfig { this.expire(); return { ...this.config }; }
  status(): AdsStatus { this.expire(); return { state: this.state, revision: this.accepted?.revision ?? 0, lastError: this.lastError }; }

  refresh() {
    this.expire();
    if (this.state === 'disposed' || this.pending || !this.visible()) return;
    const { envId, collection, document } = this.source;
    if (![envId, collection, document].every(value => typeof value === 'string' && value && value === value.trim())) { this.fail('cloud_not_configured'); return; }
    let cloud: any;
    try { cloud = this.wxApi?.cloud; } catch { /* Host getter threw. */ }
    if (!cloud || typeof cloud.init !== 'function' || typeof cloud.database !== 'function') { this.fail('unsupported', 'unsupported'); return; }
    const request = { deadline: this.timers.now() + TIMEOUT_MS, timer: null as unknown };
    this.pending = request; this.state = 'loading';
    request.timer = this.timers.setTimeout(() => this.finish(request, null, 'timeout'), TIMEOUT_MS);
    try {
      if (!this.cloudReady) { cloud.init({ env: envId, traceUser: false }); this.cloudReady = true; }
      const read = cloud.database().collection(collection).doc(document).get();
      if (!read || typeof read.then !== 'function') { this.finish(request, null, 'invalid_response'); return; }
      read.then((result: any) => {
        const config = parseAdsDocument(result?.data, document);
        this.finish(request, config, config ? null : 'invalid_config');
      }, () => this.finish(request, null, 'cloud_read_failed'));
    } catch { this.finish(request, null, this.cloudReady ? 'cloud_read_threw' : 'cloud_init_failed'); }
  }

  dispose() {
    if (this.state === 'disposed') return;
    if (this.pending) this.timers.clearTimeout(this.pending.timer);
    if (this.interval !== null) this.timers.clearInterval(this.interval);
    if (this.lease !== null) this.timers.clearTimeout(this.lease);
    this.pending = null; this.interval = null; this.lease = null; this.expiresAt = null;
    this.state = 'disposed'; this.config = off(this.accepted?.revision ?? 0);
  }

  private visible() { try { return this.options.isVisible?.() ?? true; } catch { return false; } }

  private finish(request: { deadline: number; timer: unknown }, config: AdsConfig | null, error: string | null) {
    if (this.pending !== request || this.state === 'disposed') return;
    this.timers.clearTimeout(request.timer);
    this.pending = null;
    // A callback delayed past its deadline (backgrounded phone) still counts as a timeout.
    if (this.timers.now() >= request.deadline) { config = null; error = 'timeout'; }
    if (!config) { this.fail(error ?? 'invalid_config'); return; }
    if (this.accepted && config.revision < this.accepted.revision) { this.fail('stale_revision'); return; }
    if (this.accepted && config.revision === this.accepted.revision && !sameAds(config, this.accepted)) { this.fail('revision_conflict'); return; }
    this.accepted = config;
    this.expiresAt = this.timers.now() + LEASE_MS;
    this.state = 'ready'; this.lastError = null;
    if (this.lease !== null) this.timers.clearTimeout(this.lease);
    this.lease = this.timers.setTimeout(() => { this.lease = null; this.expire(); }, LEASE_MS);
    this.publish(config);
  }

  /** A failed read keeps a still-leased config (it just is not extended). */
  private fail(reason: string, state: AdsStatus['state'] = 'error') {
    this.lastError = reason;
    if (this.state === 'disposed') return;
    const leased = this.expiresAt !== null && this.timers.now() < this.expiresAt;
    this.state = leased ? 'ready' : state;
  }

  private expire() {
    if (this.state === 'disposed' || this.expiresAt === null || this.timers.now() < this.expiresAt) return;
    this.expiresAt = null; this.state = 'expired';
    this.publish(off(this.accepted?.revision ?? 0));
  }

  private publish(config: AdsConfig) {
    const changed = !sameAds(this.config, config);
    this.config = { ...config };
    if (changed) try { this.options.onChange?.({ ...config }); } catch { /* An observer cannot break expiry. */ }
  }
}
