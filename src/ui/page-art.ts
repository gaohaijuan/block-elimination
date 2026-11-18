import { PAGE_SPRITES, type PageSprite } from './pages-data.ts';
import { pagePack, type ArtPack } from './packs.ts';

type ImageHandle = { src: string; onload: (() => void) | null; onerror: (() => void) | null };
type Sprite = { file: string; w: number; h: number; insets?: readonly number[] };
/** Runtime art is exported at about 3 image pixels per logical pixel. */
const DENSITY = 3;

/** Page art (home, levels, ranking, check-in, stamina, shop). Draw calls return false until the image has loaded. */
export class PageArt {
  private images = new Map<PageSprite, ImageHandle>();
  private loaded = new Set<PageSprite>();
  private requested = 0;
  private settled = 0;

  /** `packs` limits the first load (mini game: only the main package); the rest arrive through load(). */
  constructor(private imageFactory: (() => any) | undefined, basePath = 'assets/pages/', private onReady: () => void = () => {}, packs?: readonly ArtPack[]) {
    this.load(basePath, packs);
  }

  /** Requests the sprites of `packs` (all when omitted) from `basePath`. */
  load(basePath: string, packs?: readonly ArtPack[]) {
    if (!this.imageFactory) return;
    const base = `${basePath.replace(/\/+$/, '')}/`;
    for (const name of Object.keys(PAGE_SPRITES) as PageSprite[]) {
      if (this.images.has(name) || (packs && !packs.includes(pagePack(name)))) continue;
      try {
        const image = this.imageFactory() as ImageHandle;
        this.requested++;
        image.onload = () => { this.loaded.add(name); this.settled++; image.onload = image.onerror = null; this.onReady(); };
        image.onerror = () => { this.settled++; image.onload = image.onerror = null; this.onReady(); };
        image.src = base + PAGE_SPRITES[name].file;
        this.images.set(name, image);
      } catch { /* Missing art leaves a plain fallback. */ }
    }
  }
  /** Images requested but not yet loaded or failed. */
  get pending() { return this.requested - this.settled; }
  get progress() { return { done: this.settled, total: this.requested }; }

  has(name: PageSprite) { return this.loaded.has(name); }
  /** Natural logical size (image pixels / 3). */
  size(name: PageSprite) { const s = PAGE_SPRITES[name]; return { w: s.w / DENSITY, h: s.h / DENSITY }; }

  draw(ctx: CanvasRenderingContext2D, name: PageSprite, x: number, y: number, w: number, h: number) {
    if (!this.loaded.has(name)) return false;
    ctx.drawImage(this.images.get(name) as unknown as CanvasImageSource, x, y, w, h);
    return true;
  }

  /** Keep aspect ratio, fit inside the box, centred on (cx, cy). Returns the drawn size. */
  fit(ctx: CanvasRenderingContext2D, name: PageSprite, cx: number, cy: number, maxW: number, maxH: number) {
    const s = PAGE_SPRITES[name], k = Math.min(maxW / s.w, maxH / s.h), w = s.w * k, h = s.h * k;
    this.draw(ctx, name, cx - w / 2, cy - h / 2, w, h);
    return { w, h };
  }

  /**
   * Nine-slice: corners keep their logical size. A box shorter than the art scales the whole
   * end caps down with it (never squashing only the middle row), so pills stay round at any height.
   */
  nine(ctx: CanvasRenderingContext2D, name: PageSprite, x: number, y: number, w: number, h: number) {
    const s = PAGE_SPRITES[name] as Sprite;
    if (!this.loaded.has(name)) return false;
    if (!s.insets) return this.draw(ctx, name, x, y, w, h);
    const image = this.images.get(name) as unknown as CanvasImageSource;
    const [l, t, r, b] = s.insets;
    const k = Math.min(1 / DENSITY, w / (l + r), h / s.h);
    const sx = [0, l, s.w - r, s.w], sy = [0, t, s.h - b, s.h];
    // Seams between the nine pieces must land on whole device pixels, or the anti-aliased edges let the
    // background show through as thin dark lines. Inner pieces also overlap the next one by one device pixel.
    const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
    const snapX = (v: number) => m && m.a ? (Math.round(m.a * v + m.e) - m.e) / m.a : v;
    const snapY = (v: number) => m && m.d ? (Math.round(m.d * v + m.f) - m.f) / m.d : v;
    const px = m && m.a ? 1 / m.a : .5, py = m && m.d ? 1 / m.d : .5;
    const dx = [x, snapX(x + l * k), snapX(x + w - r * k), x + w], dy = [y, snapY(y + t * k), snapY(y + h - b * k), y + h];
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
      const sw = sx[col + 1] - sx[col], sh = sy[row + 1] - sy[row], dw = dx[col + 1] - dx[col], dh = dy[row + 1] - dy[row];
      if (sw > 0 && sh > 0 && dw > 0 && dh > 0) {
        ctx.drawImage(image, sx[col], sy[row], sw, sh, dx[col], dy[row], dw + (col < 2 ? px : 0), dh + (row < 2 ? py : 0));
      }
    }
    return true;
  }
}
