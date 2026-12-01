/**
 * Decorate-the-yard (docs/YARD.md): four areas from the gate inwards, six places each, three styles per place.
 * Prices, rewards and the order live here only; where things stand on the picture comes from the delivery
 * (src/config/yard-layout.ts, generated). Change a price here and in docs/YARD.md together.
 */
import { N } from '../i18n/index.ts';
import type { Reward } from '../services/meta.ts';
import { YARD_PIECES, YARD_PLACES } from './yard-layout.ts';

export type YardArea = 'gate' | 'garden' | 'pond' | 'pavilion';
export type YardStyle = 1 | 2 | 3;
/** A place, as `area.slot` (e.g. `gate.bench`); a piece is `area.slot.style` (e.g. `gate.bench.2`). */
export type YardPlace = `${YardArea}.${string}`;

export const YARD_STYLES: readonly YardStyle[] = [1, 2, 3];
/** Basic : fine : rare. */
export const STYLE_FACTOR: Record<YardStyle, number> = { 1: 1, 2: 2, 3: 4 };

export type YardAreaDef = { id: YardArea; name: string; places: readonly { slot: string; price: number }[]; reward: Reward };
/** Places from cheapest to dearest, with the basic style's price (docs/YARD.md 价格表). */
export const YARD_AREAS: readonly YardAreaDef[] = [
  { id: 'gate', name: N('院门小路'), reward: { hint: 2, rotate: 2, refresh: 2 },
    places: [{ slot: 'path', price: 100 }, { slot: 'mailbox', price: 150 }, { slot: 'pot', price: 200 }, { slot: 'lamp', price: 250 }, { slot: 'bench', price: 300 }, { slot: 'fence', price: 400 }] },
  { id: 'garden', name: N('花圃'), reward: { stamina: 5, bomb: 1 },
    places: [{ slot: 'trellis', price: 400 }, { slot: 'can', price: 450 }, { slot: 'bed', price: 500 }, { slot: 'arch', price: 600 }, { slot: 'scarecrow', price: 700 }, { slot: 'tree', price: 800 }] },
  { id: 'pond', name: N('小池塘'), reward: { bomb: 2, bulldozer: 1 },
    places: [{ slot: 'stones', price: 700 }, { slot: 'lily', price: 800 }, { slot: 'koi', price: 900 }, { slot: 'bridge', price: 1000 }, { slot: 'fall', price: 1100 }, { slot: 'wheel', price: 1300 }] },
  { id: 'pavilion', name: N('凉亭秋千'), reward: { bulldozer: 2, bomb: 2 },
    places: [{ slot: 'cushion', price: 1000 }, { slot: 'chime', price: 1200 }, { slot: 'lamp', price: 1400 }, { slot: 'table', price: 1600 }, { slot: 'swing', price: 1800 }, { slot: 'finial', price: 2000 }] },
];

/**
 * How far the yard page zooms in on each area while it is being decorated: the gate fills the page as it is (the whole
 * yard shows), the inner areas are small on the picture and come closer. scripts/import-page-art.mjs sizes the
 * furniture art for these.
 */
export const YARD_ZOOM: Record<YardArea, number> = { gate: 1, garden: 2.2, pond: 2.2, pavilion: 2.2 };

export const areaDef = (area: YardArea) => YARD_AREAS.find(a => a.id === area)!;
export const placesOf = (area: YardArea): YardPlace[] => areaDef(area).places.map(p => `${area}.${p.slot}` as YardPlace);
export const ALL_PLACES: readonly YardPlace[] = YARD_AREAS.flatMap(a => placesOf(a.id));
export const areaOf = (place: YardPlace) => place.split('.')[0] as YardArea;
export const pieceId = (place: YardPlace, style: YardStyle) => `${place}.${style}`;
export function priceOf(place: YardPlace, style: YardStyle) {
  const [area, slot] = place.split('.') as [YardArea, string];
  const def = areaDef(area)?.places.find(p => p.slot === slot);
  return def ? def.price * STYLE_FACTOR[style] : 0;
}
/** The runtime art of a piece (src/ui/pages-data.ts). */
export const pieceSprite = (place: YardPlace, style: YardStyle) => `yard_item_${place.replace('.', '_')}_${style}`;
export const placeLayout = (place: YardPlace) => YARD_PLACES[place];
export const pieceLayout = (place: YardPlace, style: YardStyle) => YARD_PIECES[pieceId(place, style)];

/**
 * The yard on the home page and the first-steps note that points at it. Off until the yard is remade (user 2026-12-01:
 * whole scenes unlocked step by step, the home shows a finished yard only when the player chooses it; docs/YARD.md §8).
 * The yard page itself stays reachable from the test builds' settings.
 */
export const YARD_HOME = false;
