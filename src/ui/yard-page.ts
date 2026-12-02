/**
 * Decorate-the-yard page (docs/YARD.md §8.3): the whole yard seen from above, seven things to put in, mixed as the
 * player likes. Header: back, coins, 「我的小院」and how many are in. An item not in yet shows a "+" with its price; tapping
 * it (or an item already in) brings the camera closer and opens the drawer with its two or three styles: a card
 * previews its style in the yard, the cream button buys it, an owned style goes in at once. The first time an item
 * goes in a reward card pops up; the last one brings the "done" ribbon and confetti.
 *
 * The yard and the coins are the player's (economy save): the game binds them (bind) and saves what a tap changed.
 */
import { YARD_ITEMS, YARD_ORDER, itemBox, itemDef, pieceBox, pieceSprite, plotSprite, type YardItem, type YardStyle } from '../config/yard.ts';
import { YARD_PICTURE } from '../config/yard-layout.ts';
import { t as tx } from '../i18n/index.ts';
import type { InventoryKind } from '../services/economy.ts';
import type { Reward } from '../services/meta.ts';
import { buyPiece, cheapestEmpty, emptyYard, owns, placedCount, priceOf, sumRewards, usePiece, type YardState } from '../services/yard.ts';
import type { PageArt } from './page-art.ts';
import type { PageSprite } from './pages-data.ts';

type Rect = { x: number; y: number; w: number; h: number };
type RowPart = { icon: PageSprite; w: number; h: number } | { lines: { text: string; size: number; color: string }[] };
type Button = 'btn_terracotta' | 'btn_mint' | 'btn_cream' | 'btn_disabled';
export type YardHost = {
  ctx: CanvasRenderingContext2D;
  art: PageArt;
  /** Safe top (under the status bar), the bottom of the usable page, and the page's full height. */
  top: number; bottom: number; height: number;
  /** The page's full width on screen, from `left` (wide screens show more than 390). */
  left: number; width: number;
  text(text: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign, weight: number, maxWidth?: number): void;
  row(cx: number, cy: number, parts: RowPart[], maxWidth: number, gap?: number): void;
  button(id: string | null, sprite: Button, r: Rect, label: string, size?: number, icon?: PageSprite): void;
  hit(id: string, r: Rect): void;
  press(id: string, r: Rect): void;
  backButton(): void;
};
export type YardResult = { kind: 'shop' } | { kind: 'note'; text: string } | { kind: 'sound'; sound: 'place' | 'button' } |
  { kind: 'reward'; reward: Reward; done: boolean } | null;

const INK = '#5a3322', CREAM = '#fff3e2';
/** The yard pictures' own pink at their edges: the page around the picture, so no band shows where it ends. */
const EDGE = '#f1ab92', EDGE_RGB = '241,171,146';
const REWARD_ICON: Record<InventoryKind | 'stamina', PageSprite> = { hint: 'icon_hint', rotate: 'icon_rotate', refresh: 'icon_refresh', bomb: 'icon_bomb', bulldozer: 'icon_bulldozer', stamina: 'icon_heart' };
const CAMERA_MS = 380, POP_MS = 420;
/** Landing: clay crumbs and sparkles fly up where the piece goes in; the last item rains confetti. */
const BURST_MS = 700, CONFETTI_MS = 1800;
/** The "done" ribbon and the reward card: pop 260 ms, hold, fold away in the last 320 ms; about 2 s on screen. */
const DONE_MS = 2300, REWARD_MS = 2400;
/** The closest the camera comes to an area, against the whole yard's fit. */
const ZOOM = 1.8;
const CRUMBS = ['#d9a27e', '#c98a64', '#e8c19e', '#b97a56'], CONFETTI = ['#e8604c', '#f2b33d', '#6cc06c', '#4f8fe0', '#a46ad6', '#fff4df'];
type Bit = { x: number; y: number; vx: number; vy: number; size: number; color: string; star: boolean; spin: number };
/** The "+" plaque and the price tag under it (logical size on the page; owner 12-02: bigger, the old tag was hard to read). */
const PLUS = 50, TAG = { w: 88, h: 50 };
/** Where the coin and price sit on the tag art (left, top, width, height as parts of the tag): the plank under the cords. */
const TAG_FACE = [.08, .34, .84, .54] as const;
type Camera = { cx: number; cy: number; k: number };
const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
const spring = (t: number) => (t < 1 ? 1 - Math.pow(1 - t, 3) * Math.cos(t * Math.PI * 1.5) : 1);

