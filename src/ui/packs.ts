/**
 * Which WeChat package each piece of art ships in (docs/DEVELOPMENT.md "分包").
 * The main package (≤ 4 MB) holds the code, the UI atlas and what the loading screen draws;
 * everything else sits in two subpackages that the loading screen downloads at start-up.
 * Web builds keep every file in assets/ and ignore this split.
 */
export type ArtPack = 'main' | 'art' | 'fx';

/** Subpackages in load order; each is the folder `<name>/` beside game.js in the mini game. */
export const SUBPACKAGES: readonly Exclude<ArtPack, 'main'>[] = ['art', 'fx'];

// Only the English logo is drawn (every language); the Chinese one stays out of the main package.
const MAIN = new Set(['bg', 'title_logo_en']);
// Lesson pictures, the home hero, new-mechanic art, result popups and effects; praise word art also lives here.
const FX = /^(hero_home|art_lesson_|card_lesson|title_lesson|tile_crate|tile_steel|mark_bomb|fx_|goal_(crate|bomb|combo)|icon_combo_shield|slot_extra_|ribbon_(win|lose)|star_(on|off)|plate_score|card_reward|row_goal|arrow_left)/;

export function pagePack(name: string): ArtPack {
  return MAIN.has(name) ? 'main' : FX.test(name) ? 'fx' : 'art';
}
export const PRAISE_PACK: ArtPack = 'fx';
