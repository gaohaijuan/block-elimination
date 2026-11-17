import { SIZE } from '../core/board.ts';
import {
  canPlacePiece, newGame, pieceFits, place, previewLines, revive, shapeOf, isGameState,
  type GameState, type MoveResult, type ClearedCell,
} from '../core/game.ts';
import type { Platform, Rect } from '../platform/types.ts';
import { computeLayout, type Layout } from './layout.ts';
import { BLOCK_COLORS, C, FONT, PRAISE, shade } from './theme.ts';
import { Skin, paintBoard, roundRect } from './skin.ts';
import { Sound } from './sound.ts';

declare const __APP_VERSION__: string;
export const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

const KEY_SAVE = 'blocks.v2.save';
const KEY_BEST = 'blocks.v2.best';
const KEY_SETTINGS = 'blocks.v2.settings';

/** Feel constants (docs/GAMEPLAY.md §6). Times in ms, distances in cells unless noted. */
export const FEEL = {
  liftMs: 110,
  touchLift: 1.25,
  mouseLift: 0.35,
  returnMs: 170,
  landMs: 150,
  clearStaggerMs: 22,
  clearFlashMs: 70,
  clearShrinkMs: 260,
  dealStaggerMs: 70,
  dealMs: 300,
  praiseMs: 1000,
  floatMs: 800,
  shakePx: 7,
  shakeMs: 260,
  overRevealMs: 900,
  snapReach: 0.6,
};

type Drag = {
  slot: number;
  touch: boolean;
  fx: number;
  fy: number;
  startedAt: number;
  from: { x: number; y: number; cell: number };
  snap: { x: number; y: number } | null;
  lines: { rows: number[]; cols: number[] };
};
type Returning = { slot: number; x: number; y: number; cell: number; at: number };
type ClearFx = ClearedCell & { at: number };
type Land = { x: number; y: number; at: number };
type Particle = { x: number; y: number; vx: number; vy: number; rot: number; vr: number; size: number; color: string; born: number; life: number };
type FloatText = { text: string; x: number; y: number; at: number; color: string; size: number; dur: number };
type LineFlash = { row?: number; col?: number; at: number; color: string };
type Button = { id: string; rect: Rect; label: string; tone: 'green' | 'gold' | 'wood' | 'plain' };
type Panel = 'none' | 'pause' | 'over';

const ease = {
  out: (t: number) => 1 - (1 - t) ** 3,
  back: (t: number) => { const c = 1.7; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; },
  inOut: (t: number) => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2,
};
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

export class App {
  state: GameState;
  layout!: Layout;
  best: number;
  private bestAtStart: number;
  private displayScore: number;
  private ctx: CanvasRenderingContext2D;
  private skin: Skin;
  private sound: Sound;
  private vibrate = true;
  private dpr = 1;
  private now = 0;
  private drag: Drag | null = null;
  private returning: Returning | null = null;
  private clears: ClearFx[] = [];
  private lands: Land[] = [];
  private particles: Particle[] = [];
  private floats: FloatText[] = [];
  private flashes: LineFlash[] = [];
  private dealAt = [0, 0, 0];
  private shakeAt = -1e9;
  private shakePower = 0;
  private overAt = -1;
  private panel: Panel = 'none';
  private panelAt = 0;
  private buttons: Button[] = [];
  private pressed: string | null = null;
  private newBestShown = false;
  private wiggle: { slot: number; at: number } | null = null;

  constructor(private platform: Platform) {
    this.ctx = platform.canvas.getContext('2d');
    this.skin = new Skin((w, h) => platform.createCanvas(w, h), () => this.dpr);
    this.sound = new Sound(() => platform.audioContext());
    const settings = platform.storageGet(KEY_SETTINGS) as { sound?: boolean; vibrate?: boolean } | null;
    if (settings && typeof settings === 'object') {
      this.sound.enabled = settings.sound !== false;
      this.vibrate = settings.vibrate !== false;
    }
    const best = Number(platform.storageGet(KEY_BEST));
    this.best = Number.isSafeInteger(best) && best > 0 ? best : 0;
    const saved = platform.storageGet(KEY_SAVE);
    this.state = isGameState(saved) && !(saved.over && saved.revived) ? saved : newGame(randomSeed());
    this.bestAtStart = this.best;
    this.displayScore = this.state.score;
    this.resize();
    if (this.state.over) { this.overAt = -1e9; this.openPanel('over'); }
    else this.dealIn(0);
    const loop = (t: number) => { this.frame(t); platform.raf(loop); };
    platform.raf(loop);
  }

