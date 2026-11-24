import { describe, expect, it } from 'vitest';
import {
  isOverridePhotoPath,
  overrideFilesToRemove,
  overridePhotoPath,
  overridePictureColumns,
  overridePictures,
  overrideThumbPath,
  parseOverridePictures,
} from '../../src/exercises/override-pictures';

const WS = '11111111-1111-4111-8111-111111111111';
const EX = '22222222-2222-4222-8222-222222222222';
const P1 = '33333333-3333-4333-8333-333333333333';
const P2 = '44444444-4444-4444-8444-444444444444';
const start = { path: `${WS}/${EX}/${P1}.webp`, thumbPath: `${WS}/${EX}/${P1}-thumb.webp` };
const end = { path: `${WS}/${EX}/${P2}.jpg`, thumbPath: `${WS}/${EX}/${P2}-thumb.jpg` };

describe('override picture paths', () => {
  it('builds the photo path and its thumbnail', () => {
    expect(overridePhotoPath(WS, EX, P1, 'webp')).toBe(start.path);
    expect(overrideThumbPath(start.path)).toBe(start.thumbPath);
    expect(overrideThumbPath(end.path)).toBe(end.thumbPath);
  });

  it('accepts only this workspace and exercise folder', () => {
    expect(isOverridePhotoPath(start.path, WS, EX)).toBe(true);
    expect(isOverridePhotoPath(start.path, P2, EX)).toBe(false);
    expect(isOverridePhotoPath(start.path, WS, P2)).toBe(false);
    expect(isOverridePhotoPath(start.thumbPath, WS, EX)).toBe(false);
    expect(isOverridePhotoPath(`${WS}/${EX}/${P1}.png`, WS, EX)).toBe(false);
    expect(isOverridePhotoPath(`custom/${WS}/${EX}/${P1}.webp`, WS, EX)).toBe(false);
    expect(isOverridePhotoPath(`${WS}/${EX}/../${P1}.webp`, WS, EX)).toBe(false);
  });
});

describe('overridePictures', () => {
  it('reads start and end in order', () => {
    expect(
      overridePictures({ start_photo_path: start.path, start_thumb_path: start.thumbPath, end_photo_path: end.path, end_thumb_path: end.thumbPath }),
    ).toEqual([start, end]);
  });
  it('is empty for no row or default pictures', () => {
    expect(overridePictures(null)).toEqual([]);
    expect(overridePictures({ start_photo_path: null, start_thumb_path: null })).toEqual([]);
  });
  it('skips a half-written pair', () => {
    expect(overridePictures({ start_photo_path: start.path, start_thumb_path: null, end_photo_path: end.path, end_thumb_path: end.thumbPath })).toEqual([end]);
  });
});

describe('overridePictureColumns', () => {
  it('clears the missing slots', () => {
    expect(overridePictureColumns([start])).toEqual({ start_photo_path: start.path, start_thumb_path: start.thumbPath, end_photo_path: null, end_thumb_path: null });
    expect(overridePictureColumns([])).toEqual({ start_photo_path: null, start_thumb_path: null, end_photo_path: null, end_thumb_path: null });
  });
});

describe('parseOverridePictures', () => {
  it('accepts up to two good pictures', () => {
    expect(parseOverridePictures([start, end], WS, EX)).toEqual([start, end]);
    expect(parseOverridePictures([], WS, EX)).toEqual([]);
  });
  it('refuses too many, repeats, a foreign folder or a wrong thumbnail', () => {
    expect(parseOverridePictures([start, end, start], WS, EX)).toBeNull();
    expect(parseOverridePictures([start, start], WS, EX)).toBeNull();
    expect(parseOverridePictures([start], P2, EX)).toBeNull();
    expect(parseOverridePictures([{ path: start.path, thumbPath: end.thumbPath }], WS, EX)).toBeNull();
    expect(parseOverridePictures('nope', WS, EX)).toBeNull();
    expect(parseOverridePictures([{ path: 1 }], WS, EX)).toBeNull();
  });
});

describe('overrideFilesToRemove', () => {
  it('lists the files no longer used', () => {
    expect(overrideFilesToRemove([start, end], [end])).toEqual([start.path, start.thumbPath]);
    expect(overrideFilesToRemove([start], [start])).toEqual([]);
    expect(overrideFilesToRemove([start, end], [])).toEqual([start.path, start.thumbPath, end.path, end.thumbPath]);
  });
});