export class YardPage {
  state: YardState;
  coins: number;
  /** The item whose drawer is open and the style previewed there. */
  item: YardItem | null = null;
  preview: YardStyle | null = null;
  /** The item that just went in (it pops in), with the style it replaced (the wall set cross-fades from it). */
  private pop: { item: YardItem; at: number; from: YardStyle | undefined } | null = null;
  private burst: { at: number; bits: Bit[] } | null = null;
  private confetti: { at: number; bits: Bit[] } | null = null;
  private done: number | null = null;
  private reward: { at: number; reward: Reward; item: YardItem } | null = null;
  private cam: Camera | null = null;
  private camFrom: Camera | null = null;
  private camTo: Camera | null = null;
  private camAt = 0;

  constructor() { this.state = emptyYard(); this.coins = 0; }
  /**
   * The player's yard and coins (the economy save, docs/YARD.md §5). The game binds them before the page opens and
   * before every tap, and saves what a tap changed; when that save fails it binds the old ones back.
   */
  bind(state: YardState, coins: number) { this.state = state; this.coins = coins; }
  /** Opened again: the drawer closed, the whole yard in view. */
  open() { this.item = null; this.preview = null; this.cam = null; this.done = null; this.reward = null; this.confetti = null; }

  /** True while something moves (the caller keeps drawing frames). */
  animating(now: number) {
    return now - this.camAt < CAMERA_MS || (!!this.pop && now - this.pop.at < POP_MS + BURST_MS) || (!!this.confetti && now - this.confetti.at < CONFETTI_MS) ||
      (this.done !== null && now - this.done < DONE_MS) || (!!this.reward && now - this.reward.at < REWARD_MS);
  }

  /** Back: closes the drawer first; true when the page itself should close. */
  back() {
    if (this.item) { this.closeDrawer(); return false; }
    return true;
  }

  /** A tap (ids without the `yard:` prefix). Returns what the page cannot do itself, else null. */
  action(id: string, now = Date.now()): YardResult {
    if (id === 'dismiss') { this.closeDrawer(); return null; }
    if (id.startsWith('item:')) {
      const item = id.slice(5) as YardItem;
      if (!YARD_ITEMS.some(d => d.id === item)) return null;
      // The style in use, or for an item not in yet its first style, previewed at once with its buy button (Codex QA
      // 12-02: with nothing chosen the grey button read 「已拥有」).
      this.item = item; this.preview = this.state.placed[item] ?? itemDef(item).styles[0];
      return { kind: 'sound', sound: 'button' };
    }
    if (id.startsWith('style:') && this.item) {
      const style = id.slice(6) as YardStyle, item = this.item;
      if (!itemDef(item).styles.includes(style)) return null;
      // An owned style goes in at once (free); another one is previewed until bought.
      const from = this.state.placed[item], used = usePiece(this.state, item, style);
      this.preview = style;
      if (used && used !== this.state) { this.state = used; this.landed(item, from, now); return { kind: 'sound', sound: 'place' }; }
      return { kind: 'sound', sound: 'button' };
    }
    if (id === 'buy' && this.item && this.preview) {
      const item = this.item, from = this.state.placed[item], before = this.state, result = buyPiece(this.state, this.coins, item, this.preview);
      if (!result.ok) return result.reason === 'coins' ? { kind: 'note', text: tx('金币不足') } : null;
      this.state = result.state; this.coins = result.coins; this.landed(item, from, now);
      if (!result.rewards.length) return { kind: 'sound', sound: 'place' };
      const reward = sumRewards(result.rewards), done = result.state.claimed.includes('all') && !before.claimed.includes('all');
      this.reward = { at: now + POP_MS, reward, item };
      // The last item: the drawer gives way to the whole finished yard, the ribbon and confetti.
      if (done) { this.closeDrawer(); this.done = now + POP_MS; this.confetti = { at: now + POP_MS, bits: confettiBits() }; }
      return { kind: 'reward', reward, done };
    }
    if (id === 'shop') return { kind: 'shop' };
    return null;
  }

