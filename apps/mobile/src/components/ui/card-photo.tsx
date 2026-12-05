import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { darkTone, type WorkoutPhoto } from '@/lib/workout-photos';
import { photoFade, photoVeil, type PhotoLook } from '@/theme/theme';
import { useReduceTransparencySetting } from './button';

/** The veil's least height (pt): the overline, a two-line title and the counts. */
const VEIL_MIN = 150;

/**
 * Above this text size (the accessibility sizes) the words fill the whole card, so it is the plain card: no photo, and
 * no narrowed text column (which would break words letter by letter).
 */
export const PHOTO_MAX_FONT_SCALE = 1.5;

/** The card's photo, or null at the accessibility text sizes (PHOTO_MAX_FONT_SCALE). */
export function useCardPhoto<T>(photo: T | null): T | null {
  const { fontScale } = useWindowDimensions();
  return fontScale > PHOTO_MAX_FONT_SCALE ? null : photo;
}

/**
 * A workout photo across a card's right side: the photo, a card-wide fade into the card's colour (`card`, '#RRGGBB')
 * toward the text, and a soft veil behind the title block (theme.ts, PhotoLook). `dark`: the card is dark, so pale
 * photos are toned down (WorkoutPhoto.darkOpacity; on a compact card, compactDarkOpacity when set).
 * Decorative: hidden from VoiceOver, never catches taps, and gone with Reduce Transparency (the plain card).
 * The card itself clips it (overflow: 'hidden') and draws the content on top.
 */
export function CardPhoto({
  photo,
  card,
  look,
  dark,
  veilHeight = VEIL_MIN,
  testID,
}: {
  photo: WorkoutPhoto;
  card: string;
  look: PhotoLook;
  dark: boolean;
  /** How far down the title block reaches (pt from the card's top), so a long or large title keeps its veil. */
  veilHeight?: number;
  testID?: string;
}) {
  const reduceTransparency = useReduceTransparencySetting();
  if (reduceTransparency !== false) return null;
  const opacity = look.opacity * (dark ? darkTone(photo, look.compact) : 1);
  return (
    <View
      testID={testID}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <View style={[styles.box, { width: look.width }]}>
        <Image source={photo.source} style={[styles.photo, { opacity }]} resizeMode="cover" accessibilityIgnoresInvertColors />
      </View>
      <View style={[StyleSheet.absoluteFill, { backgroundImage: photoFade(card, look) }]} />
      <View style={[styles.veil, { height: Math.max(VEIL_MIN, veilHeight), backgroundImage: photoVeil(card, look) }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', top: 0, right: 0, bottom: 0, overflow: 'hidden' },
  // Sized by its box (not the file's 960 × 1200), then cropped to fill it.
  photo: { width: '100%', height: '100%' },
  // Behind the overline, title and counts: the card's full width, down to the bottom of the title block.
  veil: { position: 'absolute', top: 0, left: 0, width: '100%' },
});
