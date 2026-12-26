import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import { LayeredPhoto, type CoachSource } from '@/components/log/coach-photo';
import { useReduceMotion } from '@/components/ui';
import { PageDots } from '@/components/ui/page-dots';
import { exerciseGalleryFrame, exercisePhotoLabel, exercisePhotoPosition, restsOnPage } from '@/lib/exercise-gallery';
import { carouselPage } from '@/lib/photo-carousel';
import { palette } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

/**
 * An exercise's pictures on its details sheet: one at a time, the start position first, swiped sideways, dots under
 * them (MJ, 2026-12-25; they were stacked). Each picture fills the width and is never cropped: library photos are 3:2
 * or portrait, our illustrations square. The frame is as high as the taller picture, so nothing below moves while
 * swiping. One picture alone has no dots and nothing to swipe. The coach's own picture replaces the library's in its
 * place once it has loaded.
 */
export function ExerciseGallery({
  photos,
  name,
  estimatedWidth,
  onCoachError,
}: {
  /** One or two pictures. */
  photos: { library: string | undefined; coach: CoachSource | undefined }[];
  name: string | null;
  /** The width used for the first frame, before the real one is measured. */
  estimatedWidth: number;
  /** The coach's picture failed to load at this link. */
  onCoachError: (uri: string) => void;
}) {
  const { space, radius, scheme } = useTheme();
  const reduceMotion = useReduceMotion();
  const scroll = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(estimatedWidth);
  const [ratios, setRatios] = useState<(number | undefined)[]>([]);
  const [page, setPage] = useState(0);
  const shown = useRef(0);
  // The height never changes under a finger: a picture that loads during a swipe is measured when the swipe has ended.
  const swiping = useRef(false);
  const late = useRef<Record<number, number>>({});
  const frame = exerciseGalleryFrame(photos.map((_, i) => ratios[i]), width);

  const show = (p: number) => {
    shown.current = p;
    setPage(p);
  };
  const go = (to: number) => {
    const next = Math.min(photos.length - 1, Math.max(0, to));
    scroll.current?.scrollTo({ x: next * frame.width, animated: !reduceMotion });
    show(next);
  };
  const learn = (i: number, ratio: number) => {
    if (swiping.current) late.current[i] = ratio;
    else setRatios((old) => Object.assign([...old], { [i]: ratio }));
  };
  const settle = (x: number) => {
    swiping.current = false;
    const waiting = late.current;
    late.current = {};
    if (Object.keys(waiting).length > 0) setRatios((old) => Object.assign([...old], waiting));
    show(carouselPage(x, frame.width, photos.length));
  };
  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) setWidth(w);
  };
  // A new width (rotation, iPad split view) keeps the picture that was on screen.
  useEffect(() => {
    scroll.current?.scrollTo({ x: shown.current * frame.width, animated: false });
  }, [frame.width]);

  const picture = (photo: (typeof photos)[number], i: number) => (
    <View key={`${photo.library ?? ''}|${photo.coach?.cacheKey ?? ''}`} testID={`exercise-photo-${i}`} style={{ width: frame.width, height: frame.height }}>
      <LayeredPhoto
        library={photo.library}
        coach={photo.coach}
        fit="contain"
        label={exercisePhotoLabel(name, i, photos.length)}
        placeholder={null}
        onCoachError={onCoachError}
        onSize={(w, h) => {
          if (w > 0 && h > 0) learn(i, w / h);
        }}
      />
    </View>
  );
  const box = [styles.frame, { height: frame.height, borderRadius: radius.card }];

  if (photos.length === 1) {
    return (
      <View style={box} onLayout={onLayout} testID="exercise-photos">
        {picture(photos[0], 0)}
      </View>
    );
  }

  // Two pictures: one element for screen readers, which reads "start position, 1 of 2" and changes picture with a
  // swipe up or down (or the volume keys on Android), so no sideways swipe is needed.
  return (
    <View style={{ gap: space[2] }}>
      <View
        style={box}
        onLayout={onLayout}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={exercisePhotoLabel(name, page, photos.length)}
        accessibilityValue={{ text: exercisePhotoPosition(page, photos.length) }}
        accessibilityHint="Swipe up or down to change picture"
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => go(page + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
        testID="exercise-photos"
      >
        <ScrollView
          ref={scroll}
          horizontal
          pagingEnabled
          disableIntervalMomentum
          decelerationRate="fast"
          showsHorizontalScrollIndicator={false}
          onScrollBeginDrag={() => {
            swiping.current = true;
          }}
          onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.x)}
          // Like the Community post, the dot changes when the glide has ended. A release with nothing left to glide
          // (the gallery already lies exactly on a picture) has no such end, so it is taken here; a release in the
          // middle is not, or the dot would show the wrong picture for a moment.
          onScrollEndDrag={(e) => {
            const x = e.nativeEvent.contentOffset.x;
            if (restsOnPage(x, frame.width)) settle(x);
          }}
          scrollEventThrottle={16}
          testID="exercise-photo-pages"
        >
          {photos.map(picture)}
        </ScrollView>
      </View>
      {/* Dark: the default unfilled dot (the divider colour) is all but invisible on the sheet. */}
      <PageDots count={photos.length} page={page} offColor={scheme === 'dark' ? palette.line : undefined} testID="exercise-photo-dots" />
    </View>
  );
}

const styles = StyleSheet.create({
  // The fill shows only beside a picture that is narrower or shorter than the frame.
  frame: { width: '100%', overflow: 'hidden', backgroundColor: palette.surface },
});