  /** The last tap could not be saved: what it showed (the piece going in, its reward, the ribbon) goes away. */
  undo() { this.pop = null; this.burst = null; this.reward = null; this.done = null; this.confetti = null; }
  private landed(item: YardItem, from: YardStyle | undefined, now: number) { this.pop = { item, at: now, from }; this.burst = null; }
  private closeDrawer() { this.item = null; this.preview = null; }

  /** Something to do in the yard: an item not in yet that the coins can buy. */
  hasNews(): boolean {
    const cheapest = cheapestEmpty(this.state);
    return cheapest !== null && cheapest <= this.coins;
  }

  /**
   * The yard in a circle (the home page's yard button, docs/YARD.md §8.3): the middle of the picture, filling the
   * circle.
   */
  drawThumb(c: CanvasRenderingContext2D, art: PageArt, cx: number, cy: number, r: number) {
    const P = YARD_PICTURE, k = r * 2.15 / (P.w * .82);
    c.save(); c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.clip();
    c.fillStyle = EDGE; c.fillRect(cx - r, cy - r, r * 2, r * 2);
    // Nothing bought yet: the yard as it could be (every item's first style), an invitation; then the player's own.
    const own = this.state;
    if (!placedCount(own)) this.state = { ...own, placed: Object.fromEntries(YARD_ITEMS.map(d => [d.id, d.styles[0]])) };
    this.drawYard(c, art, cx - P.w / 2 * k, cy - P.h * .5 * k, k, null, null, 0);
    this.state = own;
    c.restore();
  }

  /** The plot and every item in, the picture's top left at (ox, oy) scaled by k; `item` shows `style` instead. */
  private drawYard(c: CanvasRenderingContext2D, art: PageArt, ox: number, oy: number, k: number, item: YardItem | null, style: YardStyle | null, now: number) {
    const P = YARD_PICTURE, styleOf = (it: YardItem) => (it === item && style ? style : this.state.placed[it]);
    const pop = this.pop && now - this.pop.at < POP_MS ? this.pop : null, t = pop ? ease((now - pop.at) / POP_MS) : 1;
    // The wall set is the plot itself: a new one cross-fades over the one before.
    if (pop?.item === 'wall' && t < 1) {
      art.draw(c, plotSprite(pop.from) as PageSprite, ox, oy, P.w * k, P.h * k);
      c.save(); c.globalAlpha = t; art.draw(c, plotSprite(styleOf('wall')) as PageSprite, ox, oy, P.w * k, P.h * k); c.restore();
    } else art.draw(c, plotSprite(styleOf('wall')) as PageSprite, ox, oy, P.w * k, P.h * k);
    for (const it of YARD_ORDER) {
      const s = styleOf(it);
      if (!s) continue;
      const wall = styleOf('wall') ?? null, [x, y, w, h] = pieceBox(it, s, wall);
      c.save();
      if (pop?.item === it && t < 1) {
        // Goes in: fades in and settles from a little larger, about its middle.
        const g = 1 + (1 - spring(Math.min(1, (now - pop.at) / POP_MS))) * .06, mx = ox + (x + w / 2) * k, my = oy + (y + h / 2) * k;
        if (pop.from) { const [fx, fy, fw, fh] = pieceBox(it, pop.from, wall); c.save(); c.globalAlpha = 1 - t; art.draw(c, pieceSprite(it, pop.from, wall) as PageSprite, ox + fx * k, oy + fy * k, fw * k, fh * k); c.restore(); }
        c.globalAlpha = Math.min(1, t * 1.4); c.translate(mx, my); c.scale(g, g); c.translate(-mx, -my);
      }
      art.draw(c, pieceSprite(it, s, wall) as PageSprite, ox + x * k, oy + y * k, w * k, h * k);
      c.restore();
    }
  }

