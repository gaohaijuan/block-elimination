/**
 * Decorate-the-yard page (docs/YARD.md §4; approved mockups B_Y1–B_Y3): the whole yard seen from above, the gate at the
 * bottom, the inner areas under clay clouds until they open. Header: back, coins, the area's name and six progress
 * cells. Tapping a "+" (or a piece already standing) opens the drawer with the place's three styles: a card previews
 * its style in the yard, the cream button buys it, an owned style stands there at once. A filled area shows the
 * terracotta "done" ribbon and its reward card; taking the reward parts the next area's cloud.
 *
 * The yard and the coins are the player's (economy save): the game binds them (bind) and saves what a tap changed.
 */
import { YARD_AREAS, YARD_STYLES, YARD_ZOOM, areaDef, areaOf, pieceLayout, pieceSprite, placeLayout, placesOf, priceOf, type YardArea, type YardPlace, type YardStyle } from '../config/yard.ts';
import { YARD_CLOUDS, YARD_PICTURE, YARD_TAG_FACE } from '../config/yard-layout.ts';
import { t as tx } from '../i18n/index.ts';
import type { InventoryKind } from '../services/economy.ts';
import type { Reward } from '../services/meta.ts';
import { areaDone, buyPiece, claimArea, currentArea, openAreas, owns, placedCount, emptyYard, unclaimedArea, usePiece, type YardState } from '../services/yard.ts';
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

const INK = '#5a3322', CREAM = '#fff3e2';
const CLOUD_ART: Record<Exclude<YardArea, 'gate'>, string> = { garden: 'yard_cloud_area2', pond: 'yard_cloud_area3', pavilion: 'yard_cloud_area4' };
const REWARD_ICON: Record<InventoryKind | 'stamina', PageSprite> = { hint: 'icon_hint', rotate: 'icon_rotate', refresh: 'icon_refresh', bomb: 'icon_bomb', bulldozer: 'icon_bulldozer', stamina: 'icon_heart' };
const CAMERA_MS = 380, DROP_MS = 520, PART_MS = 900;
/** Landing (docs/YARD.md §4 落位仪式): clay crumbs and sparkles fly up where the piece lands; a filled area rains confetti. */
const BURST_MS = 700, CONFETTI_MS = 1800, LAND_AT = .55;
/** The "done" ribbon: pop 260 ms, hold, fold away in the last 320 ms; about 2 s on screen in all. */
const DONE_MS = 2300;
const CRUMBS = ['#d9a27e', '#c98a64', '#e8c19e', '#b97a56'], CONFETTI = ['#e8604c', '#f2b33d', '#6cc06c', '#4f8fe0', '#a46ad6', '#fff4df'];
type Bit = { x: number; y: number; vx: number; vy: number; size: number; color: string; star: boolean; spin: number };
/** The "+" plaque and the price tag under it (logical size on the page; the art is the delivery's). */
const PLUS = 40, TAG = { w: 56, h: 31 };
type Camera = { cx: number; cy: number; k: number };
const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

export class YardPage {
  state: YardState;
  coins: number;
  /** The area in view (the camera frames it), the place whose drawer is open and the style previewed there. */
  area: YardArea;
  place: YardPlace | null = null;
  preview: YardStyle | null = null;
  private drop: { place: YardPlace; at: number } | null = null;
  /** The crumbs of the last landing (logical page coordinates, set when it is first drawn) and the confetti of a filled area. */
  private burst: { at: number; bits: Bit[] } | null = null;
  private confetti: { at: number; bits: Bit[] } | null = null;
  /** The celebration's before / after switch (docs/YARD.md §4): true shows the filled area as it was, empty. */
  before = false;
  /** When the "done" ribbon of a filled area first showed: it pops, holds 2 s and folds away (user 2026-12-01). */
  private done: { area: YardArea; at: number } | null = null;
  private parting: { area: YardArea; at: number } | null = null;
  private cam: Camera | null = null;
  private camFrom: Camera | null = null;
  private camTo: Camera | null = null;
  private camAt = 0;