  // ---------- lifecycle ----------
  resize() {
    const m = this.platform.metrics();
    this.dpr = m.dpr;
    this.platform.canvas.width = Math.round(m.width * m.dpr);
    this.platform.canvas.height = Math.round(m.height * m.dpr);
    this.layout = computeLayout(m);
    this.skin.setDpr();
  }
  hide() {
    this.cancelDrag();
    this.save();
    this.sound.suspend();
    if (this.panel === 'none' && !this.state.over) this.openPanel('pause');
  }
  show() { this.sound.resume(); }

  private save() {
    this.platform.storageSet(KEY_SAVE, this.state);
    if (this.state.score > this.best) { this.best = this.state.score; }
    this.platform.storageSet(KEY_BEST, this.best);
  }
  private saveSettings() {
    this.platform.storageSet(KEY_SETTINGS, { sound: this.sound.enabled, vibrate: this.vibrate });
  }
  private buzz(kind: 'light' | 'medium' | 'heavy') { if (this.vibrate) this.platform.vibrate(kind); }

  restart() {
    this.state = newGame(randomSeed());
    this.bestAtStart = this.best;
    this.displayScore = 0;
    this.newBestShown = false;
    this.clears = []; this.lands = []; this.particles = []; this.floats = []; this.flashes = [];
    this.overAt = -1;
    this.closePanel();
    this.dealIn(this.now);
    this.save();
  }

  // ---------- input ----------
  pointerDown(x: number, y: number, touch: boolean) {
    this.sound.unlock();
    if (this.panel !== 'none') { this.pressed = this.hitButton(x, y); return; }
    if (inside(this.layout.pause, x, y, 10)) { this.pressed = 'pause'; return; }
    if (this.state.over || this.overAt >= 0) return;
    const L = this.layout;
    if (y < L.tray.y - L.cell * 0.4 || y > L.tray.y + L.tray.h + 20) return;
    const slot = Math.max(0, Math.min(2, Math.floor((x - L.tray.x) / (L.tray.w / 3))));
    const piece = this.state.tray[slot];
    if (!piece || this.now < this.dealAt[slot]) return;
    if (!pieceFits(this.state, slot)) {
      this.wiggle = { slot, at: this.now };
      this.buzz('light');
      return;
    }
    const from = this.trayPiecePos(slot);
    this.drag = { slot, touch, fx: x, fy: y, startedAt: this.now, from, snap: null, lines: { rows: [], cols: [] } };
    this.returning = null;
    this.sound.pick();
    this.updateSnap();
  }
  pointerMove(x: number, y: number) {
    if (!this.drag) return;
    this.drag.fx = x;
    this.drag.fy = y;
    this.updateSnap();
  }
  pointerUp(x: number, y: number) {
    if (this.pressed) {
      const id = this.pressed;
      this.pressed = null;
      if (id === 'pause' ? inside(this.layout.pause, x, y, 10) : this.hitButton(x, y) === id) this.onButton(id);
      return;
    }
    if (!this.drag) return;
    this.pointerMove(x, y);
    const d = this.drag;
    this.drag = null;
    if (d.snap) this.commit(d.slot, d.snap.x, d.snap.y);
    else this.sendBack(d);
  }
  pointerCancel() { this.pressed = null; this.cancelDrag(); }
  private cancelDrag() { if (this.drag) { const d = this.drag; this.drag = null; this.sendBack(d); } }

  private sendBack(d: Drag) {
    const p = this.dragPiecePos(d, 1);
    this.returning = { slot: d.slot, x: p.x, y: p.y, cell: this.layout.cell, at: this.now };
    this.sound.drop();
  }

