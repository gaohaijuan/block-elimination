import { PRAISE_SPRITES, type PraiseSprite } from './praise-data.ts';

type ImageHandle = { src: string; onload: (() => void) | null; onerror: (() => void) | null };

/** Words are Chinese art; English has `_en` versions, other languages fall back to text (docs/I18N.md). Digits and signs fit all. */
const WORDED = new Set<string>(['praise_1', 'praise_2', 'praise_3', 'praise_4', 'praise_clear', 'praise_tutorial', 'new_record', 'combo_label']);

/** Word art for praise, combo and "+N". Each piece draws only once its image has loaded; callers fall back to text. */
export class PraiseArt {
  private images = new Map<PraiseSprite, ImageHandle>();
  private loaded = new Set<PraiseSprite>();
  private requested = 0;
  private settled = 0;

  /** `deferred`: wait for load() (mini game: the art sits in a subpackage). */
  constructor(private imageFactory: (() => any) | undefined, basePath = 'assets/praise/', private onReady: () => void = () => {}, deferred = false) {
    if (!deferred) this.load(basePath);
  }

  load(basePath: string) {
    if (!this.imageFactory) return;
    const base = `${basePath.replace(/\/+$/, '')}/`;
    for (const name of Object.keys(PRAISE_SPRITES) as PraiseSprite[]) {
      if (this.images.has(name)) continue;
      try {
        const image = this.imageFactory() as ImageHandle;
        this.requested++;
        image.onload = () => { this.loaded.add(name); this.settled++; image.onload = image.onerror = null; this.onReady(); };
        image.onerror = () => { this.settled++; image.onload = image.onerror = null; this.onReady(); };
        image.src = `${base}${name}.png`;
        this.images.set(name, image);
      } catch { /* Missing art falls back to text. */ }
    }
  }
  get pending() { return this.requested - this.settled; }
  get progress() { return { done: this.settled, total: this.requested }; }

  private locale = 'zh-Hans';
  setLocale(locale: string) { this.locale = locale; }
  /** The sprite drawn for `name` in the current language (may be unloaded). */
  private pick(name: PraiseSprite): PraiseSprite {
    return !WORDED.has(name) || this.locale === 'zh-Hans' ? name : (this.locale === 'en' ? `${name}_en` : `${name}_none`) as PraiseSprite;
  }

  has(...names: PraiseSprite[]) { return names.every(name => this.loaded.has(this.pick(name))); }

  /** Logical width of a sprite run drawn at content height `height`, with `gap` between pieces. */
  width(names: PraiseSprite[], height: number, gap = 0) {
    return names.map(name => this.pick(name)).reduce((sum, name) => sum + PRAISE_SPRITES[name].box[2] * height / PRAISE_SPRITES[name].box[3], 0) + gap * Math.max(0, names.length - 1);
  }

  /** Draw a horizontal run of sprites centred on (cx, cy); `height` is the visible content height. */
  drawRun(ctx: CanvasRenderingContext2D, names: PraiseSprite[], cx: number, cy: number, height: number, gap = 0) {
    if (!this.has(...names)) return false;
    let x = cx - this.width(names, height, gap) / 2;
    for (const name of names.map(item => this.pick(item))) {
      const s = PRAISE_SPRITES[name], k = height / s.box[3];
      ctx.drawImage(this.images.get(name) as unknown as CanvasImageSource, x - s.box[0] * k, cy - height / 2 - s.box[1] * k, s.w * k, s.h * k);
      x += s.box[2] * k + gap;
    }
    return true;
  }
}

/** "123" -> ['digit_1', 'digit_2', 'digit_3']. */
export const digitSprites = (value: number): PraiseSprite[] => [...String(Math.max(0, Math.floor(value)))].map(d => `digit_${d}` as PraiseSprite);

const WORDS: Record<string, PraiseSprite> = {
  '漂亮!': 'praise_1', '太棒了!': 'praise_2', '完美!': 'praise_3', '无敌了!': 'praise_4', '清屏!': 'praise_clear', '两行消除！': 'praise_tutorial', '新纪录!': 'new_record',
};
export const wordSprite = (text: string): PraiseSprite | undefined => WORDS[text];
