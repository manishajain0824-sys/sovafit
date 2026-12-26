import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { useReduceMotion } from '@/components/ui';
import { carouselPage } from '@/lib/photo-carousel';
import { GALLERY_GAP, SHADOW_ROOM, heightCurve, roomCurve, withPageHeight } from '@/lib/post-gallery';
import { galleryDotOff, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

export type GalleryPage = {
  key: string;
  node: ReactNode;
  onPress?: (() => void) | undefined;
  /** A photo: the page itself is the button. Without it the page only passes a plain tap on (its own buttons stay reachable). */
  photoLabel?: string;
};

/**
 * A shared workout's pages, each at its own height, with dots below. The height is tied to the scroll position itself,
 * so the post grows and shrinks under the finger and nothing is left to jump when the page lands.
 * All pages sit in a scroller as tall as the tallest one; only the clip around it changes height, so a swipe never lays
 * the pages out again. `width` is a page's content width; the scroller runs `bleed` past it on both sides, so card
 * shadows are not cut off and pages do not touch. Pass a stable `pages` array: it is drawn once per change.
 */
export function PostGallery({ pages, width, bleed, label }: { pages: readonly GalleryPage[]; width: number; bleed: number; label: string }) {
  const { space } = useTheme();
  const reduceMotion = useReduceMotion();
  const count = pages.length;
  const pageWidth = width + 2 * bleed;
  const scroll = useRef<ScrollViewInstance>(null);
  const boxes = useRef<(ViewInstance | null)[]>([]);
  const [x] = useState(() => new Animated.Value(0));
  const [page, setPage] = useState(0);
  const pageRef = useRef(0);
  const [heights, setHeights] = useState<readonly number[]>([]);

  // Measured before the first paint, so the post never shows at the tallest page's height first.
  useLayoutEffect(() => {
    boxes.current.slice(0, count).forEach((b, i) => b?.measure((_x, _y, _w, h) => setHeights((l) => withPageHeight(l, i, count, h))));
  }, [count, pageWidth]);

  // Another width (rotation, iPad split view): stay on the same page.
  useEffect(() => {
    scroll.current?.scrollTo({ x: pageRef.current * pageWidth, animated: false });
  }, [pageWidth]);

  const curve = useMemo(() => (heights.length === count ? heightCurve(heights, pageWidth) : null), [heights, count, pageWidth]);
  // The clip is the page's height plus the room below it; the margin gives that room back but for the gap to the dots.
  const clip = useMemo(() => {
    if (!curve) return { marginBottom: GALLERY_GAP - SHADOW_ROOM };
    const room = x.interpolate({ ...roomCurve(count, pageWidth), extrapolate: 'clamp' });
    return { height: Animated.add(x.interpolate({ ...curve, extrapolate: 'clamp' }), room), marginBottom: Animated.subtract(GALLERY_GAP, room) };
  }, [curve, x, count, pageWidth]);
  const onScroll = useMemo(
    () =>
      // Layout height cannot run on the native driver here, so it is set from the scroll event on the same frame.
      Animated.event([{ nativeEvent: { contentOffset: { x } } }], {
        useNativeDriver: false,
        listener: (e: { nativeEvent: { contentOffset: { x: number } } }) => {
          const at = carouselPage(e.nativeEvent.contentOffset.x, pageWidth, count);
          if (at === pageRef.current) return;
          pageRef.current = at;
          setPage(at);
        },
      }),
    [x, pageWidth, count],
  );
  const go = (to: number) => scroll.current?.scrollTo({ x: Math.min(count - 1, Math.max(0, to)) * pageWidth, animated: !reduceMotion });
  const onPageLayout = useCallback((i: number, h: number) => setHeights((l) => withPageHeight(l, i, count, h)), [count]);

  // The same elements on every swipe, so changing a dot draws nothing else.
  const drawn = useMemo(
    () =>
      pages.map((p, i) => (
        <Pressable
          key={p.key}
          onPress={p.onPress}
          disabled={!p.onPress}
          // A swipe that starts on a photo must not dim it: the press only shows once the finger has rested.
          unstable_pressDelay={150}
          // A card page is not itself accessible: on iOS that would group the card and hide the buttons in it.
          accessible={!!p.photoLabel}
          accessibilityRole={p.photoLabel ? 'imagebutton' : undefined}
          accessibilityLabel={p.photoLabel ? `Page ${i + 1} of ${count}. ${p.photoLabel}` : undefined}
          testID={`post-gallery-page-${i}`}
          style={({ pressed }) => [styles.pageBox, { width: pageWidth, paddingHorizontal: bleed }, pressed && !!p.photoLabel && { opacity: pressedOpacity }]}
        >
          <View
            ref={(v) => {
              boxes.current[i] = v;
            }}
            collapsable={false}
            style={styles.page}
            onLayout={(e) => onPageLayout(i, e.nativeEvent.layout.height)}
          >
            {p.node}
          </View>
        </Pressable>
      )),
    [pages, count, pageWidth, bleed, onPageLayout],
  );

  return (
    <View testID="post-gallery">
      <Animated.View style={[styles.clip, clip, { marginHorizontal: -bleed }]}>
        <ScrollView
          ref={scroll}
          horizontal
          pagingEnabled
          directionalLockEnabled
          disableIntervalMomentum
          decelerationRate="fast"
          scrollEnabled={count > 1}
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={1}
          onScroll={onScroll}
          // Exactly one page wide, so paging and the dots agree where the screen's width is not a whole number.
          style={[{ width: pageWidth }, curve && { height: Math.max(...curve.outputRange) + SHADOW_ROOM }]}
          contentContainerStyle={styles.pages}
          testID="post-gallery-scroll"
        >
          {drawn}
        </ScrollView>
      </Animated.View>
      {count > 1 ? (
        // The dots are the control VoiceOver adjusts. The scroller cannot be: made accessible, it would hide the buttons in it.
        <View
          style={[styles.dots, { gap: space[2] }]}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityHint="Swipe up or down to change page"
          accessibilityValue={{ text: `Page ${page + 1} of ${count}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => go(page + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
          testID="post-gallery-dots"
        >
          {pages.map((p, i) => (
            <View key={p.key} style={[styles.dot, { backgroundColor: i === page ? palette.brand : galleryDotOff }]} />
          ))}
        </View>
      ) : (
        // No dots: give back the room the shadow is drawn in, so the post keeps its spacing.
        <View style={{ marginTop: -GALLERY_GAP }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  pages: { alignItems: 'flex-start' },
  // Clipped to its own page, so the next page's shadow never shows at the edge of this one.
  pageBox: { overflow: 'hidden', paddingBottom: SHADOW_ROOM },
  page: { alignItems: 'stretch' },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