  /** Top-left of the dragged piece at full size (target, without the lift animation). */
  private dragTarget(d: Drag) {
    const shape = shapeOf(this.state.tray[d.slot]!);
    const cell = this.layout.cell;
    const lift = (d.touch ? FEEL.touchLift : FEEL.mouseLift) * cell;
    return { x: d.fx - (shape.w * cell) / 2, y: d.fy - shape.h * cell - lift + (d.touch ? 0 : shape.h * cell / 2) };
  }
  private dragPiecePos(d: Drag, t: number) {
    const target = this.dragTarget(d);
    const k = ease.out(t);
    return {
      x: d.from.x + (target.x - d.from.x) * k,
      y: d.from.y + (target.y - d.from.y) * k,
      cell: d.from.cell + (this.layout.cell - d.from.cell) * k,
    };
  }
  private updateSnap() {
    const d = this.drag!;
    const L = this.layout;
    const t = this.dragTarget(d);
    const gx = (t.x - L.inner.x) / L.cell, gy = (t.y - L.inner.y) / L.cell;
    let best: { x: number; y: number } | null = null, bestDist = FEEL.snapReach ** 2 * 2;
    for (const x of [Math.floor(gx), Math.ceil(gx)]) for (const y of [Math.floor(gy), Math.ceil(gy)]) {
      const dist = (x - gx) ** 2 + (y - gy) ** 2;
      if (dist < bestDist && canPlacePiece(this.state, d.slot, x, y)) { best = { x, y }; bestDist = dist; }
    }
    const changed = best?.x !== d.snap?.x || best?.y !== d.snap?.y;
    d.snap = best;
    d.lines = best ? previewLines(this.state, d.slot, best.x, best.y) : { rows: [], cols: [] };
    if (changed && best && d.lines.rows.length + d.lines.cols.length) this.buzz('light');
  }

  private commit(slot: number, x: number, y: number) {
    const result = place(this.state, slot, x, y);
    if (!result) return;
    this.afterMove(result);
  }

  private afterMove(r: MoveResult) {
    const now = this.now, L = this.layout;
    for (const c of r.placed) this.lands.push({ x: c.x, y: c.y, at: now });
    const lines = r.fullRows.length + r.fullCols.length;
    this.sound.place(r.placed.length);
    if (lines) {
      const cx = r.placed.reduce((s, c) => s + c.x, 0) / r.placed.length;
      const cy = r.placed.reduce((s, c) => s + c.y, 0) / r.placed.length;
      for (const c of r.cleared) {
        const dist = Math.abs(c.x - cx) + Math.abs(c.y - cy);
        this.clears.push({ ...c, at: now + 40 + dist * FEEL.clearStaggerMs });
      }
      const color = BLOCK_COLORS[r.color];
      for (const row of r.fullRows) this.flashes.push({ row, at: now + 40, color });
      for (const col of r.fullCols) this.flashes.push({ col, at: now + 40, color });
      this.sound.clear(lines, r.combo);
      this.buzz(lines >= 3 ? 'heavy' : 'medium');
      if (lines >= 3 || r.perfect) { this.shakeAt = now; this.shakePower = Math.min(1.6, 0.6 + lines * 0.2); }
      const px = L.inner.x + (cx + 0.5) * L.cell, py = L.inner.y + (cy + 0.5) * L.cell;
      this.floats.push({ text: `+${r.clearPoints + r.placePoints}`, x: px, y: py - L.cell * 0.4, at: now + 120, color: C.cream, size: L.cell * 0.55, dur: FEEL.floatMs });
      const mid = L.inner.y + L.inner.h * 0.42;
      if (r.perfect) {
        this.floats.push({ text: '清屏!', x: L.W / 2, y: mid, at: now + 200, color: C.gold, size: L.cell * 1.1, dur: FEEL.praiseMs * 1.4 });
        this.sound.perfect();
      } else if (lines >= 2) {
        this.floats.push({ text: PRAISE[Math.min(5, lines)], x: L.W / 2, y: mid, at: now + 120, color: C.cream, size: L.cell * (0.8 + lines * 0.06), dur: FEEL.praiseMs });
      }
      if (r.combo >= 2) {
        this.floats.push({ text: `连击 ×${r.combo}`, x: L.W / 2, y: mid + L.cell * (lines >= 2 || r.perfect ? 0.95 : 0), at: now + 160, color: C.gold, size: L.cell * 0.62, dur: FEEL.praiseMs });
      }
    }
    if (!this.newBestShown && this.bestAtStart > 0 && this.state.score > this.bestAtStart) {
      this.newBestShown = true;
      this.floats.push({ text: '新纪录!', x: L.W / 2, y: L.score.y + L.score.size * 0.95, at: now + 300, color: '#D9482F', size: L.score.size * 0.42, dur: 1600 });
    }
    if (r.dealt) this.dealIn(now + (lines ? 220 : 90));
    if (r.over) {
      this.overAt = now + (lines ? 700 : 350);
    }
    this.save();
  }

