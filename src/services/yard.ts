/**
 * The yard's rules (docs/YARD.md §3, §5): buying a style places it, owned styles switch for free, an area with all six
 * places filled opens the next one and gives its reward once. Pure functions over a plain state; the 1.1.3 shell keeps
 * that state in memory with its own pretend coins (nothing touches the wallet or the save yet).
 */
import { ALL_PLACES, YARD_AREAS, YARD_STYLES, areaOf, pieceId, placesOf, priceOf, type YardArea, type YardPlace, type YardStyle } from '../config/yard.ts';
import type { Reward } from './meta.ts';

export type YardState = {
  /** Pieces bought, as `area.slot.style`. */
  owned: readonly string[];
  /** The style standing on each place. */
  placed: Readonly<Partial<Record<YardPlace, YardStyle>>>;
  /** Areas whose reward was given. */
  claimed: readonly YardArea[];
};

export const emptyYard = (): YardState => ({ owned: [], placed: {}, claimed: [] });
export const isEmptyYard = (state: YardState) => !state.owned.length && !state.claimed.length;
const PIECES = new Set(ALL_PLACES.flatMap(place => YARD_STYLES.map(style => pieceId(place, style))));
/**
 * A saved yard (economy save, field `yard`) owns nothing it should not: only pieces that exist, a style on a place
 * only when it is owned, and a reward marked given only for a filled area, in order. Anything else starts empty.
 */
export function sanitizeYard(value: unknown): YardState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyYard();
  const source = value as Record<string, unknown>;
  const owned = [...new Set(Array.isArray(source.owned) ? source.owned.filter((id): id is string => typeof id === 'string' && PIECES.has(id)) : [])];
  const placed: Partial<Record<YardPlace, YardStyle>> = {};
  const given = source.placed && typeof source.placed === 'object' && !Array.isArray(source.placed) ? source.placed as Record<string, unknown> : {};
  for (const place of ALL_PLACES) {
    const style = given[place];
    if (YARD_STYLES.includes(style as YardStyle) && owned.includes(pieceId(place, style as YardStyle))) placed[place] = style as YardStyle;
  }
  const state: YardState = { owned, placed, claimed: [] };
  const claimed = Array.isArray(source.claimed) ? source.claimed : [];
  const kept: YardArea[] = [];
  for (const area of YARD_AREAS) { if (!claimed.includes(area.id) || !areaDone(state, area.id)) break; kept.push(area.id); }
  return { ...state, claimed: kept };
}
export const owns = (state: YardState, place: YardPlace, style: YardStyle) => state.owned.includes(pieceId(place, style));
export const placedCount = (state: YardState, area: YardArea) => placesOf(area).filter(place => state.placed[place]).length;
export const areaDone = (state: YardState, area: YardArea) => placedCount(state, area) === placesOf(area).length;
/** Areas that can be decorated: the gate, and each one after an area with all its places filled. */
export function openAreas(state: YardState): YardArea[] {
  const open: YardArea[] = [];
  for (const area of YARD_AREAS) { open.push(area.id); if (!areaDone(state, area.id)) break; }
  return open;
}
export const isOpen = (state: YardState, area: YardArea) => openAreas(state).includes(area);
/** The area to show first: the first one not yet filled, or the last when all are. */
export const currentArea = (state: YardState): YardArea => { const open = openAreas(state); return open[open.length - 1]; };

export type YardBuy = { ok: true; state: YardState; coins: number; price: number } | { ok: false; reason: 'locked' | 'owned' | 'coins' | 'unknown' };
/** Buys a style for `coins` and stands it on its place. */
export function buyPiece(state: YardState, coins: number, place: YardPlace, style: YardStyle): YardBuy {
  const price = priceOf(place, style);
  if (!price || !YARD_STYLES.includes(style)) return { ok: false, reason: 'unknown' };
  if (!isOpen(state, areaOf(place))) return { ok: false, reason: 'locked' };
  if (owns(state, place, style)) return { ok: false, reason: 'owned' };
  if (coins < price) return { ok: false, reason: 'coins' };
  return { ok: true, price, coins: coins - price, state: { ...state, owned: [...state.owned, pieceId(place, style)], placed: { ...state.placed, [place]: style } } };
}
/** Stands an owned style on its place (free); null when it is not owned. */
export function usePiece(state: YardState, place: YardPlace, style: YardStyle): YardState | null {
  if (!owns(state, place, style)) return null;
  return state.placed[place] === style ? state : { ...state, placed: { ...state.placed, [place]: style } };
}
/** The reward of a filled area, once; null before it is filled or after it was given. */
export function claimArea(state: YardState, area: YardArea): { state: YardState; reward: Reward } | null {
  if (!areaDone(state, area) || state.claimed.includes(area)) return null;
  return { state: { ...state, claimed: [...state.claimed, area] }, reward: YARD_AREAS.find(a => a.id === area)!.reward };
}
/** A filled area whose reward is still to be given (its celebration shows). */
export const unclaimedArea = (state: YardState): YardArea | null => YARD_AREAS.find(a => areaDone(state, a.id) && !state.claimed.includes(a.id))?.id ?? null;
