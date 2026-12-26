import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors, contrastRatio } from '@caltracker/design-tokens';

// No renderer in these tests: how the gallery is put together is checked in the source. The sizes and the words are
// lib/exercise-gallery.test.ts; the page from a scroll offset is lib/photo-carousel.test.ts (carouselPage).
const SRC = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const sheet = read('components/log/exercise-info-sheet.tsx');
const gallery = read('components/log/exercise-gallery.tsx');
const feed = read('components/community/photo-carousel.tsx');

describe('pictures on the exercise details sheet', () => {
  it('the sheet shows one gallery of at most two pictures, start first, above Watch demo', () => {
    expect(sheet).toContain('<ExerciseGallery');
    expect(sheet).toContain('detail.imagePaths.slice(0, 2)');
    expect(sheet).not.toContain('maxHeight: 360');
    expect(sheet.indexOf('<ExerciseGallery')).toBeLessThan(sheet.indexOf('testID="exercise-sheet-demo"'));
  });
  it('the coach’s own pictures show in the same gallery, over the library’s, and only as a pair', () => {
    expect(sheet).toContain('coachPairOk(coach.map((c) => c?.uri), failedLinks)');
    expect(sheet).toContain('coach: coachOk ? coach[i] : undefined');
    expect(sheet).toContain('photos={photos}');
    expect(gallery).toContain('<LayeredPhoto');
    expect(gallery).toContain('coach={photo.coach}');
    expect(gallery).toContain('onCoachError={onCoachError}');
  });
  it('swipes one picture at a time and never crops', () => {
    expect(gallery).toContain('horizontal');
    expect(gallery).toContain('pagingEnabled');
    expect(gallery).toContain('fit="contain"');
    expect(gallery).not.toMatch(/(resizeMode|fit)="cover"/);
    expect(gallery).toContain('exerciseGalleryFrame(');
  });
  it('one picture has no dots and nothing to swipe', () => {
    expect(gallery).toContain('if (photos.length === 1)');
    const single = gallery.slice(gallery.indexOf('if (photos.length === 1)'), gallery.indexOf('// Two pictures'));
    expect(single).not.toContain('<PageDots');
    expect(single).not.toContain('<ScrollView');
  });
  it('VoiceOver reads the picture and its place, and changes picture without a swipe', () => {
    expect(gallery).toContain('accessibilityRole="adjustable"');
    expect(gallery).toContain('accessibilityLabel={exercisePhotoLabel(name, page, photos.length)}');
    expect(gallery).toContain('accessibilityValue={{ text: exercisePhotoPosition(page, photos.length) }}');
    expect(gallery).toContain("accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}");
    expect(gallery).toContain("go(page + (e.nativeEvent.actionName === 'increment' ? 1 : -1))");
  });
  it('keeps its height during a swipe: a picture that loads meanwhile is measured when the swipe has ended', () => {
    expect(gallery).toContain('if (swiping.current) late.current[i] = ratio;');
    expect(gallery).toContain('onScrollBeginDrag={() => {');
    expect(gallery).toContain('onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.x)}');
  });
  it('the dot follows the end of the swipe, never the middle of a release', () => {
    // A release changes the dot only when the gallery already lies exactly on a picture (no glide follows then).
    expect(gallery).toContain('if (restsOnPage(x, frame.width)) settle(x);');
    expect(gallery).not.toContain('onScrollEndDrag={onEnd}');
  });
  it('respects Reduce Motion when it changes picture itself', () => {
    expect(gallery).toContain('animated: !reduceMotion');
  });
  it('uses the same dots as a Community post', () => {
    expect(gallery).toContain('<PageDots');
    expect(feed).toContain('<PageDots');
    expect(feed).toContain('testID="post-photo-dots"');
  });
  it('in Dark the unfilled dot is lighter on the sheet, so a second picture shows; Light and Community keep the default', () => {
    const dots = read('components/ui/page-dots.tsx');
    expect(dots).toContain('offColor = palette.divider');
    expect(dots).toContain('backgroundColor: i === page ? palette.brand : offColor');
    expect(gallery).toContain("offColor={scheme === 'dark' ? palette.line : undefined}");
    expect(feed).not.toContain('offColor');
    // Seen on the dark sheet (3 : 1 for a control), and still clearly weaker than the filled dot's place in Light.
    expect(contrastRatio(colors.dark.line, colors.dark.bg)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(colors.dark.line, colors.dark.card)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(colors.dark.line, colors.dark.fill)).toBeGreaterThanOrEqual(3); // the refreshed Dark sheet
    expect(contrastRatio(colors.dark.divider, colors.dark.bg)).toBeLessThan(1.5); // why the default is not enough there
  });
});
