import test from 'node:test';
import assert from 'node:assert/strict';
import { WIN, drawWinFx, easeOutBack, easeOutBounce, makeWinFx } from '../src/ui/win-fx.ts';

/** A canvas stand-in that counts drawing calls. */
function fakeCanvas() {
  const calls = { fill: 0, rect: 0, stroke: 0 };
  const noop = () => {};
  const c = new Proxy({ calls }, { get: (target, key) => key === 'calls' ? calls : key === 'fill' ? () => calls.fill++ : key === 'fillRect' ? () => calls.rect++ : key === 'stroke' ? () => calls.stroke++ : key === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop, set: () => true });
  return c as unknown as CanvasRenderingContext2D & { calls: typeof calls };
}

test('the win sequence settles before WIN.endMs: sheet, stars, rolls and buttons', () => {
  const lastStar = WIN.starAt + 2 * WIN.starGap + WIN.starS, coins = WIN.coinsAt + WIN.coinsS, buttons = WIN.buttonsAt + 4 * WIN.buttonGap + WIN.buttonS;
  assert.ok(WIN.sheetMs + 1000 * Math.max(WIN.popS, WIN.ribbonAt + WIN.ribbonS, lastStar, WIN.scoreAt + WIN.scoreS, coins, buttons) <= 2000, 'settled within 2 s of the win (design-states captures then)');
  assert.ok(1000 * (WIN.fireworkAt + 3 * WIN.fireworkGap + .7) < WIN.endMs);
  assert.ok(Math.abs(easeOutBack(1) - 1) < 1e-9 && Math.abs(easeOutBounce(1) - 1) < 1e-9 && easeOutBack(.5) > .5);
});

test('a celebration: 120 confetti from both bottom corners, four fireworks, drawn until it ends', () => {
  let seed = 1; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const fx = makeWinFx(1000, 195, 400, 700, -20, 430, 844, rand);
  assert.equal(fx.confetti.length, 120);
  assert.deepEqual([...new Set(fx.confetti.map(p => p.x0))], [-30, 420], 'just outside both edges');
  assert.ok(fx.confetti.every(p => p.y1 < p.y0), 'fired upwards');
  assert.equal(fx.fireworks.length, 4);
  const sparks: number[] = [];
  const c = fakeCanvas(), screen = { x: -20, y: 0, w: 430, h: 844 };
  assert.equal(drawWinFx(c, fx, 1050, screen, () => sparks.push(1)), true);
  assert.ok(c.calls.rect > 100, 'the flash and the confetti');
  assert.equal(sparks.length, 0, 'no firework before its moment');
  assert.equal(drawWinFx(c, fx, 1000 + 150, screen, () => sparks.push(1)), true);
  assert.equal(sparks.length, 38, 'the first firework: 26 coloured and 12 white stars');
  assert.equal(drawWinFx(c, fx, 1000 + WIN.endMs + 1, screen, () => {}), false, 'over');
});