  draw(h: YardHost, now = Date.now()) {
    const c = h.ctx, art = h.art;
    c.fillStyle = EDGE; c.fillRect(h.left, 0, h.width, h.height);
    const base = h.top - 12, drawerTop = h.bottom - 178;
    const view: Rect = { x: 0, y: base + 132, w: 390, h: (this.item ? drawerTop + 8 : h.bottom) - (base + 132) };
    const cam = this.camera(view, now);
    const ox = view.x + view.w / 2 - cam.cx * cam.k, oy = view.y + view.h / 2 - cam.cy * cam.k;
    const sx = (x: number) => ox + x * cam.k, sy = (y: number) => oy + y * cam.k;

    // The picture's own pink reaches past its edges on wide or tall screens.
    if (this.item) h.hit('yard:dismiss', { x: 0, y: view.y, w: 390, h: view.h });
    c.save(); c.beginPath(); c.rect(h.left, view.y, h.width, h.height - view.y); c.clip();
    this.drawYard(c, art, ox, oy, cam.k, this.item, this.preview, now);
    this.softEdges(c, { x: ox, y: oy, w: YARD_PICTURE.w * cam.k, h: YARD_PICTURE.h * cam.k });
    // Close up on an area, the rest of the yard steps back (a soft shade around it) so the area stands out.
    if (this.item && this.item !== 'wall') {
      const [bx, by, bw, bh] = itemBox(this.item, this.state.placed.wall ?? null), fx = sx(bx + bw / 2), fy = sy(by + bh / 2), rx = bw / 2 * cam.k * 1.05, ry = bh / 2 * cam.k * 1.05;
      c.save(); c.translate(fx, fy); c.scale(1, ry / rx);
      const g = c.createRadialGradient(0, 0, rx * .86, 0, 0, rx * 1.25);
      g.addColorStop(0, 'rgba(84,52,40,0)'); g.addColorStop(1, 'rgba(84,52,40,.42)');
      c.fillStyle = g; c.fillRect(-4000, -4000, 8000, 8000); c.restore();
    }
    // The moment it goes in: crumbs and sparkles from its middle (made once, then they fly on their own).
    if (this.pop && now - this.pop.at >= POP_MS * .4 && this.burst?.at !== this.pop.at) {
      const [bx, by, bw, bh] = itemBox(this.pop.item, this.state.placed.wall ?? null);
      this.burst = { at: this.pop.at, bits: burstBits(sx(bx + bw / 2), sy(by + bh * .62), Math.min(220, bw * cam.k)) };
    }
    if (this.burst) drawBits(c, this.burst.bits, (now - this.burst.at - POP_MS * .4) / BURST_MS, 380, BURST_MS);
    c.restore();

    if (!this.item) {
      // Items in: their area is tapped to change the style. Items not in: a "+" with the price in the area's middle.
      for (const def of YARD_ITEMS) {
        const [bx, by, bw, bh] = itemBox(def.id, this.state.placed.wall ?? null), area = { x: sx(bx), y: sy(by), w: bw * cam.k, h: bh * cam.k };
        if (this.state.placed[def.id]) { h.hit(`yard:item:${def.id}`, area); continue; }
        const x = area.x + area.w / 2, y = area.y + area.h / 2 - TAG.h / 2;
        const r = { x: x - PLUS / 2, y: y - PLUS / 2, w: PLUS, h: PLUS + TAG.h - 10 }, id = `yard:item:${def.id}`;
        h.hit(id, this.pad(r, 48));
        c.save(); h.press(id, r);
        art.draw(c, 'yard_slot_plus', x - PLUS / 2, y - PLUS / 2, PLUS, PLUS);
        const tag = { x: x - TAG.w / 2, y: y + PLUS / 2 - 10, w: TAG.w, h: TAG.h };
        art.draw(c, 'yard_slot_tag', tag.x, tag.y, tag.w, tag.h);
        // The coin and the price as one group in the middle of the plank (owner 12-02: the coin used to be part of the
        // tag art and 4-digit prices ran into it).
        const [fx, fy, fw, fh] = TAG_FACE;
        h.row(tag.x + (fx + fw / 2) * tag.w, tag.y + (fy + fh / 2) * tag.h, [{ icon: 'icon_coin', w: 19, h: 19 }, { lines: [{ text: String(def.price), size: 17, color: INK }] }], fw * tag.w - 6, 3);
        c.restore();
      }
    }
    if (this.confetti && now >= this.confetti.at) drawBits(c, this.confetti.bits, (now - this.confetti.at) / CONFETTI_MS, 260, CONFETTI_MS, true);
    this.drawHeader(h, base);
    if (this.item) this.drawDrawer(h, drawerTop);
    if (this.done !== null) this.drawDone(h, view, now);
    if (this.reward) this.drawReward(h, view, now);
  }

