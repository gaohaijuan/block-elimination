import test from 'node:test';
import assert from 'node:assert/strict';
import { SpriteCache, StillLayer } from '../src/ui/bake.ts';

/** Off-screen canvas stand-in: records its context options, transform at paint time and the images drawn onto it. */
function fakeCanvases() {
  const made: any[] = [];
  const factory = (width: number, height: number) => {
    const canvas: any = { width, height, options: undefined, draws: [] as any[] };
    const ctx: any = {
      transform: null as number[] | null,
      setTransform(...m: number[]) { ctx.transform = m; },
      save() {}, restore() {},
      drawImage(image: any, ...at: number[]) { canvas.draws.push({ image, at, transform: ctx.transform }); },
    };
    canvas.getContext = (_type: string, options?: unknown) => { canvas.options = options; return ctx; };
    canvas.ctx = ctx;
    made.push(canvas);
    return canvas;
  };
  return { made, factory };
}

test('sprite cache paints once per key, size and resolution, and draws nothing without a factory', () => {
  assert.equal(new SpriteCache().get('a', 10, 10, 2, 3, () => assert.fail('no canvas, no paint')), null);
  const { made, factory } = fakeCanvases(), cache = new SpriteCache(factory);
  let paints = 0;
  const first = cache.get('glow', 10, 4, 2, 3, () => { paints++; })!;
  assert.equal(cache.get('glow', 10, 4, 2, 3, () => { paints++; }), first, 'same key: the same image');
  assert.equal(paints, 1);
  // Shadow room is whole device pixels; the drawing starts there (plus any sub-pixel offset asked for).
  assert.equal(first.origin, 6); assert.deepEqual([first.canvas.width, first.canvas.height], [30 + 12, 12 + 12]);
  assert.deepEqual(made[0].ctx.transform, [3, 0, 0, 3, 6, 6]);
  const shifted = cache.get('glow', 10, 4, 2, 3, () => { paints++; }, .25, .5)!;
  assert.notEqual(shifted, first); assert.deepEqual(made[1].ctx.transform, [3, 0, 0, 3, 6.25, 6.5]);
  cache.get('glow', 10, 4, 2, 2, () => { paints++; });
  assert.equal(paints, 3, 'a sub-pixel offset or a new resolution paints a new image');
  cache.clear(); assert.equal(cache.size, 0);
});

test('sprite cache drops the least recently used images past its pixel budget', () => {
  const { factory } = fakeCanvases(), cache = new SpriteCache(factory, 250);
  const a = cache.get('a', 10, 10, 0, 1, () => {});
  cache.get('b', 10, 10, 0, 1, () => {});
  assert.equal(cache.get('a', 10, 10, 0, 1, () => assert.fail('a is still cached')), a, 'touching a keeps it');
  cache.get('c', 10, 10, 0, 1, () => {});
  assert.equal(cache.size, 2);
  let repainted = false;
  cache.get('b', 10, 10, 0, 1, () => { repainted = true; });
  assert.ok(repainted, 'b was the oldest and went first');
});

test('still layer covers whole device pixels, repaints only when its key or the transform changes, and blits at identity', () => {
  assert.equal(new StillLayer().draw({} as any, 'bg', { a: 2, d: 2, e: 0, f: 0 }, { x: 0, y: 0, w: 10, h: 10 }, () => assert.fail()), false);
  const { made, factory } = fakeCanvases(), layer = new StillLayer(factory, true), screen = fakeCanvases().factory(100, 100);
  let paints = 0;
  const m = { a: 2.5, d: 2.5, e: 1.2, f: 0 }, box = { x: 4, y: 2, w: 10, h: 6 };
  assert.ok(layer.draw(screen.ctx, 'board|a', m, box, () => { paints++; }));
  assert.deepEqual(made[0].options, { alpha: false }, 'an opaque layer asks for an opaque context');
  // 2.5 × 4 + 1.2 = 11.2 → the copy starts at device pixel 11 and paints with the 0.2 left over.
  assert.deepEqual([made[0].width, made[0].height], [26, 15]);
  assert.deepEqual(made[0].ctx.transform, [2.5, 0, 0, 2.5, 1.2 - 11, -5]);
  assert.deepEqual(screen.draws.at(-1).at, [11, 5]); assert.deepEqual(screen.draws.at(-1).transform, [1, 0, 0, 1, 0, 0]);
  layer.draw(screen.ctx, 'board|a', m, box, () => { paints++; }, 2, -1);
  assert.equal(paints, 1, 'shifting the board reuses the copy');
  assert.deepEqual(screen.draws.at(-1).at, [16, 2.5]);
  assert.ok(layer.prepare('board|a', m, box, () => { paints++; })); assert.equal(paints, 1);
  layer.draw(screen.ctx, 'board|b', m, box, () => { paints++; });
  layer.draw(screen.ctx, 'board|b', { ...m, e: 3 }, box, () => { paints++; });
  assert.equal(paints, 3, 'a new key or transform repaints');
  layer.clear(); layer.draw(screen.ctx, 'board|b', { ...m, e: 3 }, box, () => { paints++; });
  assert.equal(paints, 4);
});