  private dealIn(at: number) { this.dealAt = [0, 1, 2].map(i => at + i * FEEL.dealStaggerMs); }

  // ---------- panels ----------
  private openPanel(p: Panel) { this.panel = p; this.panelAt = this.now; this.cancelDrag(); }
  private closePanel() { this.panel = 'none'; this.buttons = []; }
  private hitButton(x: number, y: number) {
    return this.buttons.find(b => inside(b.rect, x, y, 4))?.id ?? null;
  }
  private onButton(id: string) {
    this.sound.button();
    switch (id) {
      case 'pause': this.openPanel('pause'); break;
      case 'resume': this.closePanel(); break;
      case 'restart': this.restart(); break;
      case 'sound': this.sound.enabled = !this.sound.enabled; this.saveSettings(); break;
      case 'vibrate': this.vibrate = !this.vibrate; this.saveSettings(); if (this.vibrate) this.buzz('medium'); break;
      case 'revive': void this.tryRevive(); break;
    }
  }
  private async tryRevive() {
    const ok = this.platform.testMode ? true : await this.platform.showRewarded('revive');
    if (!ok) return;
    const cleared = revive(this.state);
    if (!cleared) return;
    this.closePanel();
    this.overAt = -1;
    const now = this.now;
    for (const c of cleared) this.clears.push({ ...c, at: now + 60 + c.x * 30 });
    this.dealIn(now + 400);
    this.sound.clear(3, 1);
    this.buzz('heavy');
    this.save();
  }

  // ---------- frame ----------
  private frame(t: number) {
    const dt = this.now ? Math.min(50, t - this.now) : 16;
    this.now = t;
    if (this.overAt >= 0 && this.panel === 'none' && t >= this.overAt + FEEL.overRevealMs) {
      this.openPanel('over');
      this.sound.over();
    }
    if (this.overAt >= 0 && Math.abs(t - this.overAt) < dt) this.buzz('medium');
    this.displayScore += (this.state.score - this.displayScore) * Math.min(1, dt / 90);
    if (Math.abs(this.state.score - this.displayScore) < 0.5) this.displayScore = this.state.score;
    this.updateParticles(dt / 1000);
    this.draw();
  }

  private draw() {
    const { ctx, layout: L, now } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawBackground();
    let sx = 0, sy = 0;
    const sk = (now - this.shakeAt) / FEEL.shakeMs;
    if (sk >= 0 && sk < 1) {
      const a = FEEL.shakePx * this.shakePower * (1 - sk) ** 2;
      sx = Math.sin(now * 0.09) * a; sy = Math.cos(now * 0.11) * a * 0.6;
    }
    this.drawHud();
    ctx.save();
    ctx.translate(sx, sy);
    paintBoard(ctx, L.board.x, L.board.y, L.board.w, L.cell);
    this.drawCells();
    this.drawPreview();
    this.drawFlashes();
    this.drawClears();
    ctx.restore();
    this.drawTray();
    this.drawParticles();
    this.drawFloats();
    this.drawDragged();
    this.drawOverBanner();
    if (this.platform.drawsFakeCapsule && L.capsule) this.drawFakeCapsule(L.capsule);
    this.drawPanel();
  }

