import { PAGE_SPRITES, type PageSprite } from './pages-data.ts';
import { PAGE_FACES } from './page-faces.ts';
import { pagePack, type ArtPack } from './packs.ts';

type ImageHandle = { src: string; onload: (() => void) | null; onerror: (() => void) | null };
type Sprite = { file: string; w: number; h: number; insets?: readonly number[]; d?: number };
/** Runtime art is exported at 3 image pixels per logical pixel; big soft pictures say `d: 2`. */
const DENSITY = 3;
const density = (s: Sprite) => s.d ?? DENSITY;

/**
 * Art with Chinese words painted in (docs/I18N.md). The B art carries no words (the code writes them); only the
 * legacy WeChat ranking title still does: English draws its `_en` version, other languages fall back to text.
 */
const WORDED: Record<string, string | null> = { title_rank: null };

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
      // The yard's art comes only when asked for by name (src/ui/packs.ts).
      if (this.images.has(name) || (packs ? !packs.includes(pagePack(name)) : pagePack(name) === 'yard')) continue;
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

  private locale = 'zh-Hans';
  setLocale(locale: string) { this.locale = locale; }

  /** The sprite actually drawn for `name` in the current language, or null when none has loaded. */
  private pick(name: PageSprite): PageSprite | null {
    if (!(name in WORDED) || this.locale === 'zh-Hans') return this.loaded.has(name) ? name : null;
    const blank = WORDED[name], candidates = this.locale === 'en' ? [`${name}_en`] : [];
    if (blank) candidates.push(blank);
    for (const candidate of candidates) if (this.loaded.has(candidate as PageSprite)) return candidate as PageSprite;
    return null;
  }
  /** True when `name` (or its version for the current language) can be drawn. */
  has(name: PageSprite) { return this.pick(name) !== null; }
  /** True when the drawn version is a blank one that needs the caller to write the words. */
  blank(name: PageSprite) { const shown = this.pick(name); return shown !== null && shown === WORDED[name]; }
  /** Natural logical size (image pixels / density). */
  size(name: PageSprite) { const s = PAGE_SPRITES[this.pick(name) ?? name] as Sprite; return { w: s.w / density(s), h: s.h / density(s) }; }

  draw(ctx: CanvasRenderingContext2D, name: PageSprite, x: number, y: number, w: number, h: number) {
    const shown = this.pick(name);
    if (!shown) return false;
    ctx.drawImage(this.images.get(shown) as unknown as CanvasImageSource, x, y, w, h);
    return true;
  }

  /** Draws the part [u, v, uw, vh] (fractions of the picture) into the box; used for clay crumbs cut from a tile. */
  part(ctx: CanvasRenderingContext2D, name: PageSprite, u: number, v: number, uw: number, vh: number, x: number, y: number, w: number, h: number) {
    const shown = this.pick(name);
    if (!shown) return false;
    const s = PAGE_SPRITES[shown];
    ctx.drawImage(this.images.get(shown) as unknown as CanvasImageSource, u * s.w, v * s.h, uw * s.w, vh * s.h, x, y, w, h);
    return true;
  }

  /** Keep aspect ratio, fit inside the box, centred on (cx, cy). Returns the drawn size. */
  fit(ctx: CanvasRenderingContext2D, name: PageSprite, cx: number, cy: number, maxW: number, maxH: number) {
    const s = PAGE_SPRITES[this.pick(name) ?? name], k = Math.min(maxW / s.w, maxH / s.h), w = s.w * k, h = s.h * k;
    this.draw(ctx, name, cx - w / 2, cy - h / 2, w, h);
    return { w, h };
  }

  /**
   * Height of the middle of a frame's clay face (src/ui/page-faces.ts: from its top to its darker lower lip) when the
   * frame fills the w × h box at y: nine-sliced as nine() draws it, or `whole` when drawn by fit() or draw(). Words and
   * label groups sit there, not on the middle of the box with its lip (user 2026-11-27: words not centred).
   */
  faceMiddle(name: PageSprite, y: number, w: number, h: number, whole = false) {
    const shown = this.pick(name), face = PAGE_FACES[shown ?? name] ?? PAGE_FACES[name];
    if (!shown || !face) return y + h / 2;
    const s = PAGE_SPRITES[shown] as Sprite, middle = (face[0] + face[1]) / 2;
    if (whole || !s.insets) return y + h * middle / s.h;
    const [, t, , b] = s.insets, k = this.nineScale(name, w, h)!;
    return y + (middle < t ? middle * k : middle > s.h - b ? h - (s.h - middle) * k : t * k + (middle - t) / (s.h - t - b) * (h - (t + b) * k));
  }
  /** Page units per art pixel of the corners nine() draws `name` with in a w × h box; null without the art. */
  nineScale(name: PageSprite, w: number, h: number) {
    const shown = this.pick(name);
    if (!shown) return null;
    const s = PAGE_SPRITES[shown] as Sprite, [l, , r] = s.insets ?? [0, 0, 0, 0];
    return Math.min(1 / density(s), l + r > 0 ? w / (l + r) : Infinity, h / s.h);
  }
  /**
   * Nine-slice: corners keep their logical size. A box shorter than the art scales the whole
   * end caps down with it (never squashing only the middle row), so pills stay round at any height.
   */
  nine(ctx: CanvasRenderingContext2D, name: PageSprite, x: number, y: number, w: number, h: number) {
    const shown = this.pick(name);
    if (!shown) return false;
    const s = PAGE_SPRITES[shown] as Sprite;
    if (!s.insets) return this.draw(ctx, name, x, y, w, h);
    const image = this.images.get(shown) as unknown as CanvasImageSource;
    const [l, t, r, b] = s.insets;
    const k = this.nineScale(name, w, h)!;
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