  constructor() {
    this.state = emptyYard(); this.coins = 0; this.area = currentArea(this.state);
  }
  /**
   * The player's yard and coins (the economy save, docs/YARD.md §5). The game binds them before the page opens and
   * before every tap, and saves what a tap changed; when that save fails it binds the old ones back.
   */
  bind(state: YardState, coins: number) { this.state = state; this.coins = coins; }

  /** Opened again: the drawer closed, the area in progress in view. */
  open() { this.before = false; this.place = null; this.preview = null; this.area = this.celebrating ?? currentArea(this.state); this.cam = null; }
  /**
   * Areas on show: open ones whose cloud has parted. A filled area opens the next, but its cloud stays until the
   * filled area's reward is taken (the celebration comes first).
   */
  private shown(): YardArea[] {
    return openAreas(this.state).filter((area, i, open) => i === 0 || this.state.claimed.includes(open[i - 1]));
  }

  /** True while something moves (the caller keeps drawing frames). */
  animating(now: number) {
    return now - this.camAt < CAMERA_MS || (!!this.drop && now - this.drop.at < DROP_MS + BURST_MS) || (!!this.parting && now - this.parting.at < PART_MS) || (!!this.confetti && now - this.confetti.at < CONFETTI_MS) || (!!this.celebrating && (!this.done || now - this.done.at < DONE_MS));
  }
  /** The celebration on screen: the filled area whose reward is still to be taken. */
  get celebrating() { return unclaimedArea(this.state); }

  /** Back: closes the drawer first; true when the page itself should close. */
  back() {
    if (this.place) { this.closeDrawer(); return false; }
    return true;
  }

  /**
   * A tap (ids without the `yard:` prefix). Returns what the page cannot do itself: 'shop' (go buy coins) or a note to
   * show, else null.
   */
  action(id: string, now = Date.now()): { kind: 'shop' } | { kind: 'note'; text: string } | { kind: 'sound'; sound: 'place' | 'button' | 'win' } | { kind: 'reward'; area: YardArea; reward: Reward } | null {
    if (id === 'dismiss') { this.closeDrawer(); return null; }
    if (id === 'locked') return { kind: 'note', text: tx('摆满上一区就能解锁') };
    if (id === 'prev' || id === 'next') {
      const open = this.shown(), i = open.indexOf(this.area) + (id === 'next' ? 1 : -1);
      if (i >= 0 && i < open.length) { this.area = open[i]; this.closeDrawer(); }
      return { kind: 'sound', sound: 'button' };
    }
    if (id.startsWith('place:')) {
      const place = id.slice(6) as YardPlace;
      if (!placesOf(areaOf(place)).includes(place) || !this.shown().includes(areaOf(place))) return null;
      this.place = place; this.preview = this.state.placed[place] ?? null;
      return { kind: 'sound', sound: 'button' };
    }
    if (id.startsWith('style:') && this.place) {
      const style = Number(id.slice(6)) as YardStyle;
      if (!YARD_STYLES.includes(style)) return null;
      // An owned style stands there at once (free); another one is previewed until bought.
      const used = usePiece(this.state, this.place, style);
      if (used && used !== this.state) { this.state = used; this.drop = { place: this.place, at: now }; this.preview = style; return { kind: 'sound', sound: 'place' }; }
      this.preview = style;
      return { kind: 'sound', sound: 'button' };
    }
    if (id === 'buy' && this.place && this.preview) {
      const place = this.place, result = buyPiece(this.state, this.coins, place, this.preview);
      if (!result.ok) return result.reason === 'coins' ? { kind: 'note', text: tx('金币不足') } : null;
      this.state = result.state; this.coins = result.coins; this.drop = { place, at: now };
      // The last place of an area: the drawer gives way to the celebration.
      if (areaDone(this.state, areaOf(place))) { this.place = null; this.preview = null; this.confetti = { at: now + DROP_MS * LAND_AT, bits: confettiBits() }; return { kind: 'sound', sound: 'win' }; }
      return { kind: 'sound', sound: 'place' };
    }
    if (id === 'shop') return { kind: 'shop' };
    if (id === 'compare' && this.celebrating) { this.before = !this.before; return { kind: 'sound', sound: 'button' }; }
    if (id === 'claim') {
      const area = this.celebrating, claimed = area && claimArea(this.state, area);
      if (!claimed) return null;
      this.state = claimed.state; this.before = false;
      // The next area's cloud parts and the camera goes there.
      const next = YARD_AREAS[YARD_AREAS.findIndex(a => a.id === area) + 1]?.id;
      if (next) { this.parting = { area: next, at: now }; this.area = next; }
      return { kind: 'reward', area, reward: claimed.reward };
    }
    return null;
  }