  private drawBackground() {
    const { ctx, layout: L } = this;
    const g = ctx.createLinearGradient(0, 0, 0, L.H);
    g.addColorStop(0, C.bgTop);
    g.addColorStop(1, C.bgBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, L.W, L.H);
    const v = ctx.createRadialGradient(L.W / 2, L.H * 0.45, L.W * 0.3, L.W / 2, L.H * 0.5, L.H * 0.75);
    v.addColorStop(0, 'rgba(255,255,255,0)');
    v.addColorStop(1, 'rgba(120,80,40,0.18)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, L.W, L.H);
  }

  private drawHud() {
    const { ctx, layout: L } = this;
    const p = L.pause;
    const pressed = this.pressed === 'pause';
    ctx.save();
    ctx.translate(p.x + p.w / 2, p.y + p.h / 2);
    if (pressed) ctx.scale(0.92, 0.92);
    ctx.beginPath(); ctx.arc(0, 2, p.w / 2, 0, Math.PI * 2); ctx.fillStyle = shade(C.frameDark, -0.1); ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
    ctx.fillStyle = C.cream; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = C.frameDark; ctx.stroke();
    ctx.fillStyle = C.ink;
    const bw = p.w * 0.11, bh = p.w * 0.36;
    roundRect(ctx, -bw * 1.8, -bh / 2, bw, bh, bw / 2); ctx.fill();
    roundRect(ctx, bw * 0.8, -bh / 2, bw, bh, bw / 2); ctx.fill();
    ctx.restore();
    // Best score: crown + number, left-aligned, never past hudRight.
    const bx = L.best.x, by = L.best.y, cs = 9;
    ctx.fillStyle = C.gold; ctx.strokeStyle = shade(C.gold, -0.45); ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx, by + cs * 0.7); ctx.lineTo(bx - 0.2, by - cs * 0.5); ctx.lineTo(bx + cs * 0.55, by + 0.1 * cs);
    ctx.lineTo(bx + cs, by - cs * 0.8); ctx.lineTo(bx + cs * 1.45, by + 0.1 * cs); ctx.lineTo(bx + cs * 2.2, by - cs * 0.5);
    ctx.lineTo(bx + cs * 2, by + cs * 0.7); ctx.closePath(); ctx.fill(); ctx.stroke();
    text(ctx, String(Math.max(this.best, this.state.score)), bx + cs * 2.2 + 6, by + 1, 17, C.ink, 'left', L.hudRight - bx - 30);
    // Score.
    const s = Math.round(this.displayScore);
    text(ctx, String(s), L.score.x, L.score.y + 2, L.score.size, 'rgba(90,55,30,0.25)', 'center');
    text(ctx, String(s), L.score.x, L.score.y, L.score.size, C.ink, 'center');
  }

