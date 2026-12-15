import { useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ColorValue, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { photoDisplaySize } from '@caltracker/shared';
import { SharpPhoto } from '@/components/photo/sharp-photo';
import { useReduceMotion } from '@/components/ui';
import { carouselPage, counterOnCardPage, galleryFrame, galleryPageCount, CARD_PAGE_PAD } from '@/lib/photo-carousel';
import { onPhoto, palette, pressedOpacity } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';

type Img = { id: string; path: string; thumbPath: string; width: number; height: number };

/**
 * A post's pages as one swipeable gallery: an optional card first (the streak/landmark sticker card), then the photos.
 * The frame is as tall as the tallest page (each photo kept between 4:5 and 1.91:1, the card at its own height); every
 * page is shown whole inside it on a soft fill, never cropped. Tapping a photo opens it full size.
 */
export function PhotoCarousel({
  images,
  width,
  photoUrls,
  onOpen,
  card,
  cardFill,
  onPressCard,
}: {
  images: Img[];
  width: number;
  photoUrls: Record<string, string>;
  onOpen: (img: Img) => void;
  /** Rendered as page 1, before the photos. */
  card?: ReactNode;
  /** The card's own colour: the card page is filled with it edge to edge, so no grey band shows around the card. */
  cardFill?: ColorValue;
  /** A plain tap on the card page. The page is a Pressable so a swipe on it pages the gallery instead of the post's own press. */
  onPressCard?: () => void;
}) {
  const { text, space, radius } = useTheme();
  const reduceMotion = useReduceMotion();
  const scroll = useRef<ScrollViewInstance>(null);
  const [page, setPage] = useState(0);
  const [cardHeight, setCardHeight] = useState(0);
  const frame = galleryFrame(images, width, cardHeight, !!card);
  const offset = card ? 1 : 0;
  const count = galleryPageCount(!!card, images.length);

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
          accessibilityLabel={card ? 'Post card and photos' : 'Photos'}
          accessibilityHint="Swipe up or down to change page"
          accessibilityValue={{ text: `Page ${page + 1} of ${count}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => go(page + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
        >
          {card ? (
            <Pressable
              style={[{ width: frame.width, height: frame.height, paddingBottom: CARD_PAGE_PAD, backgroundColor: cardFill ?? palette.fill }, styles.page]}
              onPress={onPressCard}
              disabled={!onPressCard}
              // Not itself accessible: on iOS that would group the card and hide its "About this card" button.
              // The page position is read from the carousel's value ("Page 1 of N").
              accessible={false}
              testID="post-card-page"
            >
              <View style={{ width: '100%' }} onLayout={(e) => setCardHeight(e.nativeEvent.layout.height)}>
                {card}
              </View>
            </Pressable>
          ) : null}
          {images.map((img, i) => (
            <Pressable
              key={img.id}
              accessibilityRole="imagebutton"
              accessibilityLabel={`Page ${i + 1 + offset} of ${count}. Photo ${i + 1} of ${images.length}. Opens full size.`}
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
        <View style={[styles.badge, counterOnCardPage(!!card, page) ? { bottom: space[2] } : { top: space[2] }, { right: space[2], backgroundColor: onPhoto.shade }]} pointerEvents="none" testID="post-photo-badge">
          <Text style={[text('caption'), { color: onPhoto.text }]}>{`${page + 1}/${count}`}</Text>
        </View>
      </View>
      <View style={[styles.dots, { gap: space[2] }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="post-photo-dots">
        {Array.from({ length: count }, (_, i) => (
          <View key={i} style={[styles.dot, { backgroundColor: i === page ? palette.brand : palette.divider }]} />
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
