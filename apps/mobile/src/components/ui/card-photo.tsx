import { useState } from 'react';
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { photoFrame, type WorkoutPhoto } from '@/lib/workout-photos';
import { photoShade } from '@/theme/theme';
import { useTheme } from '@/theme/use-theme';
import { useReduceTransparencySetting } from './button';

/**
 * Above this text size (the accessibility sizes) the words fill the whole card, so it is the plain card: no photo, and
 * no narrowed text column (which would break words letter by letter).
 */
export const PHOTO_MAX_FONT_SCALE = 1.5;

/**
 * The card's photo, or null for the plain card: at the accessibility text sizes (PHOTO_MAX_FONT_SCALE) and with Reduce
 * Transparency on (or not read yet). A card with a photo is dark in both themes (theme.ts, onPhoto), so it picks its
 * colours from this too.
 */
export function useCardPhoto<T>(photo: T | null): T | null {
  const { fontScale } = useWindowDimensions();
  const reduceTransparency = useReduceTransparencySetting();
  return fontScale > PHOTO_MAX_FONT_SCALE || reduceTransparency !== false ? null : photo;
}

/**
 * A workout photo across the whole card (cover, its subject placed by workout-photos.ts photoFrame) under the subtle
 * left-to-right shade (theme.ts, photoShade). Decorative: hidden from VoiceOver and never catches taps. The card clips
 * it (overflow: 'hidden') and draws its content on top. It also clips itself: the photo is larger than the card, and
 * without that it showed unshaded in a bordered card's 1 pt border rows (a bright line at the top and bottom edge). Only for a photo from useCardPhoto. `wide`: the words run across
 * the whole card (Today's done card), so the shade is stronger at the right.
 */
export function CardPhoto({ photo, testID, wide = false }: { photo: WorkoutPhoto; testID?: string; wide?: boolean }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const { scheme } = useTheme();
  return (
    <View
      testID={testID}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.clip]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (!size || size.w !== width || size.h !== height) setSize({ w: width, h: height });
      }}
    >
      {size ? (
        <Image source={photo.source} style={[styles.photo, photoFrame(photo, size.w, size.h)]} resizeMode="cover" accessibilityIgnoresInvertColors />
      ) : null}
      <View style={[StyleSheet.absoluteFill, { backgroundImage: photoShade(scheme, wide) }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  photo: { position: 'absolute' },
  clip: { overflow: 'hidden' },
});
