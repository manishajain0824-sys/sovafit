// Shrinks a picked photo on the phone before it is uploaded: at most 1600 px on the long edge plus a 320 px
// thumbnail, both WebP (JPEG if the phone cannot write WebP). Files land in the app cache.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { FULL_MAX_EDGE, RECIPE_PHOTO_MAX_BYTES, RecipePhotoTooBigError, THUMB_MAX_EDGE, fitPhotoUnder, fitWithin, type PhotoExt } from '@caltracker/shared';
import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import { PROGRESS_PHOTO_MAX_BYTES, PROGRESS_THUMB_MAX_BYTES, PhotoTooBigError, underLimit } from './progress-photos-logic';
import type { OutboxPhoto } from './outbox';

/** One resized copy of the photo in `format` (shared with the profile photo). */
export async function render(uri: string, size: { width: number; height: number }, format: SaveFormat, compress: number) {
  const ref = await ImageManipulator.manipulate(uri).resize(size).renderAsync();
  return ref.saveAsync({ format, compress });
}

/** WebP when the phone can write it, else JPEG (shared with the profile photo). */
export async function encode(uri: string, size: { width: number; height: number }, quality: number, jpegQuality = 0.85): Promise<{ uri: string; ext: PhotoExt }> {
  try {
    const webp = await render(uri, size, SaveFormat.WEBP, quality);
    if (/\.webp$/i.test(webp.uri)) return { uri: webp.uri, ext: 'webp' };
  } catch {
    // fall through to JPEG
  }
  const jpeg = await render(uri, size, SaveFormat.JPEG, jpegQuality);
  return { uri: jpeg.uri, ext: 'jpg' };
}

export class PhotoError extends Error {}

/** `width` and `height` are the picked photo's size (the picker reports them, already upright). */
export async function compressPhoto(source: { uri: string; width: number; height: number }): Promise<OutboxPhoto> {
  try {
    const full = await encode(source.uri, fitWithin(source.width, source.height, FULL_MAX_EDGE), 0.82);
    const thumb = await (async () => {
      const t = await render(source.uri, fitWithin(source.width, source.height, THUMB_MAX_EDGE), full.ext === 'webp' ? SaveFormat.WEBP : SaveFormat.JPEG, 0.7);
      return t.uri;
    })();
    return { id: randomUUID(), fullUri: full.uri, thumbUri: thumb, ext: full.ext };
  } catch {
    throw new PhotoError("Couldn't prepare that photo. Please try another.");
  }
}

/** A file's size in bytes on the phone (0 when it can't be read, which counts as not fitting). */
function fileBytes(uri: string): number {
  try {
    return new File(uri).size ?? 0;
  } catch {
    return 0;
  }
}

export type CompressedProgressPhoto = { id: string; fullUri: string; thumbUri: string; ext: PhotoExt; fullBytes: number; thumbBytes: number };

/**
 * A progress photo: 1600 px plus a 320 px thumbnail like the others, and each must fit the private bucket (photo 1 MB,
 * thumbnail 150 KB): when one is over, it is made again at a lower quality (QUALITY_STEPS) until it fits.
 */
export async function compressProgressPhoto(source: { uri: string; width: number; height: number }): Promise<CompressedProgressPhoto> {
  try {
    const fullSize = fitWithin(source.width, source.height, FULL_MAX_EDGE);
    const full = await underLimit((q) => encode(source.uri, fullSize, q, q), fileBytes, PROGRESS_PHOTO_MAX_BYTES);
    const format = full.ext === 'webp' ? SaveFormat.WEBP : SaveFormat.JPEG;
    const thumbSize = fitWithin(source.width, source.height, THUMB_MAX_EDGE);
    const thumb = await underLimit(async (q) => ({ uri: (await render(source.uri, thumbSize, format, Math.min(q, 0.7))).uri }), fileBytes, PROGRESS_THUMB_MAX_BYTES);
    return { id: randomUUID(), fullUri: full.uri, thumbUri: thumb.uri, ext: full.ext, fullBytes: full.bytes, thumbBytes: thumb.bytes };
  } catch (e) {
    if (e instanceof PhotoTooBigError) throw e;
    throw new PhotoError("Couldn't prepare that photo. Please try another.");
  }
}

export type CompressedRecipePhoto = { fullUri: string; thumbUri: string; ext: PhotoExt; width: number; height: number };

/**
 * A recipe photo for the 200 KB bucket: encoded again at a lower quality, then a shorter edge (fitPhotoUnder), until
 * the full photo is at most 190 KB. The thumbnail (320 px) is always far smaller.
 */
export async function compressRecipePhoto(source: { uri: string; width: number; height: number }): Promise<CompressedRecipePhoto> {
  try {
    const full = await fitPhotoUnder(
      async (step) => {
        const size = fitWithin(source.width, source.height, step.maxEdge);
        return { ...(await encode(source.uri, size, step.quality, step.quality)), size };
      },
      (out) => fileBytes(out.uri),
      RECIPE_PHOTO_MAX_BYTES,
    );
    const format = full.ext === 'webp' ? SaveFormat.WEBP : SaveFormat.JPEG;
    const thumb = await render(source.uri, fitWithin(source.width, source.height, THUMB_MAX_EDGE), format, 0.7);
    return { fullUri: full.uri, thumbUri: thumb.uri, ext: full.ext, width: full.size.width, height: full.size.height };
  } catch (e) {
    if (e instanceof RecipePhotoTooBigError) throw new PhotoError(e.message);
    throw new PhotoError("Couldn't prepare that photo. Please try another.");
  }
}
