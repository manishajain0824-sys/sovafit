// Whether the server grants the dinosaurs and Legends yet (20261124100000_legends_dinosaurs.sql): once
// app_config.ios_min_build reaches app_config.new_stickers_min_build, so every phone in use has their art. The phone
// uses the same rule to preview the right ladder sticker and to show the Zoo book's Dinosaurs and Legends sections.
// Pure, so it is unit tested; use-new-stickers.ts reads the row.

/** On when the row says so; off for anything unreadable (a missing column, offline, a bad shape). */
export function newStickersOn(row: unknown): boolean {
  if (typeof row !== 'object' || row === null) return false;
  const r = row as Record<string, unknown>;
  const min = r.ios_min_build;
  const need = r.new_stickers_min_build;
  return typeof min === 'number' && typeof need === 'number' && need > 0 && min >= need;
}

/** The last answer this phone saw, kept so a workout finished offline previews like the server will award. */
export const NEW_STICKERS_KEY = 'caltracker.newStickers';

export function parseNewStickers(raw: string | null): boolean {
  return raw === 'true';
}