  private closeDrawer() { this.place = null; this.preview = null; }

  /**
   * The home page's yard (docs/YARD.md §4 主页小景): the whole yard as the player has it, fitted into `r`, locked areas
   * under their clouds. No camera, drawer or preview.
   */
  drawMini(c: CanvasRenderingContext2D, art: PageArt, r: Rect) {
    const k = Math.min(r.w / YARD_PICTURE.w, r.h / YARD_PICTURE.h), ox = r.x + (r.w - YARD_PICTURE.w * k) / 2, oy = r.y + (r.h - YARD_PICTURE.h * k) / 2;
    art.draw(c, 'yard_base', ox, oy, YARD_PICTURE.w * k, YARD_PICTURE.h * k);
    const areas = this.shown(), shown: { place: YardPlace; style: YardStyle; z: number }[] = [];
    for (const def of YARD_AREAS) if (areas.includes(def.id)) for (const place of placesOf(def.id)) {
      const style = this.state.placed[place];
      if (style) shown.push({ place, style, z: placeLayout(place).z });
    }
    shown.sort((a, b) => a.z - b.z);
    for (const { place, style } of shown) {
      const p = placeLayout(place), piece = pieceLayout(place, style), w = piece.w * k, ph = piece.h * k;
      art.draw(c, pieceSprite(place, style) as PageSprite, ox + p.anchor[0] * k - piece.u * w, oy + p.anchor[1] * k - piece.v * ph, w, ph);
    }
    for (const [area, sprite] of Object.entries(CLOUD_ART) as [Exclude<YardArea, 'gate'>, string][]) {
      if (areas.includes(area)) continue;
      const q = YARD_CLOUDS[area].rect;
      art.draw(c, sprite as PageSprite, ox + q[0] * k, oy + q[1] * k, q[2] * k, q[3] * k);
    }
  }
  /** Something to do in the yard: a reward to take, or an empty place on show whose basic style the coins can buy. */
  hasNews(): boolean {
    if (this.celebrating) return true;
    return this.shown().some(area => placesOf(area).some(place => !this.state.placed[place] && priceOf(place, 1) <= this.coins));
  }

