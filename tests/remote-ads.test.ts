import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAdsDocument, RemoteAds, type AdsConfig } from '../src/services/remote-ads.ts';

const doc = (fields: Record<string, unknown> = {}) => ({ _id: 'ads', schema: 1, revision: 1, enabled: true, rewardedUnitId: 'adunit-abc123', interstitialUnitId: '', ...fields });
const source = { envId: 'env-test', collection: 'runtime_config', document: 'ads' };

/** Fake clock and a fake wx.cloud whose reads resolve when the test says so. */
function fixture() {
  let now = 1000, nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void; every?: number }>();
  const reads: { resolve(value: unknown): void; reject(): void }[] = [];
  const inits: unknown[] = [];
  const wx = { cloud: {
    init(options: unknown) { inits.push(options); },
    database: () => ({ collection: (name: string) => ({ doc: (id: string) => ({ get: () => {
      assert.equal(name, 'runtime_config'); assert.equal(id, 'ads');
      return new Promise((resolve, reject) => reads.push({ resolve, reject: () => reject(new Error('fail')) }));
    } }) }) }),
  } };
  const clock = {
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => { const id = nextId++; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout: (id: unknown) => { timers.delete(id as number); },
    setInterval: (fn: () => void, ms: number) => { const id = nextId++; timers.set(id, { at: now + ms, fn, every: ms }); return id; },
    clearInterval: (id: unknown) => { timers.delete(id as number); },
  };
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, t] = due; now = t.at;
      if (t.every) t.at += t.every; else timers.delete(id);
      t.fn();
    }
    now = end;
  };
  const changes: AdsConfig[] = [];
  let visible = true;
  const ads = new RemoteAds(wx, source, { timers: clock, onChange: config => changes.push(config), isVisible: () => visible });
  return { ads, reads, inits, advance, changes, setVisible: (v: boolean) => { visible = v; } };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('only the exact five-field document is accepted', () => {
  assert.deepEqual(parseAdsDocument(doc(), 'ads'), { schema: 1, revision: 1, enabled: true, rewardedUnitId: 'adunit-abc123', interstitialUnitId: '' });
  assert.ok(parseAdsDocument({ ...doc(), _id: undefined }, 'ads') === null, 'a wrong _id is refused');
  const { _id, ...noId } = doc();
  assert.ok(parseAdsDocument(noId, 'ads'), 'a document without _id is fine');
  for (const bad of [doc({ schema: 2 }), doc({ revision: 0 }), doc({ revision: 1.5 }), doc({ enabled: 'true' }), doc({ rewardedUnitId: 'wx123' }),
    doc({ rewardedUnitId: ' adunit-abc' }), doc({ extra: 1 }), { ...noId, rewardedUnitId: undefined }, null, [], 'ads'])
    assert.equal(parseAdsDocument(bad, 'ads'), null, JSON.stringify(bad));
});

test('starts off, reads once on start without blocking, and turns on when the document arrives', async () => {
  const f = fixture();
  assert.equal(f.ads.current().enabled, false);
  f.ads.start();
  assert.deepEqual(f.inits, [{ env: 'env-test', traceUser: false }]);
  assert.equal(f.ads.status().state, 'loading');
  f.reads[0].resolve({ data: doc() }); await settle();
  assert.equal(f.ads.current().enabled, true);
  assert.equal(f.ads.current().rewardedUnitId, 'adunit-abc123');
  assert.equal(f.changes.length, 1);
});

test('a read slower than 3 s counts as a timeout and leaves ads off', async () => {
  const f = fixture();
  f.ads.start();
  f.advance(3000);
  assert.equal(f.ads.status().lastError, 'timeout');
  f.reads[0].resolve({ data: doc() }); await settle();
  assert.equal(f.ads.current().enabled, false);
});

test('refreshes every 60 s while visible; a failed refresh keeps the 5-minute lease but never extends it', async () => {
  const f = fixture();
  f.ads.start(); f.reads[0].resolve({ data: doc() }); await settle();
  f.advance(60_000);
  assert.equal(f.reads.length, 2);
  f.reads[1].reject(); await settle();
  assert.equal(f.ads.current().enabled, true, 'still leased');
  f.setVisible(false);
  f.advance(120_000);
  assert.equal(f.reads.length, 2, 'no reads while hidden');
  f.advance(120_000);
  assert.equal(f.ads.current().enabled, false, 'lease expired after 5 minutes without a good read');
  assert.equal(f.changes.at(-1)?.enabled, false);
});

test('lower revisions and same-revision edits are refused; a higher revision switches the unit', async () => {
  const f = fixture();
  f.ads.start(); f.reads[0].resolve({ data: doc({ revision: 3 }) }); await settle();
  f.ads.refresh(); f.reads[1].resolve({ data: doc({ revision: 2, enabled: false }) }); await settle();
  assert.equal(f.ads.status().lastError, 'stale_revision');
  assert.equal(f.ads.current().enabled, true);
  f.ads.refresh(); f.reads[2].resolve({ data: doc({ revision: 3, rewardedUnitId: 'adunit-other' }) }); await settle();
  assert.equal(f.ads.status().lastError, 'revision_conflict');
  f.ads.refresh(); f.reads[3].resolve({ data: doc({ revision: 4, enabled: false }) }); await settle();
  assert.equal(f.ads.current().enabled, false);
});

test('no environment, no wx.cloud or a disposed switch never reads and stays off', () => {
  const none = new RemoteAds({ cloud: { init() { throw Error('no'); }, database() { throw Error('no'); } } }, { ...source, envId: '' });
  none.start();
  assert.equal(none.status().lastError, 'cloud_not_configured');
  const unsupported = new RemoteAds({}, source);
  unsupported.start();
  assert.equal(unsupported.status().state, 'unsupported');
  const f = fixture();
  f.ads.dispose(); f.ads.start();
  assert.equal(f.reads.length, 0);
  assert.equal(f.ads.current().enabled, false);
});