  /** The picture's edges fade into the page's pink over 20 px (its own pink varies a little along the edge). */
  private softEdges(c: CanvasRenderingContext2D, r: Rect) {
    const f = 20, fade = (x0: number, y0: number, x1: number, y1: number, box: Rect) => {
      const g = c.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, `rgba(${EDGE_RGB},1)`); g.addColorStop(1, `rgba(${EDGE_RGB},0)`);
      c.fillStyle = g; c.fillRect(box.x, box.y, box.w, box.h);
    };
    fade(0, r.y, 0, r.y + f, { x: r.x, y: r.y, w: r.w, h: f });
    fade(0, r.y + r.h, 0, r.y + r.h - f, { x: r.x, y: r.y + r.h - f, w: r.w, h: f });
    fade(r.x, 0, r.x + f, 0, { x: r.x, y: r.y, w: f, h: r.h });
    fade(r.x + r.w, 0, r.x + r.w - f, 0, { x: r.x + r.w - f, y: r.y, w: f, h: r.h });
  }

  /** The camera: the whole yard, or close on the area whose drawer is open; eased from where it was. */
  private camera(view: Rect, now: number): Camera {
    const target = this.frame(view);
    const same = (a: Camera | null, b: Camera) => !!a && Math.abs(a.cx - b.cx) < .5 && Math.abs(a.cy - b.cy) < .5 && Math.abs(a.k - b.k) < .0005;
    if (!this.cam) { this.cam = this.camTo = target; this.camAt = 0; return target; }
    if (!same(this.camTo, target)) { this.camFrom = this.cam; this.camTo = target; this.camAt = now; }
    const t = ease((now - this.camAt) / CAMERA_MS), a = this.camFrom ?? target, b = this.camTo!;
    this.cam = t >= 1 ? b : { cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t, k: a.k + (b.k - a.k) * t };
    return this.cam;
  }
  private frame(view: Rect): Camera {
    const P = YARD_PICTURE, whole = Math.min(view.w / P.w, view.h / P.h);
    if (!this.item || this.item === 'wall') return { cx: P.w / 2, cy: P.h / 2, k: whole };
    const [x, y, w, ht] = itemBox(this.item, this.state.placed.wall ?? null), m = 40;
    const k = Math.min(whole * ZOOM, view.w / (w + m * 2), view.h / (ht + m * 2));
    // Centred on the area, held inside the picture where the picture is larger than the view.
    const hw = view.w / 2 / k, hh = view.h / 2 / k, clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
    return { cx: clamp(x + w / 2, hw, P.w - hw), cy: clamp(y + ht / 2, hh, P.h - hh), k };
  }
  private pad(r: Rect, min: number): Rect {
    const w = Math.max(min, r.w), ht = Math.max(min, r.h);
    return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - ht) / 2, w, h: ht };
  }

  /**
   * Back; 「我的小院」 between leaf tufts (the item's name while its drawer is open); under it the coins, then how many
   * are in, all on the page's middle line (owner 12-02: the coins move under the title, the count under the coins).
   */
  private drawHeader(h: YardHost, base: number) {
    const c = h.ctx, art = h.art;
    h.backButton();
    // The title on the back button's line (its middle is base + 30), so the coins and the count fit above the yard.
    const plate = { x: 91, y: base + 8, w: 208, h: 44 };
    art.fit(c, 'plaque_leaf_l', plate.x - 6, plate.y + plate.h / 2 + 2, 38, 40);
    art.fit(c, 'plaque_leaf_r', plate.x + plate.w + 6, plate.y + plate.h / 2 + 2, 38, 40);
    art.nine(c, 'chip', plate.x, plate.y, plate.w, plate.h);
    h.text(this.item ? tx(itemDef(this.item).name) : tx('我的小院'), 195, art.faceMiddle('chip', plate.y, plate.w, plate.h), 22, INK, 'center', 800, plate.w - 40);
    const coins = { x: 195 - 66, y: plate.y + plate.h + 6, w: 132, h: 40 };
    if (!art.nine(c, 'chip', coins.x, coins.y, coins.w, coins.h)) { c.fillStyle = '#fbe7d4'; c.fillRect(coins.x, coins.y, coins.w, coins.h); }
    h.row(195, art.faceMiddle('chip', coins.y, coins.w, coins.h), [{ icon: 'icon_coin', w: 28, h: 28 }, { lines: [{ text: String(this.coins), size: 20, color: INK }] }], coins.w - 24, 6);
    h.text(tx('已装修 {0}/{1}', placedCount(this.state), YARD_ITEMS.length), 195, coins.y + coins.h + 14, 16, INK, 'center', 800, 220);
  }

  /** The drawer: the item's style cards (art, then price, owned or in use), and buy (cream) or not enough coins. */
  private drawDrawer(h: YardHost, top: number) {
    const c = h.ctx, art = h.art, item = this.item!, styles = itemDef(item).styles;
    h.hit('yard:drawer', { x: 0, y: top, w: 390, h: h.height - top });
    if (!art.nine(c, 'yard_drawer', -8, top, 406, h.height - top + 40)) { c.fillStyle = '#b9d6b4'; c.fillRect(0, top, 390, h.height - top); }
    art.fit(c, 'plaque_leaf_l', 22, top - 2, 40, 30);
    art.fit(c, 'plaque_leaf_r', 368, top - 2, 40, 30);
    const used = this.state.placed[item];
    styles.forEach((style, i) => {
      const on = style === this.preview, owned = owns(this.state, item, style), cx = 195 + (i - (styles.length - 1) / 2) * 120;
      const r = on ? { x: cx - 60, y: top + 10, w: 120, h: 118 } : { x: cx - 58, y: top + 18, w: 116, h: 108 }, id = `yard:style:${style}`;
      h.hit(id, r);
      c.save(); h.press(id, r);
      art.nine(c, on ? 'yard_card_on' : 'yard_card', r.x, r.y, r.w, r.h);
      art.fit(c, pieceSprite(item, style) as PageSprite, r.x + r.w / 2, r.y + r.h * .4, r.w - 22, r.h * .6);
      const label = r.y + r.h * .84;
      if (owned) h.text(style === used ? tx('使用中') : tx('已拥有'), r.x + r.w / 2, label, 14, INK, 'center', 800, r.w - 24);
      else h.row(r.x + r.w / 2, label, [{ icon: 'icon_coin', w: 18, h: 18 }, { lines: [{ text: String(priceOf(this.state, item, style)), size: 15, color: INK }] }], r.w - 24, 4);
      if (owned) art.fit(c, 'yard_badge_owned', r.x + r.w - 14, r.y + 14, 26, 26);
      c.restore();
    });
    const y = top + 134, style = this.preview;
    if (style && !owns(this.state, item, style)) {
      const price = priceOf(this.state, item, style);
      if (this.coins >= price) {
        const r = { x: 74, y, w: 242, h: 44 };
        h.hit('yard:buy', r);
        c.save(); h.press('yard:buy', r);
        h.button(null, 'btn_cream', r, '');
        h.row(195, art.faceMiddle('btn_cream', r.y, r.w, r.h), [{ lines: [{ text: tx('购买'), size: 19, color: INK }] }, { icon: 'icon_coin', w: 26, h: 26 }, { lines: [{ text: String(price), size: 19, color: INK }] }], r.w - 30, 6);
        c.restore();
      } else {
        h.button(null, 'btn_disabled', { x: 20, y, w: 200, h: 44 }, tx('金币不足'), 18);
        h.button('yard:shop', 'btn_mint', { x: 228, y, w: 142, h: 44 }, tx('前往'), 19);
      }
    } else h.button(null, 'btn_disabled', { x: 74, y, w: 242, h: 44 }, style ? tx('使用中') : tx('已拥有'), 18);
  }

  /** Every item in: the terracotta "done" ribbon pops, holds about 2 s and folds away (user 2026-12-01). */
  private drawDone(h: YardHost, view: Rect, now: number) {
    const t = now - this.done!;
    if (t < 0 || t >= DONE_MS) return;
    const c = h.ctx, art = h.art, pop = Math.min(1, t / 260), out = Math.max(0, (t - DONE_MS + 320) / 320);
    const scale = spring(pop) * (1 - out * .4), cy = view.y + view.h * .28;
    c.save(); c.globalAlpha = 1 - out; c.translate(195, cy); c.scale(scale, scale); c.translate(-195, -cy);
    const ribbon = art.fit(c, 'ribbon_win', 195, cy, 250, 72);
    h.text(tx('完工啦'), 195, art.faceMiddle('ribbon_win', cy - ribbon.h / 2, ribbon.w, ribbon.h, true), 26, CREAM, 'center', 800, ribbon.w * .6);
    c.restore();
  }
  /** What the purchase brought: a card with the rewards pops up over the yard for about 2 s. */
  private drawReward(h: YardHost, view: Rect, now: number) {
    const t = now - this.reward!.at;
    if (t < 0 || t >= REWARD_MS) return;
    const c = h.ctx, art = h.art, pop = Math.min(1, t / 260), out = Math.max(0, (t - REWARD_MS + 320) / 320);
    const entries = (Object.entries(this.reward!.reward) as [keyof Reward, number][]).filter(([, n]) => n > 0);
    // Away from what was just bought: below an area in the yard's upper half, above one in the lower half; under the
    // ribbon when the yard is done.
    const cam = this.cam ?? this.frame(view), [, by, , bh] = itemBox(this.reward!.item, this.state.placed.wall ?? null), itemY = view.y + view.h / 2 + (by + bh / 2 - cam.cy) * cam.k;
    const w = Math.min(340, 120 + entries.length * 74), y = this.done !== null ? view.y + view.h * .44 : itemY < view.y + view.h / 2 ? view.y + view.h - 112 : view.y + 16;
    const card = { x: 195 - w / 2, y, w, h: 96 };
    const s = spring(pop) * (1 - out * .3), cx = 195, cy = card.y + card.h / 2;
    c.save(); c.globalAlpha = 1 - out; c.translate(cx, cy); c.scale(s, s); c.translate(-cx, -cy);
    if (!art.nine(c, 'card_offer', card.x, card.y, card.w, card.h)) { c.fillStyle = '#fbe7d4'; c.fillRect(card.x, card.y, card.w, card.h); }
    h.text(tx('获得奖励'), 195, card.y + 26, 18, INK, 'center', 800, card.w - 30);
    const step = (card.w - 30) / entries.length;
    entries.forEach(([kind, n], i) => {
      h.row(card.x + 15 + step * (i + .5), card.y + 64, [{ icon: REWARD_ICON[kind as InventoryKind | 'stamina'], w: 32, h: 30 }, { lines: [{ text: `×${n}`, size: 18, color: INK }] }], step - 6, 3);
    });
    c.restore();
  }
}

