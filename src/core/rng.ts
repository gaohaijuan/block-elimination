/** Mulberry32. The state is a plain number so a whole game can be saved and replayed. */
export function nextRandom(state: number): { state: number; value: number } {
  let t = (state + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  return { state: t, value: ((r ^ (r >>> 14)) >>> 0) / 4294967296 };
}

/** Small mutable wrapper used inside one dealing step. */
export class Rng {
  state: number;
  constructor(state: number) { this.state = state; }
  next() {
    const step = nextRandom(this.state);
    this.state = step.state;
    return step.value;
  }
  int(n: number) { return Math.floor(this.next() * n); }
  pick<T>(items: readonly T[]) { return items[this.int(items.length)]; }
  weighted<T>(items: readonly T[], weight: (item: T) => number) {
    let total = 0;
    for (const item of items) total += Math.max(0, weight(item));
    let roll = this.next() * total;
    for (const item of items) {
      roll -= Math.max(0, weight(item));
      if (roll < 0) return item;
    }
    return items[items.length - 1];
  }
}
