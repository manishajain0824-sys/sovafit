/**
 * Recipe photos must fit the `recipe-photos` bucket (200 KB per file). Both apps compress the same way: try each step
 * (long edge, quality) from best to smallest and keep the first file at or under RECIPE_PHOTO_MAX_BYTES.
 */

export const RECIPE_PHOTO_MAX_BYTES = 190 * 1024;

export type PhotoStep = { maxEdge: number; quality: number };

export const RECIPE_PHOTO_STEPS: readonly PhotoStep[] = [
  { maxEdge: 1600, quality: 0.82 },
  { maxEdge: 1600, quality: 0.65 },
  { maxEdge: 1280, quality: 0.6 },
  { maxEdge: 1024, quality: 0.55 },
  { maxEdge: 800, quality: 0.5 },
  { maxEdge: 640, quality: 0.4 },
  { maxEdge: 480, quality: 0.3 },
];

export class RecipePhotoTooBigError extends Error {
  constructor() {
    super('That photo is too large. Please choose a smaller one.');
  }
}

/** Runs `encode` per step until `sizeOf(result)` is above 0 and at most `limit`; throws RecipePhotoTooBigError if none fits. */
export async function fitPhotoUnder<T>(
  encode: (step: PhotoStep) => Promise<T>,
  sizeOf: (result: T) => number,
  limit: number = RECIPE_PHOTO_MAX_BYTES,
  steps: readonly PhotoStep[] = RECIPE_PHOTO_STEPS,
): Promise<T> {
  for (const step of steps) {
    const result = await encode(step);
    const bytes = sizeOf(result);
    if (bytes > 0 && bytes <= limit) return result;
  }
  throw new RecipePhotoTooBigError();
}
