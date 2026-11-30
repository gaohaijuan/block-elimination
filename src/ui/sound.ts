/**
 * Game sounds (docs/SYSTEMS.md「音效」). Recorded sounds from the studio game star-ring-mobile (user 2026-11-29: its clear sounds
 * and win sequence are better): assets/audio/*.wav, with their licences there. Where they cannot load (the WeChat
 * builds carry none; a file failed), the old synthesised tones play instead. All calls are no-ops when muted or
 * unavailable.
 * - pick, place, clear (pop): three slightly different pitches, one picked at random, so a run never sounds the same.
 * - Clears also ring a note that climbs the pentatonic scale with the combo (hit_0 … hit_10); big clears add a tier swell.
 */
const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093];
const VARIANTS: Readonly<Record<string, number>> = { bo: 3, bowl: 3, pop: 3 };
const HITS = 11;
/** Every recorded sound (assets/audio/<name>.wav). */
export const SOUND_FILES: readonly string[] = [
  ...Object.entries(VARIANTS).flatMap(([name, n]) => Array.from({ length: n }, (_, i) => `${name}_${i}`)),
  ...Array.from({ length: HITS }, (_, i) => `hit_${i}`),
  'tap', 'win', 'lose', 'star', 'coins', 'firework', 'tier_1', 'tier_2', 'tier_3', 'tier_4',
];

export class Sound {
  enabled = true;
  private ctx: AudioContext | null = null;
  private factory: () => AudioContext | null;
  private load: ((name: string) => Promise<ArrayBuffer>) | null;
  private buffers = new Map<string, AudioBuffer>();
  private loading = false;
  /** `load`: a recorded sound's bytes (browser builds fetch assets/audio/<name>.wav); none: synthesised tones only. */
  constructor(factory: () => AudioContext | null, load?: (name: string) => Promise<ArrayBuffer>) { this.factory = factory; this.load = load ?? null; }

  /** Must run inside a user gesture the first time (browser autoplay rules). The recorded sounds load then. */
  unlock() {
    if (!this.ctx) this.ctx = this.factory();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume?.();
    if (this.ctx && this.load && !this.loading) { this.loading = true; void this.loadAll(this.ctx, this.load); }
  }
  suspend() { try { this.ctx?.suspend?.(); } catch { /* optional */ } }
  resume() { try { this.ctx?.resume?.(); } catch { /* optional */ } }
  /** The recorded sounds loaded so far (tests). */
  loaded() { return this.buffers.size; }

