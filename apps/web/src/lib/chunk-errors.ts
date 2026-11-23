/**
 * A page loaded before a deploy still runs the old JavaScript. When it then needs a piece of code (a "chunk") the new
 * deploy no longer has, the browser can't load it and the tap seems to do nothing. These are the errors that
 * means, as webpack, Turbopack, Chrome, Safari and Firefox word them.
 */
const CHUNK_MESSAGE =
  /Loading (CSS )?chunk [^\s]+ failed|Failed to load chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'string') return CHUNK_MESSAGE.test(error);
  if (typeof error !== 'object') return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  return name === 'ChunkLoadError' || (typeof message === 'string' && CHUNK_MESSAGE.test(message));
}

/** One reload per this long at most, so a chunk that is really missing can't make the page reload forever. */
export const CHUNK_RELOAD_WINDOW_MS = 30_000;

/** Whether to reload now, given when this tab last reloaded for a missing chunk (ms, or null if never). */
export function shouldReloadForChunk(lastReloadAt: number | null, now: number): boolean {
  return lastReloadAt === null || !Number.isFinite(lastReloadAt) || now - lastReloadAt >= CHUNK_RELOAD_WINDOW_MS;
}
