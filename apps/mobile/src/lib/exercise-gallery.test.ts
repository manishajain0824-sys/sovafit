import { describe, expect, it } from 'vitest';
import { DEFAULT_PHOTO_RATIO, EXERCISE_PHOTO_MIN_RATIO, exerciseGalleryFrame, exercisePhotoLabel, exercisePhotoPosition, restsOnPage } from './exercise-gallery';

describe('exerciseGalleryFrame', () => {
  it('a square picture fills the width: the frame is as high as it is wide', () => {
    expect(exerciseGalleryFrame([1], 370)).toEqual({ width: 370, height: 370 });
    // An iPad column (448 wide) is not cut off at 360 any more.
    expect(exerciseGalleryFrame([1, 1], 448)).toEqual({ width: 448, height: 448 });
  });
  it('a wide photo alone gets its own shape, with no bands', () => {
    expect(exerciseGalleryFrame([3], 360)).toEqual({ width: 360, height: 120 });
    expect(exerciseGalleryFrame([1.5], 360)).toEqual({ width: 360, height: 240 });
  });
  it('two different shapes share the taller height, so swiping never changes it', () => {
    expect(exerciseGalleryFrame([1.5, 1], 360)).toEqual({ width: 360, height: 360 });
    expect(exerciseGalleryFrame([1, 1.5], 360)).toEqual({ width: 360, height: 360 });
  });
  it('a tall portrait photo is shown whole in a 4:5 frame instead of filling the screen', () => {
    expect(EXERCISE_PHOTO_MIN_RATIO).toBe(4 / 5);
    expect(exerciseGalleryFrame([2 / 3], 360)).toEqual({ width: 360, height: 450 });
    expect(exerciseGalleryFrame([0.1, 1.5], 360)).toEqual({ width: 360, height: 450 });
  });
  it('a picture that has not loaded yet counts as square, like nearly all our pictures: no jump when it arrives', () => {
    expect(DEFAULT_PHOTO_RATIO).toBe(1);
    expect(exerciseGalleryFrame([undefined], 360)).toEqual({ width: 360, height: 360 });
    expect(exerciseGalleryFrame([undefined, undefined], 360)).toEqual({ width: 360, height: 360 });
    expect(exerciseGalleryFrame([1, undefined], 360)).toEqual({ width: 360, height: 360 });
    expect(exerciseGalleryFrame([undefined, 1], 360)).toEqual({ width: 360, height: 360 });
    expect(exerciseGalleryFrame([Number.NaN, 0, -2, Infinity], 360)).toEqual({ width: 360, height: 360 });
  });
  it('a second picture that never loads leaves the height as it was', () => {
    expect(exerciseGalleryFrame([1.5, undefined], 360)).toEqual(exerciseGalleryFrame([undefined, undefined], 360));
  });
  it('never returns an empty or broken frame', () => {
    expect(exerciseGalleryFrame([], 360)).toEqual({ width: 360, height: 360 });
    expect(exerciseGalleryFrame([1], 0)).toEqual({ width: 1, height: 1 });
    expect(exerciseGalleryFrame([1], Number.NaN)).toEqual({ width: 1, height: 1 });
    expect(exerciseGalleryFrame([1], 357.6)).toEqual({ width: 358, height: 358 });
  });
});

describe('restsOnPage', () => {
  it('is true only when the gallery lies exactly on a picture', () => {
    expect(restsOnPage(0, 360)).toBe(true);
    expect(restsOnPage(360, 360)).toBe(true);
    expect(restsOnPage(360.3, 360)).toBe(true);
    expect(restsOnPage(180, 360)).toBe(false);
    expect(restsOnPage(350, 360)).toBe(false);
    expect(restsOnPage(Number.NaN, 360)).toBe(false);
    expect(restsOnPage(0, 0)).toBe(false);
  });
});

describe('what VoiceOver reads', () => {
  it('names the start and end picture', () => {
    expect(exercisePhotoLabel('Pallof Press', 0, 2)).toBe('Pallof Press start position');
    expect(exercisePhotoLabel('Pallof Press', 1, 2)).toBe('Pallof Press end position');
  });
  it('one picture is just the photo', () => {
    expect(exercisePhotoLabel('Plank', 0, 1)).toBe('Plank photo');
    expect(exercisePhotoLabel(null, 0, 1)).toBe('Exercise photo');
    expect(exercisePhotoLabel(null, 1, 2)).toBe('Exercise end position');
  });
  it('says which picture of how many', () => {
    expect(exercisePhotoPosition(0, 2)).toBe('1 of 2');
    expect(exercisePhotoPosition(1, 2)).toBe('2 of 2');
    expect(exercisePhotoPosition(5, 2)).toBe('2 of 2');
    expect(exercisePhotoPosition(-1, 2)).toBe('1 of 2');
  });
});
