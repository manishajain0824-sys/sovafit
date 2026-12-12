import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { photoDisplaySize } from '@caltracker/shared';
import { SharpPhoto } from '@/components/photo/sharp-photo';
import { useReduceMotion } from '@/components/ui';
import { carouselFrame, carouselPage } from '@/lib/photo-carousel';
import { onPhoto, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

type Img = { id: string; path: string; thumbPath: string; width: number; height: number };

/**
 * A post's photos (2 or more) as one swipeable gallery. The frame takes the first photo's shape (kept between 4:5 and
 * 1.91:1); every photo is shown whole inside it on a soft fill, never cropped. Tapping one opens it full size.
 */
export function PhotoCarousel({
  images,
  width,
  photoUrls,
  onOpen,
}: {
  images: Img[];
  width: number;
  photoUrls: Record<string, string>;
  onOpen: (img: Img) => void;
}) {
  const { text, space, radius } = useTheme();
  const reduceMotion = useReduceMotion();
  const scroll = useRef<ScrollViewInstance>(null);
  const [page, setPage] = useState(0);
  const frame = carouselFrame(images[0], width);
  const count = images.length;

  const go = (to: number) => {
    const next = Math.min(count - 1, Math.max(0, to));
    scroll.current?.scrollTo({ x: next * frame.width, animated: !reduceMotion });
    setPage(next);
  };
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => setPage(carouselPage(e.nativeEvent.contentOffset.x, frame.width, count));

  return (
    <View style={{ gap: space[2] }}>
      <View
        style={{ width: frame.width, height: frame.height, borderRadius: radius.input, overflow: 'hidden', backgroundColor: palette.fill }}
        accessible={false}
      >
        <ScrollView
          ref={scroll}
          horizontal
          pagingEnabled
          disableIntervalMomentum
          decelerationRate="fast"
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onEnd}
          scrollEventThrottle={16}
          testID="post-photo-carousel"
          accessibilityRole="adjustable"
          accessibilityLabel="Photos"
          accessibilityHint="Swipe up or down to change photo"
          accessibilityValue={{ text: `Photo ${page + 1} of ${count}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => go(page + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
        >
          {images.map((img, i) => (
            <Pressable
              key={img.id}
              accessibilityRole="imagebutton"
              accessibilityLabel={`Photo ${i + 1} of ${count}. Opens full size.`}
              testID={`post-photo-${i}`}
              onPress={() => onOpen(img)}
              style={({ pressed }) => [{ width: frame.width, height: frame.height }, styles.page, pressed && { opacity: pressedOpacity }]}
            >
              <SharpPhoto
                full={photoUrls[img.path]}
                thumb={photoUrls[img.thumbPath]}
                size={photoDisplaySize(img, { maxWidth: frame.width, maxHeight: frame.height })}
                testID={`post-photo-${i}-image`}
              />
            </Pressable>
          ))}
        </ScrollView>
        <View style={[styles.badge, { top: space[2], right: space[2], backgroundColor: onPhoto.shade }]} pointerEvents="none" testID="post-photo-badge">
          <Text style={[text('caption'), { color: onPhoto.text }]}>{`${page + 1}/${count}`}</Text>
        </View>
      </View>
      <View style={[styles.dots, { gap: space[2] }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="post-photo-dots">
        {images.map((img, i) => (
          <View key={img.id} style={[styles.dot, { backgroundColor: i === page ? palette.brand : palette.divider }]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