  /** First the sounds the first moves make, then the rest; three at a time. A failure leaves that one synthesised. */
  private async loadAll(ctx: AudioContext, load: (name: string) => Promise<ArrayBuffer>) {
    const first = ['bo_0', 'bo_1', 'bo_2', 'bowl_0', 'bowl_1', 'bowl_2', 'pop_0', 'pop_1', 'pop_2', 'hit_0', 'hit_1', 'tap'];
    const names = [...first, ...SOUND_FILES.filter(name => !first.includes(name))];
    let next = 0;
    const worker = async () => {
      while (next < names.length) {
        const name = names[next++];
        try {
          const bytes = await load(name);
          const buffer = await new Promise<AudioBuffer>((resolve, reject) => {
            const answer = ctx.decodeAudioData(bytes, resolve, reject) as unknown;
            if (answer && typeof (answer as Promise<AudioBuffer>).then === 'function') (answer as Promise<AudioBuffer>).then(resolve, reject);
          });
          this.buffers.set(name, buffer);
        } catch { /* That sound stays synthesised. */ }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
  /** Plays a recorded sound (a random pitch of a variant name); false when it is not loaded. */
  private play(name: string, at: number, volume = 1) {
    const file = VARIANTS[name] ? `${name}_${Math.floor(Math.random() * VARIANTS[name])}` : name;
    const buffer = this.buffers.get(file);
    if (!buffer || !this.ctx) return false;
    try {
      const source = this.ctx.createBufferSource(), amp = this.ctx.createGain();
      source.buffer = buffer; amp.gain.value = volume;
      source.connect(amp).connect(this.ctx.destination);
      source.start(at);
      return true;
    } catch { return false; }
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, gain: number, endFreq?: number) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, at + dur);
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(gain, at + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(amp).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }
  private marimba(freq: number, at: number, gain = 0.22) {
    this.tone(freq, at, 0.45, 'sine', gain);
    this.tone(freq * 4, at, 0.08, 'sine', gain * 0.35);
  }
  private ready() {
    return this.enabled && this.ctx && this.ctx.state !== 'closed' ? this.ctx.currentTime : -1;
  }

  pick() { const t = this.ready(); if (t >= 0 && !this.play('bo', t, .8)) this.tone(900, t, 0.05, 'sine', 0.08, 1200); }
  drop() { const t = this.ready(); if (t >= 0) this.tone(220, t, 0.12, 'sine', 0.08, 140); }
  place(size: number) {
    const t = this.ready();
    if (t < 0 || this.play('bowl', t)) return;
    this.tone(260 - size * 8, t, 0.09, 'triangle', 0.32, 120);
    this.tone(1400, t, 0.025, 'square', 0.04);
  }
  /** A clear: the pop, then the combo's note on the scale (one step higher per combo, more lines start higher). */
  clear(lines: number, combo: number) {
    const t = this.ready();
    if (t < 0) return;
    const step = Math.min(HITS - 1, Math.max(0, combo - 1) + Math.max(0, lines - 1));
    if (this.play('pop', t)) {
      this.play(`hit_${step}`, t + 0.05, .8);
      if (lines >= 2) this.play(`tier_${Math.min(4, lines - 1)}`, t + 0.12, .7);
      return;
    }
    const start = Math.min(PENTA.length - lines - 1, Math.max(0, combo - 1));
    for (let i = 0; i < Math.min(lines + 1, 6); i++) this.marimba(PENTA[Math.min(PENTA.length - 1, start + i)], t + 0.05 + i * 0.065);
  }
  perfect() {
    const t = this.ready();
    if (t < 0 || this.play('tier_4', t + 0.25)) return;
    for (let i = 0; i < 7; i++) this.marimba(PENTA[i + 3] ?? 2093, t + 0.25 + i * 0.07, 0.18);
  }
  boom() {
    const t = this.ready();
    if (t < 0 || this.play('firework', t, .8)) return;
    this.tone(160, t, 0.35, 'sine', 0.4, 40);
    this.tone(90, t + 0.02, 0.25, 'triangle', 0.25, 30);
  }
  win() {
    const t = this.ready();
    if (t < 0 || this.play('win', t)) return;
    [0, 2, 4, 5, 7].forEach((n, i) => this.marimba(PENTA[n] ?? 2093, t + i * 0.09, 0.2));
  }
  over() {
    const t = this.ready();
    if (t < 0 || this.play('lose', t)) return;
    [392, 330, 262].forEach((f, i) => this.marimba(f, t + i * 0.18, 0.2));
  }
  /** The win sequence: a firework burst. */
  firework() { const t = this.ready(); if (t >= 0 && !this.play('firework', t, .6)) this.tone(500, t, 0.2, 'sine', 0.08, 1900); }
  /** The win sheet: the i-th star lands (a chime and a rising note). */
  star(i: number) {
    const t = this.ready();
    if (t < 0) return;
    if (this.play('star', t)) { this.play(`hit_${[0, 2, 4][i] ?? 4}`, t, .7); return; }
    this.marimba(PENTA[[3, 5, 7][i] ?? 7], t, 0.2);
  }
  /** The win sheet: the coins roll in. */
  /** A yard piece lands (docs/YARD.md 落位仪式): a soft thud as it touches down, then a clear "ding". */
  yardPlace() { const t = this.ready(); if (t >= 0) { this.tone(200, t + .26, 0.1, 'sine', 0.07, 130); if (!this.play('bowl_1', t + .29, .7)) this.marimba(PENTA[9], t + .29, 0.22); } }
  coins() { const t = this.ready(); if (t >= 0 && !this.play('coins', t, .8)) [7, 8, 9].forEach((n, i) => this.marimba(PENTA[n], t + i * 0.06, 0.12)); }
  button() { const t = this.ready(); if (t >= 0 && !this.play('tap', t, .8)) this.tone(660, t, 0.06, 'sine', 0.1, 880); }
}
