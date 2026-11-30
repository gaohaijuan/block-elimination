/**
 * Which WeChat package each piece of art ships in (docs/DEVELOPMENT.md "分包").
 * The main package (≤ 4 MB) holds the code, the UI atlas and what the loading screen draws;
 * everything else sits in two subpackages that the loading screen downloads at start-up.
 * Web builds keep every file in assets/ and ignore this split.
 */
export type ArtPack = 'main' | 'art' | 'fx' | 'yard';

/** Subpackages in load order; each is the folder `<name>/` beside game.js in the mini game. */
export const SUBPACKAGES: readonly Exclude<ArtPack, 'main'>[] = ['art', 'fx'];

// The loading screen draws the page background, the logo and the progress bar, so they ship in the main package.
const MAIN = new Set(['bg', 'title_logo_en', 'bar_track', 'bar_fill']);
// Lesson pictures, page scenes, shop pictures, result popups, effects and the level map; praise word art also lives here.
const FX = /^(hero_home|art_lesson_|card_lesson|tasks_scene|shop_scene|art_(coins|coin_pile|free|super|no_ads|starter)|fx_|ribbon_(win|lose)|star_(on|off)|plate_score|card_reward|row_goal|icon_combo_shield|map_|path_|deco_|cloud_|node_)/;

/**
 * Decorate-the-yard art (docs/YARD.md) loads when the yard first opens, not at start-up, and is not in the WeChat
 * builds yet (the yard is a test-build preview until it is finished).
 */
export const YARD_PACK = /^yard_/;

export function pagePack(name: string): ArtPack {
  return MAIN.has(name) ? 'main' : YARD_PACK.test(name) ? 'yard' : FX.test(name) ? 'fx' : 'art';
}
export const PRAISE_PACK: ArtPack = 'fx';