  draw(h: YardHost, now = Date.now()) {
    const c = h.ctx, art = h.art;
    // The delivery's pink wash fills the page; the house background stands in until it loads.
    c.fillStyle = '#ebc5af'; c.fillRect(h.left, 0, h.width, h.height);
    const bg = art.size('yard_bg'), kb = Math.max(h.width / bg.w, h.height / bg.h);
    art.draw(c, 'yard_bg', h.left + (h.width - bg.w * kb) / 2, (h.height - bg.h * kb) / 2, bg.w * kb, bg.h * kb);

    // Mockup page coordinates start 12 px above the safe top (the back button's top edge sits 8.7 px down).
    const base = h.top - 12, celebrate = this.celebrating;
    const drawerTop = h.bottom - 178, cardTop = h.bottom - 116;
    const view: Rect = { x: 0, y: base + 142, w: 390, h: (this.place ? drawerTop + 8 : celebrate ? cardTop + 4 : h.bottom) - (base + 142) };
    const cam = this.camera(view, now);
    const sx = (x: number) => view.x + view.w / 2 + (x - cam.cx) * cam.k, sy = (y: number) => view.y + view.h / 2 + (y - cam.cy) * cam.k;

    // Tapping the yard outside the places closes the drawer.
    if (this.place) h.hit('yard:dismiss', { x: 0, y: view.y, w: 390, h: view.h });
    // The yard stays below the header: nothing of a neighbouring area reaches the title or the arrows (大总管 11-30).
    c.save(); c.beginPath(); c.rect(h.left, view.y, h.width, view.h); c.clip();
    art.draw(c, 'yard_base', sx(0), sy(0), YARD_PICTURE.w * cam.k, YARD_PICTURE.h * cam.k);
    // Close up on an inner area, the rest of the yard steps back (about 40% darker and greyer) so the area being
    // decorated stands out (大总管 11-30): a soft shade around the area here, the other areas' pieces greyed below.
    const focus = this.area !== 'gate' && cam.k > 1.2 ? YARD_CLOUDS[this.area as Exclude<YardArea, 'gate'>].rect : null;
    if (focus) {
      const fx = sx(focus[0] + focus[2] / 2), fy = sy(focus[1] + focus[3] / 2), rx = focus[2] / 2 * cam.k, ry = focus[3] / 2 * cam.k;
      // Only over the yard itself: the pink beyond its edge stays as it is.
      c.save(); c.beginPath(); c.rect(sx(0), sy(0), YARD_PICTURE.w * cam.k, YARD_PICTURE.h * cam.k); c.clip();
      c.translate(fx, fy); c.scale(1, ry / rx);
      const g = c.createRadialGradient(0, 0, rx * .82, 0, 0, rx * 1.18);
      g.addColorStop(0, 'rgba(84,52,40,0)'); g.addColorStop(1, 'rgba(84,52,40,.46)');
      c.fillStyle = g; c.fillRect(-4000, -4000, 8000, 8000); c.restore();
    }

    // Pieces in drawing order; a locked area's pieces stay hidden under its cloud.
    type Shown = { place: YardPlace; style: YardStyle; z: number };
    const shown: Shown[] = [], areas = this.shown();
    for (const def of YARD_AREAS) {
      if (!areas.includes(def.id)) continue;
      for (const place of placesOf(def.id)) {
        const style = place === this.place && this.preview ? this.preview : this.state.placed[place];
        if (this.before && def.id === celebrate) continue;
        if (style) shown.push({ place, style, z: placeLayout(place).z });
      }
    }
    shown.sort((a, b) => a.z - b.z);
    for (const { place, style } of shown) {
      const p = placeLayout(place), piece = pieceLayout(place, style), w = piece.w * cam.k, ph = piece.h * cam.k;
      const x = sx(p.anchor[0]), y = sy(p.anchor[1]);
      if (place === this.place) {
        const gw = Math.max(36, piece.w * 1.25 * cam.k);
        art.draw(c, 'yard_slot_glow', x - gw / 2, y - gw * .18, gw, gw * .36);
      }
      // Just bought or switched: it drops in and settles with a small bounce.
      let lift = 0, squash = 1;
      if (this.drop?.place === place && now - this.drop.at < DROP_MS) {
        const t = (now - this.drop.at) / DROP_MS;
        lift = t < .55 ? -((1 - t / .55) ** 2) * 46 : -Math.sin((t - .55) / .45 * Math.PI) * 7 * (1 - t);
        squash = t > .5 && t < .7 ? 1 - Math.sin((t - .5) / .2 * Math.PI) * .08 : 1;
      }
      // The moment it lands: crumbs and sparkles from its foot (made once, then they fly on their own).
      if (this.drop?.place === place && now - this.drop.at >= DROP_MS * LAND_AT && this.burst?.at !== this.drop.at) this.burst = { at: this.drop.at, bits: burstBits(x, y, w) };
      c.save();
      if (this.place && place !== this.place && areaOf(place) === areaOf(this.place)) c.globalAlpha = .9;
      if (focus && areaOf(place) !== this.area) c.filter = 'saturate(40%) brightness(66%)';
      art.draw(c, pieceSprite(place, style) as PageSprite, x - piece.u * w * (2 - squash), y - piece.v * ph * squash + lift, w * (2 - squash), ph * squash);
      c.restore();
      // A standing piece in the area in view is tapped to change its style.
      if (areaOf(place) === this.area && !celebrate) h.hit(`yard:place:${place}`, this.pad({ x: x - piece.u * w, y: y - piece.v * ph, w, h: ph }, 40));
    }

    // Clouds over the locked areas; the area just opened parts its cloud.
    for (const [area, sprite] of Object.entries(CLOUD_ART) as [Exclude<YardArea, 'gate'>, string][]) {
      const cloud = YARD_CLOUDS[area], box = (r: readonly number[]): Rect => ({ x: sx(r[0]), y: sy(r[1]), w: r[2] * cam.k, h: r[3] * cam.k });
      if (!areas.includes(area)) {
        const r = box(cloud.rect);
        art.draw(c, sprite as PageSprite, r.x, r.y, r.w, r.h);
        if (!this.place && !celebrate) h.hit('yard:locked', r);
      } else if (this.parting?.area === area && now - this.parting.at < PART_MS) {
        const t = ease((now - this.parting.at) / PART_MS), l = box(cloud.l), r = box(cloud.r);
        c.save(); c.globalAlpha = 1 - t;
        art.draw(c, `${sprite}_l` as PageSprite, l.x - t * 70 * cam.k, l.y - t * 10 * cam.k, l.w, l.h);
        art.draw(c, `${sprite}_r` as PageSprite, r.x + t * 70 * cam.k, r.y - t * 10 * cam.k, r.w, r.h);
        c.restore();
      }
    }

    // "+" plaques with their price tags on the empty places of the area in view.
    if (!celebrate && areas.includes(this.area)) {
      const empty = placesOf(this.area).filter(place => !this.state.placed[place] && place !== this.place);
      for (const { place, x, y } of this.markers(empty, sx, sy, view)) {
        const r = { x: x - PLUS / 2, y: y - PLUS / 2, w: PLUS, h: PLUS + TAG.h - 6 }, id = `yard:place:${place}`;
        h.hit(id, this.pad(r, 44));
        c.save(); h.press(id, r);
        art.draw(c, 'yard_slot_plus', x - PLUS / 2, y - PLUS / 2, PLUS, PLUS);
        const tag = { x: x - TAG.w / 2, y: y + PLUS / 2 - 8, w: TAG.w, h: TAG.h };
        art.draw(c, 'yard_slot_tag', tag.x, tag.y, tag.w, tag.h);
        const [fx, fy, fw, fh] = YARD_TAG_FACE;
        h.text(String(priceOf(place, 1)), tag.x + (fx + fw / 2) * tag.w, tag.y + (fy + fh / 2) * tag.h, 11, INK, 'center', 800, fw * tag.w + 4);
        c.restore();
      }
    }

    if (this.burst) drawBits(c, this.burst.bits, (now - this.burst.at - DROP_MS * LAND_AT) / BURST_MS, 380, BURST_MS);
    c.restore();
    if (this.confetti && now >= this.confetti.at) drawBits(c, this.confetti.bits, (now - this.confetti.at) / CONFETTI_MS, 260, CONFETTI_MS, true);
    this.drawHeader(h, base);
    if (this.place) this.drawDrawer(h, drawerTop);
    else if (celebrate) this.drawCelebration(h, celebrate, view, cardTop, now);
  }

