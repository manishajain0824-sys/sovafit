// Whether the server grants the dinosaurs and Legends yet (20261124100000_legends_dinosaurs.sql): once
// app_config.ios_min_build reaches app_config.new_stickers_min_build, so every phone in use has their art. The phone
// uses the same rule to preview the right ladder sticker and to show the Zoo book's Dinosaurs and Legends sections.
// Pure, so it is unit tested; use-new-stickers.ts reads the row.

/** The rule itself is the shared newStickersOn (the coach site uses it too). */
export { newStickersOn } from '@caltracker/shared';

/** The last answer this phone saw, kept so a workout finished offline previews like the server will award. */
export const NEW_STICKERS_KEY = 'caltracker.newStickers';

export function parseNewStickers(raw: string | null): boolean {
  return raw === 'true';
}

// Sticker set 2 (20261128130000_sticker_set_2.sql): granted once ios_min_build reaches sticker_set2_min_build (null,
// as it ships, is off). The phone shows its stickers in the Zoo book and previews its light animals only then.
export { stickerSet2On } from '@caltracker/shared';

/** The last set-2 answer this phone saw. */
export const STICKER_SET2_KEY = 'caltracker.stickerSet2';

/** The last answer about sharing recipes this phone saw (community_recipes_min_build). */
export const COMMUNITY_RECIPES_KEY = 'caltracker.communityRecipes';