  private drawCells() {
    const { ctx, layout: L, now } = this;
    const live = new Map<number, number>();
    for (const l of this.lands) {
      const k = (now - l.at) / FEEL.landMs;
      if (k < 1) live.set(l.y * SIZE + l.x, k);
    }
    this.lands = this.lands.filter(l => now - l.at < FEEL.landMs);
    const dimRows = this.overAt >= 0 ? Math.floor(clamp01((now - this.overAt) / 500) * SIZE + 0.001) : 0;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const c = this.state.colors[y * SIZE + x];
      if (!c) continue;
      const px = L.inner.x + x * L.cell, py = L.inner.y + y * L.cell;
      const k = live.get(y * SIZE + x);
      if (k !== undefined) {
        const s = 1 + 0.14 * Math.sin(k * Math.PI) ;
        const off = (L.cell * (s - 1)) / 2;
        this.skin.block(ctx, c - 1, px - off, py - off, L.cell * s);
      } else this.skin.block(ctx, c - 1, px, py, L.cell);
      if (y < dimRows) {
        ctx.fillStyle = 'rgba(60,45,35,0.5)';
        roundRect(ctx, px + 2, py + 2, L.cell - 4, L.cell - 4, L.cell * 0.15); ctx.fill();
      }
    }
  }

  private drawPreview() {
    const d = this.drag;
    if (!d || !d.snap) return;
    const { ctx, layout: L } = this;
    const piece = this.state.tray[d.slot]!;
    const shape = shapeOf(piece);
    const pulse = 0.5 + 0.5 * Math.sin(this.now / 120);
    // Cells in completed lines take the incoming piece's color, so the player sees the clear coming.
    const rows = d.lines.rows, cols = d.lines.cols;
    if (rows.length || cols.length) {
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        if (!rows.includes(y) && !cols.includes(x)) continue;
        const px = L.inner.x + x * L.cell, py = L.inner.y + y * L.cell;
        if (this.state.colors[y * SIZE + x]) this.skin.block(ctx, piece.color, px, py, L.cell);
      }
      ctx.save();
      ctx.globalAlpha = 0.08 + 0.1 * pulse;
      ctx.fillStyle = '#FFF3C4';
      for (const y of rows) ctx.fillRect(L.inner.x, L.inner.y + y * L.cell, L.inner.w, L.cell);
      for (const x of cols) ctx.fillRect(L.inner.x + x * L.cell, L.inner.y, L.cell, L.inner.h);
      ctx.restore();
    }
    ctx.save();
    ctx.globalAlpha = 0.45;
    for (const c of shape.cells) this.skin.block(ctx, piece.color, L.inner.x + (d.snap.x + c.x) * L.cell, L.inner.y + (d.snap.y + c.y) * L.cell, L.cell);
    ctx.restore();
  }

  private drawFlashes() {
    const { ctx, layout: L, now } = this;
    this.flashes = this.flashes.filter(f => now - f.at < 380);
    for (const f of this.flashes) {
      const k = (now - f.at) / 380;
      if (k < 0) continue;
      ctx.save();
      ctx.globalAlpha = 0.75 * (1 - k);
      ctx.fillStyle = '#FFF8DC';
      const grow = L.cell * 0.25 * ease.out(k);
      if (f.row !== undefined) roundRect(ctx, L.inner.x - grow, L.inner.y + f.row * L.cell - grow * 0.4, L.inner.w + grow * 2, L.cell + grow * 0.8, L.cell * 0.3);
      else roundRect(ctx, L.inner.x + f.col! * L.cell - grow * 0.4, L.inner.y - grow, L.cell + grow * 0.8, L.inner.h + grow * 2, L.cell * 0.3);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawClears() {
    const { ctx, layout: L, now } = this;
    const total = FEEL.clearFlashMs + FEEL.clearShrinkMs;
    const keep: ClearFx[] = [];
    for (const c of this.clears) {
      const t = now - c.at;
      const px = L.inner.x + c.x * L.cell, py = L.inner.y + c.y * L.cell;
      if (t < 0) { this.skin.block(ctx, c.color, px, py, L.cell); keep.push(c); continue; }
      if (t >= total) continue;
      keep.push(c);
      if (t < FEEL.clearFlashMs) {
        const k = t / FEEL.clearFlashMs;
        const s = 1 + 0.12 * k, off = (L.cell * (s - 1)) / 2;
        this.skin.block(ctx, c.color, px - off, py - off, L.cell * s);
        ctx.save(); ctx.globalAlpha = 0.65 * k; ctx.fillStyle = '#FFFFFF';
        roundRect(ctx, px - off + 2, py - off + 2, L.cell * s - 4, L.cell * s - 4, L.cell * 0.18); ctx.fill(); ctx.restore();
        continue;
      }
      const k = (t - FEEL.clearFlashMs) / FEEL.clearShrinkMs;
      if (!(c as ClearFx & { burst?: boolean }).burst) {
        (c as ClearFx & { burst?: boolean }).burst = true;
        this.burst(px + L.cell / 2, py + L.cell / 2, c.color);
      }
      const s = 1.12 * (1 - ease.inOut(k));
      ctx.save();
      ctx.globalAlpha = 1 - k * 0.6;
      ctx.translate(px + L.cell / 2, py + L.cell / 2);
      ctx.rotate(k * 0.6 * (c.x % 2 ? 1 : -1));
      this.skin.block(ctx, c.color, (-L.cell * s) / 2, (-L.cell * s) / 2, L.cell * s);
      ctx.restore();
    }
    this.clears = keep;
  }

  private burst(x: number, y: number, color: number) {
    if (this.particles.length > 220) return;
    const cell = this.layout.cell;
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2, v = cell * (2.5 + Math.random() * 4);
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - cell * 4, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
        size: cell * (0.12 + Math.random() * 0.14), color: i === 0 ? '#FFF6D8' : BLOCK_COLORS[color], born: this.now, life: 420 + Math.random() * 280,
      });
    }
  }
  private updateParticles(dt: number) {
    const g = this.layout.cell * 32;
    this.particles = this.particles.filter(p => this.now - p.born < p.life);
    for (const p of this.particles) { p.vy += g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; }
  }
  private drawParticles() {
    const { ctx, now } = this;
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = 1 - (now - p.born) / p.life;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
      ctx.restore();
    }
  }

  private drawFloats() {
    const { ctx, now } = this;
    this.floats = this.floats.filter(f => now - f.at < f.dur);
    for (const f of this.floats) {
      const t = (now - f.at) / f.dur;
      if (t < 0) continue;
      const pop = t < 0.18 ? ease.back(t / 0.18) : 1;
      const alpha = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(f.x, f.y - t * f.size * 0.9);
      ctx.scale(pop, pop);
      ctx.font = `900 ${f.size}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, f.size * 0.16);
      ctx.strokeStyle = C.ink;
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
  }

  /** Top-left and cell size of a piece resting in its tray slot. */
  private trayPiecePos(slot: number) {
    const L = this.layout;
    const shape = shapeOf(this.state.tray[slot]!);
    const r = L.slots[slot], c = L.trayCell;
    return { x: r.x + (r.w - shape.w * c) / 2, y: r.y + (r.h - shape.h * c) / 2, cell: c };
  }

  private drawTray() {
    const { ctx, now } = this;
    for (let slot = 0; slot < 3; slot++) {
      const piece = this.state.tray[slot];
      if (!piece || this.drag?.slot === slot) continue;
      let { x, y, cell } = this.trayPiecePos(slot);
      const shape = shapeOf(piece);
      let alpha = 1, scale = 1;
      const k = (now - this.dealAt[slot]) / FEEL.dealMs;
      if (k < 0) continue;
      if (k < 1) { x += (1 - ease.out(k)) * this.layout.W * 0.35; scale = 0.7 + 0.3 * ease.back(k); alpha = clamp01(k * 2.5); }
      const ret = this.returning;
      if (ret && ret.slot === slot) {
        const rk = (now - ret.at) / FEEL.returnMs;
        if (rk < 1) {
          const e = ease.out(rk);
          x = ret.x + (x - ret.x) * e; y = ret.y + (y - ret.y) * e; cell = ret.cell + (cell - ret.cell) * e;
        } else this.returning = null;
      }
      if (this.wiggle?.slot === slot) {
        const wk = (now - this.wiggle.at) / 300;
        if (wk < 1) x += Math.sin(wk * Math.PI * 6) * 5 * (1 - wk); else this.wiggle = null;
      }
      const usable = this.state.over || pieceFits(this.state, slot);
      ctx.save();
      ctx.globalAlpha = alpha * (usable ? 1 : 0.38);
      const cx = x + (shape.w * cell) / 2, cy = y + (shape.h * cell) / 2;
      ctx.translate(cx, cy); ctx.scale(scale, scale); ctx.translate(-cx, -cy);
      for (const c of shape.cells) this.skin.block(ctx, usable ? piece.color : 6, x + c.x * cell, y + c.y * cell, cell);
      ctx.restore();
    }
  }

  private drawDragged() {
    const d = this.drag;
    if (!d) return;
    const { ctx } = this;
    const piece = this.state.tray[d.slot]!;
    const shape = shapeOf(piece);
    const p = this.dragPiecePos(d, clamp01((this.now - d.startedAt) / FEEL.liftMs));
    ctx.save();
    ctx.shadowColor = 'rgba(60,35,15,0.35)';
    ctx.shadowBlur = p.cell * 0.4;
    ctx.shadowOffsetY = p.cell * 0.28;
    for (const c of shape.cells) this.skin.block(ctx, piece.color, p.x + c.x * p.cell, p.y + c.y * p.cell, p.cell);
    ctx.restore();
  }

  private drawOverBanner() {
    if (this.overAt < 0 || this.panel !== 'none') return;
    const { ctx, layout: L, now } = this;
    const k = clamp01((now - this.overAt) / 260);
    if (k <= 0) return;
    const y = L.inner.y + L.inner.h / 2, h = L.cell * 1.3;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.fillStyle = 'rgba(74,46,28,0.88)';
    ctx.fillRect(0, y - h / 2, L.W, h);
    ctx.restore();
    text(ctx, '没有空位了', L.W / 2 + (1 - ease.out(k)) * 60, y, L.cell * 0.62, C.cream, 'center');
  }

  private drawFakeCapsule(r: Rect) {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = 0.9;
    roundRect(ctx, r.x, r.y, r.w, r.h, r.h / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r.x + r.w / 2, r.y + 7); ctx.lineTo(r.x + r.w / 2, r.y + r.h - 7); ctx.stroke();
    ctx.fillStyle = '#222';
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(r.x + r.w / 4 + i * 7, r.y + r.h / 2, i ? 2.2 : 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.beginPath(); ctx.arc(r.x + r.w * 0.75, r.y + r.h / 2, 7, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = '#222'; ctx.stroke();
    ctx.beginPath(); ctx.arc(r.x + r.w * 0.75, r.y + r.h / 2, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  private drawPanel() {
    if (this.panel === 'none') return;
    const { ctx, layout: L, now } = this;
    const k = ease.out(clamp01((now - this.panelAt) / 220));
    ctx.save();
    ctx.globalAlpha = k;
    ctx.fillStyle = C.dim;
    ctx.fillRect(0, 0, L.W, L.H);
    ctx.restore();
    const w = Math.min(L.W - 48, 340);
    const over = this.panel === 'over';
    const canRevive = over && !this.state.revived;
    const rows = over ? (canRevive ? 2 : 1) : 4;
    const h = (over ? 200 : 124) + rows * 62;
    const x = (L.W - w) / 2, y = (L.H - h) / 2 - 10 + (1 - k) * 40;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.shadowColor = 'rgba(40,20,5,0.45)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 10;
    roundRect(ctx, x, y, w, h, 24); ctx.fillStyle = C.frameDark; ctx.fill();
    ctx.shadowColor = 'transparent';
    roundRect(ctx, x + 6, y + 6, w - 12, h - 12, 19); ctx.fillStyle = C.cream; ctx.fill();
    const cx = L.W / 2;
    const btns: Button[] = [];
    let by: number;
    if (over) {
      text(ctx, '本局得分', cx, y + 44, 18, C.inkSoft, 'center');
      text(ctx, String(this.state.score), cx, y + 96, 54, C.ink, 'center');
      const isBest = this.state.score > this.bestAtStart;
      text(ctx, isBest ? '新纪录!' : `最高分 ${this.best}`, cx, y + 146, 18, isBest ? '#D9482F' : C.inkSoft, 'center');
      by = y + 178;
      if (canRevive) {
        btns.push({ id: 'revive', label: this.platform.testMode ? '复活(测试版免广告)' : '看视频 复活一次', tone: 'gold', rect: { x: x + 28, y: by, w: w - 56, h: 50 } });
        by += 62;
      }
      btns.push({ id: 'restart', label: '再来一局', tone: 'green', rect: { x: x + 28, y: by, w: w - 56, h: 50 } });
    } else {
      text(ctx, '暂停', cx, y + 46, 26, C.ink, 'center');
      by = y + 82;
      const items: [string, string, Button['tone']][] = [
        ['resume', '继续游戏', 'green'], ['restart', '重新开始', 'wood'],
        ['sound', `音效:${this.sound.enabled ? '开' : '关'}`, 'plain'], ['vibrate', `震动:${this.vibrate ? '开' : '关'}`, 'plain'],
      ];
      for (const [id, label, tone] of items) { btns.push({ id, label, tone, rect: { x: x + 28, y: by, w: w - 56, h: 50 } }); by += 62; }
      text(ctx, `版本 ${VERSION}`, cx, y + h - 22, 13, C.inkSoft, 'center');
    }
    for (const b of btns) this.drawButton(b);
    ctx.restore();
    this.buttons = btns;
  }

  private drawButton(b: Button) {
    const { ctx } = this;
    const r = b.rect, down = this.pressed === b.id;
    const base = { green: '#6CBF5B', gold: '#F4B840', wood: '#B98153', plain: '#EAD9BE' }[b.tone];
    const dy = down ? 3 : 0;
    roundRect(ctx, r.x, r.y + 4, r.w, r.h, r.h / 2); ctx.fillStyle = shade(base, -0.4); ctx.fill();
    roundRect(ctx, r.x, r.y + dy, r.w, r.h, r.h / 2);
    const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
    g.addColorStop(0, shade(base, 0.25)); g.addColorStop(1, base);
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = shade(base, -0.45); ctx.stroke();
    const light = b.tone === 'plain';
    text(ctx, b.label, r.x + r.w / 2, r.y + r.h / 2 + dy, 20, light ? C.ink : '#FFFFFF', 'center', r.w - 24, light ? undefined : shade(base, -0.5));
  }
}

function inside(r: Rect, x: number, y: number, pad = 0) {
  return x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string,
  align: CanvasTextAlign, maxWidth?: number, stroke?: string) {
  ctx.font = `800 ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (stroke) { ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.18; ctx.strokeStyle = stroke; ctx.strokeText(s, x, y, maxWidth); }
  ctx.fillStyle = color;
  ctx.fillText(s, x, y, maxWidth);
}

function randomSeed() { return (Math.random() * 0x7fffffff) | 0; }