/** Crumbs and sparkles thrown up and out from (x, y), across `w`. */
function burstBits(x: number, y: number, w: number): Bit[] {
  const bits: Bit[] = [];
  for (let i = 0; i < 18; i++) {
    const star = i % 3 === 0, a = Math.PI * (1.05 + Math.random() * .9), v = (star ? 70 : 110) + Math.random() * 90;
    bits.push({ x: x + (Math.random() - .5) * w * .6, y: y - 4, vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: star ? 5 + Math.random() * 3 : 2.5 + Math.random() * 2.5,
      color: star ? '#fff1b8' : CRUMBS[i % CRUMBS.length], star, spin: Math.random() * 6 });
  }
  return bits;
}
/** Confetti across the page from above. */
function confettiBits(): Bit[] {
  const bits: Bit[] = [];
  for (let i = 0; i < 46; i++) bits.push({ x: 20 + Math.random() * 350, y: 90 - Math.random() * 140, vx: (Math.random() - .5) * 60, vy: 60 + Math.random() * 120,
    size: 4 + Math.random() * 4, color: CONFETTI[i % CONFETTI.length], star: false, spin: Math.random() * 6 });
  return bits;
}
/** Bits `t` (0–1) into a flight of `ms`, falling with `gravity` px/s², fading out at the end; `paper` spins as confetti. */
function drawBits(c: CanvasRenderingContext2D, bits: Bit[], t: number, gravity: number, ms: number, paper = false) {
  if (t < 0 || t >= 1) return;
  const secs = t * ms / 1000;
  c.save(); c.globalAlpha = t < .7 ? 1 : (1 - t) / .3;
  for (const b of bits) {
    const x = b.x + b.vx * secs, y = b.y + b.vy * secs + gravity * secs * secs / 2;
    c.fillStyle = b.color;
    if (b.star) {
      const r = b.size * (1 - t * .4);
      c.beginPath();
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + b.spin, rr = k % 2 ? r * .38 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      c.closePath(); c.fill();
    } else if (paper) {
      c.save(); c.translate(x, y); c.rotate(b.spin + secs * 5); c.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2); c.restore();
    } else { c.beginPath(); c.arc(x, y, b.size, 0, Math.PI * 2); c.fill(); }
  }
  c.restore();
}