  /** The camera for the area in view, eased from where it was. */
  private camera(view: Rect, now: number): Camera {
    const target = this.frame(view);
    const same = (a: Camera | null, b: Camera) => !!a && Math.abs(a.cx - b.cx) < .5 && Math.abs(a.cy - b.cy) < .5 && Math.abs(a.k - b.k) < .005;
    if (!this.cam) { this.cam = this.camTo = target; this.camAt = 0; return target; }
    if (!same(this.camTo, target)) { this.camFrom = this.cam; this.camTo = target; this.camAt = now; }
    const t = ease((now - this.camAt) / CAMERA_MS), a = this.camFrom ?? target, b = this.camTo!;
    this.cam = t >= 1 ? b : { cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t, k: a.k + (b.k - a.k) * t };
    return this.cam;
  }
  /** What the camera frames: the whole yard for the gate, else the area's pieces (every style), as close as allowed. */
  private frame(view: Rect): Camera {
    const P = YARD_PICTURE;
    // The whole yard in the middle of what the header and the drawer leave (no empty band below, 大总管 11-30).
    if (this.area === 'gate') { const k = Math.min(view.w / P.w, view.h / P.h); return { cx: P.w / 2, cy: P.h / 2, k }; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const place of placesOf(this.area)) for (const style of YARD_STYLES) {
      const p = placeLayout(place), piece = pieceLayout(place, style);
      const left = p.anchor[0] - piece.u * piece.w, top = p.anchor[1] - piece.v * piece.h;
      x0 = Math.min(x0, left); y0 = Math.min(y0, top); x1 = Math.max(x1, left + piece.w); y1 = Math.max(y1, top + piece.h);
    }
    const m = 16, w = x1 - x0 + m * 2, ht = y1 - y0 + m * 2 + 24;
    const k = Math.min(YARD_ZOOM[this.area], view.w / w, view.h / ht);
    // Centred on the area, held inside the picture where the picture is larger than the view; at the top edge the
    // picture may come part way down, so the pavilion (at the very top) is not left over half a page of empty floor.
    const hw = view.w / 2 / k, hh = view.h / 2 / k, clamp = (v: number, lo: number, hi: number) => lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));
    return { cx: clamp((x0 + x1) / 2, hw, P.w - hw), cy: clamp((y0 + y1) / 2 + 8, hh * .8, P.h - hh), k };
  }
  /** Each empty place's "+" at its basic piece's middle, pushed apart until none overlaps another or leaves the view. */
  private markers(places: YardPlace[], sx: (x: number) => number, sy: (y: number) => number, view: Rect) {
    const unit = { w: PLUS + 6, h: PLUS + TAG.h - 2 };
    const spots = places.map(place => {
      const p = placeLayout(place), piece = pieceLayout(place, 1);
      return { place, x: sx(p.anchor[0] + (.5 - piece.u) * piece.w), y: sy(p.anchor[1] + (.5 - piece.v) * piece.h) - TAG.h / 2 };
    });
    for (let round = 0; round < 40; round++) {
      let moved = false;
      for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
        const a = spots[i], b = spots[j], dx = b.x - a.x, dy = b.y - a.y, ox = unit.w - Math.abs(dx), oy = unit.h - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox < oy) { const s = (dx >= 0 ? 1 : -1) * ox / 2; a.x -= s; b.x += s; } else { const s = (dy >= 0 ? 1 : -1) * oy / 2; a.y -= s; b.y += s; }
      }
      for (const s of spots) {
        s.x = Math.min(view.x + view.w - unit.w / 2 - 4, Math.max(view.x + unit.w / 2 + 4, s.x));
        s.y = Math.min(view.y + view.h - unit.h + PLUS / 2 - 2, Math.max(view.y + PLUS / 2 + 2, s.y));
      }
      if (!moved) break;
    }
    return spots;
  }
  private pad(r: Rect, min: number): Rect {
    const w = Math.max(min, r.w), ht = Math.max(min, r.h);
    return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - ht) / 2, w, h: ht };
  }

  /** Back, coins, the area's name between leaf tufts (arrows to the other open areas) and the six progress cells. */
  private drawHeader(h: YardHost, base: number) {
    const c = h.ctx, art = h.art;
    h.backButton();
    // Coins (pretend coins in the shell).
    const coins = { x: 262, y: base + 9, w: 116, h: 40 };
    if (!art.nine(c, 'chip', coins.x, coins.y, coins.w, coins.h)) { c.fillStyle = '#fbe7d4'; c.fillRect(coins.x, coins.y, coins.w, coins.h); }
    h.row(coins.x + coins.w / 2, art.faceMiddle('chip', coins.y, coins.w, coins.h), [{ icon: 'icon_coin', w: 30, h: 30 }, { lines: [{ text: String(this.coins), size: 20, color: INK }] }], coins.w - 14, 6);
    // The area's name on a cream plate between leaf tufts.
    const plate = { x: 81, y: base + 46, w: 228, h: 44 };
    art.fit(c, 'plaque_leaf_l', plate.x - 6, plate.y + plate.h / 2 + 2, 38, 40);
    art.fit(c, 'plaque_leaf_r', plate.x + plate.w + 6, plate.y + plate.h / 2 + 2, 38, 40);
    art.nine(c, 'chip', plate.x, plate.y, plate.w, plate.h);
    h.text(tx(areaDef(this.area).name), 195, art.faceMiddle('chip', plate.y, plate.w, plate.h), 22, INK, 'center', 800, plate.w - 40);
    // Arrows either side of the progress cells to the other areas on show.
    const open = this.shown(), i = open.indexOf(this.area), frame = { x: 66, y: base + 97, w: 258, h: 41 };
    const arrow = (id: string, cx: number, on: boolean, flip: boolean) => {
      if (!on) return;
      const r = { x: cx - 19, y: frame.y + frame.h / 2 - 19, w: 38, h: 38 };
      h.hit(id, this.pad(r, 44));
      c.save(); h.press(id, r);
      art.fit(c, 'disc_cream', cx, r.y + 19, 38, 38);
      c.translate(cx, r.y + 19); if (flip) c.scale(-1, 1);
      art.fit(c, 'arrow_left', 0, 0, 20, 20);
      c.restore();
    };
    arrow('yard:prev', 30, i > 0, false);
    arrow('yard:next', 360, i < open.length - 1, true);
    // Six cells: filled (mint) for each place with a piece.
    const filled = placedCount(this.state, this.area);
    art.draw(c, 'yard_progress_frame', frame.x, frame.y, frame.w, frame.h);
    for (let n = 0; n < 6; n++) {
      const cell = { x: frame.x + frame.w * (.053 + n * .1539), y: frame.y + frame.h * .235, w: frame.w * .1312, h: frame.h * .539 };
      art.draw(c, n < filled ? 'yard_progress_on' : 'yard_progress_off', cell.x - cell.w * .035, cell.y - cell.h * .05, cell.w * 1.07, cell.h * 1.1);
    }
  }

  /** The drawer: three style cards (art, then price, owned or in use), and buy (cream) or not enough coins. */
  private drawDrawer(h: YardHost, top: number) {
    const c = h.ctx, art = h.art, place = this.place!;
    // The whole drawer takes taps, so the yard behind it does not.
    h.hit('yard:drawer', { x: 0, y: top, w: 390, h: h.height - top });
    if (!art.nine(c, 'yard_drawer', -8, top, 406, h.height - top + 40)) { c.fillStyle = '#b9d6b4'; c.fillRect(0, top, 390, h.height - top); }
    art.fit(c, 'plaque_leaf_l', 22, top - 2, 40, 30);
    art.fit(c, 'plaque_leaf_r', 368, top - 2, 40, 30);
    const used = this.state.placed[place];
    YARD_STYLES.forEach((style, i) => {
      const on = style === this.preview, owned = owns(this.state, place, style);
      const r = on ? { x: 135 + (i - 1) * 120 - 2, y: top + 10, w: 120, h: 118 } : { x: 137 + (i - 1) * 120, y: top + 18, w: 116, h: 108 }, id = `yard:style:${style}`;
      h.hit(id, r);
      c.save(); h.press(id, r);
      art.nine(c, on ? 'yard_card_on' : 'yard_card', r.x, r.y, r.w, r.h);
      art.fit(c, pieceSprite(place, style) as PageSprite, r.x + r.w / 2, r.y + r.h * .4, r.w - 30, r.h * .56);
      const label = r.y + r.h * .83;
      if (owned) h.text(style === used ? tx('使用中') : tx('已拥有'), r.x + r.w / 2, label, 14, INK, 'center', 800, r.w - 24);
      else h.row(r.x + r.w / 2, label, [{ icon: 'icon_coin', w: 18, h: 18 }, { lines: [{ text: String(priceOf(place, style)), size: 15, color: INK }] }], r.w - 24, 4);
      if (owned) art.fit(c, 'yard_badge_owned', r.x + r.w - 14, r.y + 14, 26, 26);
      c.restore();
    });
    const y = top + 134, style = this.preview;
    if (style && !owns(this.state, place, style)) {
      const price = priceOf(place, style);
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

  /** A filled area: the terracotta "done" ribbon over the yard and the reward card with its take button. */
  private drawCelebration(h: YardHost, area: YardArea, view: Rect, top: number, now: number) {
    const c = h.ctx, art = h.art;
    h.hit('yard:celebrate', { x: 0, y: view.y, w: 390, h: h.height - view.y });
    // The "done" ribbon is a moment, not a fixture over the yard: it pops in with a spring, holds about 2 s, then folds
    // away and leaves the finished area in view (user 2026-12-01).
    if (this.done?.area !== area) this.done = { area, at: now };
    const t = now - this.done.at;
    if (t < DONE_MS) {
      const pop = Math.min(1, t / 260), out = Math.max(0, (t - DONE_MS + 320) / 320);
      const scale = (pop < 1 ? 1 - Math.pow(1 - pop, 3) * Math.cos(pop * Math.PI * 1.5) : 1) * (1 - out * .4);
      const cy = view.y + view.h * .3;
      c.save(); c.globalAlpha = 1 - out; c.translate(195, cy); c.scale(scale, scale); c.translate(-195, -cy);
      const ribbon = art.fit(c, 'ribbon_win', 195, cy, 250, 72);
      h.text(tx('完工啦'), 195, art.faceMiddle('ribbon_win', cy - ribbon.h / 2, ribbon.w, ribbon.h, true), 26, CREAM, 'center', 800, ribbon.w * .6);
      c.restore();
    }
    const card = { x: 16, y: top, w: 358, h: h.bottom - top - 4 };
    if (!art.nine(c, 'card_offer', card.x, card.y, card.w, card.h)) { c.fillStyle = '#fbe7d4'; c.fillRect(card.x, card.y, card.w, card.h); }
    const reward = areaDef(area).reward, entries = (Object.entries(reward) as [keyof Reward, number][]).filter(([, n]) => n > 0);
    const step = (card.w - 40) / entries.length;
    entries.forEach(([kind, n], i) => {
      const cx = card.x + 20 + step * (i + .5);
      if (i) { c.fillStyle = '#d9b59b'; c.fillRect(card.x + 20 + step * i - 1, card.y + 14, 2, 36); }
      h.row(cx, card.y + 32, [{ icon: REWARD_ICON[kind as InventoryKind | 'stamina'], w: 36, h: 34 }, { lines: [{ text: `×${n}`, size: 19, color: INK }] }], step - 8, 4);
    });
    h.button('yard:claim', 'btn_terracotta', { x: 70, y: card.y + card.h - 52, w: 250, h: 44 }, tx('领取'), 20);
    // Before / after: the same spot, the pieces of this area away or back.
    h.button('yard:compare', 'btn_mint', { x: 250, y: top - 50, w: 124, h: 40 }, this.before ? tx('装修后') : tx('装修前'), 17);
  }
}

/** Crumbs and sparkles thrown up and out from a landing at (x, y), a piece `w` wide. */
function burstBits(x: number, y: number, w: number): Bit[] {
  const bits: Bit[] = [];
  for (let i = 0; i < 16; i++) {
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
