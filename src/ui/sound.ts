/**
 * Synthesised placeholder sounds (no audio files yet). Wood "tok" for placing,
 * marimba notes for clears rising with combo. All calls are no-ops when muted or unavailable.
 */
const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093];

export class Sound {
  enabled = true;
  private ctx: AudioContext | null = null;
  private factory: () => AudioContext | null;
  constructor(factory: () => AudioContext | null) { this.factory = factory; }

  /** Must run inside a user gesture the first time (browser autoplay rules). */
  unlock() {
    if (!this.ctx) this.ctx = this.factory();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume?.();
  }
  suspend() { try { this.ctx?.suspend?.(); } catch { /* optional */ } }
  resume() { try { this.ctx?.resume?.(); } catch { /* optional */ } }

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

  pick() { const t = this.ready(); if (t >= 0) this.tone(900, t, 0.05, 'sine', 0.08, 1200); }
  drop() { const t = this.ready(); if (t >= 0) this.tone(220, t, 0.12, 'sine', 0.08, 140); }
  place(size: number) {
    const t = this.ready();
    if (t < 0) return;
    this.tone(260 - size * 8, t, 0.09, 'triangle', 0.32, 120);
    this.tone(1400, t, 0.025, 'square', 0.04);
  }
  clear(lines: number, combo: number) {
    const t = this.ready();
    if (t < 0) return;
    const start = Math.min(PENTA.length - lines - 1, Math.max(0, combo - 1));
    for (let i = 0; i < Math.min(lines + 1, 6); i++) this.marimba(PENTA[Math.min(PENTA.length - 1, start + i)], t + 0.05 + i * 0.065);
  }
  perfect() {
    const t = this.ready();
    if (t < 0) return;
    for (let i = 0; i < 7; i++) this.marimba(PENTA[i + 3] ?? 2093, t + 0.25 + i * 0.07, 0.18);
  }
  boom() {
    const t = this.ready();
    if (t < 0) return;
    this.tone(160, t, 0.35, 'sine', 0.4, 40);
    this.tone(90, t + 0.02, 0.25, 'triangle', 0.25, 30);
  }
  win() {
    const t = this.ready();
    if (t < 0) return;
    [0, 2, 4, 5, 7].forEach((n, i) => this.marimba(PENTA[n] ?? 2093, t + i * 0.09, 0.2));
  }
  over() {
    const t = this.ready();
    if (t < 0) return;
    [392, 330, 262].forEach((f, i) => this.marimba(f, t + i * 0.18, 0.2));
  }
  button() { const t = this.ready(); if (t >= 0) this.tone(660, t, 0.06, 'sine', 0.1, 880); }
}
