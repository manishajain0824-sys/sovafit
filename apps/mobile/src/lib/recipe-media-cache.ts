import type { RecipeMedia } from './meal-plan-logic';

// Signed picture links last an hour (recipes-api SIGNED_URL_SECONDS); reuse them for 30 minutes so the plan screens
// don't re-read and re-sign every time. Keyed by the signed-in user as well, and wiped on sign-out, so a second
// account on the same phone never gets the first client's links.
export const MEDIA_TTL_MS = 30 * 60 * 1000;
const cache = new Map<string, { at: number; media: RecipeMedia }>();
const key = (userId: string, versionId: string) => `${userId}:${versionId}`;

export function cachedMedia(userId: string, versionId: string, now: number): RecipeMedia | null {
  const hit = cache.get(key(userId, versionId));
  return hit && now - hit.at < MEDIA_TTL_MS ? hit.media : null;
}

export function rememberMedia(userId: string, versionId: string, media: RecipeMedia, now: number): void {
  cache.set(key(userId, versionId), { at: now, media });
}

export function clearRecipeMediaCache(): void {
  cache.clear();
}
