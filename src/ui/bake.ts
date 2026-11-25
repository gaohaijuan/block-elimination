/**
 * Off-screen copies of drawings that are expensive to repeat every frame (docs/PERFORMANCE.md). On phone GPUs each
 * blurred shadow or filter is an extra off-screen pass, and the game page used to repaint its whole background and
 * the 64 board wells every frame. Both now paint once into an image at device resolution and are reused while their
 * key holds. Without a canvas factory (tests, mini game) nothing is cached and callers draw directly.
 */
export type LayerFactory = (width: number, height: number) => any;
type Paint = (ctx: CanvasRenderingContext2D) => void;
type Matrix = { a: number; d: number; e: number; f: number };
export type Sprite = { canvas: any; origin: number };

/** Small soft-shadowed drawings (glows, lifted pieces, words), least recently used dropped past `budget` pixels. */
export class SpriteCache {
  private sprites = new Map<string, Sprite>();
  private pixels = 0;
  private factory?: LayerFactory;
  private budget: number;
  constructor(factory?: LayerFactory, budget = 6_000_000) { this.factory = factory; this.budget = budget; }
  get enabled() { return !!this.factory; }
  clear() { this.sprites.clear(); this.pixels = 0; }
  get size() { return this.sprites.size; }

  /**
   * The w×h drawing at the origin, with at least `pad` units around it for its shadow, at `k` device pixels per unit;
   * `paint` draws it on the sprite's own context the first time. The drawing's origin sits `origin` device pixels in,
   * plus (fx, fy) of a pixel so a copy blitted on whole pixels keeps its sub-pixel place. Null without a factory.
   */
  get(key: string, w: number, h: number, pad: number, k: number, paint: Paint, fx = 0, fy = 0): Sprite | null {
    if (!this.factory) return null;
    const id = `${key}|${+w.toFixed(2)}x${+h.toFixed(2)}+${+pad.toFixed(2)}@${+k.toFixed(3)}~${fx},${fy}`;
    const hit = this.sprites.get(id);
    if (hit) { this.sprites.delete(id); this.sprites.set(id, hit); return hit; }
    const origin = Math.ceil(pad * k), width = Math.max(1, Math.ceil(w * k + fx) + origin * 2), height = Math.max(1, Math.ceil(h * k + fy) + origin * 2);
    const canvas = this.factory(width, height), ctx = canvas?.getContext?.('2d') as CanvasRenderingContext2D | null;
    if (!ctx) return null;
    ctx.setTransform(k, 0, 0, k, origin + fx, origin + fy);
    paint(ctx);
    const sprite = { canvas, origin };
    this.sprites.set(id, sprite); this.pixels += width * height;
    for (const [old, { canvas: c }] of this.sprites) {
      if (this.pixels <= this.budget || old === id) break;
      this.sprites.delete(old); this.pixels -= c.width * c.height;
    }
    return sprite;
  }
}

/**
 * One still layer (the game background, the clay tray with its wells) kept pixel-aligned with the screen: `box` is in
 * the units of the current transform `m`, and the copy covers whole device pixels so blitting it at identity gives the
 * same pixels as drawing directly. An `opaque` layer covers every pixel of its box, so the GPU copies it without blending.
 */
export class StillLayer {
  private canvas: any = null;
  private key = '';
  private x = 0;
  private y = 0;
  private factory?: LayerFactory;
  private opaque: boolean;
  constructor(factory?: LayerFactory, opaque = false) { this.factory = factory; this.opaque = opaque; }
  get enabled() { return !!this.factory; }
  clear() { this.key = ''; }

  /** Paints the layer now unless `key` and `m` still match; false when it cannot exist. */
  prepare(key: string, m: Matrix, box: { x: number; y: number; w: number; h: number }, paint: Paint) {
    if (!this.factory) return false;
    const x0 = Math.floor(m.a * box.x + m.e), y0 = Math.floor(m.d * box.y + m.f);
    const width = Math.ceil(m.a * (box.x + box.w) + m.e) - x0, height = Math.ceil(m.d * (box.y + box.h) + m.f) - y0;
    if (width <= 0 || height <= 0) return false;
    const full = `${key}|${m.a}|${m.d}|${m.e - x0}|${m.f - y0}|${width}x${height}`;
    if (full === this.key && this.canvas) return true;
    this.canvas ??= this.factory(width, height);
    const layer = this.canvas?.getContext?.('2d', this.opaque ? { alpha: false } : undefined) as CanvasRenderingContext2D | null;
    if (!layer) { this.canvas = null; return false; }
    // Resizing clears it.
    this.canvas.width = width; this.canvas.height = height;
    layer.setTransform(m.a, 0, 0, m.d, m.e - x0, m.f - y0);
    paint(layer);
    this.key = full; this.x = x0; this.y = y0;
    return true;
  }
  /** Draws the layer onto `ctx` (whose transform is `m`), shifted by (dx, dy) units; repaints when `key` or `m` changed. */
  draw(ctx: CanvasRenderingContext2D, key: string, m: Matrix, box: { x: number; y: number; w: number; h: number }, paint: Paint, dx = 0, dy = 0) {
    if (!this.prepare(key, m, box, paint)) return false;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.canvas, this.x + dx * m.a, this.y + dy * m.d);
    ctx.restore();
    return true;
  }
}
