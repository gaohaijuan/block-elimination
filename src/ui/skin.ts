import type { Canvas2D } from '../platform/types.ts';
import { BLOCK_COLORS, C, shade } from './theme.ts';

/**
 * Placeholder painter for blocks and board wells (code-drawn until the approved art lands;
 * the art swap replaces these function bodies with drawImage of sliced sprites).
 * Each block is rendered once per color and pixel size into an offscreen cache.
 */
export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Skin {
  private cache = new Map<string, Canvas2D>();
  constructor(private make: (w: number, h: number) => Canvas2D, private dpr: () => number) {}

  setDpr() { this.cache.clear(); }

  block(ctx: CanvasRenderingContext2D, color: number, x: number, y: number, size: number) {
    const px = Math.max(4, Math.round(size * this.dpr()));
    const key = `${color}:${px}`;
    let img = this.cache.get(key);
    if (!img) {
      img = this.make(px, px);
      paintBlock(img.getContext('2d'), BLOCK_COLORS[color] ?? '#A3958A', px);
      this.cache.set(key, img);
    }
    ctx.drawImage(img as unknown as CanvasImageSource, x, y, size, size);
  }
}

function paintBlock(g: CanvasRenderingContext2D, base: string, s: number) {
  const pad = s * 0.04, w = s - pad * 2, r = s * 0.17;
  // Body with a darker lower bevel.
  roundRect(g, pad, pad, w, w, r);
  g.fillStyle = shade(base, -0.32);
  g.fill();
  roundRect(g, pad, pad, w, w - s * 0.09, r);
  const body = g.createLinearGradient(0, pad, 0, s);
  body.addColorStop(0, shade(base, 0.22));
  body.addColorStop(0.55, base);
  body.addColorStop(1, shade(base, -0.1));
  g.fillStyle = body;
  g.fill();
  // Raised top face.
  const inset = s * 0.13;
  roundRect(g, inset, inset * 0.85, s - inset * 2, s - inset * 2 - s * 0.06, r * 0.7);
  const face = g.createLinearGradient(0, inset, 0, s - inset);
  face.addColorStop(0, shade(base, 0.3));
  face.addColorStop(1, shade(base, 0.04));
  g.fillStyle = face;
  g.fill();
  // Faint wood grain.
  g.save();
  g.clip();
  g.strokeStyle = shade(base, -0.25);
  g.globalAlpha = 0.13;
  g.lineWidth = Math.max(1, s * 0.018);
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    const y0 = s * (0.3 + i * 0.18);
    g.moveTo(inset, y0);
    g.bezierCurveTo(s * 0.4, y0 - s * 0.06, s * 0.6, y0 + s * 0.06, s - inset, y0 - s * 0.02);
    g.stroke();
  }
  g.restore();
  // Gloss.
  g.globalAlpha = 0.42;
  g.fillStyle = '#ffffff';
  roundRect(g, s * 0.2, s * 0.17, s * 0.32, s * 0.09, s * 0.045);
  g.fill();
  g.globalAlpha = 1;
  // Outline.
  roundRect(g, pad, pad, w, w, r);
  g.strokeStyle = shade(base, -0.5);
  g.lineWidth = Math.max(1, s * 0.022);
  g.stroke();
}

export function paintBoard(ctx: CanvasRenderingContext2D, x: number, y: number, side: number, cell: number) {
  const r = cell * 0.38;
  ctx.save();
  ctx.shadowColor = 'rgba(70,40,20,0.35)';
  ctx.shadowBlur = cell * 0.5;
  ctx.shadowOffsetY = cell * 0.18;
  roundRect(ctx, x, y, side, side, r);
  const frame = ctx.createLinearGradient(0, y, 0, y + side);
  frame.addColorStop(0, C.frameLight);
  frame.addColorStop(1, C.frameDark);
  ctx.fillStyle = frame;
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,230,190,0.35)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, x + 1.5, y + 1.5, side - 3, side - 3, r);
  ctx.stroke();
  const ix = x + cell * 0.25, iy = y + cell * 0.25, iw = cell * 8;
  roundRect(ctx, ix - 3, iy - 3, iw + 6, iw + 6, cell * 0.2);
  ctx.fillStyle = C.well;
  ctx.fill();
  for (let cy = 0; cy < 8; cy++) for (let cx = 0; cx < 8; cx++) {
    const px = ix + cx * cell, py = iy + cy * cell, g = cell * 0.06;
    roundRect(ctx, px + g, py + g, cell - g * 2, cell - g * 2, cell * 0.14);
    ctx.fillStyle = C.cellShadow;
    ctx.fill();
    roundRect(ctx, px + g, py + g + cell * 0.05, cell - g * 2, cell - g * 2 - cell * 0.05, cell * 0.14);
    ctx.fillStyle = C.cellWell;
    ctx.fill();
  }
}
